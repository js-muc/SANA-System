// Shared by the tests that run the real migrations in an in-memory Postgres (PGlite).
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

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

/**
 * Creates a database with every migration applied, in order.
 * `firstSchoolId` is the school that must exist before the migration that gives
 * existing levels to the first school.
 */
export async function createMigratedDb(firstSchoolId: string): Promise<PGlite> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUB);
  for (const path of Object.keys(MIGRATIONS).sort()) {
    // This migration gives existing levels to the first school, so one must exist by then.
    if (path.includes('20260421213945')) {
      await db.exec(`insert into schools (id, name, slug) values ('${firstSchoolId}', 'A', 'a')`);
    }
    // This one recreates the super admin under a fixed id, so the earlier one must be gone.
    if (path.includes('20260425055233')) await db.exec('delete from auth.users');
    await db.exec(MIGRATIONS[path]);
  }
  return db;
}

/** Runs one statement the way the Supabase API would for this caller. */
export async function queryAs(
  db: PGlite,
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
