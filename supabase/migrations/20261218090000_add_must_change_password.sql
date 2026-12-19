-- Accounts created by an admin start with a temporary password.
-- The app sends the user to a "set your password" screen while this is true.
alter table public.profiles
  add column if not exists must_change_password boolean not null default false;
