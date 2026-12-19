-- The "Users can update own profile" policy checks which row is edited, not which
-- columns, so any signed-in user could change their own role, school or approval.
-- RLS cannot compare old and new values, so a trigger guards those three columns.

create or replace function public.guard_profile_access_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Trusted server-side callers: the service role (Edge Functions), and direct
  -- database connections such as migrations, which carry no JWT role at all.
  if coalesce(auth.role(), 'service_role') = 'service_role' then
    return new;
  end if;

  -- Nobody changes their own access, whatever their role.
  if old.id = auth.uid() then
    raise exception 'You cannot change your own role, school or approval status.'
      using errcode = 'insufficient_privilege';
  end if;

  if public.get_my_role() = 'super_admin' then
    return new;
  end if;

  -- Approved school admins: only people in their own school, who must stay in it,
  -- and never to or from super_admin.
  if public.get_my_role() = 'admin'
    and public.get_my_approval_status() = 'approved'
    and old.school_id = public.get_my_school_id()
    and new.school_id = old.school_id
    and old.role in ('teacher', 'admin')
    and new.role in ('teacher', 'admin')
  then
    return new;
  end if;

  raise exception 'You do not have permission to change role, school or approval status.'
    using errcode = 'insufficient_privilege';
end;
$$;

drop trigger if exists guard_profile_access_fields on public.profiles;

-- Only fires when a guarded column really changes, so edits to name etc. are unaffected.
create trigger guard_profile_access_fields
before update on public.profiles
for each row
when (
  old.role is distinct from new.role
  or old.school_id is distinct from new.school_id
  or old.approval_status is distinct from new.approval_status
)
execute function public.guard_profile_access_fields();

-- Block self sign-ups from creating a privileged profile.
create or replace function public.guard_profile_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Trusted server-side callers (Edge Functions, migrations).
  if coalesce(auth.role(), 'service_role') = 'service_role' then
    return new;
  end if;

  -- A user may only create their own profile.
  if new.id is distinct from auth.uid() then
    raise exception 'You can only create your own profile.'
      using errcode = 'insufficient_privilege';
  end if;

  -- Self sign-up: approved teacher or pending admin only. Never super_admin.
  if not (
    (new.role = 'teacher' and new.approval_status = 'approved')
    or (new.role = 'admin' and new.approval_status = 'pending')
  ) then
    raise exception 'You cannot sign up with that role or approval status.'
      using errcode = 'insufficient_privilege';
  end if;

  -- The school must exist.
  if new.school_id is null
     or not exists (select 1 from public.schools s where s.id = new.school_id) then
    raise exception 'Please choose a valid school.'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_profile_insert on public.profiles;

create trigger guard_profile_insert
before insert on public.profiles
for each row
execute function public.guard_profile_insert();
