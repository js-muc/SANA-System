/** Shown when a number cannot be read as a Kenyan mobile number. */
export const PHONE_ERROR = 'Enter a Kenyan mobile number, e.g. 0712 345 678 or +254712345678.';

export type PhoneResult = { ok: true; value: string } | { ok: false; error: string };

/**
 * Reads a Kenyan mobile number and returns it as +2547XXXXXXXX or +2541XXXXXXXX.
 *
 * Accepts 07…, 01…, 7…, 1…, +2547… and +2541…, with or without spaces.
 * Anything else is rejected. The database checks the saved format too.
 */
export function normalizeKenyanPhone(input: string): PhoneResult {
  const compact = input.replace(/\s+/g, '');
  const match = /^(?:\+254|0)?([17]\d{8})$/.exec(compact);
  if (!match) return { ok: false, error: PHONE_ERROR };
  return { ok: true, value: `+254${match[1]}` };
}

/** Shows a saved number as +254 712 345 678. */
export function formatKenyanPhone(phone: string): string {
  const match = /^\+254(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return match ? `+254 ${match[1]} ${match[2]} ${match[3]}` : phone;
}
