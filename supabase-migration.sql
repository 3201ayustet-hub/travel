-- ムラノ旅行記 Supabase migration
-- Existing travel records are retained. Run once in the Supabase SQL Editor.
begin;
create extension if not exists pgcrypto;
do $$
declare old_prefix text := chr(115)||chr(115)||chr(97)||chr(97)||'_';
        item text;
        old_name text;
        new_name text;
        c record;
begin
  foreach item in array array['games','players','stays','settlements'] loop
    old_name := old_prefix || item;
    new_name := 'murano_travel_' || item;
    if to_regclass('public.'||new_name) is null and to_regclass('public.'||old_name) is not null then
      execute format('alter table public.%I rename to %I',old_name,new_name);
    elsif to_regclass('public.'||new_name) is not null and to_regclass('public.'||old_name) is not null then
      raise exception 'Both legacy and Murano tables exist for %. Stop to avoid splitting or duplicating records.', item;
    end if;
  end loop;
  old_name := old_prefix || 'set_uuid_when_null';
  for item in select t.tgname || '|' || c.relname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc f on f.oid=t.tgfoid where not t.tgisinternal and f.proname=old_name loop
    execute format('drop trigger %I on public.%I',split_part(item,'|',1),split_part(item,'|',2));
  end loop;
  execute format('drop function if exists public.%I()',old_name);
  for c in select con.conname, tbl.relname from pg_constraint con join pg_class tbl on tbl.oid=con.conrelid join pg_namespace ns on ns.oid=tbl.relnamespace where ns.nspname='public' and tbl.relname in ('murano_travel_games','murano_travel_players','murano_travel_stays','murano_travel_settlements') and con.conname like old_prefix||'%' loop
    new_name := 'murano_travel_' || substr(c.conname,length(old_prefix)+1);
    execute format('alter table public.%I rename constraint %I to %I',c.relname,c.conname,new_name);
  end loop;
end $$;

create table if not exists public.murano_travel_games (
 id uuid primary key default gen_random_uuid(), name text not null default 'ムラノ旅行記',
 start_date date, started boolean not null default false, is_active boolean not null default true,
 current_period integer not null default 1, home_points numeric not null default 5,
 other_points numeric not null default 10, season_start_date date not null default current_date,
 created_at timestamptz not null default now()
);
create table if not exists public.murano_travel_players (
 id uuid primary key default gen_random_uuid(), game_id uuid not null references public.murano_travel_games(id) on delete cascade,
 slot integer not null, name text not null, residence_prefecture char(2), color text not null,
 created_at timestamptz not null default now(), unique(game_id,slot), unique(game_id,color)
);
create table if not exists public.murano_travel_stays (
 id uuid primary key default gen_random_uuid(), game_id uuid not null references public.murano_travel_games(id) on delete cascade,
 player_id uuid not null references public.murano_travel_players(id) on delete restrict,
 prefecture_code char(2) not null default '00', stay_date date not null,
 stay_type text not null check(stay_type in ('食事','観光','宿泊','旅行','その他')),
 photo_path text not null, comment text, created_at timestamptz not null default now()
);
create table if not exists public.murano_travel_settlements (
 id uuid primary key default gen_random_uuid(), game_id uuid not null references public.murano_travel_games(id) on delete cascade,
 settled_at timestamptz not null default now(), snapshot jsonb not null
);

do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.murano_travel_players'::regclass and contype='c' and (pg_get_constraintdef(oid) ilike '%slot%' or pg_get_constraintdef(oid) ilike '%color%') loop
  execute format('alter table public.murano_travel_players drop constraint %I',c.conname);
 end loop;
end $$;
alter table public.murano_travel_players add constraint murano_travel_players_slot_check check(slot between 1 and 6);
alter table public.murano_travel_players add constraint murano_travel_players_color_check check(color in ('red','blue','green','yellow','purple','orange'));
alter table public.murano_travel_stays add column if not exists map_type text not null default 'japan';
alter table public.murano_travel_stays add column if not exists territory_code text;
update public.murano_travel_stays set territory_code=trim(prefecture_code) where territory_code is null;
update public.murano_travel_stays set map_type='japan' where map_type is null;
alter table public.murano_travel_stays alter column territory_code set not null;
alter table public.murano_travel_games alter column name set default 'ムラノ旅行記';
update public.murano_travel_games set name='ムラノ旅行記';

create or replace function public.murano_travel_assign_uuid()
returns trigger language plpgsql as $$ begin if new.id is null then new.id:=gen_random_uuid(); end if; return new; end $$;
do $$ declare t text; begin
 foreach t in array array['murano_travel_games','murano_travel_players','murano_travel_stays','murano_travel_settlements'] loop
  execute format('drop trigger if exists murano_travel_uuid_before_insert on public.%I',t);
  execute format('create trigger murano_travel_uuid_before_insert before insert on public.%I for each row execute function public.murano_travel_assign_uuid()',t);
 end loop;
end $$;

grant select,insert,update,delete on public.murano_travel_games,public.murano_travel_players,public.murano_travel_stays,public.murano_travel_settlements to anon,authenticated;
alter table public.murano_travel_games enable row level security;
alter table public.murano_travel_players enable row level security;
alter table public.murano_travel_stays enable row level security;
alter table public.murano_travel_settlements enable row level security;
do $$ declare t text; p record; begin
 foreach t in array array['murano_travel_games','murano_travel_players','murano_travel_stays','murano_travel_settlements'] loop
  for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
   execute format('drop policy %I on public.%I',p.policyname,t);
  end loop;
 end loop;
end $$;
create policy murano_travel_games_access on public.murano_travel_games for all to anon,authenticated using(true) with check(true);
create policy murano_travel_players_access on public.murano_travel_players for all to anon,authenticated using(true) with check(slot between 1 and 6);
create policy murano_travel_stays_access on public.murano_travel_stays for all to anon,authenticated using(true) with check(stay_date<=current_date and length(photo_path)>0 and map_type in ('japan','world'));
create policy murano_travel_settlements_access on public.murano_travel_settlements for all to anon,authenticated using(true) with check(true);
insert into public.murano_travel_games(name) select 'ムラノ旅行記' where not exists(select 1 from public.murano_travel_games);
commit;

-- Verification: these four tables should be listed.
select table_name from information_schema.tables where table_schema='public' and table_name like 'murano_travel_%' order by table_name;
