// @vitest-environment node
//
// Runs the real migrations in an in-memory Postgres, so message_log RLS is exercised.
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb, queryAs } from './migrationDb';

const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
const SCHOOL_A = id(1);
const SCHOOL_B = id(2);
const ADMIN = id(3);
const TEACHER = id(4);
const OTHER_SCHOOL_ADMIN = id(5);
const SUPER_ADMIN = id(6);

let db: PGlite;

const insertSql = (school: string, sender: string) =>
  `insert into message_log (school_id, sent_by, audience, subject, recipient_count)
   values ('${school}', '${sender}', 'school', 'Hello', 3)`;

const visibleTo = async (user: string | null) =>
  (
    await queryAs(db, user ? 'authenticated' : 'anon', user, 'select school_id from message_log')
  ).rows.map((r) => (r as { school_id: string }).school_id);

beforeAll(async () => {
  db = await createMigratedDb(SCHOOL_A);
  await db.exec(`insert into schools (id, name, slug) values ('${SCHOOL_B}', 'B', 'b')`);
  const users = [
    [ADMIN, 'admin', SCHOOL_A],
    [TEACHER, 'teacher', SCHOOL_A],
    [OTHER_SCHOOL_ADMIN, 'admin', SCHOOL_B],
    [SUPER_ADMIN, 'super_admin', null],
  ];
  for (const [userId, role, school] of users) {
    await db.query('insert into auth.users (id) values ($1)', [userId]);
    await db.query(
      `insert into profiles (id, name, role, approval_status, school_id)
       values ($1, 'User', $2, 'approved', $3)`,
      [userId, role, school]
    );
  }
}, 60_000);

afterAll(() => db?.close());

beforeEach(async () => {
  await db.exec('begin');
  await db.exec(insertSql(SCHOOL_A, ADMIN));
  await db.exec(insertSql(SCHOOL_B, OTHER_SCHOOL_ADMIN));
  return () => db.exec('rollback').then(() => undefined);
});

describe('message_log', () => {
  it('a school admin reads only their own school’s log', async () => {
    expect(await visibleTo(ADMIN)).toEqual([SCHOOL_A]);
    expect(await visibleTo(OTHER_SCHOOL_ADMIN)).toEqual([SCHOOL_B]);
  });

  it.each([
    ['a teacher', TEACHER],
    ['a super admin', SUPER_ADMIN],
    ['a signed-out visitor', null],
  ])('%s reads nothing', async (_label, user) => {
    expect(await visibleTo(user)).toEqual([]);
  });

  it.each([
    ['insert', insertSql(SCHOOL_A, ADMIN)],
    ['update', `update message_log set sent_count = 99`],
    ['delete', 'delete from message_log'],
  ])('an admin cannot %s', async (_label, sql) => {
    await expect(queryAs(db, 'authenticated', ADMIN, sql)).rejects.toThrow(/permission denied/);
  });

  it('the service role (the Edge Function) can write', async () => {
    const result = await queryAs(db, 'service_role', null, insertSql(SCHOOL_A, ADMIN));
    expect(result.affectedRows).toBe(1);
    const update = await queryAs(
      db,
      'service_role',
      null,
      'update message_log set sent_count = 3, failed_count = 0'
    );
    expect(update.affectedRows).toBe(3);
  });

  it.each([
    ['a class audience with no class', `'class', null`],
    ['a learner audience with no learner', `'student', null`],
    ['a school audience with an id', `'school', '${SCHOOL_A}'`],
  ])('refuses %s', async (_label, values) => {
    const sql = `insert into message_log (school_id, audience, audience_id, subject)
                 values ('${SCHOOL_A}', ${values}, 'x')`;
    await expect(queryAs(db, 'service_role', null, sql)).rejects.toThrow(/check constraint/);
  });

  it('keeps the log when the sender’s profile is deleted', async () => {
    await db.query('delete from profiles where id = $1', [ADMIN]);
    const { rows } = await db.query<{ sent_by: string | null }>(
      `select sent_by from message_log where school_id = $1`,
      [SCHOOL_A]
    );
    expect(rows).toEqual([{ sent_by: null }]);
  });
});
