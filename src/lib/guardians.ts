import { supabase } from './supabase';
import type { Guardian, GuardianRelationship } from './supabase';
import { normalizeKenyanPhone } from './phone';

/** The most guardians a learner can have. The database enforces this too. */
export const MAX_GUARDIANS = 2;

/** Shown on the form when the email is empty. */
export const NO_EMAIL_NOTE = 'No email, so this parent won’t get emails from the school.';

// ── Form input ──────────────────────────────────────────────────────────────

export type GuardianFormValues = {
  name: string;
  relationship: GuardianRelationship | '';
  phone: string;
  phoneAlt: string;
  email: string;
  canMessage: boolean;
  isPrimary: boolean;
};

export const EMPTY_GUARDIAN_FORM: GuardianFormValues = {
  name: '',
  relationship: '',
  phone: '',
  phoneAlt: '',
  email: '',
  canMessage: true,
  isPrimary: false,
};

/** The columns the form writes. school_id and student_id are added by the caller. */
export type GuardianFields = Pick<
  Guardian,
  'name' | 'relationship' | 'phone' | 'phone_alt' | 'email' | 'can_message' | 'is_primary'
>;

export type GuardianFormErrors = Partial<Record<'name' | 'phone' | 'phoneAlt' | 'email', string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Checks the form. Name and phone are required; everything else is optional. */
export function validateGuardianForm(
  values: GuardianFormValues
): { ok: true; fields: GuardianFields } | { ok: false; errors: GuardianFormErrors } {
  const errors: GuardianFormErrors = {};

  const name = values.name.trim();
  if (!name) errors.name = 'Enter the guardian’s name.';

  let phone = '';
  if (!values.phone.trim()) {
    errors.phone = 'Enter a phone number.';
  } else {
    const result = normalizeKenyanPhone(values.phone);
    if (result.ok) phone = result.value;
    else errors.phone = result.error;
  }

  let phoneAlt: string | null = null;
  if (values.phoneAlt.trim()) {
    const result = normalizeKenyanPhone(values.phoneAlt);
    if (result.ok) phoneAlt = result.value;
    else errors.phoneAlt = result.error;
  }

  const email = values.email.trim().toLowerCase();
  if (email && !EMAIL_PATTERN.test(email)) errors.email = 'Enter a valid email address.';

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    fields: {
      name,
      relationship: values.relationship || null,
      phone,
      phone_alt: phoneAlt,
      email: email || null,
      can_message: values.canMessage,
      is_primary: values.isPrimary,
    },
  };
}

export function guardianToForm(g: Guardian): GuardianFormValues {
  return {
    name: g.name,
    relationship: g.relationship ?? '',
    phone: g.phone,
    phoneAlt: g.phone_alt ?? '',
    email: g.email ?? '',
    canMessage: g.can_message,
    isPrimary: g.is_primary,
  };
}

// ── Newsletter recipients ───────────────────────────────────────────────────

export type NewsletterRecipient = {
  name: string;
  phone: string;
  email: string | null;
  /** Every guardian row merged into this recipient. */
  guardianIds: string[];
  /** The learners this recipient is a guardian of. */
  studentIds: string[];
};

type RecipientSource = Pick<
  Guardian,
  'id' | 'student_id' | 'name' | 'phone' | 'email' | 'can_message'
>;

/**
 * One entry per person, for newsletters. Guardians who share a phone number or an
 * email (any case) are treated as the same person, transitively: if A and B share a
 * phone and B and C share an email, all three become one entry. Guardians with
 * can_message = false are left out. Nothing is sent from here.
 */
export function dedupeNewsletterRecipients(guardians: RecipientSource[]): NewsletterRecipient[] {
  const list = guardians.filter((g) => g.can_message);

  // Union-find over the list indexes.
  const parent = list.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    // Keep the earlier entry as the root so output order follows input order.
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const firstByKey = new Map<string, number>();
  list.forEach((g, i) => {
    const keys = [`phone:${g.phone}`];
    const email = g.email?.trim().toLowerCase();
    if (email) keys.push(`email:${email}`);
    for (const key of keys) {
      const seen = firstByKey.get(key);
      if (seen === undefined) firstByKey.set(key, i);
      else union(seen, i);
    }
  });

  const groups = new Map<number, RecipientSource[]>();
  list.forEach((g, i) => {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(g);
    else groups.set(root, [g]);
  });

  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, group]) => ({
      name: group[0].name,
      phone: group[0].phone,
      email:
        group
          .find((g) => g.email?.trim())
          ?.email?.trim()
          .toLowerCase() ?? null,
      guardianIds: group.map((g) => g.id),
      studentIds: [...new Set(group.map((g) => g.student_id))],
    }));
}

/** Loads a school's guardians (as RLS allows) and de-duplicates them for newsletters. */
export async function fetchNewsletterRecipients(schoolId: string): Promise<NewsletterRecipient[]> {
  const { data, error } = await supabase
    .from('guardians')
    .select('id, student_id, name, phone, email, can_message')
    .eq('school_id', schoolId)
    .eq('can_message', true)
    .order('created_at');
  if (error) throw error;
  return dedupeNewsletterRecipients(data ?? []);
}
