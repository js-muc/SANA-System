// send-guardian-email rules, kept free of runtime imports so they can be unit tested.
// Secrets arrive in `config` (read with Deno.env.get in index.ts); nothing secret lives here.

import type { SupabaseClient } from '@supabase/supabase-js';
import { buildEmailRecipients } from '../_shared/emailRecipients.ts';

export const DEFAULT_MAX_RECIPIENTS = 90;
export const MAX_SUBJECT_LENGTH = 200;
export const MAX_BODY_LENGTH = 10_000;
/** Pause between emails, to stay under Resend's default rate limit of 2 per second. */
export const SEND_INTERVAL_MS = 600;
/** Wait before the single retry after a 429 from Resend. */
export const RATE_LIMIT_RETRY_MS = 1_500;
export const RESEND_URL = 'https://api.resend.com/emails';

export const TEST_MODE_MESSAGE =
  'Resend is in test mode: it can only send to the account owner’s email until a domain is verified.';

export type EmailConfig = {
  resendApiKey: string | undefined;
  emailFrom: string | undefined;
  maxRecipients: number;
};

export type Deps = {
  /** A service-role client. */
  admin: SupabaseClient;
  fetch: typeof fetch;
  config: EmailConfig;
  sleep?: (ms: number) => Promise<void>;
};

export type Result = { status: number; body: Record<string, unknown> };

type Audience = 'school' | 'class' | 'student';

const fail = (status: number, error: string): Result => ({ status, body: { error } });

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** MAX_RECIPIENTS as set in secrets, or the default when it is missing or not a positive number. */
export function readMaxRecipients(raw: string | undefined): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_MAX_RECIPIENTS;
}

export function emailFooter(schoolName: string): string {
  return (
    `You're receiving this because you're listed as a parent/guardian at ${schoolName}. ` +
    'To stop these messages, contact the school.'
  );
}

function parseInput(input: unknown) {
  const body = (input ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '');
  return {
    audience: text('audience') as Audience,
    classId: text('classId').trim(),
    studentId: text('studentId').trim(),
    subject: text('subject').replace(/\s+/g, ' ').trim(),
    message: text('body').trim(),
    dryRun: body.dryRun === true,
  };
}

/** Checks the caller is an approved school admin. Returns their id and school. */
async function authorize(
  admin: SupabaseClient,
  token: string
): Promise<{ userId: string; schoolId: string } | Result> {
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return fail(401, 'Please sign in again.');

  const { data: caller, error: callerError } = await admin
    .from('profiles')
    .select('role, approval_status, school_id')
    .eq('id', auth.user.id)
    .maybeSingle();
  if (callerError) {
    console.error('Caller lookup failed:', callerError.message);
    return fail(500, 'Could not check your permissions.');
  }

  const isSchoolAdmin =
    caller?.role === 'admin' && caller.approval_status === 'approved' && !!caller.school_id;
  if (!isSchoolAdmin) return fail(403, 'Only school admins can message parents.');
  return { userId: auth.user.id, schoolId: caller.school_id as string };
}

/** Loads the guardians for the audience, from the caller's school only. */
async function loadGuardians(
  admin: SupabaseClient,
  schoolId: string,
  audience: Audience,
  targetId: string
): Promise<{ email: string | null; can_message: boolean }[] | Result> {
  let studentIds: string[] | null = null;

  if (audience === 'class') {
    const { data: cls, error } = await admin
      .from('classes')
      .select('id')
      .eq('id', targetId)
      .eq('school_id', schoolId)
      .maybeSingle();
    if (error) return dbFail('Class lookup', error);
    if (!cls) return fail(404, 'Class not found.');

    const { data: students, error: studentsError } = await admin
      .from('students')
      .select('id')
      .eq('class_id', targetId)
      .eq('school_id', schoolId);
    if (studentsError) return dbFail('Students lookup', studentsError);
    studentIds = (students ?? []).map((s: { id: string }) => s.id);
    if (studentIds.length === 0) return [];
  }

  if (audience === 'student') {
    const { data: student, error } = await admin
      .from('students')
      .select('id')
      .eq('id', targetId)
      .eq('school_id', schoolId)
      .maybeSingle();
    if (error) return dbFail('Learner lookup', error);
    if (!student) return fail(404, 'Learner not found.');
    studentIds = [targetId];
  }

  let query = admin.from('guardians').select('email, can_message').eq('school_id', schoolId);
  if (studentIds) query = query.in('student_id', studentIds);
  const { data, error } = await query;
  if (error) return dbFail('Guardians lookup', error);
  return data ?? [];
}

function dbFail(what: string, error: { message?: string }): Result {
  console.error(`${what} failed:`, error.message);
  return fail(500, 'Could not load the parents to message.');
}

const isResult = (value: unknown): value is Result =>
  typeof value === 'object' && value !== null && 'status' in value && 'body' in value;

type SendOutcome = { ok: true } | { ok: false; reason: string; testMode?: boolean };

async function sendOne(
  deps: Required<Pick<Deps, 'fetch' | 'sleep'>> & { config: EmailConfig },
  email: { to: string; subject: string; text: string; idempotencyKey: string }
): Promise<SendOutcome> {
  const request = () =>
    deps.fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${deps.config.resendApiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': email.idempotencyKey,
      },
      body: JSON.stringify({
        from: deps.config.emailFrom,
        to: [email.to],
        subject: email.subject,
        text: email.text,
      }),
    });

  try {
    let res = await request();
    if (res.status === 429) {
      await deps.sleep(RATE_LIMIT_RETRY_MS);
      res = await request();
    }
    if (res.ok) return { ok: true };

    const detail = (await res.json().catch(() => null)) as { message?: string } | null;
    const message = detail?.message ?? '';
    if (
      res.status === 403 &&
      /testing emails|own email address|verify a domain|domain is not verified/i.test(message)
    ) {
      return { ok: false, reason: TEST_MODE_MESSAGE, testMode: true };
    }
    if (res.status === 429) return { ok: false, reason: 'Resend rate limit reached. Try later.' };
    return { ok: false, reason: message || `Resend returned ${res.status}.` };
  } catch {
    return { ok: false, reason: 'Could not reach the email service.' };
  }
}

/** `deps.admin` must be a service-role client; `token` is the caller's own access token. */
export async function sendGuardianEmail(
  deps: Deps,
  token: string,
  input: unknown
): Promise<Result> {
  const { admin, config } = deps;
  const sleep = deps.sleep ?? defaultSleep;

  const caller = await authorize(admin, token);
  if (isResult(caller)) return caller;
  // The school always comes from the caller's profile, never from the request.
  const { userId, schoolId } = caller;

  if (!config.resendApiKey || !config.emailFrom) {
    console.error('send-guardian-email: RESEND_API_KEY or EMAIL_FROM is not set.');
    return fail(500, 'Email is not set up yet. Ask your system administrator.');
  }

  const { audience, classId, studentId, subject, message, dryRun } = parseInput(input);
  if (!['school', 'class', 'student'].includes(audience))
    return fail(400, 'Choose who to send to.');
  const targetId = audience === 'class' ? classId : audience === 'student' ? studentId : '';
  if (audience === 'class' && !targetId) return fail(400, 'Choose a class.');
  if (audience === 'student' && !targetId) return fail(400, 'Choose a learner.');
  if (!subject) return fail(400, 'Enter a subject.');
  if (subject.length > MAX_SUBJECT_LENGTH) {
    return fail(400, `Keep the subject under ${MAX_SUBJECT_LENGTH} characters.`);
  }
  if (!message) return fail(400, 'Enter a message.');
  if (message.length > MAX_BODY_LENGTH) {
    return fail(400, `Keep the message under ${MAX_BODY_LENGTH.toLocaleString('en')} characters.`);
  }

  const guardians = await loadGuardians(admin, schoolId, audience, targetId);
  if (isResult(guardians)) return guardians;
  const { emails, skippedCount } = buildEmailRecipients(guardians);
  const recipientCount = emails.length;

  if (dryRun) {
    return {
      status: 200,
      body: { recipientCount, skippedCount, maxRecipients: config.maxRecipients },
    };
  }
  if (recipientCount === 0) {
    return { status: 400, body: { error: 'No parents to send to.', recipientCount, skippedCount } };
  }
  if (recipientCount > config.maxRecipients) {
    return fail(
      400,
      `This would send ${recipientCount} emails; the limit is ${config.maxRecipients} per send. ` +
        'Send to a class or a learner instead.'
    );
  }

  const { data: school, error: schoolError } = await admin
    .from('schools')
    .select('name')
    .eq('id', schoolId)
    .maybeSingle();
  if (schoolError || !school) {
    console.error('School lookup failed:', schoolError?.message);
    return fail(500, 'Could not load your school.');
  }

  // Log first, so a send that dies midway still leaves a record.
  const { data: log, error: logError } = await admin
    .from('message_log')
    .insert({
      school_id: schoolId,
      sent_by: userId,
      audience,
      audience_id: targetId || null,
      subject,
      recipient_count: recipientCount,
      skipped_count: skippedCount,
    })
    .select('id')
    .single();
  if (logError || !log) {
    console.error('message_log insert failed:', logError?.message);
    return fail(500, 'Could not record the message, so nothing was sent.');
  }

  const text = `${message}\n\n--\n${emailFooter(school.name)}`;
  const failed: { email: string; reason: string }[] = [];
  let sentCount = 0;
  let testMode = false;

  for (const [i, to] of emails.entries()) {
    if (i > 0) await sleep(SEND_INTERVAL_MS);
    const outcome = await sendOne(
      { fetch: deps.fetch, sleep, config },
      { to, subject, text, idempotencyKey: `${log.id}:${to}` }
    );
    if (outcome.ok) {
      sentCount += 1;
    } else {
      failed.push({ email: to, reason: outcome.reason });
      if (outcome.testMode) testMode = true;
    }
  }

  const { error: updateError } = await admin
    .from('message_log')
    .update({ sent_count: sentCount, failed_count: failed.length })
    .eq('id', log.id);
  if (updateError) console.error('message_log update failed:', updateError.message);

  return {
    status: 200,
    body: {
      sentCount,
      skippedCount,
      failed,
      ...(testMode && { warning: TEST_MODE_MESSAGE }),
    },
  };
}
