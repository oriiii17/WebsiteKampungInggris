-- Remove records orphaned from deleted Auth users before adding cascade FKs.
-- Enrollment history is removed only when neither the old Auth ID nor an Auth
-- account with the same email exists.
delete from public.enrollments e
where exists (
  select 1
  from public.external_users eu
  where lower(e.user_email) = lower(eu.email)
    and not exists (select 1 from auth.users u where u.id::text = eu.id)
    and not exists (select 1 from auth.users u where lower(u.email) = lower(eu.email))
);

delete from public.external_users eu
where not exists (select 1 from auth.users u where u.id::text = eu.id);

delete from public.profiles p
where not exists (select 1 from auth.users u where u.id = p.id);

do $$
declare
  external_id_type text;
  external_id_attnum smallint;
  profile_id_attnum smallint;
  constraint_row record;
  has_external_cascade boolean := false;
  has_profile_cascade boolean := false;
begin
  select format_type(a.atttypid, a.atttypmod), a.attnum::smallint
    into external_id_type, external_id_attnum
  from pg_attribute a
  where a.attrelid = 'public.external_users'::regclass
    and a.attname = 'id'
    and not a.attisdropped;

  if external_id_type <> 'uuid' then
    alter table public.external_users alter column id type uuid using id::uuid;
  end if;

  select a.attnum::smallint into profile_id_attnum
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attname = 'id'
    and not a.attisdropped;

  for constraint_row in
    select c.conname, c.confdeltype
    from pg_constraint c
    where c.conrelid = 'public.external_users'::regclass
      and c.confrelid = 'auth.users'::regclass
      and c.contype = 'f'
      and external_id_attnum = any(c.conkey)
  loop
    if constraint_row.confdeltype = 'c' then
      has_external_cascade := true;
    else
      execute format('alter table public.external_users drop constraint %I', constraint_row.conname);
    end if;
  end loop;
  if not has_external_cascade then
    alter table public.external_users
      add constraint external_users_id_auth_users_fkey
      foreign key (id) references auth.users(id) on delete cascade;
  end if;

  for constraint_row in
    select c.conname, c.confdeltype
    from pg_constraint c
    where c.conrelid = 'public.profiles'::regclass
      and c.confrelid = 'auth.users'::regclass
      and c.contype = 'f'
      and profile_id_attnum = any(c.conkey)
  loop
    if constraint_row.confdeltype = 'c' then
      has_profile_cascade := true;
    else
      execute format('alter table public.profiles drop constraint %I', constraint_row.conname);
    end if;
  end loop;
  if not has_profile_cascade then
    alter table public.profiles
      add constraint profiles_id_auth_users_fkey
      foreign key (id) references auth.users(id) on delete cascade;
  end if;
end;
$$;
