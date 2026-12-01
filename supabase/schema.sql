-- =====================================================================================================
-- Pickleball 3D - Supabase schema
-- Paste this WHOLE file into: Supabase Dashboard -> SQL Editor -> New query -> Run.
-- It is safe to run again later (it only creates what is missing and replaces functions / policies).
--
-- What it sets up
--   profiles   one row per player: username, saved character look and settings (created automatically
--              when someone signs up)
--   matches    one row per finished match (vs AI, 2 players on one computer, online)
--   get_leaderboard()      top players, for the in-game Leaderboard tab (totals only, never raw rows)
--   username_available()   lets the sign-up form check a name before creating the account
-- Online matchmaking uses Supabase Realtime "broadcast" channels, which need no tables.
-- =====================================================================================================


-- ----------------------------------------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null
              check (char_length(username) between 3 and 20 and username ~ '^[A-Za-z0-9_]+$'),
  look        jsonb not null default '{}'::jsonb,     -- character customization (shirt, paddle, hair...)
  settings    jsonb not null default '{}'::jsonb,     -- game settings that follow you (volumes, controls...)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- usernames are unique ignoring capitals ("Alex" and "alex" can't both exist)
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "Signed-in players can see usernames" on public.profiles;
create policy "Signed-in players can see usernames"
  on public.profiles for select to authenticated
  using (true);

drop policy if exists "Players create their own profile" on public.profiles;
create policy "Players create their own profile"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Players update their own profile" on public.profiles;
create policy "Players update their own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- only what the game uses (Supabase's default privileges also hand out TRUNCATE / TRIGGER / REFERENCES)
revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

-- keep updated_at current
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- create the profile when a new account signs up (username comes from the sign-up form; if it is taken
-- or missing, a free variant like "alex2" / "player" is used instead)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  candidate text;
  n int := 0;
begin
  base := regexp_replace(coalesce(new.raw_user_meta_data ->> 'username', ''), '[^A-Za-z0-9_]', '', 'g');
  base := left(base, 17);
  if char_length(base) < 3 then
    base := 'player';
  end if;
  candidate := base;
  while exists (select 1 from public.profiles p where lower(p.username) = lower(candidate)) loop
    n := n + 1;
    candidate := left(base, 17) || n::text;
  end loop;
  insert into public.profiles (id, username) values (new.id, candidate);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- trigger functions only ever run from their triggers: nobody may call them through the API
-- (handle_new_user is SECURITY DEFINER and was reachable at /rest/v1/rpc/handle_new_user)
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;

-- the sign-up form asks this before creating an account (works before signing in)
-- (SECURITY DEFINER on purpose: it has to look at every username, and it only ever answers true / false.
--  The Supabase security advisor lists it as callable without signing in - that is intended.)
create or replace function public.username_available(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select char_length(name) between 3 and 20
     and name ~ '^[A-Za-z0-9_]+$'
     and not exists (select 1 from public.profiles p where lower(p.username) = lower(name));
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;


-- ----------------------------------------------------------------------------------------------- matches
create table if not exists public.matches (
  id             bigint generated always as identity primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mode           text not null check (mode in ('ai', 'local', 'online')),
  won            boolean not null,
  my_score       smallint not null check (my_score between 0 and 99),
  opp_score      smallint not null check (opp_score between 0 and 99),
  opponent       text not null default '' check (char_length(opponent) <= 40),
  difficulty     text,                                   -- easy / medium / hard / legend (checked below)
  format         text check (format in ('singles', 'doubles')),
  map            text check (char_length(map) <= 20),
  style          text check (style in ('arcade', 'realistic')),
  rallies        smallint check (rallies between 0 and 999),
  longest_rally  smallint check (longest_rally between 0 and 999),
  duration_s     integer check (duration_s between 0 and 86400),
  played_at      timestamptz not null default now()
);
create index if not exists matches_user_played_idx on public.matches (user_id, played_at desc);

-- v2.0 (game v2.0.0): doubles + the Legend level. Brings an existing table up to date (safe to run again).
alter table public.matches add column if not exists format text check (format in ('singles', 'doubles'));
alter table public.matches drop constraint if exists matches_difficulty_check;
alter table public.matches add constraint matches_difficulty_check check (difficulty in ('easy', 'medium', 'hard', 'legend'));

alter table public.matches enable row level security;

drop policy if exists "Players see their own matches" on public.matches;
create policy "Players see their own matches"
  on public.matches for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Players record their own matches" on public.matches;
create policy "Players record their own matches"
  on public.matches for insert to authenticated
  with check ((select auth.uid()) = user_id);

revoke all on public.matches from anon, authenticated;
grant select, insert on public.matches to authenticated;


-- ----------------------------------------------------------------------------------------------- leaderboard
-- Totals per player (vs AI and online only; 2-players-on-one-computer matches don't count).
-- (SECURITY DEFINER on purpose: RLS only lets a player read their own matches, and this returns totals only.
--  The Supabase security advisor lists it as callable by signed-in users - that is intended.)
-- score: online win 3 points, legend AI win 2.5, hard AI win 2, medium AI win 1, easy AI win 0.5
create or replace function public.get_leaderboard(max_rows int default 25)
returns table (
  username       text,
  score          numeric,
  played         bigint,
  wins           bigint,
  losses         bigint,
  win_rate       numeric,
  online_wins    bigint,
  hard_ai_wins   bigint,
  longest_rally  integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.username,
    sum(case when not m.won then 0
             when m.mode = 'online' then 3
             when m.difficulty = 'legend' then 2.5
             when m.difficulty = 'hard' then 2
             when m.difficulty = 'medium' then 1
             else 0.5 end)::numeric                                        as score,
    count(*)                                                               as played,
    count(*) filter (where m.won)                                          as wins,
    count(*) filter (where not m.won)                                      as losses,
    round(100.0 * count(*) filter (where m.won) / count(*), 1)             as win_rate,
    count(*) filter (where m.won and m.mode = 'online')                    as online_wins,
    count(*) filter (where m.won and m.mode = 'ai' and m.difficulty in ('hard', 'legend')) as hard_ai_wins,
    coalesce(max(m.longest_rally), 0)::integer                             as longest_rally
  from public.matches m
  join public.profiles p on p.id = m.user_id
  where m.mode in ('ai', 'online')
  group by p.username
  order by 2 desc, 4 desc, 6 desc
  limit least(greatest(coalesce(max_rows, 25), 1), 100);
$$;

revoke all on function public.get_leaderboard(int) from public;
grant execute on function public.get_leaderboard(int) to authenticated;
