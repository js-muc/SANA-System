// Account creation rules, kept free of runtime imports so they can be unit tested.

import type { SupabaseClient } from '@supabase/supabase-js';

type Role = 'teacher' | 'admin';

type NewAccount = { name: string; email: string; role: Role; schoolId: string };

type Provisioned =
  | { userId: string; delivery: 'temporary_password'; temporaryPassword: string }
  | { error: string; status: number };

export type Result = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string): Result => ({ status, body: { error } });

// 32 characters (no 0/O or 1/I), so a random byte maps onto them without bias.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateTemporaryPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

// The only step that depends on how credentials reach the user. To add email invites,
// call admin.auth.admin.inviteUserByEmail() here and return delivery: 'email_invite'.
async function provisionUser(admin: SupabaseClient, email: string): Promise<Provisioned> {
  const temporaryPassword = generateTemporaryPassword();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    // No email is sent yet, so the account has to be usable straight away.
    email_confirm: true,
  });
  if (error || !data.user) {
    if (error?.code === 'email_exists') {
      return { error: 'An account with this email already exists.', status: 409 };
    }
    console.error('createUser failed:', error);
    return { error: 'Could not create the account.', status: 500 };
  }
  return { userId: data.user.id, delivery: 'temporary_password', temporaryPassword };
}

function parseInput(input: unknown) {
  const body = (input ?? {}) as Record<string, unknown>;
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string).trim() : '');
  return {
    name: text('name'),
    email: text('email').toLowerCase(),
    role: text('role'),
    schoolId: text('schoolId'),
  };
}

/** `admin` must be a service-role client; `token` is the caller's own access token. */
export async function createAccount(
  admin: SupabaseClient,
  token: string,
  input: unknown
): Promise<Result> {
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return fail(401, 'Please sign in again.');

  const { data: caller, error: callerError } = await admin
    .from('profiles')
    .select('role, approval_status, school_id')
    .eq('id', auth.user.id)
    .maybeSingle();
  if (callerError) {
    console.error('Caller lookup failed:', callerError);
    return fail(500, 'Could not check your permissions.');
  }

  const isSuperAdmin = caller?.role === 'super_admin';
  const isSchoolAdmin =
    caller?.role === 'admin' && caller.approval_status === 'approved' && !!caller.school_id;
  if (!isSuperAdmin && !isSchoolAdmin) {
    return fail(403, 'You do not have permission to create accounts.');
  }

  const { name, email, role, schoolId: requestedSchool } = parseInput(input);
  if (!name) return fail(400, 'Enter a name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, 'Enter a valid email address.');
  if (role !== 'teacher' && role !== 'admin') return fail(400, 'Invalid role.');
  if (isSchoolAdmin && role !== 'teacher') {
    return fail(403, 'School admins can only create teacher accounts.');
  }

  // A school admin's own school always wins over whatever the request says.
  const schoolId = isSuperAdmin ? requestedSchool : caller.school_id;
  if (!schoolId) return fail(400, 'Select a school.');

  const account: NewAccount = { name, email, role, schoolId };
  const provisioned = await provisionUser(admin, account.email);
  if ('error' in provisioned) return fail(provisioned.status, provisioned.error);

  const { userId, ...credentials } = provisioned;
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .insert({
      id: userId,
      name: account.name,
      role: account.role,
      approval_status: 'approved',
      school_id: account.schoolId,
      must_change_password: true,
    })
    .select()
    .single();

  if (profileError) {
    console.error('Profile insert failed:', profileError);
    // Remove the login we just made, otherwise this email could never be used again.
    const { error: cleanupError } = await admin.auth.admin.deleteUser(userId);
    if (cleanupError) console.error('Cleanup failed for user', userId, cleanupError);
    return fail(500, 'Could not create the account.');
  }

  return { status: 201, body: { profile, email: account.email, ...credentials } };
}
