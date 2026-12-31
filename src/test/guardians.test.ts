import { describe, expect, it } from 'vitest';
import {
  EMPTY_GUARDIAN_FORM,
  dedupeNewsletterRecipients,
  validateGuardianForm,
} from '../lib/guardians';

type Row = Parameters<typeof dedupeNewsletterRecipients>[0][number];

let n = 0;
function guardian(overrides: Partial<Row>): Row {
  n += 1;
  return {
    id: `g${n}`,
    student_id: `s${n}`,
    name: `Parent ${n}`,
    phone: `+2547000000${String(n).padStart(2, '0')}`,
    email: null,
    can_message: true,
    ...overrides,
  };
}

describe('dedupeNewsletterRecipients', () => {
  it('keeps one entry per distinct guardian', () => {
    const result = dedupeNewsletterRecipients([guardian({}), guardian({})]);
    expect(result).toHaveLength(2);
  });

  it('collapses guardians who share a phone number', () => {
    const a = guardian({ phone: '+254712345678', student_id: 's-a' });
    const b = guardian({ phone: '+254712345678', student_id: 's-b' });
    const result = dedupeNewsletterRecipients([a, b]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      name: a.name,
      phone: '+254712345678',
      guardianIds: [a.id, b.id],
      studentIds: ['s-a', 's-b'],
    });
  });

  it('collapses guardians who share an email, ignoring case and spaces', () => {
    const a = guardian({ email: 'Mary@Example.com' });
    const b = guardian({ email: ' mary@example.com ' });
    const result = dedupeNewsletterRecipients([a, b]);
    expect(result).toHaveLength(1);
    expect(result[0].email).toBe('mary@example.com');
  });

  it('merges through a chain of shared phone and email', () => {
    const a = guardian({ phone: '+254711111111' });
    const b = guardian({ phone: '+254711111111', email: 'b@example.com' });
    const c = guardian({ email: 'b@example.com' });
    const d = guardian({});
    const result = dedupeNewsletterRecipients([a, b, c, d]);
    expect(result.map((r) => r.guardianIds)).toEqual([[a.id, b.id, c.id], [d.id]]);
    // The email comes from whichever merged row has one.
    expect(result[0].email).toBe('b@example.com');
  });

  it('does not merge guardians just because both have no email', () => {
    const result = dedupeNewsletterRecipients([guardian({ email: null }), guardian({ email: '' })]);
    expect(result).toHaveLength(2);
  });

  it('lists a learner once when the same parent is on it twice', () => {
    const a = guardian({ phone: '+254722222222', student_id: 's1' });
    const b = guardian({ phone: '+254722222222', student_id: 's1' });
    expect(dedupeNewsletterRecipients([a, b])[0].studentIds).toEqual(['s1']);
  });

  it('leaves out guardians with can_message = false', () => {
    const optedOut = guardian({ can_message: false });
    const result = dedupeNewsletterRecipients([optedOut, guardian({})]);
    expect(result).toHaveLength(1);
    expect(result[0].guardianIds).not.toContain(optedOut.id);
  });

  it('does not let an opted-out row merge others together', () => {
    // a and c are only linked through b, who opted out.
    const a = guardian({ phone: '+254733333333' });
    const b = guardian({ phone: '+254733333333', email: 'x@example.com', can_message: false });
    const c = guardian({ email: 'x@example.com' });
    expect(dedupeNewsletterRecipients([a, b, c])).toHaveLength(2);
  });
});

describe('validateGuardianForm', () => {
  const valid = { ...EMPTY_GUARDIAN_FORM, name: ' Mary W ', phone: '0712 345 678' };

  it('needs only a name and phone, and normalises them', () => {
    expect(validateGuardianForm(valid)).toEqual({
      ok: true,
      fields: {
        name: 'Mary W',
        relationship: null,
        phone: '+254712345678',
        phone_alt: null,
        email: null,
        can_message: true,
        is_primary: false,
      },
    });
  });

  it('requires name and phone', () => {
    const result = validateGuardianForm(EMPTY_GUARDIAN_FORM);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(['name', 'phone']);
  });

  it('checks the backup phone and email only when given', () => {
    const result = validateGuardianForm({ ...valid, phoneAlt: '123', email: 'nope' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(['email', 'phoneAlt']);
  });

  it('lower-cases the email and normalises the backup phone', () => {
    const result = validateGuardianForm({
      ...valid,
      phoneAlt: '+254 112 345 678',
      email: 'M@X.co',
    });
    expect(result).toMatchObject({
      ok: true,
      fields: { phone_alt: '+254112345678', email: 'm@x.co' },
    });
  });
});
