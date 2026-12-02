-- ムラノ旅行記 初期構築・拡張SQL
-- このSQLは murano_travel_* の専用テーブルだけを作成・拡張します。
-- 既存の public.travel_games / travel_players / travel_stays などは変更しません。
-- 同じSQLを再実行しても既存の旅行記録を削除しません。

begin;
create extension if not exists pgcrypto;

create table if not exists public.murano_travel_games (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'ムラノ旅行記',
  start_date date,
  started boolean not null default false,
  is_active boolean not null default true,
  current_period integer not null default 1,
  home_points numeric not null default 5,
  other_points numeric not null default 10,
  season_start_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.murano_travel_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.murano_travel_games(id) on delete cascade,
  slot integer not null,
  name text not null,
  residence_prefecture char(2),
  color text not null,
  created_at timestamptz not null default now(),
  unique(game_id, slot),
  unique(game_id, color)
);

create table if not exists public.murano_travel_stays (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.murano_travel_games(id) on delete cascade,
  player_id uuid not null references public.murano_travel_players(id) on delete restrict,
  prefecture_code char(2) not null default '00',
  stay_date date not null,
  stay_type text not null check (stay_type in ('食事','観光','宿泊','旅行','その他')),
  photo_path text not null,
  comment text,
  created_at timestamptz not null default now()
);

create table if not exists public.murano_travel_settlements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.murano_travel_games(id) on delete cascade,
  settled_at timestamptz not null default now(),
  snapshot jsonb not null
);

-- 日本・世界の記録を同じテーブル内で識別します。
alter table public.murano_travel_stays
  add column if not exists map_type text not null default 'japan';
alter table public.murano_travel_stays
  add column if not exists territory_code text;

update public.murano_travel_stays
set territory_code = trim(prefecture_code)
where territory_code is null;

alter table public.murano_travel_stays
  alter column territory_code set not null;

-- 既存の4人用制約を6人用に更新します。
do $$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.murano_travel_players'::regclass
      and contype = 'c'
      and (pg_get_constraintdef(oid) ilike '%slot%' or pg_get_constraintdef(oid) ilike '%color%')
  loop
    execute format('alter table public.murano_travel_players drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.murano_travel_players
  drop constraint if exists murano_travel_players_slot_check;
alter table public.murano_travel_players
  add constraint murano_travel_players_slot_check check (slot between 1 and 6);
alter table public.murano_travel_players
  drop constraint if exists murano_travel_players_color_check;
alter table public.murano_travel_players
  add constraint murano_travel_players_color_check
  check (color in ('red','blue','green','yellow','purple','orange'));
alter table public.murano_travel_stays
  drop constraint if exists murano_travel_stays_map_type_check;
alter table public.murano_travel_stays
  add constraint murano_travel_stays_map_type_check
  check (map_type in ('japan','world'));

create index if not exists murano_travel_players_game_slot_idx
  on public.murano_travel_players(game_id, slot);
create index if not exists murano_travel_stays_game_map_code_date_idx
  on public.murano_travel_stays(game_id, map_type, territory_code, stay_date desc);
create index if not exists murano_travel_stays_player_idx
  on public.murano_travel_stays(player_id);

-- アプリが id:null を送る場合にもUUIDを補完します。
create or replace function public.murano_travel_assign_uuid()
returns trigger
language plpgsql
as $$
begin
  if new.id is null then
    new.id := gen_random_uuid();
  end if;
  return new;
end;
$$;

drop trigger if exists murano_travel_uuid_before_insert on public.murano_travel_games;
create trigger murano_travel_uuid_before_insert
before insert on public.murano_travel_games
for each row execute function public.murano_travel_assign_uuid();

drop trigger if exists murano_travel_uuid_before_insert on public.murano_travel_players;
create trigger murano_travel_uuid_before_insert
before insert on public.murano_travel_players
for each row execute function public.murano_travel_assign_uuid();

drop trigger if exists murano_travel_uuid_before_insert on public.murano_travel_stays;
create trigger murano_travel_uuid_before_insert
before insert on public.murano_travel_stays
for each row execute function public.murano_travel_assign_uuid();

drop trigger if exists murano_travel_uuid_before_insert on public.murano_travel_settlements;
create trigger murano_travel_uuid_before_insert
before insert on public.murano_travel_settlements
for each row execute function public.murano_travel_assign_uuid();

-- アプリからの匿名利用に必要な権限。Secret/Service Roleキーは使用しません。
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on
  public.murano_travel_games,
  public.murano_travel_players,
  public.murano_travel_stays,
  public.murano_travel_settlements
to anon, authenticated;

alter table public.murano_travel_games enable row level security;
alter table public.murano_travel_players enable row level security;
alter table public.murano_travel_stays enable row level security;
alter table public.murano_travel_settlements enable row level security;

drop policy if exists murano_travel_games_access on public.murano_travel_games;
create policy murano_travel_games_access on public.murano_travel_games
  for all to anon, authenticated using (true) with check (true);

drop policy if exists murano_travel_players_access on public.murano_travel_players;
create policy murano_travel_players_access on public.murano_travel_players
  for all to anon, authenticated using (true)
  with check (slot between 1 and 6 and color in ('red','blue','green','yellow','purple','orange'));

drop policy if exists murano_travel_stays_access on public.murano_travel_stays;
create policy murano_travel_stays_access on public.murano_travel_stays
  for all to anon, authenticated using (true)
  with check (
    stay_date <= (now() at time zone 'Asia/Tokyo')::date
    and length(photo_path) > 0
    and map_type in ('japan','world')
  );

drop policy if exists murano_travel_settlements_access on public.murano_travel_settlements;
create policy murano_travel_settlements_access on public.murano_travel_settlements
  for all to anon, authenticated using (true) with check (true);

insert into public.murano_travel_games(name)
select 'ムラノ旅行記'
where not exists (select 1 from public.murano_travel_games);

notify pgrst, 'reload schema';
commit;

select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name like 'murano_travel_%'
order by table_name;
