-- 1. Prevent duplicate level names within a school.
alter table public.levels
  add constraint levels_school_id_name_key unique (school_id, name);

-- 2. Seed default levels whenever a new school is created.
create or replace function public.seed_default_levels_for_school()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.levels (name, school_id, sort_order)
  values
    ('Primary', new.id, 1),
    ('Junior Secondary', new.id, 2),
    ('Senior Secondary', new.id, 3)
  on conflict (school_id, name) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_seed_default_levels on public.schools;

create trigger trg_seed_default_levels
after insert on public.schools
for each row
execute function public.seed_default_levels_for_school();

-- 3. Backfill existing schools that have no levels (e.g. Nairobi Academy).
insert into public.levels (name, school_id, sort_order)
select v.name, s.id, v.sort_order
from public.schools s
cross join (values
  ('Primary', 1),
  ('Junior Secondary', 2),
  ('Senior Secondary', 3)
) as v(name, sort_order)
where not exists (
  select 1 from public.levels l where l.school_id = s.id
)
on conflict (school_id, name) do nothing;