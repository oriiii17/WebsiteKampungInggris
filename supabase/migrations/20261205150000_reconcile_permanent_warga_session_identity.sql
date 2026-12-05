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
#variable_conflict use_column
declare
  target public.class_sessions%rowtype;
  saved_id uuid;
  saved_status text;
  clean_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  clean_whatsapp text := nullif(left(regexp_replace(coalesce(p_whatsapp, ''), '[^+0-9]', '', 'g'), 16), '');
  clean_key text := left(split_part(btrim(coalesce(p_participant_key, '')), '|', 1), 150);
  legacy_key text := nullif(left(split_part(btrim(coalesce(p_participant_key, '')), '|', 2), 110), '');
  present_count integer;
begin
  if auth.role() = 'authenticated' then
    if auth.uid() is null
      or p_participant_type is distinct from 'regular'
      or p_user_id is distinct from auth.uid()
      or clean_key not in ('luar_langganan:' || auth.uid()::text, 'luar_belum_aktif:' || auth.uid()::text)
      or not exists (select 1 from public.profiles as profile where profile.id = auth.uid() and profile.role in ('umum', 'peserta')) then
      raise exception 'UNAUTHORIZED';
    end if;
  elsif auth.role() <> 'service_role' then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_participant_type is null or p_participant_type not in ('resident', 'regular') or clean_key = '' or char_length(clean_name) < 2 then
    raise exception 'INVALID_PARTICIPANT';
  end if;

  select cs.* into target
  from public.class_sessions as cs
  where cs.code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
  for update;
  if target.id is null then raise exception 'SESSION_NOT_FOUND'; end if;
  if target.status <> 'open' then raise exception 'SESSION_CLOSED'; end if;
  if target.starts_at is not null and target.starts_at > now() then raise exception 'SESSION_NOT_STARTED'; end if;

  if target.capacity is not null then
    select count(*) into present_count from public.class_session_attendance as attendance where attendance.session_id = target.id;
    if present_count >= target.capacity then raise exception 'SESSION_FULL'; end if;
  end if;

  -- Merge a known Kode Akses attendee into the permanent account identity before upserting.
  if p_participant_type = 'resident' and p_user_id is not null and legacy_key is not null then
    if exists (select 1 from public.class_session_attendance as attendance where attendance.session_id = target.id and attendance.user_id = p_user_id) then
      delete from public.class_session_attendance as attendance where attendance.session_id = target.id and attendance.participant_key = legacy_key and attendance.user_id is null;
    else
      update public.class_session_attendance as attendance
      set participant_key = clean_key, participant_name = clean_name, participant_type = 'resident', user_id = p_user_id
      where attendance.session_id = target.id and attendance.participant_key = legacy_key and attendance.user_id is null;
    end if;

    if exists (select 1 from public.class_session_guests as csg where csg.session_id = target.id and csg.user_id = p_user_id) then
      delete from public.class_session_guests as csg where csg.session_id = target.id and csg.participant_key = legacy_key and csg.user_id is null;
    else
      update public.class_session_guests as csg
      set participant_key = clean_key, user_id = p_user_id, full_name = clean_name, participant_type = 'resident'
      where csg.session_id = target.id and csg.participant_key = legacy_key and csg.user_id is null;
    end if;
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
    do update set participant_name = excluded.participant_name,
      participant_type = excluded.participant_type, user_id = excluded.user_id;
    saved_status := 'approved';
  end if;

  return query select saved_id, target.id, target.title, saved_status;
end;
$$;

revoke all on function public.register_class_session_member(text, uuid, text, text, text, text) from public, anon;
grant execute on function public.register_class_session_member(text, uuid, text, text, text, text) to authenticated, service_role;
