-- HSTP qzqpsnbdyyginlplhacd only. Apply after the collections migration.
begin;

create table public.tp_mysign_schools (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.tp_groups(id),
  created_by uuid not null references auth.users(id),
  name text not null check (char_length(btrim(name)) between 2 and 160),
  created_at timestamptz not null default now()
);

create table public.tp_mysign_teachers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.tp_mysign_schools(id),
  name text not null check (char_length(btrim(name)) between 2 and 160),
  phone text not null check (phone ~ '^[0-9+ .()-]{9,18}$'),
  created_at timestamptz not null default now()
);

create index tp_mysign_schools_group_idx on public.tp_mysign_schools(group_id, created_at desc);
create index tp_mysign_teachers_school_idx on public.tp_mysign_teachers(school_id, created_at);

alter table public.tp_mysign_schools enable row level security;
alter table public.tp_mysign_teachers enable row level security;

revoke all on public.tp_mysign_schools, public.tp_mysign_teachers from public, anon, authenticated;
grant select on public.tp_mysign_schools, public.tp_mysign_teachers to authenticated;
grant insert (group_id, created_by, name) on public.tp_mysign_schools to authenticated;
grant insert (school_id, name, phone) on public.tp_mysign_teachers to authenticated;

create policy tp_mysign_school_read on public.tp_mysign_schools for select to authenticated
using (group_id = (select tp_private.my_group_id()) and
       ((select tp_private.is_leader()) or created_by = (select auth.uid())));
create policy tp_mysign_school_add on public.tp_mysign_schools for insert to authenticated
with check (group_id = (select tp_private.my_group_id()) and created_by = (select auth.uid()));

create policy tp_mysign_teacher_read on public.tp_mysign_teachers for select to authenticated
using (exists (select 1 from public.tp_mysign_schools where id = school_id));
create policy tp_mysign_teacher_add on public.tp_mysign_teachers for insert to authenticated
with check (exists (select 1 from public.tp_mysign_schools where id = school_id));

commit;
