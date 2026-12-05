-- Keep the complete source blueprint frozen when a live game is created.
alter table public.game_sessions
  add column if not exists blueprint_snapshot jsonb,
  add column if not exists question_started_at timestamptz;

-- Mutable player state is stored with the player row, not only in a function's
-- process-local cache. Existing game_snapshot.liveState remains readable as a
-- compatibility fallback until old sessions expire.
alter table public.game_session_players
  add column if not exists streak integer not null default 0,
  add column if not exists last_answer jsonb,
  add column if not exists last_answer_question_index integer;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.game_session_players'::regclass
      and conname = 'game_session_players_streak_nonnegative'
  ) then
    alter table public.game_session_players
      add constraint game_session_players_streak_nonnegative check (streak >= 0);
  end if;
end;
$$;

create index if not exists game_sessions_pin_status_idx
  on public.game_sessions(pin, status);
create index if not exists game_session_players_session_answer_idx
  on public.game_session_players(session_id, last_answer_question_index);
