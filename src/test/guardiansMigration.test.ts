// @vitest-environment node
//
// Runs the real migrations in an in-memory Postgres, so the guardians trigger,
// indexes and RLS are exercised.
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb, queryAs } from './migrationDb';

const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, '0')}`;
const SCHOOL_A = id(1);
const SCHOOL_B = id(2);
const ADMIN = id(3);
const TEACHER = id(4);
const OTHER_TEACHER = id(5);
const OTHER_SCHOOL_ADMIN = id(6);
const SUPER_ADMIN = id(7);
const LEARNER = id(10);
const OTHER_TEACHERS_LEARNER = id(11);
const OTHER_SCHOOL_LEARNER = id(12);

let db: PGlite;

const as = (user: string | null, sql: string) =>
  queryAs(db, user ? 'authenticated' : 'anon', user, sql);

let phoneCounter = 0;
function insertGuardian(
  user: string,
  {
    student = LEARNER,
    school = SCHOOL_A,
    primary = false,
    phone,
  }: { student?: string; school?: string; primary?: boolean; phone?: string } = {}
) {
  phoneCounter += 1;
  const number = phone ?? `+2547${String(10000000 + phoneCounter)}`;
  return as(
    user,
    `insert into guardians (school_id, student_id, name, phone, is_primary)
     values ('${school}', '${student}', 'Parent', '${number}', ${primary}) returning id`
  );
}

async function guardianIds(student = LEARNER) {
  const { rows } = await db.query<{ id: string; is_primary: boolean }>(
    'select id, is_primary from guardians where student_id = $1 order by created_at, id',
    [student]
  );
  return rows;
}

beforeAll(async () => {
  db = await createMigratedDb(SCHOOL_A);
  await db.exec(`insert into schools (id, name, slug) values ('${SCHOOL_B}', 'B', 'b')`);
  const users = [
    [ADMIN, 'admin', SCHOOL_A],
    [TEACHER, 'teacher', SCHOOL_A],
    [OTHER_TEACHER, 'teacher', SCHOOL_A],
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
  const learners = [
    [LEARNER, TEACHER, SCHOOL_A],
    [OTHER_TEACHERS_LEARNER, OTHER_TEACHER, SCHOOL_A],
    [OTHER_SCHOOL_LEARNER, OTHER_SCHOOL_ADMIN, SCHOOL_B],
  ];
  for (const [learner, teacher, school] of learners) {
    await db.query(
      `insert into students (id, name, teacher_id, school_id) values ($1, 'Learner', $2, $3)`,
      [learner, teacher, school]
    );
  }
}, 60_000);

afterAll(() => db?.close());

beforeEach(async () => {
  await db.exec('begin');
  return () => db.exec('rollback').then(() => undefined);
});

describe('rules', () => {
  it('allows two guardians and refuses a third', async () => {
    await insertGuardian(ADMIN);
    await insertGuardian(ADMIN);
    await expect(insertGuardian(ADMIN)).rejects.toThrow('A learner can have at most 2 guardians');
    expect(await guardianIds()).toHaveLength(2);
  });

  it('refuses moving a guardian onto a learner who already has two', async () => {
    await insertGuardian(ADMIN);
    await insertGuardian(ADMIN);
    const { rows } = await insertGuardian(ADMIN, { student: OTHER_TEACHERS_LEARNER });
    const moved = (rows[0] as { id: string }).id;
    await expect(
      as(ADMIN, `update guardians set student_id = '${LEARNER}' where id = '${moved}'`)
    ).rejects.toThrow('at most 2 guardians');
  });

  it('allows editing a learner’s second guardian', async () => {
    await insertGuardian(ADMIN);
    await insertGuardian(ADMIN);
    const [, second] = await guardianIds();
    const result = await as(ADMIN, `update guardians set name = 'New' where id = '${second.id}'`);
    expect(result.affectedRows).toBe(1);
  });

  it('allows only one primary guardian per learner', async () => {
    await insertGuardian(ADMIN, { primary: true });
    await expect(insertGuardian(ADMIN, { primary: true })).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('set_primary_guardian moves the primary from one guardian to the other', async () => {
    await insertGuardian(ADMIN, { primary: true });
    await insertGuardian(ADMIN);
    const [first, second] = await guardianIds();
    await as(ADMIN, `select set_primary_guardian('${second.id}')`);
    expect(await guardianIds()).toEqual([
      { id: first.id, is_primary: false },
      { id: second.id, is_primary: true },
    ]);
  });

  it.each([
    ['in the wrong format', '0712345678'],
    ['with another country code', '+255712345678'],
  ])('refuses a phone number %s', async (_label, phone) => {
    await expect(insertGuardian(ADMIN, { phone })).rejects.toMatchObject({ code: '23514' });
  });

  it('accepts +2541 numbers', async () => {
    await insertGuardian(ADMIN, { phone: '+254112345678' });
    expect(await guardianIds()).toHaveLength(1);
  });

  it('deletes guardians with their learner', async () => {
    await insertGuardian(ADMIN);
    await db.query('delete from students where id = $1', [LEARNER]);
    expect(await guardianIds()).toHaveLength(0);
  });

  it('refuses a guardian whose school differs from the learner’s', async () => {
    // The service role bypasses RLS, so only the trigger can stop this.
    await expect(
      queryAs(
        db,
        'service_role',
        null,
        `insert into guardians (school_id, student_id, name, phone)
         values ('${SCHOOL_B}', '${LEARNER}', 'Parent', '+254712345678')`
      )
    ).rejects.toThrow('same school as the learner');
  });
});

describe('who can see and edit', () => {
  beforeEach(async () => {
    await insertGuardian(ADMIN, { primary: true });
    await insertGuardian(ADMIN, { student: OTHER_TEACHERS_LEARNER });
    await insertGuardian(OTHER_SCHOOL_ADMIN, { student: OTHER_SCHOOL_LEARNER, school: SCHOOL_B });
  });

  const visibleTo = async (user: string | null) =>
    (await as(user, 'select student_id from guardians order by student_id')).rows.map(
      (r) => (r as { student_id: string }).student_id
    );

  it('an admin sees every guardian in their school only', async () => {
    expect(await visibleTo(ADMIN)).toEqual([LEARNER, OTHER_TEACHERS_LEARNER]);
  });

  it('a teacher sees only their own learners’ guardians', async () => {
    expect(await visibleTo(TEACHER)).toEqual([LEARNER]);
  });

  it.each([
    ['a super admin', SUPER_ADMIN],
    ['a signed-out visitor', null],
  ])('%s sees nothing', async (_label, user) => {
    expect(await visibleTo(user)).toEqual([]);
  });

  it('another school’s admin sees only their own school', async () => {
    expect(await visibleTo(OTHER_SCHOOL_ADMIN)).toEqual([OTHER_SCHOOL_LEARNER]);
  });

  it('a teacher cannot add, edit, delete or change the primary', async () => {
    await expect(insertGuardian(TEACHER)).rejects.toThrow(/row-level security/);
    expect((await as(TEACHER, `update guardians set name = 'X'`)).affectedRows).toBe(0);
    expect((await as(TEACHER, 'delete from guardians')).affectedRows).toBe(0);
    // The teacher can read this guardian, but RLS stops the update inside the function.
    const [own] = await guardianIds();
    await expect(as(TEACHER, `select set_primary_guardian('${own.id}')`)).rejects.toThrow(
      'Not allowed to change this guardian'
    );
  });

  it('an admin cannot add a guardian to another school', async () => {
    await expect(
      insertGuardian(ADMIN, { student: OTHER_SCHOOL_LEARNER, school: SCHOOL_B })
    ).rejects.toThrow(/row-level security/);
  });

  it('an admin cannot edit or delete another school’s guardians', async () => {
    expect(
      (
        await as(
          OTHER_SCHOOL_ADMIN,
          `update guardians set name = 'X' where school_id = '${SCHOOL_A}'`
        )
      ).affectedRows
    ).toBe(0);
    expect(
      (await as(OTHER_SCHOOL_ADMIN, `delete from guardians where school_id = '${SCHOOL_A}'`))
        .affectedRows
    ).toBe(0);
    expect(await guardianIds()).toHaveLength(1);
  });

  it('an admin can edit and delete their school’s guardians', async () => {
    expect(
      (await as(ADMIN, `update guardians set can_message = false where student_id = '${LEARNER}'`))
        .affectedRows
    ).toBe(1);
    expect(
      (await as(ADMIN, `delete from guardians where student_id = '${LEARNER}'`)).affectedRows
    ).toBe(1);
  });
});
