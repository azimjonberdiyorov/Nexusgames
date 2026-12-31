create table if not exists profiles (
  id bigint primary key,                      -- Telegram user id (verified server side)
  username text,
  name text not null,
  avatar_url text,
  lang text not null default 'uz',
  xp integer not null default 0 check (xp >= 0),
  streak integer not null default 0,
  banned boolean not null default false,
  bot_chat boolean not null default false,    -- user pressed /start, so the bot may message them
  created_at timestamptz not null default now()
);
create index if not exists profiles_xp on profiles (xp desc);

create table if not exists user_roles (
  user_id bigint primary key references profiles(id) on delete restrict,
  role text not null check (role in ('OWNER','SUPER_ADMIN','ADMIN','MODERATOR'))
);
create unique index if not exists one_owner on user_roles (role) where role = 'OWNER';

create or replace function protect_owner() returns trigger language plpgsql as $$
begin
  if old.role = 'OWNER' then
    raise exception 'OWNER role is permanent';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists protect_owner on user_roles;
create trigger protect_owner before update or delete on user_roles
  for each row execute function protect_owner();

create table if not exists player_ratings (
  user_id bigint references profiles(id) on delete cascade,
  game text not null,
  rating integer not null default 1200,
  games integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  primary key (user_id, game)
);
create index if not exists ratings_rank on player_ratings (game, rating desc);

create table if not exists game_rooms (
  code text primary key,
  game text not null,
  time_control text not null,
  host_id bigint not null references profiles(id),
  guest_id bigint references profiles(id),
  status text not null default 'open' check (status in ('open','used','cancelled')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists game_sessions (
  id text primary key,
  game text not null,
  white_id bigint not null references profiles(id),
  black_id bigint not null references profiles(id),
  time_control text not null,
  state text not null,
  white_ms bigint,
  black_ms bigint,
  turn_started_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active','finished')),
  winner_id bigint references profiles(id),
  reason text,
  rated boolean not null default false,
  tournament_match_id integer,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check (white_id <> black_id)
);
create index if not exists sessions_white on game_sessions (white_id, created_at desc);
create index if not exists sessions_black on game_sessions (black_id, created_at desc);
create index if not exists sessions_active on game_sessions (status) where status = 'active';

create table if not exists game_moves (
  session_id text not null references game_sessions(id) on delete cascade,
  ply integer not null,
  move text not null,
  notation text not null,
  created_at timestamptz not null default now(),
  primary key (session_id, ply)
);

create table if not exists xp_transactions (
  id bigserial primary key,
  user_id bigint not null references profiles(id) on delete cascade,
  amount integer not null,
  reason text not null,
  ref text not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref)               -- no duplicate awards
);
create index if not exists xp_period on xp_transactions (created_at, user_id);

create table if not exists rating_history (
  user_id bigint not null references profiles(id) on delete cascade,
  game text not null,
  session_id text not null references game_sessions(id) on delete cascade,
  delta integer not null,
  created_at timestamptz not null default now(),
  primary key (user_id, session_id)
);
create index if not exists rating_period on rating_history (game, created_at);

create table if not exists user_achievements (
  user_id bigint references profiles(id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, code)
);

create table if not exists friendships (
  user_id bigint references profiles(id) on delete cascade,
  friend_id bigint references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

create table if not exists user_preferences (
  user_id bigint primary key references profiles(id) on delete cascade,
  data jsonb not null default '{}'
);

create table if not exists tournaments (
  id serial primary key,
  name text not null,
  game text not null,
  format text not null check (format in ('single','double','round_robin','swiss')),
  time_control text not null,
  max_players integer not null check (max_players between 2 and 128),
  starts_at timestamptz,
  status text not null default 'registration' check (status in ('registration','running','finished','cancelled')),
  round integer not null default 0,
  winner_id bigint references profiles(id),
  created_by bigint not null references profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists tournament_players (
  tournament_id integer references tournaments(id) on delete cascade,
  user_id bigint references profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

create table if not exists tournament_matches (
  id serial primary key,
  tournament_id integer not null references tournaments(id) on delete cascade,
  round integer not null,
  white_id bigint not null references profiles(id),
  black_id bigint references profiles(id),     -- null = bye
  result text check (result in ('white','black','draw','bye')),
  session_id text,
  replays integer not null default 0
);
create index if not exists tmatches on tournament_matches (tournament_id, round);

create table if not exists notifications (
  id bigserial primary key,
  user_id bigint not null references profiles(id) on delete cascade,
  kind text not null,
  text text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on notifications (user_id, created_at desc);

create table if not exists reports (
  id serial primary key,
  reporter_id bigint not null references profiles(id),
  target_id bigint not null references profiles(id),
  text text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists admin_audit_logs (
  id bigserial primary key,
  actor_id bigint not null references profiles(id),
  action text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists platform_settings (
  id boolean primary key default true check (id),
  data jsonb not null default '{}'
);

-- Only the game server (database owner) touches these tables.
-- RLS with no policies blocks Supabase's public anon/authenticated keys entirely.
do $$
declare t text;
begin
  foreach t in array array['profiles','user_roles','player_ratings','game_rooms','game_sessions','game_moves',
    'xp_transactions','rating_history','user_achievements','friendships','user_preferences','tournaments',
    'tournament_players','tournament_matches','notifications','reports','admin_audit_logs','platform_settings']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
