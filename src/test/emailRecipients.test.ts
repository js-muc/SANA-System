import { describe, expect, it } from 'vitest';
import { buildEmailRecipients } from '../../supabase/functions/_shared/emailRecipients';

const g = (email: string | null, can_message = true) => ({ email, can_message });

describe('buildEmailRecipients', () => {
  it('keeps one lower-cased address per guardian with an email', () => {
    expect(buildEmailRecipients([g('a@x.co'), g('B@X.co')])).toEqual({
      emails: ['a@x.co', 'b@x.co'],
      skippedCount: 0,
    });
  });

  it('skips guardians with no email', () => {
    expect(buildEmailRecipients([g(null), g(''), g('  '), g('a@x.co')])).toEqual({
      emails: ['a@x.co'],
      skippedCount: 3,
    });
  });

  it('skips guardians who opted out', () => {
    expect(buildEmailRecipients([g('a@x.co', false), g('b@x.co')])).toEqual({
      emails: ['b@x.co'],
      skippedCount: 1,
    });
  });

  it('collapses duplicate emails across children, ignoring case and spaces', () => {
    const result = buildEmailRecipients([g('Mary@X.co'), g(' mary@x.co '), g('mary@x.co')]);
    expect(result).toEqual({ emails: ['mary@x.co'], skippedCount: 0 });
  });

  it('opt-out wins: a parent who opted out on any child gets nothing', () => {
    const result = buildEmailRecipients([g('mary@x.co'), g('MARY@x.co', false), g('b@x.co')]);
    expect(result).toEqual({ emails: ['b@x.co'], skippedCount: 2 });
  });

  it('does not let an opted-out row without email block anyone', () => {
    expect(buildEmailRecipients([g(null, false), g('a@x.co')]).emails).toEqual(['a@x.co']);
  });
});
