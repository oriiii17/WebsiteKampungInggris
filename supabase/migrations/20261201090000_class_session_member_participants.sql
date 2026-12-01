alter table public.class_session_guests
  add column if not exists participant_type text not null default 'guest',
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists participant_key text;

alter table public.class_session_guests
  drop constraint if exists class_session_guests_participant_type_check;
alter table public.class_session_guests
  add constraint class_session_guests_participant_type_check
  check (participant_type in ('guest', 'resident', 'regular'));

create unique index if not exists class_session_guests_session_user_unique
  on public.class_session_guests(session_id, user_id) where user_id is not null;
create unique index if not exists class_session_guests_session_participant_unique
  on public.class_session_guests(session_id, participant_key) where participant_key is not null;

alter table public.class_session_attendance
  add column if not exists user_id uuid references auth.users(id) on delete cascade;
create index if not exists class_session_attendance_user_session_idx
  on public.class_session_attendance(user_id, session_id) where user_id is not null;

alter table public.class_session_attendance
  drop constraint if exists class_session_attendance_participant_type_check;
alter table public.class_session_attendance
  add constraint class_session_attendance_participant_type_check
  check (participant_type in ('guest', 'member', 'resident', 'regular'));

create or replace function public.register_class_session_member(
  p_code text,
  p_user_id uuid,
  p_participant_type text,
  p_participant_key text,
  p_name text,
  p_whatsapp text default null
)
returns table (registration_id uuid, session_id uuid, session_title text, registration_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.class_sessions%rowtype;
  saved_id uuid;
  saved_status text;
  clean_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  clean_whatsapp text := nullif(left(regexp_replace(coalesce(p_whatsapp, ''), '[^+0-9]', '', 'g'), 16), '');
  clean_key text := left(btrim(coalesce(p_participant_key, '')), 150);
  present_count integer;
begin
  if p_participant_type not in ('resident', 'regular') or clean_key = '' or char_length(clean_name) < 2 then
    raise exception 'INVALID_PARTICIPANT';
  end if;
  select cs.* into target
    from public.class_sessions cs
    where cs.code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
    for update;
  if target.id is null then raise exception 'SESSION_NOT_FOUND'; end if;
  if target.status <> 'open' then raise exception 'SESSION_CLOSED'; end if;
  if target.starts_at is not null and target.starts_at > now() then raise exception 'SESSION_NOT_STARTED'; end if;
  if target.capacity is not null then
    select count(*) into present_count from public.class_session_attendance a where a.session_id = target.id;
    if present_count >= target.capacity then raise exception 'SESSION_FULL'; end if;
  end if;

  if target.require_approval then
    if p_user_id is not null then
      insert into public.class_session_guests as csg
        (session_id, full_name, whatsapp, status, participant_type, user_id, participant_key)
      values (target.id, clean_name, clean_whatsapp, 'pending', p_participant_type, p_user_id, clean_key)
      on conflict (session_id, user_id) where user_id is not null
      do update set full_name = excluded.full_name, whatsapp = excluded.whatsapp,
        participant_type = excluded.participant_type, participant_key = excluded.participant_key,
        status = case when csg.status = 'approved' then 'approved' else 'pending' end
      returning csg.id, csg.status into saved_id, saved_status;
    else
      insert into public.class_session_guests as csg
        (session_id, full_name, whatsapp, status, participant_type, participant_key)
      values (target.id, clean_name, clean_whatsapp, 'pending', p_participant_type, clean_key)
      on conflict (session_id, participant_key) where participant_key is not null
      do update set full_name = excluded.full_name, whatsapp = excluded.whatsapp,
        participant_type = excluded.participant_type,
        status = case when csg.status = 'approved' then 'approved' else 'pending' end
      returning csg.id, csg.status into saved_id, saved_status;
    end if;
  else
    insert into public.class_session_attendance as csa
      (session_id, participant_key, participant_name, participant_type, user_id)
    values (target.id, clean_key, clean_name, p_participant_type, p_user_id)
    on conflict on constraint class_session_attendance_session_id_participant_key_key
    do update set participant_name = excluded.participant_name, participant_type = excluded.participant_type;
    saved_status := 'approved';
  end if;
  return query select saved_id, target.id, target.title, saved_status;
end;
$$;

revoke all on function public.register_class_session_member(text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_class_session_member(text, uuid, text, text, text, text) to service_role;

create or replace function public.get_member_class_session(p_code text, p_participant_key text)
returns table (id uuid, code varchar, title text, status text, class_id text, class_title text, class_slug text, starts_at timestamptz)
language sql
security definer
set search_path = public
as $$
  select s.id, s.code, s.title, s.status, c.id, c.title, c.slug, s.starts_at
  from public.class_sessions s
  join public.class_session_attendance a on a.session_id = s.id
  left join public.classes c on c.id = s.class_id
  where s.code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
    and a.participant_key = left(p_participant_key, 150)
    and a.participant_type in ('member', 'resident', 'regular');
$$;
revoke all on function public.get_member_class_session(text, text) from public;
grant execute on function public.get_member_class_session(text, text) to service_role;

create or replace function public.approve_class_session_guest(p_registration_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.class_sessions%rowtype;
  participant public.class_session_guests%rowtype;
  attendance_type text;
  attendance_key text;
  present_count integer;
begin
  select * into target from public.class_sessions where id = p_session_id for update;
  if target.id is null or target.status <> 'open' then return false; end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role in ('pengurus','developer') or (p.role = 'tutor' and p.id::text = target.teacher_id))
  ) then return false; end if;
  select * into participant from public.class_session_guests
    where id = p_registration_id and session_id = p_session_id and status = 'pending' for update;
  if participant.id is null then return false; end if;
  if target.capacity is not null then
    select count(*) into present_count from public.class_session_attendance where session_id = p_session_id;
    if present_count >= target.capacity then return false; end if;
  end if;
  attendance_type := case when participant.participant_type = 'guest' then 'guest' else participant.participant_type end;
  attendance_key := coalesce(participant.participant_key, 'guest:' || participant.id::text);
  update public.class_session_guests set status = 'approved' where id = participant.id;
  insert into public.class_session_attendance as csa
    (session_id, participant_key, participant_name, participant_type, guest_registration_id, user_id)
  values (
    p_session_id, attendance_key, participant.full_name, attendance_type,
    case when participant.participant_type = 'guest' then participant.id else null end,
    participant.user_id
  )
  on conflict on constraint class_session_attendance_session_id_participant_key_key
  do update set participant_name = excluded.participant_name, participant_type = excluded.participant_type,
    guest_registration_id = excluded.guest_registration_id, user_id = excluded.user_id;
  return true;
end;
$$;

revoke all on function public.approve_class_session_guest(uuid, uuid) from public;
grant execute on function public.approve_class_session_guest(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
