// Who gets a school email. Pure and import-free, so the Edge Function and the Vitest
// tests use the same code.

export type GuardianContact = {
  email: string | null;
  can_message: boolean;
};

export type EmailRecipients = {
  /** One lower-cased address per person, in first-seen order. */
  emails: string[];
  /** Guardian rows left out because they have no email or have opted out. */
  skippedCount: number;
};

/**
 * Builds the list of addresses to email from a set of guardian rows.
 *
 * - Rows with no email are skipped.
 * - Addresses are compared trimmed and lower-cased; each is emailed once, even when
 *   the parent is listed for several children.
 * - Opt-out wins: if any row with an address has can_message = false, that address
 *   gets nothing, and every row with it counts as skipped.
 */
export function buildEmailRecipients(guardians: GuardianContact[]): EmailRecipients {
  const optedOut = new Set<string>();
  for (const g of guardians) {
    const email = normalizeEmail(g.email);
    if (email && !g.can_message) optedOut.add(email);
  }

  const emails: string[] = [];
  const seen = new Set<string>();
  let skippedCount = 0;
  for (const g of guardians) {
    const email = normalizeEmail(g.email);
    if (!email || optedOut.has(email)) {
      skippedCount += 1;
      continue;
    }
    if (!seen.has(email)) {
      seen.add(email);
      emails.push(email);
    }
  }
  return { emails, skippedCount };
}

function normalizeEmail(email: string | null): string {
  return (email ?? '').trim().toLowerCase();
}
