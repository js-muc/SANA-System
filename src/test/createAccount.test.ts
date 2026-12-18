import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAccount,
  generateTemporaryPassword,
} from '../../supabase/functions/create-account/handler';

type Options = {
  caller?: object | null;
  signedIn?: boolean;
  createError?: { code: string } | null;
  insertError?: object | null;
};

function fakeAdmin({
  caller = null,
  signedIn = true,
  createError = null,
  insertError = null,
}: Options) {
  const createUser = vi.fn().mockResolvedValue({
    data: { user: createError ? null : { id: 'new-user' } },
    error: createError,
  });
  const deleteUser = vi.fn().mockResolvedValue({ error: null });
  const insert = vi.fn((row: object) => ({
    select: () => ({
      single: async () => ({ data: insertError ? null : row, error: insertError }),
    }),
  }));
  const client = {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: signedIn ? { id: 'caller' } : null },
        error: signedIn ? null : { message: 'bad token' },
      }),
      admin: { createUser, deleteUser },
    },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: caller, error: null }) }) }),
      insert,
    }),
  };
  return {
    client: client as unknown as Parameters<typeof createAccount>[0],
    createUser,
    deleteUser,
    insert,
  };
}

const schoolAdmin = { role: 'admin', approval_status: 'approved', school_id: 'school-a' };
const superAdmin = { role: 'super_admin', approval_status: 'approved', school_id: null };
const teacher = { name: ' Jane ', email: 'Jane@School.ke', role: 'teacher' };

afterEach(() => vi.restoreAllMocks());

describe('create-account', () => {
  it('creates a teacher in the admin’s own school, ignoring the requested school', async () => {
    const { client, createUser, insert } = fakeAdmin({ caller: schoolAdmin });
    const result = await createAccount(client, 'token', { ...teacher, schoolId: 'school-b' });

    expect(result.status).toBe(201);
    expect(insert).toHaveBeenCalledWith({
      id: 'new-user',
      name: 'Jane',
      role: 'teacher',
      approval_status: 'approved',
      school_id: 'school-a',
      must_change_password: true,
    });
    expect(result.body).toMatchObject({
      email: 'jane@school.ke',
      delivery: 'temporary_password',
      temporaryPassword: createUser.mock.calls[0][0].password,
    });
  });

  it.each([
    ['a teacher', { ...schoolAdmin, role: 'teacher' }],
    ['a pending admin', { ...schoolAdmin, approval_status: 'pending' }],
    ['an admin without a school', { ...schoolAdmin, school_id: null }],
    ['a user without a profile', null],
  ])('refuses %s', async (_label, caller) => {
    const { client, createUser } = fakeAdmin({ caller });
    expect((await createAccount(client, 'token', teacher)).status).toBe(403);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('refuses an invalid session', async () => {
    const { client, createUser } = fakeAdmin({ signedIn: false });
    expect((await createAccount(client, 'token', teacher)).status).toBe(401);
    expect(createUser).not.toHaveBeenCalled();
  });

  it.each(['admin', 'super_admin'])('does not let a school admin create a %s', async (role) => {
    const { client, createUser } = fakeAdmin({ caller: schoolAdmin });
    const { status } = await createAccount(client, 'token', { ...teacher, role });
    expect(status).toBeGreaterThanOrEqual(400);
    expect(createUser).not.toHaveBeenCalled();
  });

  it('lets a super admin create a school admin, but only with a school', async () => {
    const { client, insert } = fakeAdmin({ caller: superAdmin });
    const admin = { ...teacher, role: 'admin' };
    expect((await createAccount(client, 'token', admin)).status).toBe(400);
    expect((await createAccount(client, 'token', { ...admin, schoolId: 's1' })).status).toBe(201);
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'admin', school_id: 's1' })
    );
  });

  it('rejects missing or malformed input', async () => {
    const { client, createUser } = fakeAdmin({ caller: schoolAdmin });
    for (const input of [null, {}, { ...teacher, name: ' ' }, { ...teacher, email: 'nope' }]) {
      expect((await createAccount(client, 'token', input)).status).toBe(400);
    }
    expect(createUser).not.toHaveBeenCalled();
  });

  it('reports an email that is already registered', async () => {
    const { client } = fakeAdmin({ caller: schoolAdmin, createError: { code: 'email_exists' } });
    expect((await createAccount(client, 'token', teacher)).status).toBe(409);
  });

  it('removes the login when the profile cannot be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client, deleteUser } = fakeAdmin({ caller: schoolAdmin, insertError: {} });
    const result = await createAccount(client, 'token', teacher);
    expect(result.status).toBe(500);
    expect(result.body).not.toHaveProperty('temporaryPassword');
    expect(deleteUser).toHaveBeenCalledWith('new-user');
  });

  it('generates readable, different passwords', () => {
    const passwords = new Set(Array.from({ length: 50 }, generateTemporaryPassword));
    expect(passwords.size).toBe(50);
    for (const p of passwords) expect(p).toMatch(/^([A-HJ-NP-Z2-9]{4}-){2}[A-HJ-NP-Z2-9]{4}$/);
  });
});
