-- =====================================================================
-- 세한교회 글로리아 찬양대 출석체크 - Supabase 데이터베이스 스키마
--
-- 사용법: Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여넣고 Run.
--         여러 번 실행해도 안전하도록(재실행 가능) 작성되어 있습니다.
--
-- 구조
--  * 모든 데이터 테이블과 내부 함수는 전용 `gloria` 스키마에 둡니다.
--    (같은 Supabase 프로젝트의 다른 앱과 섞이지 않음)
--  * `gloria` 스키마는 Data API(Exposed schemas)에 추가하지 않아도 됩니다.
--    웹앱의 호출 창구는 `public.gloria_*` 함수(RPC)뿐이며, 이 함수들이 gloria 스키마의 데이터를 다룹니다.
--  * 각 함수가
--    로그인 토큰과 권한(파트장/관리자)을 서버에서 직접 확인합니다.
--  * PIN은 bcrypt 해시로만 저장되며 코드·저장소에는 들어가지 않습니다.
--    PIN 최초 설정은 docs/SETUP.md 의 안내대로 SQL Editor에서 직접 합니다.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists gloria;
revoke all on schema gloria from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema gloria from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on schema gloria from authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------

-- 설정값 (자동 일정 생성 시작일 등)
create table if not exists gloria.settings (
  key   text primary key,
  value text not null
);
insert into gloria.settings (key, value)
values ('schedule_start', to_char((now() at time zone 'Asia/Seoul')::date, 'YYYY-MM-DD'))
on conflict (key) do nothing;

-- 역할별 PIN (해시만 저장)
create table if not exists gloria.pins (
  role       text primary key check (role in ('soprano', 'alto', 'tenor', 'bass', 'admin')),
  pin_hash   text not null,
  updated_at timestamptz not null default now()
);

-- 로그인 세션 토큰
create table if not exists gloria.sessions (
  token      uuid primary key default gen_random_uuid(),
  role       text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- 로그인 시도 기록 (PIN 무차별 대입 방지)
create table if not exists gloria.login_attempts (
  id           bigint generated always as identity primary key,
  ip           text,
  role         text,
  success      boolean not null,
  attempted_at timestamptz not null default now()
);
create index if not exists login_attempts_ip_idx on gloria.login_attempts (ip, attempted_at);
create index if not exists login_attempts_role_idx on gloria.login_attempts (role, attempted_at);

-- 대원
create table if not exists gloria.members (
  id         bigint generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 30),
  part       text not null check (part in ('soprano', 'alto', 'tenor', 'bass')),
  start_date date not null,
  end_date   date,
  memo       text check (memo is null or length(memo) <= 200),
  created_at timestamptz not null default now(),
  constraint members_dates_chk check (end_date is null or end_date >= start_date)
);

-- 일정 (주일 오전/오후 연습은 자동 생성, special 은 특별 일정)
create table if not exists gloria.events (
  id         bigint generated always as identity primary key,
  event_date date not null,
  kind       text not null check (kind in ('sunday_am', 'sunday_pm', 'special')),
  title      text not null check (length(btrim(title)) between 1 and 40),
  cancelled  boolean not null default false,
  memo       text check (memo is null or length(memo) <= 200),
  created_at timestamptz not null default now()
);
create unique index if not exists events_sunday_uniq
  on gloria.events (event_date, kind) where kind <> 'special';
create index if not exists events_date_idx on gloria.events (event_date);

-- 출석 기록 (출석 = true, 결석 = false, 기록 없음 = 미체크)
create table if not exists gloria.attendance (
  event_id   bigint not null references gloria.events (id) on delete cascade,
  member_id  bigint not null references gloria.members (id) on delete cascade,
  present    boolean not null,
  checked_by text,
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id)
);
create index if not exists attendance_member_idx on gloria.attendance (member_id);

-- 이중 잠금: API 역할에서 테이블 권한 제거 + RLS(정책 없음 = 외부 접근 전면 차단)
-- 서버 함수는 테이블 소유자 권한으로 실행되므로 RLS 영향을 받지 않습니다.
revoke all on all tables in schema gloria from public;
revoke all on all sequences in schema gloria from public;
do $$
declare t record;
begin
  for t in select c.oid::regclass as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'gloria' and c.relkind = 'r'
  loop
    execute format('alter table %s enable row level security', t.rel);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema gloria from anon';
    execute 'revoke all on all sequences in schema gloria from anon';
    execute 'alter default privileges in schema gloria revoke all on tables from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema gloria from authenticated';
    execute 'revoke all on all sequences in schema gloria from authenticated';
    execute 'alter default privileges in schema gloria revoke all on tables from authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 내부 도우미 함수 (API로 노출되지 않음)
-- ---------------------------------------------------------------------

create or replace function gloria.today()
returns date language sql stable
set search_path = gloria, pg_temp
as $$ select (now() at time zone 'Asia/Seoul')::date $$;

create or replace function gloria.part_order(p text)
returns int language sql immutable
set search_path = gloria, pg_temp
as $$ select case p when 'soprano' then 1 when 'alto' then 2 when 'tenor' then 3 when 'bass' then 4 else 9 end $$;

create or replace function gloria.kind_order(k text)
returns int language sql immutable
set search_path = gloria, pg_temp
as $$ select case k when 'sunday_am' then 1 when 'sunday_pm' then 3 else 2 end $$;

-- 토큰 확인 → 역할 반환
create or replace function gloria.auth(p_token uuid)
returns text language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare r text;
begin
  select s.role into r from gloria.sessions s
   where s.token = p_token and s.expires_at > now();
  if r is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  return r;
end $$;

create or replace function gloria.auth_admin(p_token uuid)
returns void language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  if gloria.auth(p_token) <> 'admin' then
    raise exception 'ADMIN_ONLY';
  end if;
end $$;

-- 조회 가능한 파트 결정: 관리자는 요청한 파트(null=전체), 파트장은 자기 파트만
create or replace function gloria.allowed_part(p_role text, p_part text)
returns text language plpgsql immutable
set search_path = gloria, pg_temp
as $$
begin
  if p_role = 'admin' then
    if p_part is not null and p_part not in ('soprano', 'alto', 'tenor', 'bass') then
      raise exception 'BAD_PART';
    end if;
    return p_part;
  end if;
  if p_part is null or p_part = p_role then
    return p_role;
  end if;
  raise exception 'FORBIDDEN';
end $$;

-- 매주 주일 오전/오후 연습 자동 생성 (시작일 ~ 오늘+8주 범위 안에서만)
create or replace function gloria.ensure_sundays(p_from date, p_to date)
returns void language plpgsql security definer
set search_path = gloria, pg_temp
as $$
declare
  v_start date := (select value::date from gloria.settings where key = 'schedule_start');
  s date := greatest(p_from, coalesce(v_start, gloria.today()));
  e date := least(p_to, gloria.today() + 56);
begin
  if s is null or e is null or s > e then
    return;
  end if;
  insert into gloria.events (event_date, kind, title)
  select d::date, k.kind, k.title
    from generate_series(s, e, interval '1 day') d
   cross join (values ('sunday_am', '주일 오전 연습'), ('sunday_pm', '주일 오후 연습')) k(kind, title)
   where extract(isodow from d) = 7
  on conflict (event_date, kind) where kind <> 'special' do nothing;
end $$;

-- PIN 설정 (SQL Editor 에서 최초 설정 시 직접 호출: select gloria.set_pin('admin', '123456');)
create or replace function gloria.set_pin(p_role text, p_pin text)
returns text language plpgsql security definer
set search_path = gloria, pg_temp
as $$
begin
  if p_role not in ('soprano', 'alto', 'tenor', 'bass', 'admin') then
    raise exception 'BAD_ROLE';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'BAD_PIN_FORMAT';
  end if;
  insert into gloria.pins (role, pin_hash, updated_at)
  values (p_role, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now())
  on conflict (role) do update set pin_hash = excluded.pin_hash, updated_at = now();
  -- PIN이 바뀌면 해당 역할의 기존 로그인은 모두 해제
  delete from gloria.sessions where role = p_role;
  return 'OK: ' || p_role;
end $$;

-- ---------------------------------------------------------------------
-- 공개 API 함수 (웹앱에서 RPC로 호출)
-- ---------------------------------------------------------------------

-- 로그인: 역할 + PIN → 토큰
create or replace function public.gloria_login(p_role text, p_pin text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_headers json;
  v_ip text;
  v_fail_ip int;
  v_fail_role int;
  v_hash text;
  v_token uuid;
begin
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(
    v_headers ->> 'cf-connecting-ip',
    v_headers ->> 'x-real-ip',
    btrim(split_part(v_headers ->> 'x-forwarded-for', ',', 1)),
    'unknown');

  -- 오래된 기록 정리
  delete from gloria.login_attempts where attempted_at < now() - interval '1 day';
  delete from gloria.sessions where expires_at < now();

  select count(*) into v_fail_ip from gloria.login_attempts
   where ip = v_ip and not success and attempted_at > now() - interval '10 minutes';
  select count(*) into v_fail_role from gloria.login_attempts
   where role = p_role and not success and attempted_at > now() - interval '10 minutes';
  if v_fail_ip >= 5 or v_fail_role >= 20 then
    return json_build_object('ok', false, 'error', 'LOCKED');
  end if;

  select pin_hash into v_hash from gloria.pins where role = p_role;
  if v_hash is null or p_pin is null or extensions.crypt(p_pin, v_hash) <> v_hash then
    insert into gloria.login_attempts (ip, role, success) values (v_ip, left(p_role, 20), false);
    return json_build_object('ok', false, 'error', 'BAD_PIN');
  end if;

  insert into gloria.login_attempts (ip, role, success) values (v_ip, p_role, true);
  insert into gloria.sessions (role, expires_at)
  values (p_role, now() + interval '30 days')
  returning token into v_token;

  return json_build_object('ok', true, 'token', v_token, 'role', p_role);
end $$;

create or replace function public.gloria_logout(p_token uuid)
returns void language sql volatile security definer
set search_path = gloria, pg_temp
as $$ delete from gloria.sessions where token = p_token $$;

create or replace function public.gloria_me(p_token uuid)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  return json_build_object('role', gloria.auth(p_token), 'today', gloria.today());
end $$;

-- 일정 목록 (+ 파트별 체크 현황)
create or replace function public.gloria_events(p_token uuid, p_from date, p_to date)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text := gloria.allowed_part(v_role, null);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'BAD_RANGE';
  end if;
  perform gloria.ensure_sundays(p_from, p_to);

  return coalesce((
    select json_agg(row_to_json(x) order by x.event_date, gloria.kind_order(x.kind), x.id)
      from (
        select e.id, e.event_date, e.kind, e.title, e.cancelled, e.memo,
               (select coalesce(json_object_agg(c.part, json_build_object(
                         'eligible', c.eligible, 'checked', c.checked, 'present', c.present)), '{}'::json)
                  from (
                    select m.part,
                           count(*) as eligible,
                           count(a.member_id) as checked,
                           count(*) filter (where a.present) as present
                      from gloria.members m
                      left join gloria.attendance a on a.event_id = e.id and a.member_id = m.id
                     where m.start_date <= e.event_date
                       and (m.end_date is null or m.end_date >= e.event_date)
                       and (v_part is null or m.part = v_part)
                     group by m.part
                  ) c) as parts
          from gloria.events e
         where e.event_date between p_from and p_to
      ) x
  ), '[]'::json);
end $$;

-- 특정 일정의 출석 명단
create or replace function public.gloria_roster(p_token uuid, p_event_id bigint, p_part text)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text := gloria.allowed_part(v_role, p_part);
  ev gloria.events;
begin
  select * into ev from gloria.events where id = p_event_id;
  if not found then
    raise exception 'NO_EVENT';
  end if;

  return json_build_object(
    'event', json_build_object('id', ev.id, 'event_date', ev.event_date, 'kind', ev.kind,
                               'title', ev.title, 'cancelled', ev.cancelled, 'memo', ev.memo),
    'editable', (not ev.cancelled and ev.event_date <= gloria.today()),
    'members', coalesce((
      select json_agg(json_build_object('id', m.id, 'name', m.name, 'part', m.part, 'present', a.present)
                      order by gloria.part_order(m.part), m.name, m.id)
        from gloria.members m
        left join gloria.attendance a on a.event_id = ev.id and a.member_id = m.id
       where m.start_date <= ev.event_date
         and (m.end_date is null or m.end_date >= ev.event_date)
         and (v_part is null or m.part = v_part)
    ), '[]'::json));
end $$;

-- 출석 저장: p_items = [{"member_id": 1, "present": true|false|null}, ...]
create or replace function public.gloria_save_attendance(p_token uuid, p_event_id bigint, p_items jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  ev gloria.events;
  it jsonb;
  m gloria.members;
  v_present boolean;
  v_saved int := 0;
begin
  select * into ev from gloria.events where id = p_event_id;
  if not found then
    raise exception 'NO_EVENT';
  end if;
  if ev.cancelled then
    raise exception 'EVENT_CANCELLED';
  end if;
  if ev.event_date > gloria.today() then
    raise exception 'FUTURE_EVENT';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'BAD_ITEMS';
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into m from gloria.members where id = (it ->> 'member_id')::bigint;
    if not found then
      raise exception 'NO_MEMBER';
    end if;
    if v_role <> 'admin' and m.part <> v_role then
      raise exception 'FORBIDDEN';
    end if;
    if m.start_date > ev.event_date or (m.end_date is not null and m.end_date < ev.event_date) then
      raise exception 'NOT_ACTIVE_MEMBER';
    end if;

    v_present := case jsonb_typeof(it -> 'present') when 'boolean' then (it ->> 'present')::boolean else null end;
    if v_present is null then
      delete from gloria.attendance where event_id = ev.id and member_id = m.id;
    else
      insert into gloria.attendance (event_id, member_id, present, checked_by, updated_at)
      values (ev.id, m.id, v_present, v_role, now())
      on conflict (event_id, member_id)
      do update set present = excluded.present, checked_by = excluded.checked_by, updated_at = now();
    end if;
    v_saved := v_saved + 1;
  end loop;

  return json_build_object('saved', v_saved);
end $$;

-- 출석률 통계 (개인별·파트별·월별). 시작일 이전·탈퇴일 이후·취소된 일정·미래 일정은 제외
create or replace function public.gloria_stats(p_token uuid, p_from date, p_to date, p_part text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text := gloria.allowed_part(v_role, p_part);
  v_to date;
  result json;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'BAD_RANGE';
  end if;
  v_to := least(p_to, gloria.today());
  perform gloria.ensure_sundays(p_from, v_to);

  with ev as (
    select e.id, e.event_date
      from gloria.events e
     where not e.cancelled and e.event_date between p_from and v_to
  ), elig as (
    select m.id as member_id, m.name, m.part, m.start_date, m.end_date, ev.event_date, a.present
      from gloria.members m
      join ev on ev.event_date >= m.start_date and (m.end_date is null or ev.event_date <= m.end_date)
      left join gloria.attendance a on a.event_id = ev.id and a.member_id = m.id
     where v_part is null or m.part = v_part
  )
  select json_build_object(
    'from', p_from,
    'to', v_to,
    'event_count', (select count(*) from ev),
    'members', coalesce((
      select json_agg(row_to_json(t) order by gloria.part_order(t.part), t.name)
        from (
          select member_id as id, name, part, start_date, end_date,
                 count(*) as eligible,
                 count(*) filter (where present) as present,
                 count(*) filter (where not present) as absent,
                 count(*) filter (where present is null) as unchecked
            from elig
           group by member_id, name, part, start_date, end_date
        ) t), '[]'::json),
    'parts', coalesce((
      select json_agg(row_to_json(t) order by gloria.part_order(t.part))
        from (
          select part,
                 count(distinct member_id) as members,
                 count(*) as eligible,
                 count(*) filter (where present) as present,
                 count(*) filter (where not present) as absent,
                 count(*) filter (where present is null) as unchecked
            from elig
           group by part
        ) t), '[]'::json),
    'months', coalesce((
      select json_agg(row_to_json(t) order by t.month, gloria.part_order(t.part))
        from (
          select to_char(event_date, 'YYYY-MM') as month, part,
                 count(*) as eligible,
                 count(*) filter (where present) as present,
                 count(*) filter (where not present) as absent,
                 count(*) filter (where present is null) as unchecked
            from elig
           group by 1, 2
        ) t), '[]'::json)
  ) into result;

  return result;
end $$;

-- ===== 관리자 전용: 대원 관리 =====

create or replace function public.gloria_members(p_token uuid)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  return coalesce((
    select json_agg(json_build_object('id', id, 'name', name, 'part', part, 'start_date', start_date,
                                      'end_date', end_date, 'memo', memo)
                    order by gloria.part_order(part), name, id)
      from gloria.members), '[]'::json);
end $$;

create or replace function public.gloria_member_save(
  p_token uuid, p_id bigint, p_name text, p_part text, p_start date, p_end date, p_memo text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint;
begin
  perform gloria.auth_admin(p_token);
  if p_id is null then
    insert into gloria.members (name, part, start_date, end_date, memo)
    values (btrim(p_name), p_part, coalesce(p_start, gloria.today()), p_end, nullif(btrim(p_memo), ''))
    returning id into v_id;
  else
    update gloria.members
       set name = btrim(p_name), part = p_part, start_date = coalesce(p_start, start_date),
           end_date = p_end, memo = nullif(btrim(p_memo), '')
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'NO_MEMBER';
    end if;
  end if;
  return json_build_object('id', v_id);
end $$;

create or replace function public.gloria_member_delete(p_token uuid, p_id bigint)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  delete from gloria.members where id = p_id;
end $$;

-- 일괄 등록: p_rows = [{"name":"홍길동","part":"tenor","start_date":"2026-01-01"}, ...]
create or replace function public.gloria_members_import(p_token uuid, p_rows jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  r jsonb;
  n int := 0;
begin
  perform gloria.auth_admin(p_token);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 300 then
    raise exception 'BAD_ITEMS';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into gloria.members (name, part, start_date, end_date, memo)
    values (btrim(r ->> 'name'), r ->> 'part',
            coalesce(nullif(r ->> 'start_date', '')::date, gloria.today()),
            nullif(r ->> 'end_date', '')::date,
            nullif(btrim(r ->> 'memo'), ''));
    n := n + 1;
  end loop;
  return json_build_object('inserted', n);
end $$;

-- ===== 관리자 전용: 일정 관리 =====

-- 특별 일정 추가(p_id = null) 또는 일정 제목/메모/날짜 수정
create or replace function public.gloria_event_save(
  p_token uuid, p_id bigint, p_date date, p_title text, p_memo text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint;
  v_kind text;
begin
  perform gloria.auth_admin(p_token);
  if p_id is null then
    if p_date is null then
      raise exception 'BAD_DATE';
    end if;
    insert into gloria.events (event_date, kind, title, memo)
    values (p_date, 'special', btrim(p_title), nullif(btrim(p_memo), ''))
    returning id into v_id;
  else
    select kind into v_kind from gloria.events where id = p_id;
    if v_kind is null then
      raise exception 'NO_EVENT';
    end if;
    update gloria.events
       set title = btrim(p_title),
           memo = nullif(btrim(p_memo), ''),
           -- 주일 정기 연습은 날짜를 바꾸지 않음(자동 생성 규칙 유지)
           event_date = case when v_kind = 'special' then coalesce(p_date, event_date) else event_date end
     where id = p_id
    returning id into v_id;
  end if;
  return json_build_object('id', v_id);
end $$;

create or replace function public.gloria_event_set_cancelled(p_token uuid, p_id bigint, p_cancelled boolean)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  update gloria.events set cancelled = coalesce(p_cancelled, false) where id = p_id;
  if not found then
    raise exception 'NO_EVENT';
  end if;
end $$;

-- 특별 일정만 삭제 가능 (주일 정기 연습은 '취소'로 처리)
create or replace function public.gloria_event_delete(p_token uuid, p_id bigint)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_kind text;
begin
  perform gloria.auth_admin(p_token);
  select kind into v_kind from gloria.events where id = p_id;
  if v_kind is null then
    raise exception 'NO_EVENT';
  end if;
  if v_kind <> 'special' then
    raise exception 'ONLY_SPECIAL';
  end if;
  delete from gloria.events where id = p_id;
end $$;

-- ===== 관리자 전용: 설정 =====

create or replace function public.gloria_settings(p_token uuid)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  return json_build_object(
    'schedule_start', (select value from gloria.settings where key = 'schedule_start'),
    'pins', coalesce((select json_object_agg(role, updated_at) from gloria.pins), '{}'::json));
end $$;

create or replace function public.gloria_set_schedule_start(p_token uuid, p_date date)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  if p_date is null then
    raise exception 'BAD_DATE';
  end if;
  insert into gloria.settings (key, value) values ('schedule_start', to_char(p_date, 'YYYY-MM-DD'))
  on conflict (key) do update set value = excluded.value;
end $$;

create or replace function public.gloria_set_pin(p_token uuid, p_role text, p_pin text)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  perform gloria.set_pin(p_role, p_pin);
end $$;

-- ---------------------------------------------------------------------
-- 권한: 내부 함수는 막고, 공개 API 함수만 anon(웹앱)에게 허용
-- ---------------------------------------------------------------------
revoke all on all functions in schema gloria from public;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'gloria\_%'
  loop
    execute format('revoke all on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('grant execute on function %s to anon', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- PostgREST 가 새 함수를 즉시 인식하도록 스키마 캐시 새로고침
notify pgrst, 'reload schema';
