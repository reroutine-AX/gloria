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

-- 비상용 관리자 PIN (해시만 저장). 파트장은 개인 PIN + 임원 지정으로만 로그인하므로 'admin' 한 줄만 사용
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
  part       text not null check (part in ('soprano', 'alto', 'tenor', 'bass', 'conductor', 'accompanist')),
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

-- 출석 기록 (출석 = true, 결석 = false). 기록이 없으면 결석으로 셈(gloria.counts_now 참고)
create table if not exists gloria.attendance (
  event_id   bigint not null references gloria.events (id) on delete cascade,
  member_id  bigint not null references gloria.members (id) on delete cascade,
  present    boolean not null,
  checked_by text,
  updated_at timestamptz not null default now(),
  primary key (event_id, member_id)
);
create index if not exists attendance_member_idx on gloria.attendance (member_id);

-- 대원 개인 PIN (해시만 저장). 대원이 삭제되면 함께 삭제
create table if not exists gloria.member_pins (
  member_id  bigint primary key references gloria.members (id) on delete cascade,
  pin_hash   text not null,
  updated_at timestamptz not null default now()
);
-- 관리자가 정해 준 PIN(초기 PIN·발급 PIN)이면 true → 첫 로그인 때 본인이 바꾸거나 그대로 쓰기를 고름
alter table gloria.member_pins
  add column if not exists must_change boolean not null default false;
-- 본인이 "지금 PIN 그대로 사용하기"를 고르면 true (대원 관리 화면에 '처음 PIN 사용'으로 표시)
alter table gloria.member_pins
  add column if not exists kept_initial boolean not null default false;

-- 임원 지정: 개인 PIN으로 로그인하면 이 역할(파트장/관리자) 화면이 열림. null = 일반 대원
alter table gloria.members
  add column if not exists staff_role text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'members_staff_role_chk') then
    alter table gloria.members add constraint members_staff_role_chk
      check (staff_role in ('soprano', 'alto', 'tenor', 'bass', 'admin'));
  end if;
end $$;

-- 지휘자(conductor)·반주자(accompanist)도 대원으로 등록(로그인·연습곡·임원 지정 가능, 출석 체크·통계에서는 제외)
-- 이미 만들어진 테이블은 네 파트만 허용하므로 허용 값을 넓힘(기존 데이터는 그대로)
alter table gloria.members drop constraint if exists members_part_check;
alter table gloria.members add constraint members_part_check
  check (part in ('soprano', 'alto', 'tenor', 'bass', 'conductor', 'accompanist'));

-- 찬양곡집 (예: 중앙성가 70). 몇 달 쓰고 끝나면 '사용 안 함'으로 바꿔 선택 목록에서 숨김
create table if not exists gloria.songbooks (
  id         bigint generated always as identity primary key,
  name       text not null unique check (length(btrim(name)) between 1 and 40),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- 찬송가 비고 버튼 항목 (1절, 2절, 간주 …)
create table if not exists gloria.note_items (
  id     bigint generated always as identity primary key,
  label  text not null unique check (length(btrim(label)) between 1 and 20),
  sort   int not null default 100,
  active boolean not null default true
);
insert into gloria.note_items (label, sort) values
  ('1절', 10), ('2절', 20), ('3절', 30), ('4절', 40), ('5절', 50),
  ('전주', 60), ('간주', 70), ('후렴', 80), ('후주', 90)
on conflict (label) do nothing;

-- 일정별 연습곡 (곡집 또는 찬송가 n장) + 유튜브 음원(전체/파트별)
create table if not exists gloria.event_songs (
  id          bigint generated always as identity primary key,
  event_id    bigint not null references gloria.events (id) on delete cascade,
  sort        int not null default 0,
  songbook_id bigint references gloria.songbooks (id) on delete restrict,
  hymn_no     int check (hymn_no between 1 and 999),
  note        text check (length(note) <= 200),
  url_all     text check (length(url_all) <= 300),
  url_soprano text check (length(url_soprano) <= 300),
  url_alto    text check (length(url_alto) <= 300),
  url_tenor   text check (length(url_tenor) <= 300),
  url_bass    text check (length(url_bass) <= 300),
  check ((songbook_id is null) <> (hymn_no is null))
);
create index if not exists event_songs_event_idx on gloria.event_songs (event_id, sort);
-- 찬양 제목(선택). 비어 있으면 화면에 곡집 이름을 크게 보여 줌
alter table gloria.event_songs
  add column if not exists title text check (length(title) <= 60);

-- 연습 기록: 대원이 앱 안에서 음원(악보) 영상을 연 횟수와 시간
--  open_seconds = 창을 열어 둔 시간(화면이 켜져 있을 때만), play_seconds = 실제 재생 시간(유튜브가 알려줄 때)
create table if not exists gloria.practice_logs (
  id           bigint generated always as identity primary key,
  member_id    bigint not null references gloria.members (id) on delete cascade,
  event_id     bigint references gloria.events (id) on delete set null,
  title        text check (length(title) <= 80),
  part         text,
  started_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  open_seconds int not null default 0 check (open_seconds between 0 and 21600),
  play_seconds int not null default 0 check (play_seconds between 0 and 21600)
);
create index if not exists practice_logs_member_idx on gloria.practice_logs (member_id, started_at);

-- 하루 단위 대리 출석 위임: 그날(delegate_date)에만 해당 파트 출석을 체크할 수 있음
create table if not exists gloria.delegations (
  id            bigint generated always as identity primary key,
  delegate_date date   not null,
  part          text   not null check (part in ('soprano', 'alto', 'tenor', 'bass')),
  member_id     bigint not null references gloria.members (id) on delete cascade,
  created_by    text,
  created_at    timestamptz not null default now(),
  unique (delegate_date, part, member_id)
);
create index if not exists delegations_member_idx on gloria.delegations (member_id, delegate_date);

-- 홀드(장기 휴식): start_date 부터 return_date 전날까지 출석 명단·통계에서 제외. return_date = null 이면 복귀 미정
--  기록을 지우지 않으므로 복귀 후에도 쉰 기간은 출석률에 들어가지 않음. 로그인·연습곡은 홀드 중에도 그대로 사용
create table if not exists gloria.holds (
  id          bigint generated always as identity primary key,
  member_id   bigint not null references gloria.members (id) on delete cascade,
  start_date  date not null,
  return_date date,
  reason      text check (reason is null or length(reason) <= 200),  -- 민감할 수 있어 관리자에게만 보냄
  created_at  timestamptz not null default now(),
  constraint holds_dates_chk check (return_date is null or return_date > start_date)
);
create index if not exists holds_member_idx on gloria.holds (member_id, start_date);

-- 첫 화면의 말씀: 날짜마다 하나(성경구절 + 설교 요약). 로그인하지 않은 사람에게도 보임
--  sermon·body 는 HTML이 아니라 문단 목록(JSON)으로 저장: [{"t":"p|h|li","s":[["글", 굵게여부], …]}]
create table if not exists gloria.words (
  id           bigint generated always as identity primary key,
  word_date    date not null unique,
  verse        text not null check (length(btrim(verse)) between 1 and 3000),
  verse_ref    text not null check (length(btrim(verse_ref)) between 1 and 60),
  sermon_title text check (length(sermon_title) <= 80),
  sermon       jsonb not null default '[]'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 공지사항: 로그인한 사람에게만 보임
create table if not exists gloria.notices (
  id         bigint generated always as identity primary key,
  title      text not null check (length(btrim(title)) between 1 and 80),
  body       jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notices_created_idx on gloria.notices (created_at desc, id desc);

-- 대원 개인 로그인 세션은 member_id 를 가짐 (role = 'member' 또는 임원 역할)
alter table gloria.sessions
  add column if not exists member_id bigint references gloria.members (id) on delete cascade;

-- 예전 파트장 역할 PIN 폐지: 남은 PIN과 그 PIN으로 로그인된 기기만 정리
-- (관리자 PIN, 개인 PIN으로 로그인한 파트장은 그대로 유지)
delete from gloria.pins where role <> 'admin';
delete from gloria.sessions where member_id is null and role <> 'admin';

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
as $$ select case p when 'soprano' then 1 when 'alto' then 2 when 'tenor' then 3 when 'bass' then 4
                    when 'conductor' then 5 when 'accompanist' then 6 else 9 end $$;

-- 출석 체크 대상 파트인지(지휘자·반주자는 제외). 통계 쿼리 안에 펼쳐지도록 set 절 없이 둠
create or replace function gloria.takes_attendance(p_part text)
returns boolean language sql immutable
as $$ select p_part in ('soprano', 'alto', 'tenor', 'bass') $$;

create or replace function gloria.kind_order(k text)
returns int language sql immutable
set search_path = gloria, pg_temp
as $$ select case k when 'sunday_am' then 1 when 'sunday_pm' then 3 else 2 end $$;

-- 그 날짜에 홀드 중인지 (통계에서 수만 번 불리므로 set 절 없이 두어 쿼리 안에 펼쳐지게 함)
create or replace function gloria.on_hold(p_member_id bigint, p_date date)
returns boolean language sql stable
as $$
  select exists (select 1 from gloria.holds h
                  where h.member_id = p_member_id and h.start_date <= p_date
                    and (h.return_date is null or h.return_date > p_date))
$$;

-- 출석 기록이 없는 대원을 결석으로 셀 때가 되었는지: 지난 날짜는 항상, 오늘은 한 파트라도 체크를 시작한 뒤부터 네 파트 모두
-- (오늘 아직 시작하지 않은 연습 때문에 출석률이 미리 떨어지지 않게 함. on_hold 와 같은 이유로 set 절 없음)
drop function if exists gloria.counts_now(bigint, date, text);  -- 예전 기준(파트별)
create or replace function gloria.counts_now(p_event_id bigint, p_date date)
returns boolean language sql stable
as $$
  select p_date < gloria.today()
      or (p_date = gloria.today()
          and exists (select 1 from gloria.attendance a where a.event_id = p_event_id))
$$;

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
  if p_role = 'member' then
    -- 대원 개인 로그인은 본인 현황(gloria_my_*)만 볼 수 있음
    raise exception 'FORBIDDEN';
  end if;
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

-- 비상용 관리자 PIN 설정 (SQL Editor 에서 최초 설정 시 직접 호출: select gloria.set_pin('admin', '123456');)
create or replace function gloria.set_pin(p_role text, p_pin text)
returns text language plpgsql security definer
set search_path = gloria, pg_temp
as $$
begin
  -- 파트장은 역할 PIN 없이 개인 PIN + 임원 지정으로 로그인
  if p_role is distinct from 'admin' then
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

-- 요청한 기기의 IP (Supabase API 게이트웨이가 넘겨주는 헤더 기준)
create or replace function gloria.client_ip()
returns text language plpgsql stable
set search_path = gloria, pg_temp
as $$
declare h json;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    h := null;
  end;
  return coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip',
                  nullif(btrim(split_part(h ->> 'x-forwarded-for', ',', 1)), ''), 'unknown');
end $$;

-- 로그인 잠금 확인. 교회 와이파이처럼 여러 명이 같은 IP를 쓰므로
-- IP 기준은 넉넉하게(10분 30회), 역할/이름 기준으로 촘촘하게 제한
create or replace function gloria.login_locked(p_ip text, p_key text, p_key_limit int)
returns boolean language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_ip int; v_key int;
begin
  delete from gloria.login_attempts where attempted_at < now() - interval '1 day';
  delete from gloria.sessions where expires_at < now();
  select count(*) into v_ip from gloria.login_attempts
   where ip = p_ip and not success and attempted_at > now() - interval '10 minutes';
  select count(*) into v_key from gloria.login_attempts
   where role = p_key and not success and attempted_at > now() - interval '10 minutes';
  return v_ip >= 30 or v_key >= p_key_limit;
end $$;

-- 대원 개인 로그인 토큰 확인 → member_id
create or replace function gloria.auth_member(p_token uuid)
returns bigint language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint;
begin
  perform gloria.auth(p_token);
  select member_id into v_id from gloria.sessions where token = p_token;
  if v_id is null then
    raise exception 'FORBIDDEN';   -- 역할 PIN 로그인(개인 아님)
  end if;
  return v_id;
end $$;

-- 개인 로그인 세션의 역할: PIN 변경 전이거나 탈퇴했으면 'member', 아니면 임원 역할
create or replace function gloria.member_session_role(p_member_id bigint)
returns text language sql stable security definer
set search_path = gloria, pg_temp
as $$
  select case
           when coalesce(p.must_change, false) then 'member'
           when m.end_date is not null and m.end_date < gloria.today() then 'member'
           else coalesce(m.staff_role, 'member')
         end
    from gloria.members m left join gloria.member_pins p on p.member_id = m.id
   where m.id = p_member_id
$$;

-- 6자리 난수 PIN
create or replace function gloria.random_pin()
returns text language sql volatile
set search_path = gloria, pg_temp
as $$
  select lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0')
$$;

-- 대원 개인 PIN 설정. 이름이 같은 다른 대원과 같은 PIN은 허용하지 않음(로그인 구분 불가)
-- p_keep_token: 본인이 바꿀 때 지금 쓰는 로그인은 유지
-- p_must_change: 관리자가 정해 준 PIN이면 true (첫 로그인 때 변경 강제)
drop function if exists gloria.set_member_pin(bigint, text, uuid);
create or replace function gloria.set_member_pin(p_member_id bigint, p_pin text, p_keep_token uuid default null,
                                                 p_must_change boolean default false)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_name text;
begin
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'BAD_PIN_FORMAT';
  end if;
  select name into v_name from gloria.members where id = p_member_id;
  if v_name is null then
    raise exception 'NO_MEMBER';
  end if;
  if exists (
    select 1 from gloria.members m join gloria.member_pins p on p.member_id = m.id
     where m.id <> p_member_id and m.name = v_name
       and extensions.crypt(p_pin, p.pin_hash) = p.pin_hash) then
    raise exception 'PIN_IN_USE';
  end if;
  insert into gloria.member_pins (member_id, pin_hash, updated_at, must_change)
  values (p_member_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now(), p_must_change)
  on conflict (member_id) do update
    set pin_hash = excluded.pin_hash, updated_at = now(), must_change = excluded.must_change,
        kept_initial = false;
  delete from gloria.sessions
   where member_id = p_member_id and (p_keep_token is null or token <> p_keep_token);
end $$;

-- ---------------------------------------------------------------------
-- 공개 API 함수 (웹앱에서 RPC로 호출)
-- ---------------------------------------------------------------------

-- 비상용 관리자 로그인: 'admin' + PIN → 토큰 (파트장 역할 PIN 로그인은 폐지)
create or replace function public.gloria_login(p_role text, p_pin text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_ip text := gloria.client_ip();
  v_hash text;
  v_token uuid;
begin
  if p_role is distinct from 'admin' then
    return json_build_object('ok', false, 'error', 'BAD_ROLE');
  end if;

  -- 같은 역할로 10분 안에 10번 틀리면 잠금
  if gloria.login_locked(v_ip, left(p_role, 20), 10) then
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
  return json_build_object(
    'role', gloria.auth(p_token),
    'today', gloria.today(),
    'name', (select m.name from gloria.sessions s join gloria.members m on m.id = s.member_id
              where s.token = p_token),
    'part', (select m.part from gloria.sessions s join gloria.members m on m.id = s.member_id
              where s.token = p_token),
    'is_member', exists (select 1 from gloria.sessions s where s.token = p_token and s.member_id is not null),
    'must_change', coalesce((select p.must_change from gloria.sessions s
                               join gloria.member_pins p on p.member_id = s.member_id
                              where s.token = p_token), false),
    'can_keep_pin', true);   -- 화면이 [지금 PIN 그대로 사용하기] 버튼을 보여도 되는 서버라는 표시
end $$;

-- ===== 대원 개인용 =====

-- 대원 로그인: 이름 + 개인 PIN → 토큰 (본인 현황만 조회 가능)
create or replace function public.gloria_member_login(p_name text, p_pin text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_ip text := gloria.client_ip();
  v_name text := left(btrim(coalesce(p_name, '')), 30);
  v_key text := 'member:' || left(btrim(coalesce(p_name, '')), 30);
  v_id bigint;
  v_must boolean := false;
  v_role text;
  r record;
  v_token uuid;
begin
  -- 같은 이름으로 10분 안에 10번 틀리면 잠금
  if gloria.login_locked(v_ip, v_key, 10) then
    return json_build_object('ok', false, 'error', 'LOCKED');
  end if;

  if p_pin is not null and v_name <> '' then
    for r in
      select m.id, p.pin_hash, p.must_change from gloria.members m join gloria.member_pins p on p.member_id = m.id
       where m.name = v_name
    loop
      if extensions.crypt(p_pin, r.pin_hash) = r.pin_hash then
        v_id := r.id;
        v_must := r.must_change;
        exit;
      end if;
    end loop;
  end if;

  if v_id is null then
    insert into gloria.login_attempts (ip, role, success) values (v_ip, v_key, false);
    return json_build_object('ok', false, 'error', 'BAD_MEMBER_PIN');
  end if;

  insert into gloria.login_attempts (ip, role, success) values (v_ip, v_key, true);
  v_role := gloria.member_session_role(v_id);
  insert into gloria.sessions (role, member_id, expires_at)
  values (v_role, v_id, now() + interval '90 days')
  returning token into v_token;

  return json_build_object('ok', true, 'token', v_token, 'role', v_role, 'name', v_name,
                           'part', (select m.part from gloria.members m where m.id = v_id),
                           'is_member', true, 'must_change', v_must,
                           'can_keep_pin', true);
end $$;

-- 본인 출석 현황. 기록이 없으면 결석 (시작일 이전·탈퇴일 이후·홀드 기간·취소·미래 일정 제외)
-- + 같은 파트·전체 평균, 본인의 파트·전체 등수(다른 대원의 이름·기록은 내보내지 않음)
create or replace function public.gloria_my_status(p_token uuid, p_from date, p_to date)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint := gloria.auth_member(p_token);
  me gloria.members;
  v_to date;
  v_from date;
  result json;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 4000 then
    raise exception 'BAD_RANGE';
  end if;
  if exists (select 1 from gloria.member_pins where member_id = v_id and must_change) then
    raise exception 'PIN_CHANGE_REQUIRED';
  end if;
  select * into me from gloria.members where id = v_id;
  v_from := greatest(p_from, me.start_date);
  v_to := least(p_to, gloria.today(), coalesce(me.end_date, p_to));
  perform gloria.ensure_sundays(p_from, least(p_to, gloria.today()));

  with mine as (
    select e.id, e.event_date, e.kind, e.title, coalesce(a.present, false) as present
      from gloria.events e
      left join gloria.attendance a on a.event_id = e.id and a.member_id = me.id
     where not e.cancelled and e.event_date between v_from and v_to
       and gloria.takes_attendance(me.part)
       and not gloria.on_hold(me.id, e.event_date)
       and gloria.counts_now(e.id, e.event_date)
  ), all_elig as (
    select m.id as member_id, m.part, m.end_date, coalesce(a.present, false) as present
      from gloria.events e
      join gloria.members m on e.event_date >= m.start_date
                           and (m.end_date is null or e.event_date <= m.end_date)
      left join gloria.attendance a on a.event_id = e.id and a.member_id = m.id
     where not e.cancelled and e.event_date between v_from and v_to
       and gloria.takes_attendance(m.part)
       and not gloria.on_hold(m.id, e.event_date)
       and gloria.counts_now(e.id, e.event_date)
  ), rates as (
    -- 등수 대상: 이 기간에 대상 일정이 있는 대원 (이미 탈퇴한 대원은 본인 외 제외)
    select member_id, part,
           count(*) filter (where present)::numeric / count(*) as rate
      from all_elig
     where end_date is null or end_date >= gloria.today() or member_id = me.id
     group by member_id, part
  ), ranks as (
    -- 출석률이 같으면 같은 등수 (1, 2, 2, 4 …)
    select member_id,
           rank() over (partition by part order by rate desc) as part_rank,
           count(*) over (partition by part) as part_count,
           count(*) over (partition by part, rate) as part_same,
           rank() over (order by rate desc) as all_rank,
           count(*) over () as all_count,
           count(*) over (partition by rate) as all_same
      from rates
  )
  select json_build_object(
    'member', json_build_object('name', me.name, 'part', me.part,
                                'start_date', me.start_date, 'end_date', me.end_date),
    -- 지금 홀드 중이면 기간만 알려 줌(사유는 관리자 화면에만)
    'hold', (select json_build_object('start_date', h.start_date, 'return_date', h.return_date)
               from gloria.holds h
              where h.member_id = me.id and h.start_date <= gloria.today()
                and (h.return_date is null or h.return_date > gloria.today()) limit 1),
    'from', v_from,
    'to', v_to,
    'summary', (select json_build_object(
                  'eligible', count(*),
                  'present', count(*) filter (where present),
                  'absent', count(*) filter (where not present)) from mine),
    'part', (select json_build_object(
               'present', count(*) filter (where present),
               'absent', count(*) filter (where not present)) from all_elig where part = me.part),
    'overall', (select json_build_object(
                  'present', count(*) filter (where present),
                  'absent', count(*) filter (where not present)) from all_elig),
    -- 본인 등수만. 이 기간에 대상 일정이 없으면 null
    'rank', (select json_build_object(
               'part', part_rank, 'part_count', part_count, 'part_tied', part_same > 1,
               'all', all_rank, 'all_count', all_count, 'all_tied', all_same > 1)
               from ranks where member_id = me.id),
    'months', coalesce((
      select json_agg(row_to_json(t) order by t.month desc)
        from (select to_char(event_date, 'YYYY-MM') as month,
                     count(*) as eligible,
                     count(*) filter (where present) as present,
                     count(*) filter (where not present) as absent
                from mine group by 1) t), '[]'::json),
    'events', coalesce((
      select json_agg(json_build_object('event_date', event_date, 'kind', kind, 'title', title, 'present', present)
                      order by event_date desc, gloria.kind_order(kind) desc)
        from mine), '[]'::json)
  ) into result;
  return result;
end $$;

-- 본인 PIN 변경 (현재 PIN 확인 필요)
create or replace function public.gloria_my_change_pin(p_token uuid, p_old text, p_new text)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint := gloria.auth_member(p_token);
  v_hash text;
begin
  select pin_hash into v_hash from gloria.member_pins where member_id = v_id;
  if v_hash is null or p_old is null or extensions.crypt(p_old, v_hash) <> v_hash then
    raise exception 'BAD_OLD_PIN';
  end if;
  if p_new = p_old then
    raise exception 'SAME_PIN';
  end if;
  perform gloria.set_member_pin(v_id, p_new, p_token, false);
  -- 첫 변경이면 이제 임원 역할을 열어 줌
  update gloria.sessions set role = gloria.member_session_role(v_id) where token = p_token;
end $$;

-- 처음 받은 PIN을 바꾸지 않고 그대로 사용 (대원·임원 모두 가능)
create or replace function public.gloria_my_keep_pin(p_token uuid)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint := gloria.auth_member(p_token);
begin
  update gloria.member_pins set must_change = false, kept_initial = true
   where member_id = v_id and must_change;
  -- 임원이면 이제 임원 역할을 열어 줌
  update gloria.sessions set role = gloria.member_session_role(v_id) where token = p_token;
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
                       and gloria.takes_attendance(m.part)
                       and not gloria.on_hold(m.id, e.event_date)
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
    -- 파트장은 일정 날짜로부터 7일까지만 수정 가능, 관리자는 기한 없음
    'editable', (not ev.cancelled and ev.event_date <= gloria.today()
                 and (v_role = 'admin' or ev.event_date >= gloria.today() - 7)),
    'expired', (v_role <> 'admin' and ev.event_date < gloria.today() - 7),
    'members', coalesce((
      select json_agg(json_build_object('id', m.id, 'name', m.name, 'part', m.part, 'present', a.present)
                      order by gloria.part_order(m.part), m.name, m.id)
        from gloria.members m
        left join gloria.attendance a on a.event_id = ev.id and a.member_id = m.id
       where m.start_date <= ev.event_date
         and (m.end_date is null or m.end_date >= ev.event_date)
         and gloria.takes_attendance(m.part)
         and not gloria.on_hold(m.id, ev.event_date)
         and (v_part is null or m.part = v_part)
    ), '[]'::json));
end $$;

-- 출석 저장 공통 처리. p_part = null 이면 전체 파트, 아니면 그 파트 대원만 허용
create or replace function gloria.save_attendance_items(p_event_id bigint, p_items jsonb, p_part text, p_by text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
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
    if p_part is not null and m.part <> p_part then
      raise exception 'FORBIDDEN';
    end if;
    if m.start_date > ev.event_date or (m.end_date is not null and m.end_date < ev.event_date) then
      raise exception 'NOT_ACTIVE_MEMBER';
    end if;

    v_present := case jsonb_typeof(it -> 'present') when 'boolean' then (it ->> 'present')::boolean else null end;
    if not gloria.takes_attendance(m.part) then
      -- 파트를 지휘자·반주자로 바꾸기 전에 열어 둔 화면에서 온 기록은 저장하지 않음
      if v_present then
        raise exception 'NO_ATTENDANCE_PART';
      end if;
      continue;
    end if;
    if gloria.on_hold(m.id, ev.event_date) then
      -- 홀드 등록 전에 열어 둔 화면에서 온 자동 결석은 조용히 건너뛰고, 출석은 알려 줌
      if v_present then
        raise exception 'MEMBER_ON_HOLD';
      end if;
      continue;
    end if;
    if v_present is null then
      delete from gloria.attendance where event_id = ev.id and member_id = m.id;
    else
      insert into gloria.attendance (event_id, member_id, present, checked_by, updated_at)
      values (ev.id, m.id, v_present, p_by, now())
      on conflict (event_id, member_id)
      do update set present = excluded.present, checked_by = excluded.checked_by, updated_at = now();
    end if;
    v_saved := v_saved + 1;
  end loop;

  return json_build_object('saved', v_saved);
end $$;

-- 출석 저장: p_items = [{"member_id": 1, "present": true|false|null}, ...]
create or replace function public.gloria_save_attendance(p_token uuid, p_event_id bigint, p_items jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text := gloria.allowed_part(v_role, null);
  v_by text;
begin
  -- 파트장은 일정 날짜로부터 7일까지만 저장 가능(관리자는 기한 없음)
  if v_role <> 'admin' and exists (
      select 1 from gloria.events where id = p_event_id and event_date < gloria.today() - 7) then
    raise exception 'EDIT_EXPIRED';
  end if;
  -- 기록자: 개인 로그인이면 이름까지 남김(감사 추적)
  select v_role || coalesce(':' || m.name, '') into v_by
    from gloria.sessions s left join gloria.members m on m.id = s.member_id
   where s.token = p_token;
  return gloria.save_attendance_items(p_event_id, p_items, v_part, v_by);
end $$;

-- ===== 하루 단위 대리 출석 =====

-- 대리 지정 권한 확인: 관리자는 모든 파트, 파트장은 자기 파트만
create or replace function gloria.can_delegate(p_role text, p_part text)
returns void language plpgsql immutable
set search_path = gloria, pg_temp
as $$
begin
  if p_part is null or p_part not in ('soprano', 'alto', 'tenor', 'bass') then
    raise exception 'BAD_PART';
  end if;
  if p_role = 'admin' or p_role = p_part then
    return;
  end if;
  raise exception 'FORBIDDEN';
end $$;

-- 대리 지정 목록(오늘 이후) + 지정 가능한 대원(개인 PIN이 있는 활동 대원, 파트장에게는 자기 파트만)
create or replace function public.gloria_delegations(p_token uuid)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text := gloria.allowed_part(v_role, null);
begin
  return json_build_object(
    'items', coalesce((
      select json_agg(json_build_object('id', d.id, 'date', d.delegate_date, 'part', d.part,
                                        'member_id', m.id, 'name', m.name, 'member_part', m.part)
                      order by d.delegate_date, gloria.part_order(d.part), m.name)
        from gloria.delegations d join gloria.members m on m.id = d.member_id
       where d.delegate_date >= gloria.today()
         and (v_part is null or d.part = v_part)), '[]'::json),
    'candidates', coalesce((
      select json_agg(json_build_object('id', m.id, 'name', m.name, 'part', m.part)
                      order by gloria.part_order(m.part), m.name, m.id)
        from gloria.members m
       where (m.end_date is null or m.end_date >= gloria.today())
         and gloria.takes_attendance(m.part)
         and (v_part is null or m.part = v_part)
         and exists (select 1 from gloria.member_pins p where p.member_id = m.id)), '[]'::json));
end $$;

create or replace function public.gloria_delegation_add(p_token uuid, p_date date, p_part text, p_member_id bigint)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_id bigint;
  m gloria.members;
begin
  perform gloria.can_delegate(v_role, p_part);
  if p_date is null or p_date < gloria.today() or p_date > gloria.today() + 60 then
    raise exception 'BAD_DATE';
  end if;
  select * into m from gloria.members where id = p_member_id;
  if not found then
    raise exception 'NO_MEMBER';
  end if;
  -- 대리인은 그 파트 대원만 지정할 수 있음
  if m.part <> p_part then
    raise exception 'OTHER_PART_MEMBER';
  end if;
  if m.start_date > p_date or (m.end_date is not null and m.end_date < p_date) then
    raise exception 'NOT_ACTIVE_MEMBER';
  end if;
  if gloria.on_hold(m.id, p_date) then
    raise exception 'MEMBER_ON_HOLD';
  end if;
  if not exists (select 1 from gloria.member_pins where member_id = m.id) then
    raise exception 'NO_MEMBER_PIN';
  end if;
  insert into gloria.delegations (delegate_date, part, member_id, created_by)
  values (p_date, p_part, m.id, v_role)
  on conflict (delegate_date, part, member_id) do nothing
  returning id into v_id;
  return json_build_object('id', v_id);
end $$;

create or replace function public.gloria_delegation_delete(p_token uuid, p_id bigint)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text;
begin
  select part into v_part from gloria.delegations where id = p_id;
  if v_part is null then
    return;
  end if;
  perform gloria.can_delegate(v_role, v_part);
  delete from gloria.delegations where id = p_id;
end $$;

-- 대리인 본인: 오늘 맡은 파트와 오늘 일정
create or replace function public.gloria_my_delegations(p_token uuid)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint := gloria.auth_member(p_token);
begin
  if exists (select 1 from gloria.member_pins where member_id = v_id and must_change) then
    return json_build_object('parts', '[]'::json, 'events', '[]'::json);
  end if;
  perform gloria.ensure_sundays(gloria.today(), gloria.today());
  return json_build_object(
    'parts', coalesce((select json_agg(d.part order by gloria.part_order(d.part))
                         from gloria.delegations d
                        where d.member_id = v_id and d.delegate_date = gloria.today()), '[]'::json),
    'events', coalesce((select json_agg(json_build_object('id', e.id, 'event_date', e.event_date, 'kind', e.kind,
                                                          'title', e.title, 'cancelled', e.cancelled, 'memo', e.memo)
                                        order by gloria.kind_order(e.kind) desc, e.id desc)
                          from gloria.events e
                         where e.event_date = gloria.today()), '[]'::json));
end $$;

-- 대리 권한 확인: 오늘 일정 + 오늘 그 파트를 위임받았는지
create or replace function gloria.proxy_check(p_token uuid, p_event_id bigint, p_part text)
returns bigint language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint := gloria.auth_member(p_token);
  v_date date;
begin
  if exists (select 1 from gloria.member_pins where member_id = v_id and must_change) then
    raise exception 'PIN_CHANGE_REQUIRED';
  end if;
  select event_date into v_date from gloria.events where id = p_event_id;
  if v_date is null then
    raise exception 'NO_EVENT';
  end if;
  if v_date <> gloria.today() or not exists (
      select 1 from gloria.delegations
       where member_id = v_id and part = p_part and delegate_date = v_date) then
    raise exception 'NO_DELEGATION';
  end if;
  return v_id;
end $$;

create or replace function public.gloria_proxy_roster(p_token uuid, p_event_id bigint, p_part text)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare
  ev gloria.events;
begin
  perform gloria.proxy_check(p_token, p_event_id, p_part);
  select * into ev from gloria.events where id = p_event_id;
  return json_build_object(
    'event', json_build_object('id', ev.id, 'event_date', ev.event_date, 'kind', ev.kind,
                               'title', ev.title, 'cancelled', ev.cancelled, 'memo', ev.memo),
    'editable', not ev.cancelled,
    'members', coalesce((
      select json_agg(json_build_object('id', m.id, 'name', m.name, 'part', m.part, 'present', a.present)
                      order by m.name, m.id)
        from gloria.members m
        left join gloria.attendance a on a.event_id = ev.id and a.member_id = m.id
       where m.part = p_part
         and m.start_date <= ev.event_date
         and (m.end_date is null or m.end_date >= ev.event_date)
         and not gloria.on_hold(m.id, ev.event_date)
    ), '[]'::json));
end $$;

create or replace function public.gloria_proxy_save(p_token uuid, p_event_id bigint, p_part text, p_items jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint := gloria.proxy_check(p_token, p_event_id, p_part);
begin
  return gloria.save_attendance_items(p_event_id, p_items, p_part,
    'proxy:' || (select name from gloria.members where id = v_id));
end $$;

-- 출석률 통계 (개인별·파트별·월별). 기록이 없으면 결석. 시작일 이전·탈퇴일 이후·홀드 기간·취소된 일정·미래 일정은 제외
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
    select m.id as member_id, m.name, m.part, m.start_date, m.end_date, ev.event_date, coalesce(a.present, false) as present
      from gloria.members m
      join ev on ev.event_date >= m.start_date and (m.end_date is null or ev.event_date <= m.end_date)
      left join gloria.attendance a on a.event_id = ev.id and a.member_id = m.id
     where (v_part is null or m.part = v_part)
       and gloria.takes_attendance(m.part)
       and not gloria.on_hold(m.id, ev.event_date)
       and gloria.counts_now(ev.id, ev.event_date)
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
                 count(*) filter (where not present) as absent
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
                 count(*) filter (where not present) as absent
            from elig
           group by part
        ) t), '[]'::json),
    'months', coalesce((
      select json_agg(row_to_json(t) order by t.month, gloria.part_order(t.part))
        from (
          select to_char(event_date, 'YYYY-MM') as month, part,
                 count(*) as eligible,
                 count(*) filter (where present) as present,
                 count(*) filter (where not present) as absent
            from elig
           group by 1, 2
        ) t), '[]'::json)
  ) into result;

  return result;
end $$;

-- ===== 첫 화면: 말씀 · 공지사항 =====

-- 웹에디터 글 정리: 문단 종류(p·h·li)와 글·굵게만 남기고 나머지는 버림
create or replace function gloria.clean_blocks(p jsonb)
returns jsonb language plpgsql immutable
set search_path = gloria, pg_temp
as $$
declare v jsonb;
begin
  if p is null or p = 'null'::jsonb then
    return '[]'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'array' then
    raise exception 'BAD_BODY';
  end if;
  if exists (select 1 from jsonb_array_elements(p) b
              where jsonb_typeof(b) <> 'object' or coalesce(b->>'t', '') not in ('p', 'h', 'li')
                 or coalesce(jsonb_typeof(b->'s'), '') <> 'array') then
    raise exception 'BAD_BODY';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('t', x.b->>'t', 's', (
           select coalesce(jsonb_agg(jsonb_build_array(coalesce(y.s->>0, ''), coalesce(y.s->>1, '') = 'true') order by y.j), '[]'::jsonb)
             from jsonb_array_elements(x.b->'s') with ordinality y(s, j))) order by x.i), '[]'::jsonb)
    into v
    from jsonb_array_elements(p) with ordinality x(b, i);
  if jsonb_array_length(v) > 300 or length(v::text) > 30000 then
    raise exception 'BODY_TOO_LONG';
  end if;
  return v;
end $$;

-- 말씀 한 편 + 앞뒤 날짜. p_date 가 없으면 가장 최근 것. 로그인 없이도 볼 수 있음(토큰을 받지 않음)
create or replace function public.gloria_word(p_date date default null)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare w gloria.words; v_latest date;
begin
  select max(word_date) into v_latest from gloria.words;
  select * into w from gloria.words where word_date <= coalesce(p_date, v_latest) order by word_date desc limit 1;
  if w.id is null then
    select * into w from gloria.words order by word_date limit 1;
  end if;
  return json_build_object(
    'word', case when w.id is null then null else json_build_object(
      'id', w.id, 'word_date', w.word_date, 'verse', w.verse, 'verse_ref', w.verse_ref,
      'sermon_title', w.sermon_title, 'sermon', w.sermon) end,
    'latest', v_latest,
    'prev', (select max(word_date) from gloria.words where word_date < w.word_date),
    'next', (select min(word_date) from gloria.words where word_date > w.word_date));
end $$;

create or replace function public.gloria_word_save(
  p_token uuid, p_id bigint, p_date date, p_verse text, p_verse_ref text, p_sermon_title text, p_sermon jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint; v_sermon jsonb;
begin
  perform gloria.auth_admin(p_token);
  if p_date is null then
    raise exception 'BAD_DATE';
  end if;
  if nullif(btrim(p_verse), '') is null or nullif(btrim(p_verse_ref), '') is null then
    raise exception 'NO_VERSE';
  end if;
  v_sermon := gloria.clean_blocks(p_sermon);
  if p_id is null then
    insert into gloria.words (word_date, verse, verse_ref, sermon_title, sermon)
    values (p_date, btrim(p_verse), btrim(p_verse_ref), nullif(btrim(p_sermon_title), ''), v_sermon)
    returning id into v_id;
  else
    update gloria.words
       set word_date = p_date, verse = btrim(p_verse), verse_ref = btrim(p_verse_ref),
           sermon_title = nullif(btrim(p_sermon_title), ''), sermon = v_sermon, updated_at = now()
     where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'NO_WORD';
    end if;
  end if;
  return json_build_object('id', v_id);
exception when unique_violation then
  raise exception 'DUPLICATE_WORD_DATE';
end $$;

create or replace function public.gloria_word_delete(p_token uuid, p_id bigint)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  delete from gloria.words where id = p_id;
  return json_build_object('ok', true);
end $$;

-- 공지 목록(최근 것부터, 로그인한 누구나)
create or replace function public.gloria_notices(p_token uuid, p_limit int default 3)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth(p_token);
  return json_build_object(
    'total', (select count(*) from gloria.notices),
    'items', coalesce((select json_agg(json_build_object('id', n.id, 'title', n.title, 'body', n.body,
                                'date', (n.created_at at time zone 'Asia/Seoul')::date) order by n.created_at desc, n.id desc)
                         from (select * from gloria.notices order by created_at desc, id desc
                                limit least(greatest(coalesce(p_limit, 3), 1), 200)) n), '[]'::json));
end $$;

create or replace function public.gloria_notice_save(p_token uuid, p_id bigint, p_title text, p_body jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint; v_body jsonb;
begin
  perform gloria.auth_admin(p_token);
  if nullif(btrim(p_title), '') is null then
    raise exception 'NO_TITLE';
  end if;
  v_body := gloria.clean_blocks(p_body);
  if p_id is null then
    insert into gloria.notices (title, body) values (btrim(p_title), v_body) returning id into v_id;
  else
    update gloria.notices set title = btrim(p_title), body = v_body, updated_at = now()
     where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'NO_NOTICE';
    end if;
  end if;
  return json_build_object('id', v_id);
end $$;

create or replace function public.gloria_notice_delete(p_token uuid, p_id bigint)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  delete from gloria.notices where id = p_id;
  return json_build_object('ok', true);
end $$;

-- ===== 연습곡 · 찬양곡집 =====

-- 유튜브와 악보 출판사 연습 페이지(유빌라테·중앙아트) 주소만 허용(다른 사이트·스크립트 링크 차단). http는 https로 바꿈. 빈 값은 null
create or replace function gloria.clean_url(p text)
returns text language plpgsql immutable
set search_path = gloria, pg_temp
as $$
declare v text := nullif(btrim(coalesce(p, '')), '');
begin
  if v is null then
    return null;
  end if;
  v := regexp_replace(v, '^http://', 'https://', 'i');
  if v !~* '^https://(([a-z0-9-]+\.)?(youtube\.com|youtu\.be)|jubil(2018)?\.cafe24\.com|((www|m)\.)?joongangart\.kr)/[^\s<>"'']*$' or length(v) > 300 then
    raise exception 'BAD_URL';
  end if;
  return v;
end $$;

-- 곡집·비고 항목 목록 (로그인한 누구나 조회)
create or replace function public.gloria_song_options(p_token uuid)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth(p_token);
  return json_build_object(
    'song_title', true,   -- 화면에서 '찬양 제목' 칸을 켜는 표시
    'songbooks', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'active', active)
                                           order by active desc, created_at desc, id desc)
                             from gloria.songbooks), '[]'::json),
    'notes', coalesce((select json_agg(json_build_object('id', id, 'label', label, 'active', active)
                                       order by sort, id)
                         from gloria.note_items), '[]'::json));
end $$;

create or replace function public.gloria_songbook_save(p_token uuid, p_id bigint, p_name text, p_active boolean)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint;
begin
  perform gloria.auth_admin(p_token);
  if p_id is null then
    insert into gloria.songbooks (name, active) values (btrim(p_name), coalesce(p_active, true))
    returning id into v_id;
  else
    update gloria.songbooks set name = btrim(p_name), active = coalesce(p_active, active)
     where id = p_id returning id into v_id;
  end if;
  return json_build_object('id', v_id);
exception when unique_violation then
  raise exception 'DUPLICATE_NAME';
end $$;

create or replace function public.gloria_note_item_save(p_token uuid, p_id bigint, p_label text, p_active boolean)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint;
begin
  perform gloria.auth_admin(p_token);
  if p_id is null then
    insert into gloria.note_items (label, sort, active)
    values (btrim(p_label), coalesce((select max(sort) from gloria.note_items), 0) + 10, coalesce(p_active, true))
    returning id into v_id;
  else
    update gloria.note_items set label = btrim(p_label), active = coalesce(p_active, active)
     where id = p_id returning id into v_id;
  end if;
  return json_build_object('id', v_id);
exception when unique_violation then
  raise exception 'DUPLICATE_NAME';
end $$;

-- 일정의 연습곡 전체 저장(교체): p_items = [{"songbook_id":1} | {"hymn_no":100,"note":"1절, 2절"}, + title, url_all, urls{soprano..}]
create or replace function public.gloria_event_songs_save(p_token uuid, p_event_id bigint, p_items jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  it jsonb;
  i int := 0;
begin
  perform gloria.auth_admin(p_token);
  if not exists (select 1 from gloria.events where id = p_event_id) then
    raise exception 'NO_EVENT';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 20 then
    raise exception 'BAD_ITEMS';
  end if;
  delete from gloria.event_songs where event_id = p_event_id;
  for it in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    insert into gloria.event_songs (event_id, sort, songbook_id, title, hymn_no, note,
                                    url_all, url_soprano, url_alto, url_tenor, url_bass)
    values (p_event_id, i,
            nullif(it ->> 'songbook_id', '')::bigint,
            nullif(btrim(coalesce(it ->> 'title', '')), ''),
            nullif(it ->> 'hymn_no', '')::int,
            nullif(btrim(coalesce(it ->> 'note', '')), ''),
            gloria.clean_url(it ->> 'url_all'),
            gloria.clean_url(it -> 'urls' ->> 'soprano'),
            gloria.clean_url(it -> 'urls' ->> 'alto'),
            gloria.clean_url(it -> 'urls' ->> 'tenor'),
            gloria.clean_url(it -> 'urls' ->> 'bass'));
  end loop;
  return json_build_object('saved', i);
exception
  when check_violation then raise exception 'BAD_SONG';
  when foreign_key_violation then raise exception 'BAD_SONG';
end $$;

-- 기간 내 일정별 연습곡 (로그인한 누구나). my_part = 개인 로그인은 본인 파트, 파트장은 그 파트
create or replace function public.gloria_songs(p_token uuid, p_from date, p_to date)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'BAD_RANGE';
  end if;
  perform gloria.ensure_sundays(p_from, p_to);
  -- 지휘자·반주자는 '내 파트'가 없음(null) → 화면에서 모든 파트 음원을 보여 줌
  select case when gloria.takes_attendance(m.part) then m.part end into v_part from gloria.sessions s join gloria.members m on m.id = s.member_id
   where s.token = p_token;
  if v_part is null and v_role in ('soprano', 'alto', 'tenor', 'bass') then
    v_part := v_role;
  end if;
  return json_build_object(
    'my_part', v_part,
    'events', coalesce((
      select json_agg(json_build_object(
               'id', e.id, 'event_date', e.event_date, 'kind', e.kind, 'title', e.title, 'cancelled', e.cancelled,
               'songs', coalesce((
                 select json_agg(json_build_object(
                          'songbook_id', es.songbook_id, 'songbook', sb.name, 'title', es.title, 'hymn_no', es.hymn_no, 'note', es.note,
                          'url_all', es.url_all,
                          'urls', json_strip_nulls(json_build_object('soprano', es.url_soprano, 'alto', es.url_alto,
                                                                     'tenor', es.url_tenor, 'bass', es.url_bass)))
                        order by es.sort)
                   from gloria.event_songs es left join gloria.songbooks sb on sb.id = es.songbook_id
                  where es.event_id = e.id), '[]'::json))
             order by e.event_date, gloria.kind_order(e.kind), e.id)
        from gloria.events e
       where e.event_date between p_from and p_to), '[]'::json));
end $$;

-- ===== 연습 기록 =====

-- 영상 창을 열 때: 개인 로그인(대원)만 기록, 역할 PIN 로그인이면 null
create or replace function public.gloria_practice_start(p_token uuid, p_event_id bigint, p_title text, p_part text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_mid bigint;
  v_id bigint;
begin
  perform gloria.auth(p_token);
  select member_id into v_mid from gloria.sessions where token = p_token;
  if v_mid is null then
    return json_build_object('id', null);
  end if;
  insert into gloria.practice_logs (member_id, event_id, title, part)
  values (v_mid, (select id from gloria.events where id = p_event_id), left(p_title, 80),
          case when p_part in ('soprano', 'alto', 'tenor', 'bass') then p_part else 'all' end)
  returning id into v_id;
  return json_build_object('id', v_id);
end $$;

-- 열어 둔 시간·재생 시간 갱신(본인 기록만, 값은 늘어나기만 함, 최대 6시간)
create or replace function public.gloria_practice_update(p_token uuid, p_id bigint, p_open int, p_play int)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare v_mid bigint;
begin
  perform gloria.auth(p_token);
  select member_id into v_mid from gloria.sessions where token = p_token;
  update gloria.practice_logs
     set open_seconds = greatest(open_seconds, least(coalesce(p_open, 0), 21600)),
         play_seconds = greatest(play_seconds, least(coalesce(p_play, 0), coalesce(p_open, 0), 21600)),
         updated_at = now()
   where id = p_id and member_id = v_mid and started_at > now() - interval '12 hours';
end $$;

-- 연습 통계 (익명): 개인 이름·개인별 수치는 절대 내보내지 않고 파트·전체·곡별 합계만
--  연습 독려를 위해 로그인한 모든 사람(대원 포함)이 전체·파트별 통계를 볼 수 있음
--  인원이 3명 미만인 묶음은 개인이 드러날 수 있어 수치를 숨김
create or replace function public.gloria_practice_stats(p_token uuid, p_from date, p_to date, p_part text)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare
  v_role text := gloria.auth(p_token);
  v_part text := p_part;
  k constant int := 3;
begin
  if v_part is not null and v_part not in ('soprano', 'alto', 'tenor', 'bass') then
    raise exception 'BAD_PART';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'BAD_RANGE';
  end if;
  return (
    with mem as (
      select m.id, m.part from gloria.members m
       where (m.end_date is null or m.end_date >= p_from) and m.start_date <= p_to
         and gloria.takes_attendance(m.part)   -- 지휘자·반주자는 1~2명이라 합계에 넣으면 개인이 드러날 수 있음
         and (v_part is null or m.part = v_part)
    ), logs as (
      select l.* from gloria.practice_logs l join mem on mem.id = l.member_id
       where (l.started_at at time zone 'Asia/Seoul')::date between p_from and p_to
    ), per as (   -- 개인별 합계(내부 계산용, 밖으로 내보내지 않음)
      select mem.id, mem.part, count(l.id) as clicks,
             coalesce(sum(l.open_seconds), 0) as open_s, coalesce(sum(l.play_seconds), 0) as play_s
        from mem left join logs l on l.member_id = mem.id
       group by mem.id, mem.part
    ), grp as (
      select part, count(*) as members, count(*) filter (where clicks > 0) as practiced,
             sum(clicks) as clicks, sum(open_s) as open_s, sum(play_s) as play_s
        from per group by part
    )
    select json_build_object(
      'min_group', k,
      'total', (select json_build_object(
                  'members', count(*), 'hidden', count(*) < k,
                  'practiced', case when count(*) >= k then count(*) filter (where clicks > 0) end,
                  'clicks', case when count(*) >= k then sum(clicks) end,
                  'open_seconds', case when count(*) >= k then sum(open_s) end,
                  'play_seconds', case when count(*) >= k then sum(play_s) end) from per),
      'parts', coalesce((select json_agg(json_build_object(
                  'part', part, 'members', members, 'hidden', members < k,
                  'practiced', case when members >= k then practiced end,
                  'clicks', case when members >= k then clicks end,
                  'open_seconds', case when members >= k then open_s end,
                  'play_seconds', case when members >= k then play_s end)
                order by gloria.part_order(part)) from grp), '[]'::json),
      -- 연습 시간 분포: 몇 명이 어느 구간인지(이름 없음)
      'buckets', (select case when count(*) < k then null else json_build_object(
                    'none', count(*) filter (where open_s = 0),
                    'lt30', count(*) filter (where open_s > 0 and open_s < 1800),
                    'lt60', count(*) filter (where open_s >= 1800 and open_s < 3600),
                    'ge60', count(*) filter (where open_s >= 3600)) end from per),
      -- 곡별 합계: 많이 연습한 곡 (연습한 사람이 3명 이상인 곡만)
      'songs', coalesce((select json_agg(row_to_json(t) order by t.open_seconds desc)
                  from (select title, count(*) as clicks, count(distinct member_id) as people,
                               sum(open_seconds) as open_seconds
                          from logs group by title having count(distinct member_id) >= k
                         order by sum(open_seconds) desc limit 10) t), '[]'::json)));
end $$;

-- 본인 연습 기록 합계
create or replace function public.gloria_my_practice(p_token uuid, p_from date, p_to date)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
declare v_id bigint := gloria.auth_member(p_token);
begin
  return (select json_build_object('clicks', count(*), 'open_seconds', coalesce(sum(open_seconds), 0),
                                   'play_seconds', coalesce(sum(play_seconds), 0))
            from gloria.practice_logs
           where member_id = v_id
             and (started_at at time zone 'Asia/Seoul')::date between p_from and p_to);
end $$;

-- ===== 관리자 전용: 대원 관리 =====

create or replace function public.gloria_members(p_token uuid)
returns json language plpgsql stable security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  return coalesce((
    select json_agg(json_build_object('id', m.id, 'name', m.name, 'part', m.part, 'start_date', m.start_date,
                                      'end_date', m.end_date, 'memo', m.memo, 'staff_role', m.staff_role,
                                      'has_pin', exists (select 1 from gloria.member_pins p where p.member_id = m.id),
                                      'must_change', exists (select 1 from gloria.member_pins p
                                                              where p.member_id = m.id and p.must_change),
                                      'kept_pin', exists (select 1 from gloria.member_pins p
                                                           where p.member_id = m.id and p.kept_initial),
                                      'holds', coalesce((
                                        select json_agg(json_build_object('id', h.id, 'start_date', h.start_date,
                                                                          'return_date', h.return_date, 'reason', h.reason)
                                                        order by h.start_date desc)
                                          from gloria.holds h where h.member_id = m.id), '[]'::json))
                    order by gloria.part_order(m.part), m.name, m.id)
      from gloria.members m), '[]'::json);
end $$;

-- 대원 개인 PIN 발급(재발급): 6자리 난수를 만들어 한 번만 보여줌
--  p_member_ids = null 이면 활동 중이면서 PIN이 없는 대원 전체
create or replace function public.gloria_member_pin_issue(p_token uuid, p_member_ids bigint[])
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  r record;
  v_pin text;
  v_try int;
  v_out jsonb := '[]'::jsonb;
begin
  perform gloria.auth_admin(p_token);
  if p_member_ids is not null and cardinality(p_member_ids) > 300 then
    raise exception 'BAD_ITEMS';
  end if;
  for r in
    select m.id, m.name, m.part from gloria.members m
     where (p_member_ids is not null and m.id = any (p_member_ids))
        or (p_member_ids is null
            and (m.end_date is null or m.end_date >= gloria.today())
            and not exists (select 1 from gloria.member_pins p where p.member_id = m.id))
     order by gloria.part_order(m.part), m.name, m.id
  loop
    v_try := 0;
    loop
      v_try := v_try + 1;
      v_pin := gloria.random_pin();
      begin
        perform gloria.set_member_pin(r.id, v_pin, null, true);
        exit;
      exception when raise_exception then
        if v_try >= 5 then raise; end if;   -- 동명이인과 우연히 겹치면 다시 생성
      end;
    end loop;
    v_out := v_out || jsonb_build_object('id', r.id, 'name', r.name, 'part', r.part, 'pin', v_pin);
  end loop;
  return v_out::json;
end $$;

-- 초기 PIN 지정(예: 전화번호 뒷 4자리): p_items = [{"id":1,"pin":"1234"}, ...]
--  지정한 PIN은 첫 로그인 때 본인이 바꾸거나 그대로 쓰기를 고름. 전화번호 자체는 저장하지 않음
create or replace function public.gloria_member_pins_set(p_token uuid, p_items jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  r jsonb;
  n int := 0;
  v_failed jsonb := '[]'::jsonb;
begin
  perform gloria.auth_admin(p_token);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 300 then
    raise exception 'BAD_ITEMS';
  end if;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      perform gloria.set_member_pin((r ->> 'id')::bigint, r ->> 'pin', null, true);
      n := n + 1;
    exception when raise_exception then
      v_failed := v_failed || jsonb_build_object(
        'id', r ->> 'id',
        'name', (select name from gloria.members where id = (r ->> 'id')::bigint),
        'error', sqlerrm);
    end;
  end loop;
  return json_build_object('saved', n, 'failed', v_failed);
end $$;

drop function if exists public.gloria_member_save(uuid, bigint, text, text, date, date, text);
create or replace function public.gloria_member_save(
  p_token uuid, p_id bigint, p_name text, p_part text, p_start date, p_end date, p_memo text,
  p_staff_role text default null)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint;
  v_role text := nullif(p_staff_role, '');
begin
  perform gloria.auth_admin(p_token);
  if v_role is not null and v_role not in ('soprano', 'alto', 'tenor', 'bass', 'admin') then
    raise exception 'BAD_ROLE';
  end if;
  if p_id is null then
    insert into gloria.members (name, part, start_date, end_date, memo, staff_role)
    values (btrim(p_name), p_part, coalesce(p_start, gloria.today()), p_end, nullif(btrim(p_memo), ''), v_role)
    returning id into v_id;
  else
    update gloria.members
       set name = btrim(p_name), part = p_part, start_date = coalesce(p_start, start_date),
           end_date = p_end, memo = nullif(btrim(p_memo), ''), staff_role = v_role
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'NO_MEMBER';
    end if;
    -- 임원 지정·해제, 탈퇴일 변경을 이미 로그인된 기기에도 바로 반영
    update gloria.sessions set role = gloria.member_session_role(v_id) where member_id = v_id;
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

-- 홀드 등록(p_id = null)·수정. p_return = 다시 나오는 날(미정이면 null)
create or replace function public.gloria_hold_save(
  p_token uuid, p_id bigint, p_member_id bigint, p_start date, p_return date, p_reason text)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  v_id bigint;
begin
  perform gloria.auth_admin(p_token);
  if p_start is null then
    raise exception 'BAD_DATE';
  end if;
  if p_return is not null and p_return <= p_start then
    raise exception 'BAD_HOLD_DATES';
  end if;
  -- 같은 대원의 홀드가 동시에 저장되어 겹치지 않도록 대원 행을 잠금
  perform 1 from gloria.members where id = p_member_id for update;
  if not found then
    raise exception 'NO_MEMBER';
  end if;
  if exists (select 1 from gloria.holds h
              where h.member_id = p_member_id and h.id is distinct from p_id
                and daterange(h.start_date, h.return_date) && daterange(p_start, p_return)) then
    raise exception 'HOLD_OVERLAP';
  end if;
  if p_id is null then
    insert into gloria.holds (member_id, start_date, return_date, reason)
    values (p_member_id, p_start, p_return, nullif(btrim(p_reason), ''))
    returning id into v_id;
  else
    update gloria.holds
       set start_date = p_start, return_date = p_return, reason = nullif(btrim(p_reason), '')
     where id = p_id and member_id = p_member_id
    returning id into v_id;
    if v_id is null then
      raise exception 'NO_HOLD';
    end if;
  end if;
  return json_build_object('id', v_id);
end $$;

-- 홀드 기록 삭제(잘못 등록한 경우). 삭제하면 그 기간이 다시 출석 대상이 됨
create or replace function public.gloria_hold_delete(p_token uuid, p_id bigint)
returns void language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
begin
  perform gloria.auth_admin(p_token);
  delete from gloria.holds where id = p_id;
end $$;

-- 일괄 등록: p_rows = [{"name":"홍길동","part":"tenor","start_date":"2026-01-01"}, ...]
create or replace function public.gloria_members_import(p_token uuid, p_rows jsonb)
returns json language plpgsql volatile security definer
set search_path = gloria, pg_temp
as $$
declare
  r jsonb;
  n int := 0;
  v_id bigint;
  v_failed jsonb := '[]'::jsonb;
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
            nullif(btrim(r ->> 'memo'), ''))
    returning id into v_id;
    n := n + 1;
    -- 초기 PIN(예: 전화번호 뒷 4자리)이 있으면 함께 설정. 전화번호 자체는 저장하지 않음
    if nullif(r ->> 'pin', '') is not null then
      begin
        perform gloria.set_member_pin(v_id, r ->> 'pin', null, true);
      exception when raise_exception then
        v_failed := v_failed || jsonb_build_object('id', v_id, 'name', btrim(r ->> 'name'), 'error', sqlerrm);
      end;
    end if;
  end loop;
  return json_build_object('inserted', n, 'pin_failed', v_failed);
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
