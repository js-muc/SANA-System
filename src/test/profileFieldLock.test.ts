// @vitest-environment node
//
// Runs the real migrations in an in-memory Postgres, so RLS and triggers are exercised.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS = import.meta.glob<string>('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

// The parts of a Supabase project that the migrations expect to exist already.
const SUPABASE_STUB = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema extensions;
  create extension pgcrypto schema extensions;
  create schema auth;
  create table auth.users (
    id uuid primary key, instance_id uuid, aud text, role text, email text,
    encrypted_password text, email_confirmed_at timestamptz, confirmation_token text,
    recovery_token text, email_change_token_new text, email_change text,
    email_change_token_current text, phone_change text, phone_change_token text,
    reauthentication_token text, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
    is_super_admin boolean, is_sso_user boolean, is_anonymous boolean,
    created_at timestamptz, updated_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  create function auth.role() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role' $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public
    grant all on tables to anon, authenticated, service_role;
`;

const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const SCHOOL_A = id(1);
const SCHOOL_B = id(2);
const TEACHER = id(3);
const COLLEAGUE = id(4);
const ADMIN = id(5);
const SUPER_ADMIN = id(6);
const OTHER_SCHOOL_TEACHER = id(7);
const PENDING_ADMIN = id(8);
const NEW_USER = id(9);

let db: PGlite;

/** Runs one statement the way the Supabase API would for this caller. */
async function queryAs(
  role: 'anon' | 'authenticated' | 'service_role',
  sub: string | null,
  sql: string
) {
  const claims = JSON.stringify({ role, ...(sub && { sub }) });
  await db.exec(`savepoint call; set role ${role}; set request.jwt.claims = '${claims}';`);
  try {
    const result = await db.query(sql);
    await db.exec(`reset role; set request.jwt.claims = '';`);
    return result;
  } catch (error) {
    // Also restores the role and claims.
    await db.exec('rollback to savepoint call');
    throw error;
  }
}

const runAs = async (...args: Parameters<typeof queryAs>) => (await queryAs(...args)).affectedRows;

const update = (caller: string, target: string, set: string) =>
  runAs('authenticated', caller, `update profiles set ${set} where id = '${target}'`);

async function profile(userId: string) {
  const { rows } = await db.query<Record<string, string | null>>(
    'select name, role, school_id, approval_status from profiles where id = $1',
    [userId]
  );
  return rows[0];
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUB);
  for (const path of Object.keys(MIGRATIONS).sort()) {
    // This migration gives existing levels to the first school, so one must exist by then.
    if (path.includes('20260421213945')) {
      await db.exec(`insert into schools (id, name, slug) values ('${SCHOOL_A}', 'A', 'a')`);
    }
    // This one recreates the super admin under a fixed id, so the earlier one must be gone.
    if (path.includes('20260425055233')) await db.exec('delete from auth.users');
    await db.exec(MIGRATIONS[path]);
  }
  const users = [
    [TEACHER, 'teacher', 'approved', SCHOOL_A],
    [COLLEAGUE, 'teacher', 'approved', SCHOOL_A],
    [ADMIN, 'admin', 'approved', SCHOOL_A],
    [SUPER_ADMIN, 'super_admin', 'approved', null],
    [OTHER_SCHOOL_TEACHER, 'teacher', 'approved', SCHOOL_B],
    [PENDING_ADMIN, 'admin', 'pending', SCHOOL_A],
  ];
  await db.exec(`insert into schools (id, name, slug) values ('${SCHOOL_B}', 'B', 'b')`);
  await db.query('insert into auth.users (id) values ($1)', [NEW_USER]);
  for (const user of users) {
    await db.query('insert into auth.users (id) values ($1)', [user[0]]);
    await db.query(
      `insert into profiles (id, name, role, approval_status, school_id)
       values ($1, 'Original', $2, $3, $4)`,
      user
    );
  }
}, 60_000);

afterAll(() => db?.close());

beforeEach(async () => {
  await db.exec('begin');
  return () => db.exec('rollback').then(() => undefined);
});

/** Expects the trigger's own error, then confirms the row is untouched. */
async function expectBlocked(caller: string, target: string, set: string) {
  const before = await profile(target);
  await expect(update(caller, target, set)).rejects.toMatchObject({ code: '42501' });
  expect(await profile(target)).toEqual(before);
}

describe('own profile', () => {
  it.each([
    ['role', `role = 'super_admin'`],
    ['role to admin', `role = 'admin'`],
    ['school', `school_id = '${SCHOOL_B}'`],
    ['school to none', `school_id = null`],
    ['approval status', `approval_status = 'pending'`],
    ['role alongside a harmless field', `name = 'New', role = 'admin'`],
  ])('a teacher cannot change their %s', (_label, set) => expectBlocked(TEACHER, TEACHER, set));

  it('a pending admin cannot approve themselves', () =>
    expectBlocked(PENDING_ADMIN, PENDING_ADMIN, `approval_status = 'approved'`));

  it('a school admin cannot promote themselves', () =>
    expectBlocked(ADMIN, ADMIN, `role = 'super_admin'`));

  it('a super admin cannot change their own role', () =>
    expectBlocked(SUPER_ADMIN, SUPER_ADMIN, `role = 'teacher'`));

  it('a teacher can update their name', async () => {
    expect(await update(TEACHER, TEACHER, `name = 'New name'`)).toBe(1);
    expect((await profile(TEACHER)).name).toBe('New name');
  });

  it('resending unchanged access fields with a new name is fine', async () => {
    const set = `name = 'New', role = 'teacher', school_id = '${SCHOOL_A}'`;
    expect(await update(TEACHER, TEACHER, set)).toBe(1);
  });
});

describe('school admins', () => {
  it('RLS currently gives them no access to edit other profiles', async () => {
    expect(await update(ADMIN, TEACHER, `role = 'super_admin'`)).toBe(0);
    expect((await profile(TEACHER)).role).toBe('teacher');
  });

  // Opens RLS up so that the trigger alone has to hold the line.
  describe('if RLS allowed the edit', () => {
    beforeEach(() =>
      db
        .exec(`create policy test_open on profiles for all to authenticated using (true)`)
        .then(() => undefined)
    );

    it.each([
      ['promote a teacher to super_admin', ADMIN, TEACHER, `role = 'super_admin'`],
      ['change a super_admin', ADMIN, SUPER_ADMIN, `role = 'teacher'`],
      ['move a teacher to another school', ADMIN, TEACHER, `school_id = '${SCHOOL_B}'`],
      ['pull in a teacher', ADMIN, OTHER_SCHOOL_TEACHER, `school_id = '${SCHOOL_A}'`],
      ['edit another school', ADMIN, OTHER_SCHOOL_TEACHER, `approval_status = 'rejected'`],
      ['act while pending', PENDING_ADMIN, TEACHER, `approval_status = 'rejected'`],
    ])('cannot %s', (_label, caller, target, set) => expectBlocked(caller, target, set));

    it('a teacher cannot change a colleague', () =>
      expectBlocked(TEACHER, COLLEAGUE, `approval_status = 'rejected'`));

    it('can change approval within their own school', async () => {
      expect(await update(ADMIN, TEACHER, `approval_status = 'rejected'`)).toBe(1);
    });
  });
});

describe('trusted callers', () => {
  it('a super admin can change role, school and approval for others', async () => {
    const set = `role = 'admin', school_id = '${SCHOOL_B}', approval_status = 'approved'`;
    expect(await update(SUPER_ADMIN, PENDING_ADMIN, set)).toBe(1);
  });

  it('a super admin can still delete a school that has members', async () => {
    const sql = `delete from schools where id = '${SCHOOL_B}'`;
    expect(await runAs('authenticated', SUPER_ADMIN, sql)).toBe(1);
    expect((await profile(OTHER_SCHOOL_TEACHER)).school_id).toBeNull();
  });

  it('the service role can create and update accounts (create-account)', async () => {
    const insert = `insert into profiles (id, name, role, approval_status, school_id)
      values ('${NEW_USER}', 'New', 'teacher', 'approved', '${SCHOOL_A}')`;
    expect(await runAs('service_role', null, insert)).toBe(1);
    const promote = `update profiles set role = 'admin' where id = '${NEW_USER}'`;
    expect(await runAs('service_role', null, promote)).toBe(1);
  });
});

describe('public sign-up', () => {
  const signUp = (role: string, approval: string, school: string | null, userId = NEW_USER) =>
    runAs(
      'authenticated',
      NEW_USER,
      `insert into profiles (id, name, role, approval_status, school_id)
       values ('${userId}', 'New', '${role}', '${approval}', ${school ? `'${school}'` : 'null'})`
    );

  it.each([
    ['teacher', 'approved'],
    ['admin', 'pending'],
  ])('is closed: a new login cannot add itself as %s (%s)', async (role, approval) => {
    await expect(signUp(role, approval, SCHOOL_A)).rejects.toThrow(/row-level security/);
  });

  it('no longer shows the school list to signed-out visitors', async () => {
    const sql = 'select id from schools';
    expect((await queryAs('anon', null, sql)).rows).toHaveLength(0);
    expect((await queryAs('authenticated', TEACHER, sql)).rows).not.toHaveLength(0);
  });

  // Opens RLS up so that the insert trigger alone has to hold the line.
  describe('if RLS allowed it again', () => {
    beforeEach(() =>
      db
        .exec('create policy test_open on profiles for insert to authenticated with check (true)')
        .then(() => undefined)
    );

    it.each([
      ['teacher', 'approved'],
      ['admin', 'pending'],
    ])('lets someone join a school as %s (%s)', async (role, approval) => {
      expect(await signUp(role, approval, SCHOOL_A)).toBe(1);
      expect(await profile(NEW_USER)).toMatchObject({ role, approval_status: approval });
    });

    it.each([
      ['as super_admin', 'super_admin', 'approved', SCHOOL_A],
      ['as a pending super_admin', 'super_admin', 'pending', SCHOOL_A],
      ['as an already approved admin', 'admin', 'approved', SCHOOL_A],
      ['with an unknown role', 'owner', 'approved', SCHOOL_A],
      ['without a school', 'teacher', 'approved', null],
      ['with a school that does not exist', 'teacher', 'approved', id(0)],
    ])('is refused %s', async (_label, role, approval, school) => {
      await expect(signUp(role, approval, school)).rejects.toMatchObject({ code: '42501' });
      expect(await profile(NEW_USER)).toBeUndefined();
    });

    it('cannot create a profile for someone else', async () => {
      const other = id(0);
      await db.query('insert into auth.users (id) values ($1)', [other]);
      await expect(signUp('teacher', 'approved', SCHOOL_A, other)).rejects.toMatchObject({
        code: '42501',
      });
    });
  });

  // No trigger on auth.users builds profiles, so a role in the metadata has no effect.
  // If one is ever added it would run without a JWT role, which the insert guard trusts, so it
  // must set the role itself. This test fails as a warning if a migration adds one.
  it('ignores a super_admin role in the sign-up metadata', async () => {
    await db.query('insert into auth.users (id, raw_user_meta_data) values ($1, $2)', [
      id(0),
      { role: 'super_admin' },
    ]);
    expect(await profile(id(0))).toBeUndefined();
  });
});

describe('scores out-of mark', () => {
  const STUDENT = id(0);
  const SUBJECT = 'aaaaaaaa-0000-0000-0000-000000000001';

  beforeEach(async () => {
    await db.query(`insert into subjects (id, name, school_id) values ($1, 'CRE test', $2)`, [
      SUBJECT,
      SCHOOL_A,
    ]);
    await db.query(
      `insert into students (id, name, teacher_id, school_id) values ($1, 'Learner', $2, $3)`,
      [STUDENT, TEACHER, SCHOOL_A]
    );
  });

  const insertScore = (score: number, maxScore?: number) =>
    runAs(
      'authenticated',
      ADMIN,
      `insert into scores (student_id, subject_id, score, term, year, teacher_id, school_id
         ${maxScore === undefined ? '' : ', max_score'})
       values ('${STUDENT}', '${SUBJECT}', ${score}, 'Term 1', '2026', '${TEACHER}', '${SCHOOL_A}'
         ${maxScore === undefined ? '' : `, ${maxScore}`})`
    );

  it('defaults to out of 100, as before', async () => {
    expect(await insertScore(100)).toBe(1);
    const { rows } = await db.query<{ max_score: string }>('select max_score from scores');
    expect(Number(rows[0].max_score)).toBe(100);
    await db.exec('delete from scores');
    await expect(insertScore(101)).rejects.toMatchObject({ code: '23514' });
  });

  it('accepts raw marks from 0 up to the out-of mark', async () => {
    expect(await insertScore(0, 30)).toBe(1);
    await db.exec('delete from scores');
    expect(await insertScore(30, 30)).toBe(1);
  });

  it('accepts marks above 100 when the out-of mark allows it', async () => {
    expect(await insertScore(150, 200)).toBe(1);
  });

  it.each([
    ['above the out-of mark', 31, 30],
    ['below 0', -1, 30],
    ['out of 0', 0, 0],
  ])('rejects a score %s', async (_label, score, max) => {
    await expect(insertScore(score, max)).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects lowering the out-of mark below a saved score', async () => {
    await insertScore(25, 30);
    await expect(
      runAs('authenticated', ADMIN, 'update scores set max_score = 20')
    ).rejects.toMatchObject({ code: '23514' });
  });
});
