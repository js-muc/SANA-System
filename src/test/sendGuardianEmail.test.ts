import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MAX_RECIPIENTS,
  RESEND_URL,
  TEST_MODE_MESSAGE,
  emailFooter,
  readMaxRecipients,
  sendGuardianEmail,
} from '../../supabase/functions/send-guardian-email/handler';
import type { EmailConfig } from '../../supabase/functions/send-guardian-email/handler';

type Row = Record<string, unknown>;

// ── A small in-memory stand-in for the service-role Supabase client ──────────
function fakeDb(tables: Record<string, Row[]>, callerProfile: Row | null, signedIn = true) {
  const queries: { table: string; filters: [string, string, unknown][] }[] = [];
  const inserted: Row[] = [];
  const updated: Row[] = [];

  function builder(table: string) {
    const filters: [string, string, unknown][] = [];
    queries.push({ table, filters });
    const rows = () =>
      (tables[table] ?? []).filter((r) =>
        filters.every(([op, col, val]) =>
          op === 'eq' ? r[col] === val : (val as unknown[]).includes(r[col])
        )
      );
    const q = {
      select: () => q,
      eq: (col: string, val: unknown) => (filters.push(['eq', col, val]), q),
      in: (col: string, val: unknown[]) => (filters.push(['in', col, val]), q),
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (r: object) => void) => resolve({ data: rows(), error: null }),
      insert: (row: Row) => {
        inserted.push({ table, ...row });
        return { select: () => ({ single: async () => ({ data: { id: 'log-1' }, error: null }) }) };
      },
      update: (patch: Row) => {
        updated.push({ table, ...patch });
        return { eq: async () => ({ error: null }) };
      },
    };
    return q;
  }

  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: signedIn ? { id: 'caller' } : null },
        error: signedIn ? null : { message: 'bad token' },
      }),
    },
    from: (table: string) =>
      table === 'profiles'
        ? {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: callerProfile, error: null }) }),
            }),
          }
        : builder(table),
  };
  return { client: client as never, queries, inserted, updated };
}

const SCHOOL_A = 'school-a';
const SCHOOL_B = 'school-b';
const schoolAdmin = { role: 'admin', approval_status: 'approved', school_id: SCHOOL_A };

const tables = (): Record<string, Row[]> => ({
  schools: [
    { id: SCHOOL_A, name: 'Sunrise Academy' },
    { id: SCHOOL_B, name: 'Other School' },
  ],
  classes: [
    { id: 'class-a', school_id: SCHOOL_A },
    { id: 'class-b', school_id: SCHOOL_B },
  ],
  students: [
    { id: 'learner-1', class_id: 'class-a', school_id: SCHOOL_A },
    { id: 'learner-2', class_id: 'class-a', school_id: SCHOOL_A },
    { id: 'learner-3', class_id: null, school_id: SCHOOL_A },
    { id: 'learner-4', class_id: null, school_id: SCHOOL_A },
    { id: 'learner-b', class_id: 'class-b', school_id: SCHOOL_B },
  ],
  guardians: [
    { school_id: SCHOOL_A, student_id: 'learner-1', email: 'mary@x.co', can_message: true },
    // Same parent on a second child: one email.
    { school_id: SCHOOL_A, student_id: 'learner-2', email: 'Mary@X.co', can_message: true },
    { school_id: SCHOOL_A, student_id: 'learner-2', email: null, can_message: true },
    { school_id: SCHOOL_A, student_id: 'learner-3', email: 'john@x.co', can_message: true },
    { school_id: SCHOOL_A, student_id: 'learner-3', email: 'out@x.co', can_message: false },
    // Nobody to email for learner-4: no email, and opted out.
    { school_id: SCHOOL_A, student_id: 'learner-4', email: null, can_message: true },
    { school_id: SCHOOL_A, student_id: 'learner-4', email: 'quiet@x.co', can_message: false },
    { school_id: SCHOOL_B, student_id: 'learner-b', email: 'other@x.co', can_message: true },
  ],
});

const config: EmailConfig = {
  resendApiKey: 'test-key',
  emailFrom: 'SANA <onboarding@resend.dev>',
  maxRecipients: DEFAULT_MAX_RECIPIENTS,
};

const okResponse = () => new Response(JSON.stringify({ id: 'email-id' }), { status: 200 });

function setup({
  caller = schoolAdmin as Row | null,
  signedIn = true,
  fetchImpl = vi.fn(async () => okResponse()) as ReturnType<typeof vi.fn>,
  cfg = config,
  data = tables(),
} = {}) {
  const db = fakeDb(data, caller, signedIn);
  const sleep = vi.fn(async () => {});
  const run = (input: object) =>
    sendGuardianEmail(
      { admin: db.client, fetch: fetchImpl as unknown as typeof fetch, config: cfg, sleep },
      'token',
      input
    );
  return { ...db, fetchImpl, sleep, run };
}

const message = { audience: 'school', subject: 'Closing day', body: 'School closes Friday.' };

/** The addresses Resend was asked to send to, one per request. */
const sentTo = (fetchImpl: ReturnType<typeof vi.fn>) =>
  fetchImpl.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string).to);

describe('who can send', () => {
  it.each([
    ['a teacher', { ...schoolAdmin, role: 'teacher' }],
    ['a super admin', { role: 'super_admin', approval_status: 'approved', school_id: null }],
    ['a pending admin', { ...schoolAdmin, approval_status: 'pending' }],
    ['an admin without a school', { ...schoolAdmin, school_id: null }],
    ['a user without a profile', null],
  ])('refuses %s', async (_label, caller) => {
    const { run, fetchImpl } = setup({ caller });
    const result = await run(message);
    expect(result.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses an invalid session', async () => {
    const { run, fetchImpl } = setup({ signedIn: false });
    expect((await run(message)).status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('lets an approved school admin send', async () => {
    const { run } = setup();
    expect((await run(message)).status).toBe(200);
  });

  it('uses the school from the caller’s profile, not the request', async () => {
    const { run, fetchImpl, queries, inserted } = setup();
    const result = await run({ ...message, schoolId: SCHOOL_B, school_id: SCHOOL_B });
    expect(result.status).toBe(200);
    expect(sentTo(fetchImpl).flat()).not.toContain('other@x.co');
    const guardianQuery = queries.find((q) => q.table === 'guardians');
    expect(guardianQuery?.filters).toContainEqual(['eq', 'school_id', SCHOOL_A]);
    expect(inserted[0]).toMatchObject({ table: 'message_log', school_id: SCHOOL_A });
  });

  it.each([
    ['class', { audience: 'class', classId: 'class-b' }, 'Class not found.'],
    ['learner', { audience: 'student', studentId: 'learner-b' }, 'Learner not found.'],
  ])('refuses a %s from another school', async (_label, target, error) => {
    const { run, fetchImpl } = setup();
    const result = await run({ ...message, ...target });
    expect(result).toEqual({ status: 404, body: { error } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('recipients', () => {
  it('emails each parent in the school once, skipping no-email and opted-out', async () => {
    const { run, fetchImpl } = setup();
    const result = await run(message);
    expect(sentTo(fetchImpl)).toEqual([['mary@x.co'], ['john@x.co']]);
    expect(result.body).toEqual({ sentCount: 2, skippedCount: 4, failed: [] });
  });

  it('emails only the parents of a class', async () => {
    const { run, fetchImpl } = setup();
    const result = await run({ ...message, audience: 'class', classId: 'class-a' });
    expect(sentTo(fetchImpl)).toEqual([['mary@x.co']]);
    expect(result.body).toMatchObject({ sentCount: 1, skippedCount: 1 });
  });

  it('emails only the parents of one learner', async () => {
    const { run, fetchImpl } = setup();
    await run({ ...message, audience: 'student', studentId: 'learner-3' });
    expect(sentTo(fetchImpl)).toEqual([['john@x.co']]);
  });

  it('a dry run counts without sending or logging', async () => {
    const { run, fetchImpl, inserted } = setup();
    const result = await run({ ...message, dryRun: true });
    expect(result).toEqual({
      status: 200,
      body: { recipientCount: 2, skippedCount: 4, maxRecipients: DEFAULT_MAX_RECIPIENTS },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it('says so when nobody can be emailed', async () => {
    const { run, fetchImpl } = setup();
    const result = await run({ ...message, audience: 'student', studentId: 'learner-4' });
    expect(result.status).toBe(400);
    expect(result.body.error).toBe('No parents to send to.');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('sending', () => {
  it('sends one plain-text email per recipient with the footer and an idempotency key', async () => {
    const { run, fetchImpl, sleep } = setup();
    await run(message);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(RESEND_URL);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer test-key');
    expect(headers['Idempotency-Key']).toBe('log-1:mary@x.co');
    const payload = JSON.parse(init.body as string);
    expect(payload).toEqual({
      from: 'SANA <onboarding@resend.dev>',
      to: ['mary@x.co'],
      subject: 'Closing day',
      text: `School closes Friday.\n\n--\n${emailFooter('Sunrise Academy')}`,
    });
    expect(payload.text).toContain(
      "You're receiving this because you're listed as a parent/guardian at Sunrise Academy. " +
        'To stop these messages, contact the school.'
    );
    // Paced between emails, not before the first.
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('logs the send with its counts', async () => {
    const { run, inserted, updated } = setup();
    await run(message);
    expect(inserted).toEqual([
      {
        table: 'message_log',
        school_id: SCHOOL_A,
        sent_by: 'caller',
        audience: 'school',
        audience_id: null,
        subject: 'Closing day',
        recipient_count: 2,
        skipped_count: 4,
      },
    ]);
    expect(updated).toEqual([{ table: 'message_log', sent_count: 2, failed_count: 0 }]);
  });

  it('refuses a send above MAX_RECIPIENTS without calling Resend', async () => {
    const { run, fetchImpl, inserted } = setup({ cfg: { ...config, maxRecipients: 1 } });
    const result = await run(message);
    expect(result.status).toBe(400);
    expect(result.body.error).toMatch(/would send 2 emails; the limit is 1/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it('reports Resend test mode clearly', async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const to = JSON.parse(init.body as string).to[0];
      if (to === 'mary@x.co') return okResponse();
      return new Response(
        JSON.stringify({
          statusCode: 403,
          name: 'validation_error',
          message:
            'You can only send testing emails to your own email address (owner@example.com). ' +
            'To send emails to other recipients, please verify a domain at resend.com/domains.',
        }),
        { status: 403 }
      );
    });
    const { run, updated } = setup({ fetchImpl });
    const result = await run(message);
    expect(result.body).toEqual({
      sentCount: 1,
      skippedCount: 4,
      failed: [{ email: 'john@x.co', reason: TEST_MODE_MESSAGE }],
      warning: TEST_MODE_MESSAGE,
    });
    expect(TEST_MODE_MESSAGE).toBe(
      'Resend is in test mode: it can only send to the account owner’s email until a domain is verified.'
    );
    expect(updated[0]).toMatchObject({ sent_count: 1, failed_count: 1 });
  });

  it('lists other failures with Resend’s reason', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ message: 'Invalid `to` field.' }), { status: 422 })
    );
    const { run } = setup({ fetchImpl });
    const result = await run(message);
    expect(result.body).toMatchObject({
      sentCount: 0,
      failed: [
        { email: 'mary@x.co', reason: 'Invalid `to` field.' },
        { email: 'john@x.co', reason: 'Invalid `to` field.' },
      ],
    });
    expect(result.body).not.toHaveProperty('warning');
  });

  it('retries once after a rate limit', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 429 }))
      .mockImplementation(async () => okResponse());
    const { run } = setup({ fetchImpl });
    const result = await run(message);
    expect(result.body).toMatchObject({ sentCount: 2, failed: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('reports a network failure per recipient', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('network down');
    });
    const { run } = setup({ fetchImpl });
    const result = await run(message);
    expect(result.body).toMatchObject({
      sentCount: 0,
      failed: [
        { email: 'mary@x.co', reason: 'Could not reach the email service.' },
        { email: 'john@x.co', reason: 'Could not reach the email service.' },
      ],
    });
  });
});

describe('input and setup', () => {
  it.each([
    ['no audience', { ...message, audience: 'everyone' }],
    ['a class audience without a class', { ...message, audience: 'class' }],
    ['a learner audience without a learner', { ...message, audience: 'student' }],
    ['no subject', { ...message, subject: '  ' }],
    ['no body', { ...message, body: '' }],
    ['a very long subject', { ...message, subject: 'x'.repeat(201) }],
    ['a very long body', { ...message, body: 'x'.repeat(10_001) }],
  ])('rejects %s', async (_label, input) => {
    const { run, fetchImpl } = setup();
    expect((await run(input)).status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['RESEND_API_KEY', { ...config, resendApiKey: undefined }],
    ['EMAIL_FROM', { ...config, emailFrom: '' }],
  ])('says email is not set up when %s is missing', async (_label, cfg) => {
    const { run, fetchImpl } = setup({ cfg });
    const result = await run(message);
    expect(result.status).toBe(500);
    expect(result.body.error).toMatch(/not set up/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 90],
    ['', 90],
    ['abc', 90],
    ['0', 90],
    ['-5', 90],
    ['2.5', 90],
    ['50', 50],
  ])('reads MAX_RECIPIENTS %j as %d', (raw, expected) => {
    expect(readMaxRecipients(raw)).toBe(expected);
  });
});
