-- Helper function to safely check if the current user is a super_admin
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role = 'super_admin'
  );
$$;

-- Allow super_admin to insert profiles for other users (e.g. creating school admins)
drop policy if exists "Super admins can insert any profile" on public.profiles;

create policy "Super admins can insert any profile"
on public.profiles
for insert
to authenticated
with check (public.is_super_admin());