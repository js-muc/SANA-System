-- Accounts are now created by admins through the create-account Edge Function, which
-- uses the service role. Remove the two policies that only public sign-up needed.

-- Without this, anyone holding a login but no profile could still join any school.
drop policy if exists "Users can insert own profile" on public.profiles;

-- Signed-out visitors only needed the school list for the sign-up form.
drop policy if exists "Anonymous users can read schools" on public.schools;
