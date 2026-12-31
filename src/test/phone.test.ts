import { describe, expect, it } from 'vitest';
import { PHONE_ERROR, formatKenyanPhone, normalizeKenyanPhone } from '../lib/phone';

describe('normalizeKenyanPhone', () => {
  it.each([
    ['0712345678', '+254712345678'],
    ['0712 345 678', '+254712345678'],
    ['0112345678', '+254112345678'],
    ['0112 345 678', '+254112345678'],
    ['712345678', '+254712345678'],
    ['712 345 678', '+254712345678'],
    ['112345678', '+254112345678'],
    ['+254712345678', '+254712345678'],
    ['+254 712 345 678', '+254712345678'],
    ['+254112345678', '+254112345678'],
    ['+254 112 345 678', '+254112345678'],
    ['  0712345678  ', '+254712345678'],
  ])('accepts %j as %s', (input, expected) => {
    expect(normalizeKenyanPhone(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['a landline-style prefix', '0201234567'],
    ['a number starting 08', '0812345678'],
    ['too short', '071234567'],
    ['too long', '07123456789'],
    ['letters', '07123abc78'],
    ['254 without +', '254712345678'],
    ['another country code', '+255712345678'],
    ['hyphens', '0712-345-678'],
    ['+254 then 0', '+2540712345678'],
  ])('rejects %s', (_label, input) => {
    expect(normalizeKenyanPhone(input)).toEqual({ ok: false, error: PHONE_ERROR });
  });
});

describe('formatKenyanPhone', () => {
  it('groups a saved number for display', () => {
    expect(formatKenyanPhone('+254712345678')).toBe('+254 712 345 678');
  });

  it('leaves anything unexpected as it is', () => {
    expect(formatKenyanPhone('12345')).toBe('12345');
  });
});
