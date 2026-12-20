# Production Deploy Runbook — SANA System

Applies to: https://litkuzaikgcrefbetxci.supabase.co (js-muc's Project)
Supabase CLI: v3.x

## Rule
Always deploy in this order:

  1. Migrations
  2. Edge Functions
  3. Frontend

Do not skip a step. The app will break between steps if they are not done in order.

---

## Pre-flight checks (do before every deploy)

- [ ] `git checkout main && git pull origin main`
- [ ] CI is green on the commit you are deploying
- [ ] You are logged in: `npx supabase login`
- [ ] You are linked: `npx supabase link --project-ref litkuzaikgcrefbetxci`
- [ ] No hidden triggers on `auth.users`:

```sql
select tgname, pg_get_triggerdef(oid) from pg_trigger
where tgrelid = 'auth.users'::regclass and not tgisinternal;
Expected: 0 rows. If rows appear, review them before proceeding.

Step 1 — Apply migrations
bash
npx supabase db push --remote
If the CLI reports "local migration files to be inserted before the last migration on remote database", and you are sure the migrations are additive:

bash
npx supabase db push --remote --include-all
Confirm output ends with:

text
Finished supabase db push.
Then force PostgREST to reload its schema cache:

sql
NOTIFY pgrst, 'reload schema';
Wait 1–2 minutes before testing the UI.

Step 2 — Deploy Edge Functions
bash
npx supabase functions deploy create-account --project-ref litkuzaikgcrefbetxci
Confirm output:

text
Deployed Functions on project litkuzaikgcrefbetxci: create-account
The "Docker is not running" warning is harmless for remote deploy.

If the function returns a "not defined" error for SUPABASE_SERVICE_ROLE_KEY, set it manually:

bash
npx supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<service_role_key> --project-ref litkuzaikgcrefbetxci
Step 3 — Deploy Frontend
bash
npm ci
npm run build
Production environment variables:

env
VITE_SUPABASE_URL=https://litkuzaikgcrefbetxci.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
Post-deploy verification (smoke test)
□ Super Admin login works
□ Super Admin → Add Admin creates account and shows temp password once
□ New Admin first login is forced to Set Password, then dashboard
□ Admin → Add Teacher creates account and shows temp password once
□ Teacher first login is forced to Set Password, then dashboard
□ Teacher cannot change own role (403 from trigger)
□ Admin cannot create another admin via create-account function (403)
□ Admin Classes level dropdown is populated for a school with levels
□ Admin Levels saves subject assignments without error
Rollback notes
Frontend: redeploy previous build.

Edge Function: npx supabase functions deploy create-account from a previous commit.

Migrations: do not delete. Write a new forward migration to reverse the change.

Trigger / policy changes: write a new migration that drops/recreates the policy or trigger with the previous definition.

Common issues
Symptom	Cause	Fix
IPv6 is not supported on your current network	GitHub Actions runner trying IPv6	Use Session Pooler (IPv4) connection string
--remote= has an empty value	SUPABASE_DB_URL secret missing on fork PR	Skip migration guard on fork PRs (if: condition in CI)
Could not find the 'x' column in schema cache	PostgREST cache stale	NOTIFY pgrst, 'reload schema';, wait 1–2 min
Remote migration versions not found in local migrations directory	Branch is behind main	git merge main into branch, then retry
Found local migration files to be inserted before the last migration	Out-of-order migrations	Only if safe/additive: --include-all
function public.is_super_admin() does not exist	Function created in later migration	Apply all migrations in order; check history
policy "..." already exists	Re-running a non-idempotent migration	Use drop policy if exists ...; create policy ...
node:fs EPERM lstat C:\Users\Developer (Windows)	Node installed in wrong path	Reinstall Node to C:\Program Files\nodejs\
File npm.ps1 cannot be loaded (PowerShell)	Execution policy	Set-ExecutionPolicy RemoteSigned -Scope CurrentUser
