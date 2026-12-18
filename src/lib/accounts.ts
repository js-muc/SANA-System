import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Profile } from './supabase';

export type CreatedAccount = {
  profile: Profile;
  email: string;
  // Email invites can be added as another delivery type, without a password.
  delivery: 'temporary_password';
  temporaryPassword: string;
};

type NewAccount = {
  name: string;
  email: string;
  role: 'teacher' | 'admin';
  /** Only used for super admins. A school admin's own school is applied on the server. */
  schoolId?: string;
};

export async function createAccount(
  account: NewAccount
): Promise<{ data: CreatedAccount; error: null } | { data: null; error: string }> {
  const { data, error } = await supabase.functions.invoke<CreatedAccount>('create-account', {
    body: account,
  });
  if (data && !error) return { data, error: null };

  if (error instanceof FunctionsHttpError) {
    const body = await (error.context as Response).json().catch(() => null);
    if (typeof body?.error === 'string') return { data: null, error: body.error };
  }
  return { data: null, error: 'Could not reach the server. Please try again.' };
}
