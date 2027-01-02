/* 세한교회 글로리아 찬양대 출석체크 웹앱
 * - 데이터는 Supabase 의 public.gloria_* 함수(RPC)로만 주고받습니다.
 * - 명단·PIN 등 개인정보는 이 코드에 들어 있지 않습니다.
 */
'use strict';

(() => {
  const CFG = window.GLORIA_CONFIG || {};
  const PARTS = [['soprano', '소프라노'], ['alto', '알토'], ['tenor', '테너'], ['bass', '베이스']];
  // 파트가 없는 분들: 등록·로그인·연습곡은 되고, 출석 체크와 통계에서는 빠짐
  const NO_ATTEND = [['conductor', '지휘자'], ['accompanist', '반주자']];
  const ALL_PARTS = [...PARTS, ...NO_ATTEND];
  const PART_NAME = Object.fromEntries(ALL_PARTS);
  const takesAttendance = (part) => !NO_ATTEND.some(([k]) => k === part);
  const ROLE_NAME = { ...PART_NAME, admin: '관리자' };
  // 임원 지정용 이름
  const STAFF_ROLE_NAME = {
    soprano: '소프라노 파트장', alto: '알토 파트장', tenor: '테너 파트장', bass: '베이스 파트장', admin: '관리자 (지휘자·총무)',
  };
  const PART_ALIAS = {
    '소프라노': 'soprano', '소프': 'soprano', s: 'soprano', soprano: 'soprano',
    '알토': 'alto', a: 'alto', alto: 'alto',
    '테너': 'tenor', t: 'tenor', tenor: 'tenor',
    '베이스': 'bass', b: 'bass', bass: 'bass',
    '지휘자': 'conductor', '지휘': 'conductor', conductor: 'conductor',
    '반주자': 'accompanist', '반주': 'accompanist', accompanist: 'accompanist',
  };
  const SPECIAL_PRESETS = ['새벽예배', '금요예배', '성탄예배', '송구영신예배', '부흥회', '특별연습'];
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const STORE_KEY = 'gloria.session.v1';
  const WORD_KEY = 'gloria.word.latest';   // 앱을 열 때 [말씀] 탭이 늦게 나타나지 않게 기억

  const ERR = {
    AUTH_REQUIRED: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
    ADMIN_ONLY: '관리자만 사용할 수 있는 기능입니다.',
    FORBIDDEN: '권한이 없습니다.',
    EVENT_CANCELLED: '취소된 일정에는 출석을 기록할 수 없습니다.',
    FUTURE_EVENT: '아직 진행되지 않은 일정입니다.',
    NOT_ACTIVE_MEMBER: '이 일정 날짜에 활동 중인 대원이 아닙니다.',
    MEMBER_ON_HOLD: '이 날짜에 홀드 중인 대원입니다. 다시 나오셨다면 관리자가 대원 탭에서 복귀 처리를 해 주세요.',
    NO_ATTENDANCE_PART: '지휘자·반주자는 출석 체크 대상이 아닙니다. 화면을 새로 열어 주세요.',
    HOLD_OVERLAP: '이미 등록된 홀드 기간과 겹칩니다. 기존 홀드를 수정해 주세요.',
    BAD_HOLD_DATES: '복귀일은 홀드 시작일보다 뒤여야 합니다.',
    NO_HOLD: '홀드 기록을 찾을 수 없습니다.',
    NO_EVENT: '일정을 찾을 수 없습니다.',
    NO_MEMBER: '대원을 찾을 수 없습니다.',
    ONLY_SPECIAL: '주일 정기 연습은 삭제할 수 없습니다. 대신 "취소"를 사용하세요.',
    BAD_PIN_FORMAT: 'PIN은 숫자 4~8자리여야 합니다.',
    BAD_RANGE: '기간이 올바르지 않습니다.',
    BAD_ITEMS: '입력 데이터가 올바르지 않습니다.',
    BAD_DATE: '날짜를 입력해 주세요.',
    BAD_PART: '파트가 올바르지 않습니다.',
    BAD_ROLE: '역할이 올바르지 않습니다.',
    BAD_PIN: 'PIN이 올바르지 않습니다.',
    LOCKED: '로그인 실패가 많아 잠시 잠겼습니다. 10분 후 다시 시도해 주세요.',
    BAD_MEMBER_PIN: '이름 또는 개인 PIN이 올바르지 않습니다.',
    BAD_OLD_PIN: '현재 PIN이 올바르지 않습니다.',
    PIN_IN_USE: '사용할 수 없는 PIN입니다. 다른 숫자로 정해 주세요.',
    PIN_CHANGE_REQUIRED: '처음 받은 PIN을 먼저 바꿔 주세요.',
    SAME_PIN: '새 PIN은 지금 PIN과 달라야 합니다.',
    EDIT_EXPIRED: '일정 날짜로부터 7일이 지나 파트장은 수정할 수 없습니다. 지휘자·총무에게 요청하세요.',
    BAD_URL: '유튜브, 유빌라테, 중앙아트 연습 페이지 주소만 넣을 수 있습니다.',
    BAD_SONG: '곡집을 고르거나 찬송가 장수를 입력해 주세요.',
    NO_VERSE: '성경구절과 어디 말씀인지를 입력해 주세요.',
    DUPLICATE_WORD_DATE: '그 날짜의 말씀이 이미 있습니다. 화살표로 찾아 [이 말씀 고치기]를 누르세요.',
    NO_WORD: '말씀을 찾을 수 없습니다. 화면을 새로 열어 주세요.',
    NO_NOTICE: '공지를 찾을 수 없습니다. 화면을 새로 열어 주세요.',
    NO_TITLE: '제목을 입력해 주세요.',
    BAD_BODY: '글 내용을 읽지 못했습니다. 다시 입력해 주세요.',
    BODY_TOO_LONG: '글이 너무 깁니다. 조금 줄여 주세요.',
    DUPLICATE_NAME: '이미 있는 이름입니다.',
    NO_DELEGATION: '오늘 이 파트의 대리 체크 권한이 없습니다.',
    NO_MEMBER_PIN: '개인 PIN이 없는 대원은 대리인으로 지정할 수 없습니다.',
    OTHER_PART_MEMBER: '대리인은 같은 파트 대원만 지정할 수 있습니다.',
  };
  // 초기 PIN 지정 실패 사유(짧게)
  const PIN_FAIL = {
    PIN_IN_USE: '같은 이름의 대원과 PIN이 겹침',
    BAD_PIN_FORMAT: '숫자 4~8자리가 아님',
    NO_MEMBER: '대원 없음',
  };

  // ------------------------------------------------------------------
  // 상태
  // ------------------------------------------------------------------
  const S = {
    token: null,
    role: null,
    tab: 'check',
    // 출석체크
    events: [],
    eventId: null,
    part: null,          // 관리자: null = 전체
    roster: null,
    draft: new Map(),    // member_id -> true/false/null (변경분)
    // 통계
    statPreset: 'term',
    statFrom: null,
    statTo: null,
    statPart: null,
    statSort: 'part',
    // 대원 개인
    name: null,
    mustChange: false,   // 관리자가 정해 준 PIN → 바꾸기 전에는 [내 정보]만 사용
    canKeepPin: false,   // 서버가 [지금 PIN 그대로 사용하기]를 지원하면 true (schema.sql 실행 전에는 버튼을 숨김)
    isMember: false,     // 개인 PIN 로그인(대원·임원)이면 true → [내 출석]·[내 정보] 사용
    selfPart: null,      // 본인 파트(지휘자·반주자면 [내 출석]을 숨김)
    proxyParts: [],      // 오늘 대리 체크를 맡은 파트
    proxyEvents: [],
    proxyPart: null,
    myPreset: 'term',
    // 대원
    memberPart: null,
    memberShowEnded: false,
    memberQuery: '',
    // 일정
    month: null,
    // 연습곡
    songPast: false,
    // 말씀 첫 화면
    hasWords: false,     // 서버에 말씀 기능이 있으면 true (schema.sql 실행 전에는 탭을 숨기고 연습곡부터 보여 줌)
    wordLatest: null,    // 가장 최근 말씀 날짜
    wordDate: null,      // 보고 있는 날짜(null = 최신)
    notices: null,
    noticeOpen: undefined,   // 펼친 공지(undefined = 처음에는 가장 최근 공지, null = 모두 접음)
    noticeLimit: 5,
  };

  // ------------------------------------------------------------------
  // 유틸
  // ------------------------------------------------------------------
  const $ = (sel) => document.querySelector(sel);

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : String(c));
    }
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    return el;
  }

  // 선으로 그린 아이콘(글자색을 따라감). 휴대폰마다 모양이 다른 이모지 대신 사용
  const ICONS = {
    check: 'M4 12.5l5 5L20 6.5',
    chart: 'M5 20v-7M12 20V4M19 20v-11',
    swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
    song: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.7-5.5 6.5-5.5s6.5 1.9 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.9c2.2.7 3.5 2.4 3.5 5.1',
    calendar: 'M4 6h16v14H4zM4 10.5h16M8 3v5M16 3v5',
    gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M19 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM11 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6',
    card: 'M3 6h18v12H3zM7 10.5h4M7 14h8',
    play: 'M7 4.5v15l12-7.5z',
    book: 'M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14',
    tag: 'M3 4v8l9 9 8-8-9-9zM7.5 8.5h.01',
    copy: 'M8 8h12v13H8zM16 8V3H4v13h4',
    left: 'M15 5l-7 7 7 7',
    right: 'M9 5l7 7-7 7',
    down: 'M6 9l6 6 6-6',
    plus: 'M12 5v14M5 12h14',
    edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
    list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
    undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3',
    phone: 'M7 2.5h10v19H7zM11 18h2',
  };
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', `ico ico-${name}`);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
  const today = () => ymd(new Date());
  const fmtDate = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`; };
  const fmtDateLong = (s) => { const d = parseYmd(s); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };
  const monthStart = (s) => s.slice(0, 7) + '-01';
  const monthEnd = (s) => { const d = parseYmd(monthStart(s)); d.setMonth(d.getMonth() + 1); d.setDate(0); return ymd(d); };
  // 찬양대 1년: 11월 1일 ~ 다음 해 10월 31일
  const termRange = (s) => { const y = Number(s.slice(0, 4)) - (s.slice(5, 7) < '11' ? 1 : 0); return [`${y}-11-01`, `${y + 1}-10-31`]; };
  const addMonths = (s, n) => { const d = parseYmd(monthStart(s)); d.setMonth(d.getMonth() + n); return ymd(d); };

  function rateOf(present, absent) {
    const t = (present || 0) + (absent || 0);
    return t ? Math.round((present / t) * 1000) / 10 : null;
  }
  function rateEl(present, absent) {
    const r = rateOf(present, absent);
    if (r == null) return h('span', { class: 'muted' }, '-');
    const cls = r >= 80 ? 'hi' : r >= 60 ? 'mid' : 'lo';
    return h('span', { class: `rate ${cls}` }, `${r}%`);
  }

  let toastTimer = null;
  function toast(msg, isErr = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (isErr ? ' err' : '');
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, isErr ? 4000 : 2200);
  }
  let loadingCount = 0;
  function loading(on) {
    loadingCount = Math.max(0, loadingCount + (on ? 1 : -1));
    $('#loading').hidden = loadingCount === 0;
  }

  function store(v) {
    try {
      if (v) localStorage.setItem(STORE_KEY, JSON.stringify(v));
      else localStorage.removeItem(STORE_KEY);
    } catch (_) { /* 저장소를 쓸 수 없는 브라우저(사생활 보호 모드 등) */ }
  }
  function restore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (_) { return null; }
  }

  // ------------------------------------------------------------------
  // API
  // ------------------------------------------------------------------
  function translateError(msg) {
    if (!msg) return '요청을 처리하지 못했습니다.';
    if (ERR[msg]) return ERR[msg];
    if (msg.includes('members_dates_chk')) return '탈퇴일은 시작일과 같거나 이후여야 합니다.';
    if (msg.includes('members_part_check')) return '지휘자·반주자를 등록하려면 서버 업데이트가 필요합니다. (Supabase에서 새 schema.sql 실행 필요) 한 명도 등록되지 않았습니다.';
    if (msg.includes('check constraint')) return '입력값을 확인해 주세요. (이름 1~30자, 제목 1~40자, 메모 200자 이내)';
    if (msg.includes('invalid input syntax for type date') || msg.includes('date/time field value')) return '날짜 형식이 올바르지 않습니다. (예: 2026-03-01)';
    if (msg.includes('null value')) return '필수 항목을 입력해 주세요.';
    if (msg.includes('Could not find the function')) return '서버 설정이 끝나지 않았습니다. 관리자에게 문의하세요. (schema.sql 실행 필요)';
    return msg;
  }

  async function api(fn, args = {}, { silent = false, keepalive = false } = {}) {
    const key = CFG.SUPABASE_ANON_KEY;
    const headers = { 'Content-Type': 'application/json', apikey: key };
    if (/^eyJ/.test(key)) headers.Authorization = `Bearer ${key}`; // 기존 JWT 형식 anon 키
    if (!silent) loading(true);
    try {
      let res;
      try {
        res = await fetch(`${CFG.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
          method: 'POST', headers, body: JSON.stringify(args), keepalive,
        });
      } catch (_) {
        throw new Error('서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.');
      }
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
      if (!res.ok) {
        const raw = (data && data.message) || '';
        if (raw === 'AUTH_REQUIRED') {
          logout(false);
          toast(ERR.AUTH_REQUIRED, true);
        }
        if (raw === 'PIN_CHANGE_REQUIRED' && S.role === 'member') {
          setMustChange(true);
          setTimeout(() => { S.tab = 'account'; renderShell(); render(); }, 0);
        }
        const err = new Error(translateError(raw || `오류 (${res.status})`));
        err.code = raw;
        throw err;
      }
      return data;
    } finally {
      if (!silent) loading(false);
    }
  }

  async function run(fn) {
    try { return await fn(); } catch (e) {
      if (e && e.code !== 'AUTH_REQUIRED') toast(e.message || String(e), true);
      return undefined;
    }
  }

  // ------------------------------------------------------------------
  // 공통 화면 요소
  // ------------------------------------------------------------------
  function chips(items, current, onPick) {
    return h('div', { class: 'chips', role: 'tablist' },
      items.map(([val, label]) => h('button', {
        type: 'button', class: 'chip' + (val === current ? ' on' : ''),
        'aria-pressed': val === current ? 'true' : 'false',
        onclick: () => onPick(val),
      }, label)));
  }

  function partChips(current, onPick, parts = PARTS) {
    return chips([[null, '전체'], ...parts], current, onPick);
  }

  // canClose: 사용자가 닫으려 할 때 물어보는 함수(쓰던 글 보호). 돌려준 close()는 묻지 않고 닫음
  function openSheet(title, body, canClose = null) {
    const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); };
    const ask = () => { if (!canClose || canClose()) close(); };
    const onKey = (e) => { if (e.key === 'Escape') ask(); };
    const backdrop = h('div', {
      class: 'sheet-backdrop',
      onclick: (e) => { if (e.target === backdrop) ask(); },
    }, h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' },
        h('h2', null, title),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': '닫기', onclick: ask }, '✕')),
      body));
    document.addEventListener('keydown', onKey);
    document.body.append(backdrop);
    const first = backdrop.querySelector('input, select, textarea');
    if (first) setTimeout(() => first.focus(), 50);
    return close;
  }

  function confirmLeave() {
    if (S.draft.size === 0) return true;
    if (AS.state === 'saving') {
      toast('저장 중입니다. 잠시 후 다시 눌러 주세요.');
      return false;
    }
    if (window.confirm('아직 저장되지 않은 출석 체크가 있습니다(인터넷 연결 확인).\n이동하면 이 체크는 사라집니다. 이동할까요?')) {
      S.draft.clear();
      autoReset();
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------
  // 레이아웃 / 탭
  // ------------------------------------------------------------------
  const STAFF = ['soprano', 'alto', 'tenor', 'bass', 'admin'];
  const TABS = {
    word: { label: '말씀', ico: 'book', render: renderWord, any: true },
    check: { label: '출석', ico: 'check', render: renderCheck, roles: STAFF },
    stats: { label: '통계', ico: 'chart', render: renderStats, roles: STAFF },
    proxy: { label: '대리 체크', ico: 'swap', render: renderCheck, proxy: true },
    songs: { label: '연습곡', ico: 'song', render: renderSongs, any: true },
    members: { label: '대원', ico: 'people', render: renderMembers, roles: ['admin'] },
    schedule: { label: '일정', ico: 'calendar', render: renderSchedule, roles: ['admin'] },
    settings: { label: '설정', ico: 'gear', render: renderSettings, roles: ['admin'] },
    mine: { label: '내 출석', ico: 'person', render: renderMine, self: true, attend: true },
    account: { label: '내 정보', ico: 'card', render: renderAccount, self: true },
  };
  const isStaff = () => STAFF.includes(S.role);
  const canSee = (t) => !!t
    && (t.any ? true : t.proxy ? S.isMember && S.proxyParts.length > 0 : t.self ? S.isMember : t.roles.includes(S.role))
    && (t !== TABS.word || S.hasWords)
    && (!t.attend || takesAttendance(S.selfPart))
    && (!S.mustChange || t === TABS.account);
  // 임원은 탭이 많아지므로 [내 정보]를 탭바에서 빼고 [내 출석] 화면의 버튼·이름표로 들어감
  // (지휘자·반주자는 [내 출석]이 없으므로 그 자리에 [내 정보]를 둠)
  const inTabbar = (key, t) => canSee(t) && !(key === 'account' && isStaff() && canSee(TABS.mine));
  // 로그인 후 첫 화면: 모두 말씀 (PIN 선택 전에는 내 정보, 올린 말씀이 아직 없으면 연습곡)
  const homeTab = () => (S.mustChange ? 'account' : S.hasWords && S.wordLatest ? 'word' : 'songs');
  // 말씀 기능이 서버에 있는지, 올린 말씀이 있는지 확인
  async function checkWords() {
    try {
      S.wordLatest = (await api('gloria_word', {}, { silent: true })).latest;
      S.hasWords = true;
      try { localStorage.setItem(WORD_KEY, S.wordLatest || ''); } catch (_) { /* 저장 불가 */ }
    } catch (_) { /* 서버 기능이 없거나 연결 오류: 지금 값 그대로(처음이면 연습곡부터) */ }
  }
  // 대리인: 오늘 맡은 파트 확인 (개인 로그인만)
  async function loadProxy() {
    if (!S.isMember || S.mustChange || !S.token) { S.proxyParts = []; S.proxyEvents = []; return; }
    const r = await api('gloria_my_delegations', { p_token: S.token }, { silent: true }).catch(() => null);
    S.proxyParts = (r && r.parts) || [];
    S.proxyEvents = (r && r.events) || [];
    if (!S.proxyParts.includes(S.proxyPart)) S.proxyPart = S.proxyParts[0] || null;
  }
  function setMustChange(v) {
    S.mustChange = !!v;
    const saved = restore();
    if (saved && saved.token === S.token) store({ ...saved, mustChange: S.mustChange });
  }

  function renderShell() {
    const logged = !!S.token;
    $('#topbar').hidden = !logged;
    $('#tabbar').hidden = !logged;
    $('#app').classList.toggle('no-tabs', !logged);
    if (!logged) return;
    const badge = $('#roleBadge');
    badge.textContent = !S.isMember ? (ROLE_NAME[S.role] || S.role)
      : (S.name || '대원') + (isStaff() ? ` · ${ROLE_NAME[S.role]}` : '');
    badge.style.cursor = S.isMember ? 'pointer' : '';
    badge.onclick = S.isMember ? () => go('account') : null;
    const inner = h('div', { class: 'tabbar-inner' },
      Object.entries(TABS)
        .filter(([key, t]) => inTabbar(key, t))
        .map(([key, t]) => h('button', {
          type: 'button', class: 'tab' + (S.tab === key ? ' on' : ''),
          'aria-current': S.tab === key ? 'page' : null,
          onclick: () => go(key),
        }, icon(t.ico), t.label)));
    inner.classList.toggle('many', inner.childElementCount > 7);
    $('#tabbar').replaceChildren(inner);
  }

  function go(tab) {
    if (tab !== S.tab && !confirmLeave()) return;
    S.tab = tab;
    if (tab === 'word') resetWord();
    renderShell();
    window.scrollTo(0, 0);
    render();
  }

  function render() {
    if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY) return renderNotConfigured();
    if (!S.token) return renderLogin();
    const t = TABS[S.tab];
    if (!canSee(t)) { S.tab = homeTab(); renderShell(); return TABS[S.tab].render(); }
    return t.render();
  }

  function view(...children) {
    $('#app').replaceChildren(...children.flat().filter(Boolean));
  }

  // keep(이미 화면에 있는 요소)는 그대로 두고 그 위·아래만 새로 그림.
  // 위쪽 높이가 달라져도 keep 이 화면에서 같은 자리에 보이도록 스크롤을 맞춤
  function viewAround(keep, before, after) {
    const app = $('#app');
    const top = keep.getBoundingClientRect().top;
    for (const el of [...app.childNodes]) if (el !== keep) el.remove();
    keep.before(...before.flat().filter(Boolean));
    keep.after(...after.flat().filter(Boolean));
    const moved = keep.getBoundingClientRect().top - top;
    if (moved) window.scrollBy(0, moved);
  }

  // ------------------------------------------------------------------
  // 설정 안 됨 / 로그인
  // ------------------------------------------------------------------
  function renderNotConfigured() {
    view(h('div', { class: 'login' },
      h('div', { class: 'login-head' },
        h('img', { class: 'login-logo', src: 'icons/mark.svg?v=48', alt: '' }),
        h('h1', null, '글로리아 출석')),
      h('div', { class: 'card' },
        h('h2', null, '서버 연결 설정이 필요합니다'),
        h('p', { class: 'muted' }, 'config.js 파일에 Supabase 주소(SUPABASE_URL)와 공개 키(SUPABASE_ANON_KEY)를 입력한 뒤 다시 배포해 주세요. 자세한 방법은 저장소의 docs/SETUP.md 를 참고하세요.'))));
  }

  // 평소에는 이름 + 개인 PIN. 비상용 관리자 로그인은 화면 아래 작은 버튼으로만 열리고 기억하지 않음
  function renderLogin(emergency = false) {
    const pin = h('input', {
      type: 'password', inputmode: 'numeric', autocomplete: 'current-password', pattern: '[0-9]*',
      maxlength: '8', class: 'pin-input', placeholder: 'PIN', 'aria-label': 'PIN 번호',
    });
    const nameInput = h('input', {
      type: 'text', autocomplete: 'username', maxlength: '30', placeholder: '예: 홍길동', 'aria-label': '이름',
    });
    const enter = (r, extra = {}) => {
      S.token = r.token; S.role = r.role; S.name = r.name || null; S.mustChange = !!r.must_change; S.canKeepPin = !!r.can_keep_pin;
      S.isMember = !!r.is_member; S.selfPart = r.part || null; S.myInfo = null;
      S.proxyParts = []; S.proxyEvents = [];
      S.part = null; S.eventId = null; S.autoEventId = null; S.statPart = null;
      store({ token: r.token, role: r.role, name: S.name, mustChange: S.mustChange, isMember: S.isMember, part: S.selfPart, ...extra });
      resetWord();
      Promise.all([loadProxy(), checkWords()]).then(() => {
        S.tab = homeTab();
        renderShell();
        render();
      });
    };

    const submit = async (e) => {
      e.preventDefault();
      if (!emergency && !nameInput.value.trim()) return toast('이름을 입력해 주세요.', true);
      if (!/^[0-9]{4,8}$/.test(pin.value)) return toast('PIN은 숫자 4~8자리입니다.', true);
      const r = await run(() => (emergency
        ? api('gloria_login', { p_role: 'admin', p_pin: pin.value })
        : api('gloria_member_login', { p_name: nameInput.value.trim(), p_pin: pin.value })));
      if (!r) return;
      if (!r.ok) { pin.value = ''; return toast(ERR[r.error] || '로그인에 실패했습니다.', true); }
      enter(r);
    };

    // 로그인 없이 보기: 올린 말씀이 있을 때만 버튼이 나타남
    const wordBtn = h('button', { type: 'button', class: 'btn block', onclick: () => { resetWord(); window.scrollTo(0, 0); renderPublicWord(); } },
      icon('book'), '로그인 없이 말씀 보기');
    wordBtn.hidden = !S.wordLatest;
    checkWords().then(() => { wordBtn.hidden = !S.wordLatest; });

    view(h('div', { class: 'login' },
      h('div', { class: 'login-head' },
        h('img', { class: 'login-logo', src: 'icons/mark.svg?v=48', alt: '' }),
        h('h1', null, '글로리아 찬양대'),
        h('div', { class: 'muted' }, '세한교회 · 출석체크')),
      h('form', { class: 'card', onsubmit: submit },
        h('h2', null, emergency ? '비상용 관리자 로그인' : '로그인'),
        emergency ? null : h('label', { class: 'field' }, h('span', null, '이름'), nameInput),
        h('label', { class: 'field' }, h('span', null, emergency ? '관리자 PIN' : '개인 PIN'), pin),
        h('button', { type: 'submit', class: 'btn primary block' }, '로그인')),
      wordBtn,
      h('p', { class: 'muted small center' },
        emergency ? '처음 설정할 때나 개인 PIN을 잊었을 때만 씁니다. 평소에는 관리자도 이름과 개인 PIN으로 로그인하세요.'
                  : '대원·파트장·임원 모두 이름과 개인 PIN으로 로그인합니다. 처음 PIN은 휴대폰 번호 뒷 4자리 등 안내받은 번호이며, 첫 로그인 때 새 PIN으로 바꾸거나 그대로 쓸 수 있습니다.'),
      h('div', { class: 'center' },
        h('button', { type: 'button', class: 'login-alt', onclick: () => renderLogin(!emergency) },
          emergency ? '← 개인 PIN으로 로그인' : '비상용 관리자 로그인')),
      h('img', { class: 'login-photo', src: CHURCH, alt: '' })));
  }

  async function logout(callServer = true) {
    if (callServer && S.token) {
      const t = S.token;
      api('gloria_logout', { p_token: t }, { silent: true }).catch(() => {});
    }
    S.token = null; S.role = null; S.name = null; S.mustChange = false; S.canKeepPin = false; S.isMember = false; S.selfPart = null; S.myInfo = null;
    S.proxyParts = []; S.proxyEvents = []; S.proxyPart = null; S.draft.clear(); S.roster = null;
    resetWord();
    autoReset();
    store(null);
    renderShell();
    render();
  }

  // ------------------------------------------------------------------
  // 출석 체크
  // ------------------------------------------------------------------
  const eventTitle = (e) => e.title + (e.cancelled ? ' (취소)' : '');
  // 목록 한 줄: 날짜 + 일정 이름 + 입력 상태
  const eventLabel = (e) => [`${fmtDate(e.event_date)} ${eventTitle(e)}`, inputStatus(e)].filter(Boolean).join(' · ');

  // 어느 파트가 출석 입력을 시작했는지: "소프라노 / 알토 입력"
  function inputStatus(e) {
    const p = e.parts || {};
    const keys = PARTS.map(([k]) => k).filter((k) => p[k]);
    if (e.cancelled || !keys.length || e.event_date > today()) return '';
    const done = keys.filter((k) => p[k].checked > 0);
    if (!done.length) return '입력 전';
    if (done.length === keys.length) return keys.length === 1 ? '입력 ✓' : '모든 파트 입력 ✓';
    return `${done.map((k) => PART_NAME[k]).join(' / ')} 입력`;
  }

  // 일정 칸 아래의 입력 상태 칸: 입력 전(노랑) · 일부 파트 입력(파랑) · 모두 입력(초록)
  function statusBar(e) {
    const text = inputStatus(e);
    if (!text) return null;
    const kind = text === '입력 전' ? 'none' : text.endsWith('✓') ? 'done' : 'part';
    return h('div', { class: `input-status ${kind}` }, text);
  }

  const isProxy = () => S.tab === 'proxy';

  async function loadEvents() {
    const t = today();
    if (isProxy()) {
      await loadProxy();
      S.events = S.proxyEvents.slice();
    } else {
      const list = await api('gloria_events', { p_token: S.token, p_from: addDays(t, -63), p_to: addDays(t, 14) });
      S.events = (list || []).slice().reverse(); // 최근 일정이 위로
    }
    // 기본 일정이 바뀌었으면(낮 12시가 지남, 새 연습일이 됨) 그 일정으로 옮김. 그 밖에는 직접 고른 일정을 유지
    const def = defaultEventId(S.events);
    if (!S.events.some((e) => e.id === S.eventId) || (def !== S.autoEventId && !S.draft.size)) {
      S.eventId = def;
      S.autoEventId = def;
    }
  }

  // 처음 보여 줄 일정: 이미 시작된 가장 최근 일정.
  // 주일은 낮 12시 전에는 오전 연습, 12시부터는 오후 연습(취소됐으면 그날의 다른 일정)
  function defaultEventId(events) {
    const t = today();
    const first = new Date().getHours() < 12 ? 'sunday_am' : 'sunday_pm';
    const open = events.filter((e) => !e.cancelled && e.event_date <= t);
    const pick = open.find((e) => e.event_date === t && e.kind === first)
      || open.find((e) => e.event_date < t || e.kind !== 'sunday_pm' || first === 'sunday_pm')
      || events[0];
    return pick ? pick.id : null;
  }

  // 출석 화면을 켜 둔 채 낮 12시가 지나거나, 앱을 다시 열었을 때 기본 일정으로 바꿈.
  // 체크하는 도중에 바뀌면 엉뚱한 일정에 저장되므로, 저장 중이거나 창이 열려 있거나 방금 화면을 만졌으면 기다림
  let lastTouch = 0;
  function autoSwitchEvent(idleMs) {
    if (!S.token || (S.tab !== 'check' && S.tab !== 'proxy') || document.visibilityState !== 'visible') return;
    if (!S.events.length || S.draft.size || AS.busy || document.querySelector('.sheet-backdrop')) return;
    if (Date.now() - lastTouch < idleMs || defaultEventId(S.events) === S.autoEventId) return;
    view(h('div', { class: 'empty' }, '지금 시간의 일정으로 바꾸는 중…')); // 바뀌는 동안 이전 명단을 누르지 못하게
    renderCheck();
  }
  document.addEventListener('pointerdown', () => { lastTouch = Date.now(); }, true);
  document.addEventListener('visibilitychange', () => autoSwitchEvent(0));
  setInterval(() => autoSwitchEvent(60000), 20000);

  async function loadRoster() {
    if (isProxy()) {
      S.roster = S.eventId && S.proxyPart
        ? await api('gloria_proxy_roster', { p_token: S.token, p_event_id: S.eventId, p_part: S.proxyPart })
        : null;
      return;
    }
    S.roster = S.eventId
      ? await api('gloria_roster', { p_token: S.token, p_event_id: S.eventId, p_part: S.role === 'admin' ? S.part : null })
      : null;
    syncParts();
  }

  // 명단의 저장된 값으로 일정 목록의 파트별 입력 상태("입력 전"·"입력 ✓")를 맞춤
  function syncParts(only) {
    const r = S.roster;
    const ev = r && r.event && S.events.find((e) => e.id === r.event.id);
    if (!ev || !ev.parts) return; // 대리 체크 일정에는 입력 상태가 없음
    for (const part of new Set(r.members.map((m) => m.part))) {
      if (only && !only.has(part)) continue;
      const ms = r.members.filter((m) => m.part === part);
      ev.parts[part] = {
        eligible: ms.length,
        checked: ms.filter((m) => m.present != null).length,
        present: ms.filter((m) => m.present === true).length,
      };
    }
  }

  async function renderCheck() {
    const ok = await run(async () => { await loadEvents(); await loadRoster(); return true; });
    if (!ok) return view(h('div', { class: 'empty' }, '불러오지 못했습니다.'),
      h('button', { class: 'btn block', type: 'button', onclick: () => render() }, '다시 시도'));
    if (S.tab !== 'check' && S.tab !== 'proxy') return;
    drawCheck();
  }

  function currentValue(m) {
    return S.draft.has(m.id) ? S.draft.get(m.id) : m.present;
  }

  function drawCheck() {
    const ev = S.events.find((e) => e.id === S.eventId);
    const proxy = isProxy();
    const isAdmin = !proxy && S.role === 'admin';

    if (proxy && !S.proxyParts.length) {
      return view(h('h1', null, '대리 체크'), h('div', { class: 'card empty' }, '오늘 맡은 대리 체크가 없습니다.'));
    }
    if (!ev) {
      return view(h('h1', null, proxy ? '대리 체크' : '출석 체크'),
        h('div', { class: 'card empty' }, '표시할 일정이 없습니다.',
          isAdmin ? h('div', { class: 'small' }, '설정 탭에서 "자동 일정 시작일"을 확인하세요.') : null));
    }

    const idx = S.events.indexOf(ev);
    const select = h('select', {
      'aria-label': '일정 선택',
      onchange: async (e) => {
        const id = Number(e.target.value);
        if (!confirmLeave()) { e.target.value = String(S.eventId); return; }
        S.eventId = id;
        await run(loadRoster);
        drawCheck();
      },
    }, S.events.map((e) => h('option', { value: String(e.id), selected: e.id === S.eventId }, eventLabel(e))));

    const step = async (dir) => {
      const next = S.events[idx + dir];
      if (!next || !confirmLeave()) return;
      S.eventId = next.id;
      await run(loadRoster);
      drawCheck();
    };

    const head = h('div', { class: 'card' },
      h('div', { class: 'event-head' },
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': '이전 일정', disabled: idx >= S.events.length - 1, onclick: () => step(1) }, '‹'),
        // 보이는 것은 날짜·일정 이름이고, 그 위에 투명한 선택 칸을 덮어 어디를 눌러도 목록이 열림
        h('div', { class: 'event-pick' },
          h('div', { class: 'ep-text', 'aria-hidden': 'true' },
            h('b', null, fmtDate(ev.event_date)),
            h('span', null, eventTitle(ev))),
          h('span', { class: 'ep-arrow', 'aria-hidden': 'true' }, '▼'),
          select),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': '다음 일정', disabled: idx <= 0, onclick: () => step(-1) }, '›')),
      statusBar(ev),
      ev.memo ? h('div', { class: 'notice info' }, ev.memo) : null,
      ev.cancelled ? h('div', { class: 'notice bad' }, '취소된 일정입니다. 출석 통계에서 제외됩니다.') : null,
      !ev.cancelled && ev.event_date > today() ? h('div', { class: 'notice warn' }, '아직 진행되지 않은 일정입니다. 당일부터 체크할 수 있습니다.') : null);

    const parts = [];
    if (proxy) {
      parts.push(h('div', { class: 'notice info', style: 'margin:0 0 12px' },
        '오늘 하루만 위임받은 대리 체크입니다. 오늘 일정만 체크할 수 있고, 자정이 지나면 권한이 자동으로 사라집니다.'));
      if (S.proxyParts.length > 1) {
        parts.push(chips(S.proxyParts.map((k) => [k, PART_NAME[k]]), S.proxyPart, async (k) => {
          if (!confirmLeave()) return;
          S.proxyPart = k;
          await run(loadRoster);
          drawCheck();
        }));
      }
    } else if (isStaff()) {
      parts.push(h('button', { type: 'button', class: 'btn block', style: 'margin-bottom:12px', onclick: delegationSheet },
        icon('swap'), '대리 체크 지정 (파트장이 못 나오는 날)'));
    }
    if (isAdmin) {
      parts.push(partChips(S.part, async (p) => {
        if (!confirmLeave()) return;
        S.part = p;
        await run(loadRoster);
        drawCheck();
      }));
      parts.push(summaryCard(ev));
    }

    const roster = S.roster;
    const members = roster ? roster.members : [];
    const editable = !!(roster && roster.editable);
    const expiredNote = roster && roster.expired
      ? h('div', { class: 'notice warn', style: 'margin:0 0 12px' }, '일정 날짜로부터 7일이 지나 보기만 할 수 있습니다. 수정이 필요하면 지휘자·총무에게 요청하세요.')
      : null;

    // 기록이 없으면 결석. 단, 취소됐거나 아직 오지 않은 일정은 출석·결석을 표시하지 않음
    const countable = !ev.cancelled && ev.event_date <= today();
    const nP = members.filter((m) => currentValue(m) === true).length;
    const nA = members.length - nP;

    const counter = countable ? h('div', { class: 'counter' },
      h('div', { class: 'c-ok' }, h('b', null, nP), h('span', { class: 'small muted' }, '출석')),
      h('div', { class: 'c-bad' }, h('b', null, nA), h('span', { class: 'small muted' }, '결석'))) : null;

    const setAll = (val) => {
      for (const m of members) setDraft(m, val);
      drawCheck();
      queueSave(0);
    };

    // 기본은 결석: 출석한 사람만 누르면 되고, 처음 누르는 순간 같은 파트의 나머지는 결석으로 함께 저장
    const fillAbsent = (part) => {
      for (const x of members) if (x.part === part && currentValue(x) == null) setDraft(x, false);
    };
    const tap = (m, val) => { fillAbsent(m.part); setDraft(m, val); drawCheck(); queueSave(); };
    const untouched = members.length > 0 && members.every((x) => currentValue(x) == null);

    const bulk = editable && members.length ? h('div', { class: 'btn-row', style: 'margin-bottom:10px' },
      h('button', { type: 'button', class: 'btn small', onclick: () => setAll(true) }, '전원 출석'),
      h('button', { type: 'button', class: 'btn small', onclick: () => { if (window.confirm('모두 결석으로 바꿀까요?')) setAll(false); } }, '전원 결석')) : null;
    // 맨 위: 파트별 총 인원(그 일정 날짜에 활동 중인 대원 기준)
    const showAll = isAdmin && !S.part;
    const curPart = proxy ? S.proxyPart : isAdmin ? S.part : S.role;
    const totalBox = members.length ? h('div', { class: 'headcount' },
      showAll
        ? [h('div', { class: 'hc-main' }, h('span', null, '전체'), h('b', null, members.length), h('span', null, '명')),
          h('div', { class: 'hc-parts' }, PARTS.map(([k, l]) => h('div', null,
            h('span', null, l), h('b', null, members.filter((x) => x.part === k).length))))]
        : h('div', { class: 'hc-main' }, h('span', null, PART_NAME[curPart] || ''), h('span', null, '총'),
          h('b', null, members.length), h('span', null, '명'))) : null;
    const legend = members.length && countable ? h('div', { class: 'legend', 'aria-hidden': 'true' },
      h('span', null, h('i', { class: 'sw p' }), '출석'),
      h('span', null, h('i', { class: 'sw a' }), '결석')) : null;
    // 첫 이름을 누르는 순간 안내가 사라지면 명단이 위로 밀리므로, 이 명단을 보는 동안은 계속 둠
    if (editable && untouched) roster.showHint = true;
    const startHint = editable && roster.showHint
      ? h('div', { class: 'notice info', style: 'margin:0 0 10px' }, '온 사람의 이름만 누르세요(초록 = 출석). 누르지 않은 사람은 모두 결석입니다.')
      : null;

    // 같은 명단이면 이름 칸을 새로 만들지 않고 색만 바꿈(다시 만들면 화면이 튐)
    const reuse = !!(roster && roster.list && roster.list.isConnected);
    if (roster && !reuse) {
      roster.list = h('div', { class: 'roster' });
      roster.tiles = new Map();
      let lastPart = null;
      for (const m of members) {
        if (showAll && m.part !== lastPart) {
          roster.list.append(h('div', { class: 'roster-part' }, PART_NAME[m.part]));
          lastPart = m.part;
        }
        // 이름 칸 전체가 버튼: 결석 ↔ 출석(초록)
        const tile = h('button', { type: 'button', disabled: !editable, onclick: () => tap(m, currentValue(m) !== true) },
          h('span', { class: 'tile-name' }, m.name));
        roster.tiles.set(m, tile);
        roster.list.append(tile);
      }
      if (!members.length) roster.list.append(h('div', { class: 'empty' }, '이 날짜에 활동 중인 대원이 없습니다.'));
    }
    for (const m of members) {
      const on = currentValue(m) === true;
      const tile = roster.tiles.get(m);
      tile.className = `member-tile ${!countable ? '' : on ? 'p' : 'a'}` + (S.draft.has(m.id) ? ' changed' : '');
      tile.setAttribute('aria-pressed', on ? 'true' : 'false');
      tile.setAttribute('aria-label', countable ? `${m.name} ${on ? '출석' : '결석'}` : m.name);
    }
    const list = roster ? roster.list : h('div', { class: 'roster' }, h('div', { class: 'empty' }, '이 날짜에 활동 중인 대원이 없습니다.'));

    const saveBar = editable ? saveStatusBar() : null;

    const title = proxy ? `대리 체크 · ${PART_NAME[S.proxyPart]}` : isAdmin ? '출석 체크 · 현황' : `출석 체크 · ${PART_NAME[S.role]}`;
    const before = [h('h1', null, title), totalBox, head, parts, expiredNote, counter, startHint, bulk, legend];
    const after = [
      editable ? h('p', { class: 'muted small' }, '이름을 누르면 출석(초록), 한 번 더 누르면 결석으로 바뀌고 즉시 자동 저장됩니다.') : null,
      saveBar];
    if (reuse) viewAround(list, before, after); else view(...before, list, ...after);
  }

  function setDraft(m, val) {
    const orig = m.present == null ? null : m.present;
    if (val === orig) S.draft.delete(m.id); else S.draft.set(m.id, val);
  }

  function summaryCard(ev) {
    const p = ev.parts || {};
    // 지난 일정은 입력이 없어도 결석으로 셈. 오늘은 한 파트라도 입력을 시작하면 네 파트 모두 셈(서버의 counts_now 와 같은 규칙)
    const started = ev.event_date < today()
      || (ev.event_date === today() && Object.values(p).some((x) => x.checked > 0));
    let tE = 0, tP = 0, tA = 0;
    const rows = PARTS.map(([key, label]) => {
      const x = p[key] || { eligible: 0, checked: 0, present: 0 };
      const counted = !ev.cancelled && x.eligible > 0 && started;
      const absent = counted ? x.eligible - x.present : 0;
      tE += x.eligible;
      if (counted) { tP += x.present; tA += absent; }
      return h('tr', null, h('td', null, label), h('td', null, x.eligible),
        h('td', null, !x.eligible || ev.cancelled || ev.event_date > today() ? '-' : x.checked > 0 ? '완료' : '입력 전'),
        h('td', null, counted ? x.present : '-'), h('td', null, counted ? absent : '-'),
        h('td', null, counted ? rateEl(x.present, absent) : '-'));
    });
    return h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h2', null, '파트별 현황'), h('span', { class: 'muted small' }, fmtDateLong(ev.event_date))),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, '파트'), h('th', null, '대상'), h('th', null, '입력'), h('th', null, '출석'), h('th', null, '결석'), h('th', null, '출석률'))),
        h('tbody', null, rows,
          h('tr', { class: 'total' }, h('td', null, '합계'), h('td', null, tE), h('td', null, ''), h('td', null, tP), h('td', null, tA),
            h('td', null, rateEl(tP, tA)))))));
  }

  // 대리 체크 지정: 날짜(하루) + 파트 + 대원. 관리자는 모든 파트, 파트장은 자기 파트만
  async function delegationSheet() {
    const d = await run(() => api('gloria_delegations', { p_token: S.token }));
    if (!d) return;
    const isAdmin = S.role === 'admin';
    const date = h('input', { type: 'date', value: today(), min: today(), max: addDays(today(), 60) });
    const part = isAdmin
      ? h('select', null, PARTS.map(([k, l]) => h('option', { value: k }, l)))
      : null;
    const myPart = () => (isAdmin ? part.value : S.role);
    const who = h('select');
    const noOne = h('div', { class: 'notice warn', style: 'margin:0 0 10px' });
    const fillWho = () => {
      // 대리인은 그 파트 대원만 (서버에서도 막음)
      const p = myPart();
      const same = d.candidates.filter((c) => c.part === p);
      who.replaceChildren(
        h('option', { value: '' }, `${PART_NAME[p]} 대원 선택`),
        ...same.map((c) => h('option', { value: String(c.id) }, c.name)));
      noOne.textContent = `${PART_NAME[p]}에 개인 PIN이 있는 대원이 없습니다. 관리자가 먼저 개인 PIN을 정해 주세요.`;
      noOne.hidden = same.length > 0;
    };
    if (part) part.addEventListener('change', fillWho);
    fillWho();
    let close;
    const add = async () => {
      if (!date.value) return toast('날짜를 고르세요.', true);
      if (!who.value) return toast('대리인을 고르세요.', true);
      const r = await run(() => api('gloria_delegation_add', {
        p_token: S.token, p_date: date.value, p_part: myPart(), p_member_id: Number(who.value),
      }));
      if (!r) return;
      close();
      toast('대리인을 지정했습니다.');
      delegationSheet();
    };
    const del = async (x) => {
      if (!window.confirm(`${fmtDate(x.date)} ${PART_NAME[x.part]} 대리인 ${x.name} 지정을 취소할까요?`)) return;
      const r = await run(() => api('gloria_delegation_delete', { p_token: S.token, p_id: x.id }).then(() => true));
      if (!r) return;
      close();
      toast('취소했습니다.');
      delegationSheet();
    };
    close = openSheet('대리 체크 지정', h('div', null,
      h('p', { class: 'muted small', style: 'margin-top:0' },
        '같은 파트 대원만 지정할 수 있습니다. 지정한 날짜 하루 동안만, 그 대원이 개인 PIN으로 로그인하면 [대리 체크] 탭에서 해당 파트의 그날 출석을 체크할 수 있습니다. 다음 날이면 자동으로 사라집니다.'),
      h('div', { class: 'row-2' },
        h('label', { class: 'field' }, h('span', null, '날짜'), date),
        isAdmin ? h('label', { class: 'field' }, h('span', null, '파트'), part)
          : h('div', { class: 'field' }, h('span', null, '파트'), h('div', { style: 'padding:10px 0;font-weight:700' }, PART_NAME[S.role]))),
      h('label', { class: 'field' }, h('span', null, '대리인'), who),
      noOne,
      h('button', { type: 'button', class: 'btn primary block', onclick: add }, '지정'),
      h('h2', { style: 'margin-top:18px' }, '예정된 대리 지정'),
      d.items.length
        ? h('div', { class: 'card' }, d.items.map((x) => h('div', { class: 'list-item' },
          h('div', { class: 'list-main' },
            h('div', { class: 't' }, `${fmtDate(x.date)}`, h('span', { class: 'tag part' }, PART_NAME[x.part]),
              x.date === today() ? h('span', { class: 'tag ok' }, '오늘') : null),
            h('div', { class: 's' }, `대리인 ${x.name}` + (x.member_part !== x.part ? ` (${PART_NAME[x.member_part]})` : ''))),
          h('button', { type: 'button', class: 'btn small danger', onclick: () => del(x) }, '취소'))))
        : h('div', { class: 'empty' }, '예정된 지정이 없습니다.')));
  }

  // ---------- 자동 저장 ----------
  // 누르면 잠깐(0.4초) 모았다가 저장. 성공하면 "저장됨"이 잠깐 보였다 사라지고,
  // 인터넷 문제로 실패하면 "아직 저장 안 됨"이 계속 보이면서 자동으로 다시 시도함.
  const AS = { state: 'idle', timer: null, retry: null, delay: 3000, again: false, error: '' };

  function autoReset() {
    clearTimeout(AS.timer); clearTimeout(AS.retry);
    AS.state = 'idle'; AS.delay = 3000; AS.again = false; AS.error = '';
  }

  function setSaveState(st) {
    AS.state = st;
    const el = document.getElementById('saveStatus');
    if (el) el.replaceWith(saveStatusBar());
  }

  function saveStatusBar() {
    const n = S.draft.size;
    let body;
    if (AS.state === 'failed') {
      body = [
        h('span', { class: 'save-msg bad' }, `⚠ 아직 저장 안 됨 (${n}명) · 다시 시도 중…`),
        h('button', { type: 'button', class: 'btn small', style: 'flex:none', onclick: () => { clearTimeout(AS.retry); flushSave(); } }, '지금 다시 저장'),
      ];
    } else if (AS.state === 'saving' || n) {
      body = [h('span', { class: 'save-msg' }, '저장 중…')];
    } else if (AS.state === 'saved') {
      body = [h('span', { class: 'save-msg ok' }, '✓ 저장됨')];
    } else {
      body = [h('span', { class: 'save-msg muted' }, '누르면 자동 저장됩니다')];
    }
    return h('div', { class: 'savebar' + (AS.state === 'failed' ? ' failed' : ''), id: 'saveStatus', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'savebar-inner' }, body));
  }

  function queueSave(wait = 400) {
    clearTimeout(AS.timer);
    if (AS.state !== 'failed') setSaveState('saving');
    AS.timer = setTimeout(flushSave, wait);
  }

  async function flushSave() {
    clearTimeout(AS.timer);
    if (AS.busy) { AS.again = true; return; }
    if (!S.draft.size) { if (AS.state !== 'saved') setSaveState('idle'); return; }
    AS.busy = true;
    const proxy = isProxy();
    const eventId = S.eventId;
    const part = S.proxyPart;
    const items = [...S.draft.entries()].map(([member_id, present]) => ({ member_id, present }));
    if (AS.state !== 'failed') setSaveState('saving');
    try {
      await (proxy
        ? api('gloria_proxy_save', { p_token: S.token, p_event_id: eventId, p_part: part, p_items: items }, { silent: true })
        : api('gloria_save_attendance', { p_token: S.token, p_event_id: eventId, p_items: items }, { silent: true }));
      const savedParts = new Set();
      // 저장된 값 반영 (저장 중에 또 바뀐 항목은 남겨 둠)
      for (const it of items) {
        if (S.draft.has(it.member_id) && S.draft.get(it.member_id) === it.present) S.draft.delete(it.member_id);
        if (S.roster && S.roster.event && S.roster.event.id === eventId) {
          const m = S.roster.members.find((x) => x.id === it.member_id);
          if (m) { m.present = it.present; savedParts.add(m.part); }
        }
      }
      if (savedParts.size) syncParts(savedParts);
      AS.delay = 3000;
      AS.state = S.draft.size ? 'saving' : 'saved';
      if ((S.tab === 'check' || S.tab === 'proxy') && S.eventId === eventId) drawCheck(); else setSaveState(AS.state);
      if (!S.draft.size) {
        clearTimeout(AS.retry);
        AS.retry = setTimeout(() => { if (AS.state === 'saved') setSaveState('idle'); }, 2000);
      }
      // 관리자 화면의 파트별 현황 숫자 갱신(조용히)
      if (!proxy && S.role === 'admin') {
        api('gloria_events', { p_token: S.token, p_from: addDays(today(), -63), p_to: addDays(today(), 14) }, { silent: true })
          .then((list) => {
            if (!list || (S.tab !== 'check')) return;
            S.events = list.slice().reverse();
            if (!S.draft.size) drawCheck();
          }).catch(() => {});
      }
    } catch (e) {
      if (e && e.code) {
        // 서버가 거절한 경우(권한·기한 등): 다시 시도해도 안 되므로 원래대로 되돌림
        if (e.code !== 'AUTH_REQUIRED') toast(e.message, true);
        S.draft.clear();
        autoReset();
        if (S.token) { await run(loadRoster); if (S.tab === 'check' || S.tab === 'proxy') drawCheck(); }
      } else {
        // 인터넷 문제: 계속 표시하면서 점점 간격을 늘려 다시 시도
        setSaveState('failed');
        clearTimeout(AS.retry);
        AS.retry = setTimeout(flushSave, AS.delay);
        AS.delay = Math.min(AS.delay * 2, 30000);
      }
    } finally {
      AS.busy = false;
      if (AS.again) { AS.again = false; if (S.draft.size) queueSave(0); }
    }
  }

  // 인터넷이 다시 연결되면 바로 저장 시도
  window.addEventListener('online', () => { if (S.draft.size) flushSave(); });

  // ------------------------------------------------------------------
  // 연습곡 (찬양곡집 · 찬송가 · 유튜브 음원)
  // ------------------------------------------------------------------
  const songBook = (x) => (x.hymn_no ? `찬송가 ${x.hymn_no}장` : x.songbook || '');
  // 찬양 제목이 있으면 제목, 없으면(예전에 넣은 곡) 곡집 이름
  const songTitle = (x) => x.title || songBook(x);

  // 앱 안에서 열 수 있는 악보 출판사 연습 페이지. width = 그 페이지가 고정해 둔 PC 너비(px), 휴대폰 너비에 스스로 맞추는 페이지는 0
  // 추가할 때는 schema.sql의 gloria.clean_url도 함께 고칠 것
  const PRACTICE_SITES = [
    { host: /^jubil(2018)?\.cafe24\.com$/, name: '유빌라테', width: 1012 },
    { host: /^((www|m)\.)?joongangart\.kr$/, name: '중앙아트', width: 0 },
  ];
  // 연습 페이지 주소면 { url(https), name, width }, 아니면 null
  function practicePage(url) {
    try {
      const u = new URL(url);
      const site = /^https?:$/.test(u.protocol) && PRACTICE_SITES.find((x) => x.host.test(u.hostname));
      if (!site) return null;
      u.protocol = 'https:';
      return { url: u.href, name: site.name, width: site.width };
    } catch (_) { return null; }
  }

  // 유튜브 주소 → 앱 안에서 재생할 embed 주소 (영상 ID·재생목록·시작 시간 지원)
  function ytEmbed(url) {
    let u;
    try { u = new URL(url); } catch (_) { return null; }
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.split('/')[1];
    else if (host === 'youtube.com') {
      const seg = u.pathname.split('/').filter(Boolean);
      if (seg[0] === 'watch') id = u.searchParams.get('v');
      else if (['shorts', 'embed', 'live', 'v'].includes(seg[0])) id = seg[1];
    } else return null;
    const list = u.searchParams.get('list');
    const t = u.searchParams.get('t') || u.searchParams.get('start') || '';
    let start = 0;
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(t);
    if (t && m) start = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    // enablejsapi: 재생 중인지 알려 받아 실제 재생 시간을 잼
    const q = new URLSearchParams({ rel: '0', playsinline: '1', autoplay: '1', enablejsapi: '1', origin: location.origin });
    if (start) q.set('start', String(start));
    // 영상 주소에 붙은 재생목록(믹스·비공개 목록)은 앱 안에서 막힐 수 있어 빼고, 그 영상만 재생
    if (id) return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?${q}` : null;
    if (list) q.set('list', list);
    if (list && /^[\w-]+$/.test(list)) return `https://www.youtube-nocookie.com/embed/videoseries?${q}`;
    return null;
  }

  // 앱 안 유튜브 창: 악보 영상을 보면서 연습. 가로로 돌리면 화면 가득
  function openPlayer(title, url, meta = {}) {
    const page = practicePage(url);
    const src = (page && page.url) || ytEmbed(url);
    if (!src) { window.open(url, '_blank', 'noopener'); return; }

    // ---- 연습 기록: 연 횟수 1회 + 열어 둔 시간(화면 켜져 있을 때) + 재생 시간(유튜브가 알려줄 때)
    const P = { id: null, open: 0, play: 0, state: -1, sent: 0 };
    const tokenAtOpen = S.token;
    api('gloria_practice_start', { p_token: tokenAtOpen, p_event_id: meta.eventId || null, p_title: meta.title || title, p_part: meta.part || null }, { silent: true })
      .then((r) => { P.id = r && r.id; }).catch(() => {});
    const flush = (keepalive = false) => {
      if (!P.id || P.open === P.sent) return;
      P.sent = P.open;
      api('gloria_practice_update', { p_token: tokenAtOpen, p_id: P.id, p_open: P.open, p_play: P.play }, { silent: true, keepalive }).catch(() => {});
    };
    const tick = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      P.open += 1;
      if (P.state === 1) P.play += 1;  // 1 = 재생 중
      if (P.open % 20 === 0) flush();
    }, 1000);
    const onMsg = (e) => {
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
      let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (_) { return; }
      if (!d) return;
      if (d.event === 'onError') { showError(); return; }
      if (d.event === 'onStateChange' && typeof d.info === 'number') P.state = d.info;
      else if (d.info && typeof d.info.playerState === 'number') P.state = d.info.playerState;
    };
    // 삭제·비공개이거나 다른 사이트 재생을 막아 둔 영상: 이유와 유튜브로 여는 버튼을 보여 줌
    const showError = () => {
      if (wrap.querySelector('.player-error')) return;
      wrap.querySelector('.player-frame').replaceChildren(h('div', { class: 'player-error' },
        h('b', null, '앱 안에서 재생할 수 없는 영상입니다'),
        h('p', null, '영상이 삭제·비공개되었거나, 올린 곳에서 다른 앱의 재생을 막아 둔 경우입니다.'),
        h('a', { class: 'btn primary', href: url, target: '_blank', rel: 'noopener noreferrer' }, '유튜브에서 열기')));
    };
    const onHide = () => { if (document.visibilityState === 'hidden') flush(true); };
    window.addEventListener('message', onMsg);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);

    // 휴대폰 뒤로 가기: 창을 열 때 방문 기록을 한 칸 쌓아 두고, 뒤로 가면 앱은 그대로 두고 이 창만 닫음
    const backKey = window.navigation && navigation.currentEntry ? navigation.currentEntry.key : null;
    const mark = Date.now();
    history.pushState({ player: mark }, '');
    const onPop = () => { if (!history.state || history.state.player !== mark) close(); };
    window.addEventListener('popstate', onPop);

    const close = () => {
      window.removeEventListener('popstate', onPop);
      clearInterval(tick);
      flush(true);
      window.removeEventListener('message', onMsg);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('resize', fit);
      wrap.remove(); document.removeEventListener('keydown', onKey); document.body.classList.remove('no-scroll');
      // [닫기]로 닫았으면 쌓아 둔 한 칸도 치움. 연습 페이지 안에서 옮겨 다닌 기록이 있어도 창을 열기 전 자리로 바로 돌아감
      const left = () => history.state && history.state.player === mark;
      if (left() && backKey) navigation.traverseTo(backKey).finished.catch(() => {});
      else {
        // 위 기능이 없는 예전 브라우저: 창을 열기 전 자리가 될 때까지 한 칸씩
        let n = 0;
        const step = () => { if (left() && n++ < 20) { history.back(); setTimeout(step, 300); } };
        step();
      }
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    // PC 너비로 고정된 연습 페이지는 화면 너비에 맞게 줄여서 보여 줌
    const fit = () => {
      if (!page) return;
      const box = wrap.querySelector('.player-frame');
      const k = Math.min(1, page.width ? box.clientWidth / page.width : 1);
      Object.assign(box.firstChild.style, { width: `${box.clientWidth / k}px`, height: `${box.clientHeight / k}px`, transform: `scale(${k})` });
    };
    const wrap = h('div', { class: 'player-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'player-head' },
        h('div', { class: 'player-title' }, title),
        h('button', { type: 'button', class: 'player-close', 'aria-label': '닫기', onclick: close }, '✕ 닫기')),
      h('div', { class: 'player-frame' + (page ? ' page' : '') },
        h('iframe', {
          // '*' 필요: 중앙아트는 휴대폰에서 m. 주소로 넘어가는데, 주소가 바뀌면 처음 주소에만 준 전체화면 권한이 사라짐
          src, title, allow: 'autoplay *; encrypted-media *; picture-in-picture *; fullscreen *',
          allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin',
          // 재생 상태를 알려 달라고 요청
          onload: (e) => {
            if (page) return;
            const send = (m) => { try { e.target.contentWindow.postMessage(JSON.stringify({ id: 1, channel: 'widget', ...m }), '*'); } catch (_) { /* 무시 */ } };
            send({ event: 'listening' });
            for (const ev of ['onStateChange', 'onError']) send({ event: 'command', func: 'addEventListener', args: [ev] });
          },
        })),
      h('div', { class: 'player-foot' },
        h('span', null, page ? '영상 아래 단추로 파트를 고를 수 있습니다' : '가로로 돌리면 악보를 크게 볼 수 있습니다'),
        h('a', { href: page ? page.url : url, target: '_blank', rel: 'noopener noreferrer' }, page ? `${page.name}에서 열기 ›` : '유튜브 앱에서 열기 ›')));
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    document.body.append(wrap);
    fit();
    window.addEventListener('resize', fit);
  }

  function ytButton(label, url, primary, title, meta) {
    if (!/^https:\/\//.test(url || '')) return null;
    return h('button', {
      type: 'button', class: 'btn' + (primary ? ' primary' : '') + ' yt' + (meta && meta.part === 'all' ? ' all' : ''),
      onclick: () => openPlayer(title ? `${title} · ${label}` : label, url, { title, ...(meta || {}) }),
    }, icon('play'), label);
  }

  const fmtDur = (sec) => {
    if (sec > 0 && sec < 60) return '1분 미만';
    const m = Math.round((sec || 0) / 60);
    return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`;
  };

  // 파트장·관리자: 연습 통계(익명). 개인 이름·개인별 수치는 서버에서부터 오지 않음
  async function practiceReport(preset = 'month', part = null) {
    const t = today();
    const from = preset === 'month' ? `${t.slice(0, 8)}01` : addDays(t, preset === '4w' ? -27 : -6);
    const d = await run(() => api('gloria_practice_stats', { p_token: S.token, p_from: from, p_to: t, p_part: part }));
    if (!d) return;
    let close;
    const re = (p, pt) => { close(); practiceReport(p, pt); };
    const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
    const avg = (sec, n) => (n ? fmtDur(Math.round(sec / n)) : '–');
    const T = d.total;
    const hiddenNote = h('div', { class: 'notice warn', style: 'margin:0 0 10px' },
      `인원이 ${d.min_group}명 미만이면 개인이 드러날 수 있어 수치를 숨깁니다.`);

    const summary = T.hidden ? hiddenNote : h('div', { class: 'stat-grid' },
      h('div', null, h('span', null, '연습 참여'), h('b', null, pct(T.practiced, T.members)), h('small', null, `${T.members}명 중 ${T.practiced}명`)),
      h('div', null, h('span', null, '1인 평균 시간'), h('b', null, avg(T.open_seconds, T.members)), h('small', null, '전체 인원 기준')),
      h('div', null, h('span', null, '총 연습 횟수'), h('b', null, `${T.clicks}회`), h('small', null, `총 ${fmtDur(T.open_seconds)}`)));

    const B = d.buckets;
    const bucketRows = B ? [['연습 안 함', B.none], ['30분 미만', B.lt30], ['30분~1시간', B.lt60], ['1시간 이상', B.ge60]] : [];
    const bmax = Math.max(1, ...bucketRows.map((x) => x[1]));
    const dist = B ? h('div', { class: 'card' },
      h('h2', null, '연습 시간 분포 (인원)'),
      bucketRows.map(([label, n]) => h('div', { class: 'bar-row' },
        h('span', { class: 'bar-label' }, label),
        h('span', { class: 'bar' }, h('i', { style: `width:${Math.round((n / bmax) * 100)}%` })),
        h('b', null, `${n}명`)))) : null;

    const partTable = !part ? h('div', { class: 'card' },
      h('h2', null, '파트별 연습'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, '파트'), h('th', null, '인원'), h('th', null, '참여율'), h('th', null, '1인 평균'), h('th', null, '횟수'))),
        h('tbody', null, d.parts.map((x) => h('tr', { class: x.part === S.myPart ? 'mine-row' : null },
          h('td', null, PART_NAME[x.part]), h('td', null, x.members),
          x.hidden ? h('td', { colspan: '3', class: 'muted' }, `${d.min_group}명 미만 · 숨김`)
            : [h('td', null, pct(x.practiced, x.members)), h('td', null, avg(x.open_seconds, x.members)), h('td', null, x.clicks)])))))) : null;

    const songTable = d.songs.length ? h('div', { class: 'card' },
      h('h2', null, '많이 연습한 곡'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, '곡'), h('th', null, '연습한 인원'), h('th', null, '횟수'), h('th', null, '총 시간'))),
        h('tbody', null, d.songs.map((x) => h('tr', null,
          h('td', null, x.title), h('td', null, `${x.people}명`), h('td', null, x.clicks), h('td', null, fmtDur(x.open_seconds)))))))) : null;

    close = openSheet('연습 통계 (익명)', h('div', null,
      chips([['week', '최근 7일'], ['4w', '최근 4주'], ['month', '이번 달']], preset, (v) => re(v, part)),
      partChips(part, (p) => re(preset, p)),
      h('p', { class: 'muted small', style: 'margin-top:0' },
        `${from} ~ ${t} · 모든 대원이 함께 보는 통계입니다. 개인별 기록은 관리자도 볼 수 없고, 합계·평균으로만 보여 줍니다. 앱 안에서 영상을 연 기록이며 유튜브 앱으로 옮겨서 본 시간은 잴 수 없습니다.`),
      summary, dist, partTable, songTable));
  }

  // 연습곡은 주일 오전·오후를 나누지 않음: 같은 주일의 일정을 하나로 합침(출석·일정 탭은 그대로 나뉨)
  // 저장은 남는 일정(id)에 하고, 합쳐진 쪽(mergedIds)의 곡은 저장할 때 비움
  const isSunday = (e) => e.kind === 'sunday_am' || e.kind === 'sunday_pm';
  const songDayTitle = (e) => {
    const d = parseYmd(e.event_date);
    const md = `${d.getMonth() + 1}월 ${d.getDate()}일`;
    return isSunday(e) ? `${md} 주일` : `${md}(${WEEK[d.getDay()]}) ${e.title}`;
  };
  function songDays(events) {
    const out = [];
    const sundays = new Map();
    for (const e of events) {
      if (e.cancelled) continue;
      const songs = e.songs.map((x) => ({ ...x, event_id: e.id }));
      const day = isSunday(e) ? sundays.get(e.event_date) : null;
      if (!day) {
        const item = { ...e, songs, mergedIds: [] };
        if (isSunday(e)) sundays.set(e.event_date, item);
        out.push(item);
      } else if (songs.length) {
        // 오전·오후에 똑같이 넣어 둔 곡은 한 번만
        const key = (x) => JSON.stringify({ ...x, event_id: null });
        const seen = new Set(day.songs.map(key));
        day.songs.push(...songs.filter((x) => !seen.has(key(x))));
        day.mergedIds.push(e.id);
      }
    }
    return out;
  }

  async function renderSongs() {
    const isAdmin = S.role === 'admin';
    const t = today();
    const range = S.songPast ? { p_from: addDays(t, -120), p_to: addDays(t, -1) } : { p_from: t, p_to: addDays(t, 42) };
    const d = await run(() => api('gloria_songs', { p_token: S.token, ...range }));
    if (S.tab !== 'songs') return;
    if (!d) return view(h('h1', null, '연습곡'), h('div', { class: 'empty' }, '불러오지 못했습니다.'));
    const myPart = d.my_part;
    S.myPart = myPart;
    const mp = S.isMember
      ? await api('gloria_my_practice', { p_token: S.token, p_from: `${t.slice(0, 8)}01`, p_to: t }, { silent: true }).catch(() => null)
      : null;
    if (S.tab !== 'songs') return;
    let evs = songDays(d.events);
    if (!isAdmin) evs = evs.filter((e) => e.songs.length);
    if (S.songPast) evs = evs.slice().reverse();

    const cards = evs.map((e) => h('div', { class: 'card song-card' },
      h('div', { class: 'card-title' },
        h('h2', null, songDayTitle(e), e.event_date === t ? h('span', { class: 'tag ok' }, '오늘') : null),
        isAdmin ? h('button', { type: 'button', class: 'btn small', onclick: () => songEditor(e) }, e.songs.length ? '편집' : '+ 곡 넣기') : null),
      e.songs.length ? e.songs.map((x) => {
        const partUrls = Object.entries(x.urls || {});
        const mine = myPart && x.urls && x.urls[myPart];
        return h('div', { class: 'song' },
          h('div', { class: 'song-head' },
            h('div', { class: 'song-text' },
              x.title ? h('div', { class: 'song-book' }, songBook(x)) : null,
              h('div', { class: 'song-title' }, songTitle(x)),
              x.note ? h('div', { class: 'song-note' }, x.note) : null),
            h('div', { class: 'song-btns' },
              x.url_all ? ytButton('악보·음원 보기', x.url_all, true, songTitle(x), { eventId: x.event_id, part: 'all' }) : null,
              mine ? ytButton(`내 파트(${PART_NAME[myPart]})`, mine, !x.url_all, songTitle(x), { eventId: x.event_id, part: myPart }) : null)),
          h('div', { class: 'song-links' },
            // 대원은 내 파트만, 관리자·지휘자·반주자는 모든 파트 음원 버튼
            isAdmin || !takesAttendance(S.selfPart) ? partUrls.filter(([k]) => k !== myPart).map(([k, u]) => ytButton(PART_NAME[k], u, false, songTitle(x), { eventId: x.event_id, part: k })) : null));
      }) : h('div', { class: 'muted small' }, '아직 연습곡이 없습니다.')));

    view(h('h1', null, '연습곡'),
      h('div', { class: 'card' },
        chips([['up', '다가오는 일정'], ['past', '지난 일정']], S.songPast ? 'past' : 'up', (v) => { S.songPast = v === 'past'; renderSongs(); }),
        isAdmin ? h('div', { class: 'btn-row', style: 'margin-bottom:8px' },
          h('button', { type: 'button', class: 'btn', onclick: songbookManager }, icon('book'), '찬양곡집 관리'),
          h('button', { type: 'button', class: 'btn', onclick: noteManager }, icon('tag'), '비고 항목 관리')) : null,
        h('button', { type: 'button', class: 'btn block', onclick: () => practiceReport() }, icon('chart'), '파트별 연습 통계'),
        mp ? h('div', { class: 'my-practice' },
          h('span', null, '이번 달 내 연습'), h('b', null, `${mp.clicks}회`), h('b', null, fmtDur(mp.open_seconds))) : null),
      cards.length ? cards : h('div', { class: 'card empty' }, S.songPast ? '지난 연습곡이 없습니다.' : '다가오는 일정에 등록된 연습곡이 없습니다.'),
      !isAdmin ? h('p', { class: 'muted small' }, '▶ 버튼을 누르면 앱 안에 영상 화면이 떠서 악보를 보며 연습할 수 있습니다. 연습곡은 지휘자·총무가 등록합니다.') : null,
      S.isMember ? h('p', { class: 'muted small' }, '앱 안에서 영상을 연 횟수와 시간이 저장됩니다. 개인별 기록은 본인만 볼 수 있고, ' + (takesAttendance(S.selfPart)
        ? '모두에게는 이름 없는 파트·전체 통계로만 보입니다.' : '지휘자·반주자의 기록은 통계에 들어가지 않습니다.')) : null);
  }

  // 일정의 연습곡 편집: 곡마다 [찬송가 | 사용 중인 곡집 | 직접 입력] 선택, 찬송가면 장수 + 비고 버튼(기타 = 직접 입력)
  async function songEditor(ev) {
    const opt = await run(() => api('gloria_song_options', { p_token: S.token }));
    if (!opt) return;
    const notes = opt.notes.filter((n) => n.active);
    const items = ev.songs.length
      ? ev.songs.map((x) => ({
        songbook_id: x.songbook_id, title: x.title || '', hymn_no: x.hymn_no,
        tokens: x.note ? x.note.split(/\s*,\s*/).filter(Boolean) : [],
        url_all: x.url_all || '', urls: { ...(x.urls || {}) }, showParts: Object.keys(x.urls || {}).length > 0,
      }))
      : [{ songbook_id: null, title: '', hymn_no: null, tokens: [], url_all: '', urls: {}, showParts: false, isHymn: false }];
    for (const it of items) it.isHymn = !!it.hymn_no;
    const box = h('div');
    let close;

    const draw = () => {
      box.replaceChildren(...items.map((it, idx) => {
        // 사용 중인 곡집 + (지금 고른 곡집이 사용 안 함이어도 표시)
        const books = opt.songbooks.filter((b) => b.active || b.id === it.songbook_id);
        const sel = h('select', {
          'aria-label': '곡집 선택',
          onchange: (e) => {
            const v = e.target.value;
            it.isHymn = v === 'hymn';
            it.isCustom = v === 'custom';
            it.songbook_id = v && !it.isHymn && !it.isCustom ? Number(v) : null;
            if (!it.isHymn) { it.hymn_no = null; it.tokens = []; }
            draw();
            if (it.isCustom) box.children[idx].querySelector('.book-name').focus();
          },
        },
        h('option', { value: '' }, '곡집 선택'),
        h('option', { value: 'hymn', selected: it.isHymn }, '찬송가'),
        books.map((b) => h('option', { value: String(b.id), selected: !it.isHymn && it.songbook_id === b.id }, b.name + (b.active ? '' : ' (사용 안 함)'))),
        h('option', { value: 'custom', selected: !!it.isCustom }, '직접 입력'));

        // 목록에 없는 곡집: 이름을 직접 쓰면 저장할 때 곡집 목록에도 등록됨
        const custom = it.isCustom ? h('label', { class: 'field' }, h('span', null, '곡집 이름 (직접 입력)'),
          h('input', {
            type: 'text', class: 'book-name', maxlength: '40', value: it.book || '', autocomplete: 'off', placeholder: '예: 부활절 칸타타 악보',
            oninput: (e) => { it.book = e.target.value; },
          }),
          h('small', { class: 'muted' }, '저장하면 곡집 목록에도 추가되어 다음에는 골라 쓸 수 있습니다.')) : null;

        const hymn = it.isHymn ? h('div', { class: 'hymn-box' },
          h('label', { class: 'field' }, h('span', null, '장'),
            h('input', {
              type: 'text', inputmode: 'numeric', maxlength: '3', value: it.hymn_no || '', placeholder: '예: 100',
              oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, ''); it.hymn_no = e.target.value ? Number(e.target.value) : null; },
            })),
          h('div', { class: 'field' }, h('span', null, '비고 (누른 순서대로)'),
            h('div', { class: 'note-preview' }, it.tokens.length ? it.tokens.join(', ') : h('span', { class: 'muted' }, '아래 버튼을 누르세요')),
            h('div', { class: 'note-chips' },
              notes.map((n) => h('button', { type: 'button', class: 'chip', onclick: () => { it.tokens.push(n.label); draw(); } }, n.label)),
              h('button', { type: 'button', class: 'chip', onclick: () => { it.other = true; draw(); } }, '기타'),
              it.tokens.length ? h('button', { type: 'button', class: 'chip', onclick: () => { it.tokens.pop(); draw(); } }, '↩ 하나 지우기') : null,
              it.tokens.length ? h('button', { type: 'button', class: 'chip', onclick: () => { it.tokens = []; draw(); } }, '모두 지우기') : null),
            it.other ? (() => {
              const inp = h('input', { type: 'text', maxlength: '40', placeholder: '직접 입력 (예: 마지막 절 반복)' });
              return h('div', { style: 'display:flex;gap:8px;margin-top:8px' }, inp,
                h('button', {
                  type: 'button', class: 'btn small', style: 'flex:none',
                  onclick: () => { const v = inp.value.trim().replace(/,/g, ' '); if (v) it.tokens.push(v); it.other = false; draw(); },
                }, '추가'));
            })() : null)) : null;

        const urlInput = (val, ph, onset) => h('input', {
          type: 'url', inputmode: 'url', value: val || '', placeholder: ph, autocomplete: 'off',
          oninput: (e) => onset(e.target.value.trim()),
        });

        return h('div', { class: 'card song-edit' },
          h('div', { class: 'card-title' }, h('b', null, `곡 ${idx + 1}`),
            items.length > 1 || it.songbook_id || it.isHymn || it.isCustom || it.title
              ? h('button', { type: 'button', class: 'btn small danger', onclick: () => { items.splice(idx, 1); draw(); } }, '삭제') : null),
          h('label', { class: 'field' }, h('span', null, '찬양곡집 / 찬송가'), sel),
          custom,
          h('label', { class: 'field' }, h('span', null, '찬양 제목'),
            // 서버에 제목 칸이 아직 없으면(SQL 실행 전) 입력해도 저장되지 않으므로 막아 둠
            h('input', {
              type: 'text', maxlength: '60', value: it.title, autocomplete: 'off', disabled: !opt.song_title,
              placeholder: opt.song_title ? '예: 주님의 은혜' : 'DB 업데이트(SQL 실행) 후 쓸 수 있습니다',
              oninput: (e) => { it.title = e.target.value; },
            })),
          hymn,
          h('label', { class: 'field' }, h('span', null, '음원 주소 (전체) · 유튜브, 유빌라테, 중앙아트'),
            urlInput(it.url_all, 'https://youtu.be/…', (v) => { it.url_all = v; })),
          it.showParts
            ? PARTS.map(([k, l]) => h('label', { class: 'field' }, h('span', null, `${l} 음원`),
              urlInput(it.urls[k], 'https://youtu.be/…', (v) => { it.urls[k] = v; })))
            : h('button', { type: 'button', class: 'btn small', onclick: () => { it.showParts = true; draw(); } }, '+ 파트별 음원 추가'));
      }),
      h('button', { type: 'button', class: 'btn block', style: 'margin-bottom:12px', onclick: () => { items.push({ songbook_id: null, title: '', hymn_no: null, tokens: [], url_all: '', urls: {}, showParts: false, isHymn: false }); draw(); } }, '+ 곡 추가'),
      h('button', { type: 'button', class: 'btn primary block', onclick: save }, '저장'));
    };

    // 저장 전에 앱에서 열 수 있는 주소인지 확인(잘린 주소·채널 주소 등은 여기서 알려 줌)
    const badUrl = (u) => u && !practicePage(u) && !ytEmbed(u);
    const bookName = (it) => (it.isCustom ? (it.book || '').trim().replace(/\s+/g, ' ') : '');
    const save = async () => {
      const use = [];
      for (const [i, it] of items.entries()) {
        if ([it.url_all, ...Object.values(it.urls)].some(badUrl)) {
          return toast(`곡 ${i + 1}: 주소를 확인하세요. 유튜브 영상(재생목록), 유빌라테, 중앙아트 연습 페이지 주소만 열 수 있습니다.`, true);
        }
        if (!it.isHymn && !it.songbook_id) {
          if (!bookName(it) && !it.title.trim() && !it.url_all && !Object.values(it.urls).some(Boolean)) continue; // 빈 곡은 무시
          if (!it.isCustom) return toast(`곡 ${i + 1}: 곡집 또는 찬송가를 고르세요.`, true);
          if (!bookName(it)) return toast(`곡 ${i + 1}: 곡집 이름을 입력하세요.`, true);
        }
        if (it.isHymn && !it.hymn_no) return toast(`곡 ${i + 1}: 찬송가 장수를 입력하세요.`, true);
        use.push(it);
      }
      // 직접 쓴 곡집: 같은 이름이 있으면 그것을 쓰고, 없으면 새로 등록
      for (const it of use.filter((x) => x.isCustom)) {
        const name = bookName(it);
        let b = opt.songbooks.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!b) {
          const made = await run(() => api('gloria_songbook_save', { p_token: S.token, p_id: null, p_name: name, p_active: true }));
          if (!made) return;
          b = { id: made.id, name, active: true };
          opt.songbooks.unshift(b);
        }
        it.songbook_id = b.id;
        it.isCustom = false;
      }
      const out = use.map((it) => ({
        ...(it.isHymn ? { hymn_no: it.hymn_no, note: it.tokens.join(', ') } : { songbook_id: it.songbook_id }),
        title: it.title.trim(), url_all: it.url_all, urls: it.urls,
      }));
      const r = await run(() => api('gloria_event_songs_save', { p_token: S.token, p_event_id: ev.id, p_items: out }));
      if (!r) return;
      // 합쳐 보여 준 오후 쪽 곡은 위에서 함께 저장됐으므로 비움
      for (const id of ev.mergedIds) {
        if (!await run(() => api('gloria_event_songs_save', { p_token: S.token, p_event_id: id, p_items: [] }))) return;
      }
      close();
      toast('연습곡을 저장했습니다.');
      renderSongs();
    };

    // 지난 일정 곡 가져오기: 이 일정보다 앞선 가장 최근 일정의 연습곡을 그대로 복사(저장은 직접)
    const copyPrev = async () => {
      const d = await run(() => api('gloria_songs', { p_token: S.token, p_from: addDays(ev.event_date, -180), p_to: ev.event_date }));
      if (!d) return;
      const days = songDays(d.events);
      const idx = days.findIndex((e) => e.id === ev.id);
      const before = (idx >= 0 ? days.slice(0, idx) : days.filter((e) => e.event_date < ev.event_date));
      const src = before.reverse().find((e) => e.songs.length);
      if (!src) return toast('가져올 지난 연습곡이 없습니다.', true);
      const filled = items.some((it) => it.isHymn || it.songbook_id || bookName(it) || it.title || it.url_all);
      if (!window.confirm(`${songDayTitle(src)}의 연습곡 ${src.songs.length}개를 가져올까요?` + (filled ? '\n지금 입력한 내용은 바뀝니다.' : ''))) return;
      items.splice(0, items.length, ...src.songs.map((x) => ({
        songbook_id: x.songbook_id, title: x.title || '', hymn_no: x.hymn_no, isHymn: !!x.hymn_no,
        tokens: x.note ? x.note.split(/\s*,\s*/).filter(Boolean) : [],
        url_all: x.url_all || '', urls: { ...(x.urls || {}) }, showParts: Object.keys(x.urls || {}).length > 0,
      })));
      draw();
      toast('가져왔습니다. 확인 후 [저장]을 누르세요.');
    };

    close = openSheet(`${songDayTitle(ev)} · 연습곡`, h('div', null,
      h('button', { type: 'button', class: 'btn block', style: 'margin-bottom:12px', onclick: copyPrev }, icon('copy'), '지난 일정 곡 가져오기'),
      !opt.songbooks.some((b) => b.active) ? h('div', { class: 'notice warn', style: 'margin:0 0 10px' }, '사용 중인 찬양곡집이 없습니다. 곡집 선택에서 [직접 입력]을 고르거나 [찬양곡집 관리]에서 등록하세요. (찬송가는 바로 쓸 수 있습니다)') : null,
      box));
    draw();
  }

  // 찬양곡집 / 비고 항목 관리 (공통 모양)
  function optionManager({ title, key, field, saveFn, help, placeholder }) {
    return async function open() {
      const opt = await run(() => api('gloria_song_options', { p_token: S.token }));
      if (!opt) return;
      const list = opt[key];
      const input = h('input', { type: 'text', maxlength: field === 'name' ? '40' : '20', placeholder });
      let close;
      const reopen = () => { close(); open(); };
      const add = async () => {
        const v = input.value.trim();
        if (!v) return toast('이름을 입력하세요.', true);
        const r = await run(() => api(saveFn, { p_token: S.token, p_id: null, [field === 'name' ? 'p_name' : 'p_label']: v, p_active: true }));
        if (r) { toast('추가했습니다.'); reopen(); }
      };
      const toggle = async (x) => {
        const r = await run(() => api(saveFn, { p_token: S.token, p_id: x.id, [field === 'name' ? 'p_name' : 'p_label']: x[field], p_active: !x.active }));
        if (r) reopen();
      };
      close = openSheet(title, h('div', null,
        h('p', { class: 'muted small', style: 'margin-top:0' }, help),
        h('div', { style: 'display:flex;gap:8px;margin-bottom:12px' }, input,
          h('button', { type: 'button', class: 'btn primary', style: 'flex:none', onclick: add }, '추가')),
        list.length ? h('div', { class: 'card' }, list.map((x) => h('div', { class: 'list-item' },
          h('div', { class: 'list-main' }, h('div', { class: 't' }, x[field],
            h('span', { class: 'tag' + (x.active ? ' ok' : '') }, x.active ? '사용 중' : '사용 안 함'))),
          h('button', { type: 'button', class: 'btn small', onclick: () => toggle(x) }, x.active ? '사용 안 함으로' : '다시 사용'))))
          : h('div', { class: 'empty' }, '등록된 항목이 없습니다.')));
    };
  }
  const songbookManager = optionManager({
    title: '찬양곡집 관리', key: 'songbooks', field: 'name', saveFn: 'gloria_songbook_save', placeholder: '예: 중앙성가 70',
    help: '몇 달 동안 쓸 찬양곡집을 등록하세요. 다 쓴 곡집은 "사용 안 함"으로 바꾸면 선택 목록에서 숨겨집니다(지난 기록은 그대로 남음). 찬송가는 항상 맨 위에 있으므로 등록하지 않아도 됩니다.',
  });
  const noteManager = optionManager({
    title: '비고 항목 관리', key: 'notes', field: 'label', saveFn: 'gloria_note_item_save', placeholder: '예: 6절',
    help: '찬송가를 고를 때 누르는 비고 버튼입니다(1절, 2절, 간주 …). 버튼에 없는 내용은 편집 화면에서 "기타"를 눌러 직접 쓸 수 있습니다.',
  });

  // ------------------------------------------------------------------
  // 말씀 첫 화면 (성경구절 · 설교 요약 · 공지사항)
  // ------------------------------------------------------------------
  const CHURCH = 'icons/church.png?v=48';
  function resetWord() { S.wordDate = null; S.notices = null; S.noticeOpen = undefined; S.noticeLimit = 5; }
  const fmtDateKo = (s) => { const d = parseYmd(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`; };

  // 웹에디터 글은 HTML이 아니라 문단 목록으로 저장: [{ t: 'p'|'h'|'li', s: [[글, 굵게], …] }]
  function richNodes(blocks) {
    const out = [];
    let ul = null;
    for (const b of Array.isArray(blocks) ? blocks : []) {
      const kids = (b.s || []).map(([text, bold]) => (bold ? h('b', null, text) : text));
      if (b.t === 'li') {
        if (!ul) out.push(ul = h('ul'));
        ul.append(h('li', null, kids));
      } else {
        ul = null;
        out.push(h(b.t === 'h' ? 'h2' : 'p', null, kids));
      }
    }
    return out;
  }
  function readRich(root) {
    const out = [];
    let cur = null;
    const flush = () => {
      if (cur && cur.s.some(([x]) => x.trim())) {
        cur.s[0][0] = cur.s[0][0].trimStart();
        const last = cur.s[cur.s.length - 1];
        last[0] = last[0].trimEnd();
        cur.s = cur.s.filter(([x]) => x);
        out.push(cur);
      }
      cur = null;
    };
    const walk = (node, t, bold) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) {
          const text = c.data.replace(/[\s\u00a0]+/g, ' ');
          if (!text) continue;
          cur = cur || { t, s: [] };
          const b = bold && t !== 'h';
          const last = cur.s[cur.s.length - 1];
          if (last && last[1] === b) last[0] += text; else cur.s.push([text, b]);
        } else if (c.nodeType === 1) {
          const tag = c.tagName;
          if (tag === 'BR') { flush(); continue; }
          const w = c.style.fontWeight;
          const b = tag === 'B' || tag === 'STRONG' || w === 'bold' || Number(w) >= 600 || (bold && !(w === 'normal' || Number(w) < 600 && w !== ''));
          if (/^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE)$/.test(tag)) {
            flush();
            walk(c, /^H/.test(tag) ? 'h' : tag === 'LI' ? 'li' : t, b);
            flush();
          } else walk(c, t, b);
        }
      }
    };
    walk(root, 'p', false);
    flush();
    return out;
  }

  // 간단한 웹에디터: 소제목 · 굵게 · 목록 · 되돌리기. 붙여넣기는 글만 가져옴
  function richEditor(blocks, label) {
    const area = h('div', { class: 'rich rich-area', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label });
    const nodes = richNodes(blocks);
    area.append(...(nodes.length ? nodes : [h('p', null, h('br'))]));
    const cmd = (name, val) => {
      area.focus();
      document.execCommand('defaultParagraphSeparator', false, 'p');
      document.execCommand('styleWithCSS', false, false);
      document.execCommand(name, false, val);
      mark();
    };
    const inHead = () => /^h\d$/i.test(document.queryCommandValue('formatBlock'));
    const tool = (name, kid, fn) => h('button', {
      type: 'button', 'aria-label': name, title: name,
      onmousedown: (e) => e.preventDefault(),   // 글 선택이 풀리지 않게
      onclick: fn,
    }, kid);
    const bHead = tool('소제목', '소제목', () => cmd('formatBlock', inHead() ? '<p>' : '<h2>'));
    const bBold = tool('굵게', h('b', null, '굵게'), () => cmd('bold'));
    const bList = tool('목록', icon('list'), () => cmd('insertUnorderedList'));
    const bUndo = tool('되돌리기', icon('undo'), () => cmd('undo'));
    const mark = () => {
      const on = (b, v) => { b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); };
      const head = inHead();
      on(bHead, head);
      on(bBold, !head && document.queryCommandState('bold'));
      on(bList, document.queryCommandState('insertUnorderedList'));
    };
    for (const ev of ['keyup', 'mouseup', 'focus']) area.addEventListener(ev, mark);
    area.addEventListener('focus', () => document.execCommand('defaultParagraphSeparator', false, 'p'));
    area.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n{2,}/g, '\n');
      document.execCommand('insertText', false, text);
    });
    area.addEventListener('drop', (e) => e.preventDefault());
    return {
      el: h('div', { class: 'rich-box' }, h('div', { class: 'rich-tools', role: 'toolbar', 'aria-label': '글 꾸미기' }, bHead, bBold, bList, bUndo), area),
      read: () => readRich(area),
    };
  }

  // 성경구절 칸: 6줄이 넘으면 칸 안에서 스크롤(끝까지 읽으면 안내가 사라짐)
  function verseBox(w) {
    const box = h('div', { class: 'verse' }, w.verse);
    const hint = h('p', { class: 'verse-hint' }, icon('down'), '밀어 올리면 이어집니다');
    const onScroll = () => {
      const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
      box.classList.toggle('more', !end);
      hint.style.visibility = end ? 'hidden' : '';
    };
    const fit = () => {
      if (!box.isConnected) return window.removeEventListener('resize', fit);
      box.classList.remove('long', 'more');
      const long = box.scrollHeight > 6 * parseFloat(getComputedStyle(box).lineHeight) + 4;
      hint.hidden = !long;
      box.classList.toggle('long', long);
      if (long) {
        box.setAttribute('tabindex', '0'); box.setAttribute('role', 'region'); box.setAttribute('aria-label', '성경구절');
        onScroll();
      } else for (const a of ['tabindex', 'role', 'aria-label']) box.removeAttribute(a);
    };
    hint.hidden = true;
    box.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', fit);
    requestAnimationFrame(fit);
    return h('section', { class: 'verse-wrap' }, box, hint, h('p', { class: 'verse-ref' }, w.verse_ref));
  }
  const sermonCard = (w) => (w.sermon_title || (w.sermon || []).length ? h('article', { class: 'card sermon' },
    h('p', { class: 'sermon-label' }, '설교말씀 요약'),
    w.sermon_title ? h('h1', null, w.sermon_title) : null,
    h('div', { class: 'rich' }, richNodes(w.sermon))) : null);

  // 날짜와 화살표 + 구절 + 설교 요약 (move = 날짜를 바꿔 다시 그리는 함수)
  function wordParts(d, move) {
    const w = d.word;
    const arrow = (name, ico, date) => h('button', {
      type: 'button', class: 'word-arrow', 'aria-label': name, disabled: !date, onclick: () => { S.wordDate = date; move(); },
    }, icon(ico));
    return [
      h('div', { class: 'word-nav' },
        arrow('이전 말씀', 'left', d.prev),
        h('div', { class: 'word-date' }, h('span', null, fmtDateKo(w.word_date)), w.word_date === d.latest ? h('span', { class: 'word-new' }, '최신') : null),
        arrow('다음 말씀', 'right', d.next)),
      verseBox(w), sermonCard(w)];
  }
  const wordPage = (...kids) => h('div', { class: 'word-page' }, h('img', { class: 'word-photo', src: CHURCH, alt: '' }), kids);

  let wordSeq = 0;
  async function renderWord() {
    const seq = ++wordSeq;
    const isAdmin = S.role === 'admin';
    const [d, n] = await Promise.all([
      run(() => api('gloria_word', { p_date: S.wordDate })),
      S.notices || run(() => api('gloria_notices', { p_token: S.token, p_limit: S.noticeLimit })),
    ]);
    if (S.tab !== 'word' || !S.token || seq !== wordSeq) return;
    if (d) S.wordLatest = d.latest;
    S.notices = n || null;
    view(wordPage(
      isAdmin ? h('div', { class: 'btn-row word-admin' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => wordEditor(null) }, icon('plus'), '새 말씀 올리기'),
        d && d.word ? h('button', { type: 'button', class: 'btn', onclick: () => wordEditor(d.word) }, icon('edit'), '이 말씀 고치기') : null) : null,
      !d ? h('div', { class: 'card empty' }, '말씀을 불러오지 못했습니다.')
        : d.word ? wordParts(d, renderWord) : h('div', { class: 'card empty' }, '아직 올린 말씀이 없습니다.'),
      noticeCard(n, isAdmin)));
  }

  // 로그인하지 않은 사람: 말씀만(공지는 숨김)
  async function renderPublicWord() {
    const seq = ++wordSeq;
    const d = await run(() => api('gloria_word', { p_date: S.wordDate }));
    if (S.token || seq !== wordSeq || !d || !d.word) return;
    view(wordPage(wordParts(d, renderPublicWord),
      h('button', { type: 'button', class: 'btn primary block', onclick: () => { window.scrollTo(0, 0); renderLogin(); } }, '로그인 화면으로')));
  }

  function noticeCard(n, isAdmin) {
    const box = h('section', { class: 'card notices' });
    if (S.noticeOpen === undefined && n && n.items.length) S.noticeOpen = n.items[0].id;
    const draw = () => box.replaceChildren(...[
      h('div', { class: 'card-title' }, h('h2', null, '공지사항'),
        isAdmin ? h('button', { type: 'button', class: 'btn small', onclick: () => noticeEditor(null) }, icon('plus'), '공지 올리기') : null),
      !n ? h('div', { class: 'empty' }, '공지를 불러오지 못했습니다.')
        : !n.items.length ? h('div', { class: 'empty' }, '올린 공지가 없습니다.') : null,
      ...(n ? n.items : []).map((x) => {
        const open = S.noticeOpen === x.id;
        return h('div', { class: 'notice-item' },
          h('button', { type: 'button', class: 'notice-head', 'aria-expanded': String(open), onclick: () => { S.noticeOpen = open ? null : x.id; draw(); } },
            h('span', { class: 'nt' }, x.title), h('span', { class: 'nd' }, fmtDate(x.date))),
          open ? h('div', { class: 'notice-body rich' }, richNodes(x.body),
            isAdmin ? h('button', { type: 'button', class: 'btn small', onclick: () => noticeEditor(x) }, icon('edit'), '이 공지 고치기') : null) : null);
      }),
      n && n.total > n.items.length ? h('button', { type: 'button', class: 'notice-more', onclick: async () => {
        const r = await run(() => api('gloria_notices', { p_token: S.token, p_limit: S.noticeLimit + 20 }));
        if (r) { S.noticeLimit += 20; S.notices = n = r; draw(); }
      } }, '지난 공지 더 보기') : null,
    ].filter(Boolean));
    draw();
    return box;
  }

  // 올리기 화면 공통: 입력 → [미리보기] ↔ [올리기], 고칠 때는 [삭제]
  function postEditor({ title, fields, value, preview, check, save, remove, isNew }) {
    const first = JSON.stringify(value());
    let done = false;
    const pv = h('div', { class: 'post-preview' });
    pv.hidden = true;
    const send = async () => {
      const bad = check(value());
      if (bad) return toast(bad, true);
      if (await run(() => save(value()))) finish(isNew ? '올렸습니다.' : '고쳤습니다.');
    };
    const finish = (msg) => { done = true; close(); toast(msg); S.notices = null; if (S.tab === 'word') renderWord(); };
    const pvBtn = h('button', { type: 'button', class: 'btn', onclick: () => {
      const show = pv.hidden;
      if (show) pv.replaceChildren(...preview(value()).filter(Boolean));
      pv.hidden = !show; form.hidden = show;
      pvBtn.textContent = show ? '다시 고치기' : '미리보기';
      const sheet = form.closest('.sheet'); if (sheet) sheet.scrollTop = 0;
    } }, '미리보기');
    const form = h('div', null, fields, isNew ? null : h('button', { type: 'button', class: 'btn danger block', onclick: async () => {
      if (!window.confirm('삭제할까요? 되돌릴 수 없습니다.')) return;
      if (await run(remove)) finish('삭제했습니다.');
    } }, '삭제'));
    const close = openSheet(title, h('div', null, form, pv,
      h('div', { class: 'btn-row post-foot' }, pvBtn, h('button', { type: 'button', class: 'btn primary', style: 'flex:2', onclick: send }, isNew ? '올리기' : '저장'))),
    () => done || JSON.stringify(value()) === first || window.confirm('쓰던 글이 사라집니다. 닫을까요?'));
  }

  // 새 글의 날짜: 가까운 주일(일~수요일은 지난 주일, 목~토요일은 다가오는 주일)
  const nearSunday = () => { const t = today(); const k = parseYmd(t).getDay(); return addDays(t, k <= 3 ? -k : 7 - k); };

  function wordEditor(w) {
    const date = h('input', { type: 'date', value: w ? w.word_date : nearSunday() });
    const verse = h('textarea', { maxlength: '3000', rows: '4', placeholder: '말씀 본문. 줄을 바꾸면 그대로 보입니다.', value: w ? w.verse : '' });
    const ref = h('input', { type: 'text', maxlength: '60', autocomplete: 'off', placeholder: '예: 시편 100:4 (개역한글)', value: w ? w.verse_ref : '' });
    const st = h('input', { type: 'text', maxlength: '80', autocomplete: 'off', value: (w && w.sermon_title) || '' });
    const ed = richEditor(w && w.sermon, '설교말씀 요약');
    const field = (l, el) => h('label', { class: 'field' }, h('span', null, l), el);
    postEditor({
      title: w ? '말씀 고치기' : '말씀 올리기', isNew: !w,
      fields: [
        field('날짜', date), field('성경구절', verse), field('어디 말씀인가요 (번역본 이름도 함께)', ref), field('설교 제목', st),
        h('div', { class: 'field-rich' }, h('span', null, '설교말씀 요약'), ed.el),
        h('p', { class: 'muted small' }, '올리면 바로 보입니다. 로그인하지 않은 사람도 볼 수 있으니 개인 사정이나 연락처는 쓰지 마세요.')],
      value: () => ({ word_date: date.value, verse: verse.value.trim(), verse_ref: ref.value.trim(), sermon_title: st.value.trim(), sermon: ed.read() }),
      check: (v) => (!v.word_date ? ERR.BAD_DATE : !v.verse || !v.verse_ref ? ERR.NO_VERSE : ''),
      preview: (v) => [h('p', { class: 'word-date' }, v.word_date ? fmtDateKo(v.word_date) : ''), verseBox(v), sermonCard(v)],
      save: async (v) => {
        const r = await api('gloria_word_save', { p_token: S.token, p_id: w ? w.id : null, p_date: v.word_date, p_verse: v.verse, p_verse_ref: v.verse_ref, p_sermon_title: v.sermon_title, p_sermon: v.sermon });
        S.wordDate = v.word_date;
        return r;
      },
      remove: async () => { const r = await api('gloria_word_delete', { p_token: S.token, p_id: w.id }); S.wordDate = null; return r; },
    });
  }

  function noticeEditor(n) {
    const title = h('input', { type: 'text', maxlength: '80', autocomplete: 'off', value: n ? n.title : '' });
    const ed = richEditor(n && n.body, '공지 내용');
    postEditor({
      title: n ? '공지 고치기' : '공지 올리기', isNew: !n,
      fields: [h('label', { class: 'field' }, h('span', null, '제목'), title),
        h('div', { class: 'field-rich' }, h('span', null, '내용'), ed.el),
        h('p', { class: 'muted small' }, '공지는 로그인한 사람에게만 보입니다.')],
      value: () => ({ title: title.value.trim(), body: ed.read() }),
      check: (v) => (v.title ? '' : ERR.NO_TITLE),
      preview: (v) => [h('h2', null, v.title), h('div', { class: 'rich' }, richNodes(v.body))],
      save: async (v) => {
        const r = await api('gloria_notice_save', { p_token: S.token, p_id: n ? n.id : null, p_title: v.title, p_body: v.body });
        S.noticeOpen = r.id;
        return r;
      },
      remove: () => api('gloria_notice_delete', { p_token: S.token, p_id: n.id }),
    });
  }

  // ------------------------------------------------------------------
  // 통계
  // ------------------------------------------------------------------
  function statRange() {
    const t = today();
    switch (S.statPreset) {
      case 'month': return [monthStart(t), monthEnd(t)];
      case 'prev': { const p = addMonths(t, -1); return [p, monthEnd(p)]; }
      case '3m': return [addMonths(t, -2), monthEnd(t)];
      case 'term': return termRange(t);
      default: return [S.statFrom || monthStart(t), S.statTo || t];
    }
  }

  async function renderStats() {
    const isAdmin = S.role === 'admin';
    const [from, to] = statRange();
    const data = await run(() => api('gloria_stats', { p_token: S.token, p_from: from, p_to: to, p_part: isAdmin ? S.statPart : null }));
    if (S.tab !== 'stats') return;

    const presets = chips([['term', '11월~10월'], ['month', '이번 달'], ['prev', '지난 달'], ['3m', '최근 3개월'], ['custom', '직접 선택']],
      S.statPreset, (v) => {
        S.statPreset = v;
        if (v === 'custom' && !S.statFrom) { [S.statFrom, S.statTo] = [monthStart(today()), today()]; }
        renderStats();
      });

    const custom = S.statPreset === 'custom' ? h('div', { class: 'row-2' },
      h('label', { class: 'field' }, h('span', null, '시작'), h('input', { type: 'date', value: from, onchange: (e) => { S.statFrom = e.target.value; renderStats(); } })),
      h('label', { class: 'field' }, h('span', null, '끝'), h('input', { type: 'date', value: to, onchange: (e) => { S.statTo = e.target.value; renderStats(); } }))) : null;

    const filters = h('div', { class: 'card' }, presets, custom,
      isAdmin ? partChips(S.statPart, (p) => { S.statPart = p; renderStats(); }) : null,
      h('div', { class: 'muted small' }, `${fmtDateLong(from)} ~ ${fmtDateLong(data && S.statPreset !== 'term' ? data.to : to)}`));

    if (!data) return view(h('h1', null, '출석 통계'), filters, h('div', { class: 'empty' }, '불러오지 못했습니다.'));

    const tot = data.parts.reduce((a, p) => ({ present: a.present + p.present, absent: a.absent + p.absent }), { present: 0, absent: 0 });
    const r = rateOf(tot.present, tot.absent);

    const big = h('div', { class: 'big-stats' },
      h('div', null, h('b', null, r == null ? '-' : `${r}%`), h('span', null, '출석률')),
      h('div', null, h('b', null, data.event_count), h('span', null, '일정 수')),
      h('div', null, h('b', null, tot.absent), h('span', null, '결석')));

    // 파트별
    const partCard = h('div', { class: 'card' }, h('h2', null, '파트별'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['파트', '인원', '출석', '결석', '출석률'].map((x) => h('th', null, x)))),
        h('tbody', null,
          data.parts.map((p) => h('tr', null, h('td', null, PART_NAME[p.part]), h('td', null, p.members), h('td', null, p.present),
            h('td', null, p.absent), h('td', null, rateEl(p.present, p.absent)))),
          data.parts.length > 1 ? h('tr', { class: 'total' }, h('td', null, '전체'), h('td', null, data.members.length), h('td', null, tot.present),
            h('td', null, tot.absent), h('td', null, rateEl(tot.present, tot.absent))) : null,
          !data.parts.length ? h('tr', null, h('td', { colspan: '5', class: 'muted' }, '기간 내 기록이 없습니다.')) : null))));

    // 월별
    const months = [...new Set(data.months.map((m) => m.month))];
    const partsInData = PARTS.filter(([k]) => data.months.some((m) => m.part === k));
    const monthCard = h('div', { class: 'card' }, h('h2', null, '월별'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, '월'), partsInData.map(([, l]) => h('th', null, l)), partsInData.length > 1 ? h('th', null, '전체') : null)),
        h('tbody', null, months.map((mo) => {
          const rows = data.months.filter((m) => m.month === mo);
          const sum = rows.reduce((a, x) => ({ p: a.p + x.present, a: a.a + x.absent }), { p: 0, a: 0 });
          const [y, mm] = mo.split('-');
          return h('tr', null, h('td', null, `${y}.${mm}`),
            partsInData.map(([k]) => { const x = rows.find((m) => m.part === k); return h('td', null, x ? rateEl(x.present, x.absent) : '-'); }),
            partsInData.length > 1 ? h('td', null, rateEl(sum.p, sum.a)) : null);
        }),
        !months.length ? h('tr', null, h('td', { class: 'muted' }, '기간 내 기록이 없습니다.')) : null))));

    // 개인별
    const people = data.members.slice();
    if (S.statSort === 'rate') {
      people.sort((a, b) => (rateOf(a.present, a.absent) ?? -1) - (rateOf(b.present, b.absent) ?? -1));
    }
    const personCard = h('div', { class: 'card' },
      h('div', { class: 'card-title' }, h('h2', null, `개인별 (${people.length}명)`),
        h('button', { type: 'button', class: 'btn small', onclick: () => downloadCsv(data, from) }, 'CSV 저장')),
      chips([['part', '파트·이름순'], ['rate', '출석률 낮은 순']], S.statSort, (v) => { S.statSort = v; renderStats(); }),
      people.map((m) => {
        const rr = rateOf(m.present, m.absent);
        return h('div', { class: 'person' },
          h('div', { class: 'nm' }, m.name, isAdmin && !S.statPart ? h('span', { class: 'tag part' }, PART_NAME[m.part]) : null),
          rateEl(m.present, m.absent),
          h('div', { class: 'bar' }, h('i', { style: `width:${rr || 0}%` })),
          h('div', { class: 'meta' }, `출석 ${m.present} · 결석 ${m.absent}` + ` / 대상 ${m.eligible}회`));
      }),
      !people.length ? h('div', { class: 'empty' }, '기간 내 대상 대원이 없습니다.') : null);

    const note = h('p', { class: 'muted small' },
      '출석률 = 출석 ÷ (출석 + 결석). 출석을 누르지 않은 대원은 결석입니다. 오늘 일정은 한 파트라도 체크를 시작하면 모든 파트를 함께 셉니다. 각 대원의 시작일 이전·탈퇴일 이후·홀드 기간 일정, 취소된 일정, 아직 진행되지 않은 일정은 제외됩니다.');

    view(h('h1', null, S.role === 'admin' ? '출석 통계' : `출석 통계 · ${PART_NAME[S.role]}`), filters, big, partCard, monthCard, personCard, note);
  }

  function downloadCsv(data, from) {
    const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [['이름', '파트', '시작일', '탈퇴일', '대상', '출석', '결석', '출석률(%)'].join(',')];
    for (const m of data.members) {
      const r = rateOf(m.present, m.absent);
      lines.push([m.name, PART_NAME[m.part], m.start_date, m.end_date || '', m.eligible, m.present, m.absent, r == null ? '' : r].map(esc).join(','));
    }
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `글로리아_출석통계_${from}_${data.to}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ------------------------------------------------------------------
  // 관리자: 대원 관리
  // ------------------------------------------------------------------
  // 홀드: 시작일 ~ 복귀일 전날. 복귀일이 없으면 미정
  const holdNow = (m) => (m.holds || []).find((x) => x.start_date <= today() && (!x.return_date || x.return_date > today()));
  const holdNext = (m) => (m.holds || []).filter((x) => x.start_date > today()).pop(); // 최근 순이라 마지막이 가장 가까움
  const holdText = (x) => `${x.start_date}부터 · ` + (x.return_date ? `${x.return_date} 복귀` : '복귀일 미정');

  async function renderMembers() {
    const all = await run(() => api('gloria_members', { p_token: S.token }));
    if (S.tab !== 'members') return;
    if (!all) return view(h('h1', null, '대원 관리'), h('div', { class: 'empty' }, '불러오지 못했습니다.'));
    const t = today();
    const isActive = (m) => !m.end_date || m.end_date >= t;
    const q = S.memberQuery.trim();
    const list = all.filter((m) => (!S.memberPart || m.part === S.memberPart)
      && (S.memberShowEnded || isActive(m))
      && (!q || m.name.includes(q)));
    const attending = (m) => isActive(m) && takesAttendance(m.part) && !holdNow(m);
    const activeCount = all.filter(attending).length;
    const holdCount = all.filter((m) => isActive(m) && takesAttendance(m.part) && holdNow(m)).length;
    const noPinCount = all.filter((m) => isActive(m) && !m.has_pin).length;

    const counts = PARTS.map(([k, l]) => `${l} ${all.filter((m) => m.part === k && attending(m)).length}`).join(' · ');
    const extras = NO_ATTEND.map(([k, l]) => [l, all.filter((m) => m.part === k && isActive(m)).length])
      .filter(([, n]) => n).map(([l, n]) => `${l} ${n}명`).join(' · ');

    const search = h('input', {
      type: 'text', placeholder: '이름 검색', value: S.memberQuery, 'aria-label': '이름 검색',
      oninput: (e) => { S.memberQuery = e.target.value; clearTimeout(search._t); search._t = setTimeout(() => renderMembers().then(() => { const el = $('#app input[type=text]'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }), 250); },
    });

    view(h('h1', null, '대원 관리'),
      h('div', { class: 'card' },
        h('div', { class: 'muted small', style: 'margin-bottom:8px' }, `활동 중 ${activeCount}명 — ${counts}` + (holdCount ? ` · 홀드 중 ${holdCount}명` : ''),
          extras ? h('div', null, `${extras} (출석 체크 없음)`) : null),
        h('div', { class: 'btn-row', style: 'margin-bottom:10px' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => memberForm(null) }, '+ 대원 추가'),
          h('button', { type: 'button', class: 'btn', onclick: importForm }, '일괄 등록')),
        h('button', {
          type: 'button', class: 'btn block', style: 'margin-bottom:10px',
          onclick: () => initialPinForm(all.filter(isActive)),
        }, icon('phone'), '초기 PIN 일괄 입력 (휴대폰 뒷자리)'),
        h('button', {
          type: 'button', class: 'btn block', style: 'margin-bottom:10px', disabled: noPinCount === 0,
          onclick: () => issuePins(null, `PIN이 없는 활동 중 대원 ${noPinCount}명에게 개인 PIN을 발급할까요?`),
        }, icon('card'), noPinCount ? `개인 PIN 일괄 발급 (미발급 ${noPinCount}명)` : '모든 대원에게 개인 PIN이 있습니다'),
        partChips(S.memberPart, (p) => { S.memberPart = p; renderMembers(); }, ALL_PARTS),
        h('div', { style: 'display:flex;gap:8px;align-items:center' }, search,
          h('label', { class: 'small', style: 'flex:none;display:flex;gap:4px;align-items:center' },
            h('input', { type: 'checkbox', checked: S.memberShowEnded, onchange: (e) => { S.memberShowEnded = e.target.checked; renderMembers(); } }), '탈퇴자 포함'))),
      h('div', { class: 'card' },
        list.map((m) => h('div', { class: 'list-item clickable', onclick: () => memberForm(m) },
          h('div', { class: 'list-main' },
            h('div', { class: 't' }, m.name, h('span', { class: 'tag part' }, PART_NAME[m.part]),
              !isActive(m) ? h('span', { class: 'tag ended' }, '탈퇴') : null,
              isActive(m) && takesAttendance(m.part) && holdNow(m) ? h('span', { class: 'tag hold' }, '홀드 중')
                : isActive(m) && takesAttendance(m.part) && holdNext(m) ? h('span', { class: 'tag' }, '홀드 예정') : null,
              isActive(m) && !m.has_pin ? h('span', { class: 'tag special' }, 'PIN 미발급') : null,
              isActive(m) && m.must_change ? h('span', { class: 'tag' }, 'PIN 변경 전') : null,
              m.staff_role ? h('span', { class: 'tag ok' }, m.staff_role === 'admin' ? '관리자' : `${PART_NAME[m.staff_role]} 파트장`) : null),
            h('div', { class: 's' }, `시작 ${m.start_date}` + (m.end_date ? ` · 탈퇴 ${m.end_date}` : '') + (m.memo ? ` · ${m.memo}` : '')),
            isActive(m) && takesAttendance(m.part) && (holdNow(m) || holdNext(m)) ? h('div', { class: 's' }, `홀드 ${holdText(holdNow(m) || holdNext(m))}`) : null),
          h('span', { class: 'muted', 'aria-hidden': 'true' }, '›'))),
        !list.length ? h('div', { class: 'empty' }, all.length ? '조건에 맞는 대원이 없습니다.' : '등록된 대원이 없습니다. [+ 대원 추가] 또는 [일괄 등록]으로 시작하세요.') : null));
  }

  function memberForm(m) {
    const isNew = !m;
    const name = h('input', { type: 'text', value: m ? m.name : '', maxlength: '30', required: true, autocomplete: 'off' });
    const part = h('select', null, ALL_PARTS.map(([k, l]) => h('option', { value: k, selected: m ? m.part === k : S.memberPart === k }, l)));
    const start = h('input', { type: 'date', value: m ? m.start_date : today(), required: true });
    const end = h('input', { type: 'date', value: m && m.end_date ? m.end_date : '' });
    const memo = h('input', { type: 'text', value: m && m.memo ? m.memo : '', maxlength: '200', placeholder: '선택 사항' });
    const staffRole = h('select', null,
      h('option', { value: '' }, '없음 (일반 대원)'),
      Object.entries(STAFF_ROLE_NAME).map(([k, l]) => h('option', { value: k, selected: !!m && m.staff_role === k }, l)));
    const initPin = h('input', { type: 'text', inputmode: 'numeric', maxlength: '8', autocomplete: 'off', placeholder: '예: 휴대폰 뒷 4자리' });
    let close;
    const setInit = async () => {
      if (!/^[0-9]{4,8}$/.test(initPin.value)) return toast('초기 PIN은 숫자 4~8자리입니다.', true);
      if (m.has_pin && !window.confirm(`${m.name} 대원의 PIN을 새 초기 PIN으로 바꿀까요?\n기존 PIN은 더 이상 쓸 수 없고, 로그인된 기기는 로그아웃됩니다.`)) return;
      const r = await run(() => api('gloria_member_pins_set', { p_token: S.token, p_items: [{ id: m.id, pin: initPin.value }] }));
      if (!r) return;
      if (r.failed.length) return toast(`지정하지 못했습니다: ${PIN_FAIL[r.failed[0].error] || r.failed[0].error}`, true);
      close();
      toast(`${m.name} 대원의 초기 PIN을 지정했습니다.`);
      renderMembers();
    };
    const save = async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return toast('이름을 입력해 주세요.', true);
      const r = await run(() => api('gloria_member_save', {
        p_token: S.token, p_id: m ? m.id : null, p_name: name.value, p_part: part.value,
        p_start: start.value || null, p_end: end.value || null, p_memo: memo.value,
        p_staff_role: staffRole.value || null,
      }));
      if (!r) return;
      close();
      toast(isNew ? '대원을 추가했습니다.' : '저장했습니다.');
      renderMembers();
    };
    const del = async () => {
      if (!window.confirm(`${m.name} 대원을 완전히 삭제할까요?\n이 대원의 모든 출석 기록도 함께 삭제되며 되돌릴 수 없습니다.\n\n그만두신 경우에는 삭제 대신 "탈퇴일"을 입력하세요.`)) return;
      const r = await run(() => api('gloria_member_delete', { p_token: S.token, p_id: m.id }).then(() => true));
      if (!r) return;
      close();
      toast('삭제했습니다.');
      renderMembers();
    };
    close = openSheet(isNew ? '대원 추가' : '대원 정보 수정', h('form', { onsubmit: save },
      h('label', { class: 'field' }, h('span', null, '이름'), name),
      h('label', { class: 'field' }, h('span', null, '파트 (지휘자·반주자 포함)'), part),
      h('p', { class: 'muted small' }, '지휘자·반주자는 출석 체크와 통계에서 빠지고, 로그인해서 연습곡은 볼 수 있습니다.'),
      h('div', { class: 'row-2' },
        h('label', { class: 'field' }, h('span', null, '시작일'), start),
        h('label', { class: 'field' }, h('span', null, '탈퇴일 (활동 중이면 비움)'), end)),
      h('label', { class: 'field' }, h('span', null, '메모'), memo),
      h('label', { class: 'field' }, h('span', null, '임원 지정'), staffRole),
      h('p', { class: 'muted small' }, '임원으로 지정하면 이 대원이 개인 PIN으로 로그인했을 때 해당 화면(파트장: 자기 파트 출석체크·통계 / 관리자: 전체 관리)이 열립니다. 바꾸면 로그인된 기기에도 바로 반영됩니다.'),
      h('p', { class: 'muted small' }, '시작일 이전과 탈퇴일 이후의 일정은 출석 명단과 통계에서 자동으로 제외됩니다.'),
      !isNew && m.holds && takesAttendance(m.part) ? h('div', { class: 'card', style: 'margin:4px 0 14px' },
        h('div', { class: 'card-title' },
          h('b', null, '홀드 (장기 휴식)'),
          h('span', { class: 'muted small' }, holdNow(m) ? '홀드 중' : holdNext(m) ? '홀드 예정' : '없음')),
        holdNow(m) || holdNext(m) ? h('p', { class: 'small', style: 'margin:0 0 8px' }, holdText(holdNow(m) || holdNext(m))) : null,
        h('button', { type: 'button', class: 'btn block', onclick: () => { close(); holdSheet(m); } },
          m.holds.length ? '⏸ 홀드 관리' : '⏸ 홀드 등록')) : null,
      !isNew ? h('div', { class: 'card', style: 'margin:4px 0 14px' },
        h('div', { class: 'card-title' },
          h('b', null, '개인 PIN'),
          h('span', { class: 'muted small' }, !m.has_pin ? '미발급' : m.must_change ? '발급됨 · 대원이 아직 안 바꿈' : m.kept_pin ? '발급됨 · 처음 PIN 그대로 사용' : '발급됨 · 대원이 변경함')),
        h('div', { style: 'display:flex;gap:8px;margin-bottom:8px' },
          initPin,
          h('button', { type: 'button', class: 'btn', style: 'flex:none', onclick: setInit }, '초기 PIN 지정')),
        h('button', {
          type: 'button', class: 'btn block',
          onclick: () => {
            close();
            issuePins([m.id], m.has_pin
              ? `${m.name} 대원의 개인 PIN을 재발급할까요?\n기존 PIN은 더 이상 쓸 수 없고, 로그인된 기기는 로그아웃됩니다.`
              : `${m.name} 대원에게 개인 PIN을 발급할까요?`);
          },
        }, m.has_pin ? '난수 PIN 재발급' : '난수 PIN 발급'),
        h('p', { class: 'muted small', style: 'margin:8px 0 0' }, '어느 쪽이든 대원은 첫 로그인 때 새 PIN으로 바꿔야 합니다.')) : null,
      h('div', { class: 'btn-row' },
        !isNew ? h('button', { type: 'button', class: 'btn danger', onclick: del }, '삭제') : null,
        h('button', { type: 'submit', class: 'btn primary' }, '저장'))));
  }

  // 홀드 등록·수정·복귀 처리. edit = 수정할 홀드(없으면 새로 등록)
  function holdSheet(m, edit = null) {
    const cur = holdNow(m);
    const start = h('input', { type: 'date', value: edit ? edit.start_date : today(), required: true });
    const back = h('input', { type: 'date', value: edit && edit.return_date ? edit.return_date : '' });
    const reason = h('input', { type: 'text', maxlength: '200', autocomplete: 'off', placeholder: '선택 사항 · 관리자만 봄', value: edit && edit.reason ? edit.reason : '' });
    let close;
    const send = async (fn, args, msg) => {
      const r = await run(() => api(fn, { p_token: S.token, ...args }).then(() => true));
      if (!r) return;
      close();
      toast(msg);
      renderMembers();
    };
    const save = (e) => {
      e.preventDefault();
      if (!start.value) return toast(ERR.BAD_DATE, true);
      if (back.value && back.value <= start.value) return toast(ERR.BAD_HOLD_DATES, true);
      return send('gloria_hold_save', {
        p_id: edit ? edit.id : null, p_member_id: m.id, p_start: start.value, p_return: back.value || null, p_reason: reason.value,
      }, edit ? '홀드를 수정했습니다.' : '홀드를 등록했습니다.');
    };
    const comeBack = () => {
      if (!window.confirm(`${m.name} 대원을 오늘부터 다시 출석 명단에 넣을까요?`)) return null;
      // 오늘 시작한 홀드는 쉰 날이 없으므로 기록을 지움
      return cur.start_date === today()
        ? send('gloria_hold_delete', { p_id: cur.id }, '복귀 처리했습니다.')
        : send('gloria_hold_save', { p_id: cur.id, p_member_id: m.id, p_start: cur.start_date, p_return: today(), p_reason: cur.reason }, '복귀 처리했습니다.');
    };
    const del = (x) => {
      if (!window.confirm(`이 홀드 기록을 삭제할까요?\n(${holdText(x)})\n\n삭제하면 그 기간이 다시 출석 대상이 되어 출석률이 바뀝니다. 다시 나오시는 경우에는 삭제 대신 복귀일을 넣으세요.`)) return null;
      return send('gloria_hold_delete', { p_id: x.id }, '삭제했습니다.');
    };
    close = openSheet(`${m.name} · 홀드`, h('div', null,
      cur && !edit ? h('div', { class: 'card' },
        h('div', { class: 'card-title' }, h('b', null, '지금 홀드 중'), h('span', { class: 'muted small' }, holdText(cur))),
        h('button', { type: 'button', class: 'btn primary block', onclick: comeBack }, '오늘부터 복귀')) : null,
      !cur || edit ? h('form', { onsubmit: save },
        h('div', { class: 'row-2' },
          h('label', { class: 'field' }, h('span', null, '쉬기 시작하는 날'), start),
          h('label', { class: 'field' }, h('span', null, '다시 나오는 날'), back)),
        h('label', { class: 'field' }, h('span', null, '사유'), reason),
        h('p', { class: 'muted small' }, '다시 나오는 날이 미정이면 비워 두세요. 홀드 기간에는 출석 명단과 출석률에서 빠지고 자동 결석도 되지 않습니다. 다시 나오는 날부터 자동으로 명단에 돌아옵니다. 로그인과 연습곡은 그대로 쓸 수 있습니다.'),
        m.staff_role ? h('div', { class: 'notice warn', style: 'margin:0 0 12px' }, '임원으로 지정된 대원입니다. 홀드해도 임원 권한은 그대로이니, 맡을 사람이 바뀌면 임원 지정도 바꿔 주세요.') : null,
        h('button', { type: 'submit', class: 'btn primary block' }, edit ? '수정 저장' : '홀드 등록')) : null,
      m.holds.length && !edit ? [h('h2', { style: 'margin-top:18px' }, '홀드 기록'),
        h('div', { class: 'card' }, m.holds.map((x) => h('div', { class: 'list-item' },
          h('div', { class: 'list-main' },
            h('div', { class: 't' }, holdText(x)),
            x.reason ? h('div', { class: 's' }, x.reason) : null),
          h('div', { style: 'display:flex;gap:6px;flex:none' },
            h('button', { type: 'button', class: 'btn small', onclick: () => { close(); holdSheet(m, x); } }, '수정'),
            h('button', { type: 'button', class: 'btn small danger', onclick: () => del(x) }, '삭제')))))] : null));
  }

  // 개인 PIN 발급 → 결과는 이 화면에서 한 번만 보여줌(서버에는 암호화되어 저장)
  async function issuePins(ids, question) {
    if (!window.confirm(question)) return;
    const list = await run(() => api('gloria_member_pin_issue', { p_token: S.token, p_member_ids: ids }));
    if (!list) return;
    renderMembers();
    if (!list.length) return toast('발급할 대원이 없습니다.');
    const lines = list.map((x) => `${x.name}(${PART_NAME[x.part]}) 개인 PIN: ${x.pin}`);
    const copyAll = async () => {
      const text = lines.join('\n');
      try { await navigator.clipboard.writeText(text); toast('복사했습니다.'); } catch (_) {
        const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text;
        document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('복사했습니다.');
      }
    };
    const csv = () => {
      const blob = new Blob(['﻿이름,파트,개인PIN\r\n' + list.map((x) => `${x.name},${PART_NAME[x.part]},'${x.pin}`).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `글로리아_개인PIN_${today()}.csv` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    openSheet(`개인 PIN 발급 (${list.length}명)`, h('div', null,
      h('div', { class: 'notice warn', style: 'margin:0 0 12px' },
        '이 화면을 닫으면 PIN을 다시 볼 수 없습니다. 지금 각 대원에게 개별로 전달하거나 복사·저장해 두세요. (잊으면 재발급하면 됩니다)'),
      h('div', { class: 'btn-row', style: 'margin-bottom:10px' },
        h('button', { type: 'button', class: 'btn primary', onclick: copyAll }, '전체 복사'),
        h('button', { type: 'button', class: 'btn', onclick: csv }, 'CSV 저장')),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, '이름'), h('th', null, '파트'), h('th', null, '개인 PIN'))),
        h('tbody', null, list.map((x) => h('tr', null,
          h('td', null, x.name), h('td', null, PART_NAME[x.part]),
          h('td', null, h('b', { style: 'font-size:17px;letter-spacing:2px' }, x.pin))))))),
      h('p', { class: 'muted small' }, '대원은 로그인 화면에서 "대원 (개인)"을 누르고 이름과 개인 PIN을 입력합니다. 로그인 후 [내 정보]에서 PIN을 바꿀 수 있습니다.')));
  }

  // 초기 PIN 일괄 입력: 대원별로 숫자(예: 휴대폰 번호 뒷 4자리)를 넣으면 PIN만 암호화해 저장
  //  (휴대폰 번호 자체는 어디에도 저장하지 않음)
  function initialPinForm(active) {
    let onlyNoPin = active.some((m) => !m.has_pin);
    const inputs = new Map();
    const listBox = h('div');
    const draw = () => {
      const rows = active.filter((m) => !onlyNoPin || !m.has_pin);
      listBox.replaceChildren(...rows.map((m) => {
        if (!inputs.has(m.id)) {
          inputs.set(m.id, h('input', {
            type: 'text', inputmode: 'numeric', maxlength: '8', autocomplete: 'off', placeholder: '0000',
            style: 'width:110px;flex:none', 'aria-label': `${m.name} 초기 PIN`,
          }));
        }
        return h('div', { class: 'list-item' },
          h('div', { class: 'list-main' },
            h('div', { class: 't' }, m.name, h('span', { class: 'tag part' }, PART_NAME[m.part]),
              m.has_pin ? h('span', { class: 'tag' }, m.must_change ? 'PIN 변경 전' : m.kept_pin ? '처음 PIN 사용' : 'PIN 변경함') : null)),
          inputs.get(m.id));
      }), rows.length ? '' : h('div', { class: 'empty' }, '대상 대원이 없습니다.'));
    };
    let close;
    const save = async () => {
      const items = [];
      for (const [id, el] of inputs) {
        const v = el.value.trim();
        if (!v) continue;
        if (!/^[0-9]{4,8}$/.test(v)) { el.focus(); return toast('초기 PIN은 숫자 4~8자리입니다.', true); }
        if (onlyNoPin && active.find((m) => m.id === id).has_pin) continue;
        items.push({ id, pin: v });
      }
      if (!items.length) return toast('입력한 PIN이 없습니다.', true);
      const overwrite = items.filter((x) => active.find((m) => m.id === x.id).has_pin).length;
      if (!window.confirm(`${items.length}명의 초기 PIN을 저장할까요?` + (overwrite ? `\n이 중 ${overwrite}명은 지금 쓰는 PIN이 바뀌고 로그아웃됩니다.` : ''))) return;
      const r = await run(() => api('gloria_member_pins_set', { p_token: S.token, p_items: items }));
      if (!r) return;
      close();
      renderMembers();
      if (!r.failed.length) return toast(`${r.saved}명의 초기 PIN을 저장했습니다.`);
      openSheet('일부 저장하지 못했습니다', h('div', null,
        h('p', null, `저장 ${r.saved}명 · 실패 ${r.failed.length}명`),
        h('div', { class: 'card' }, r.failed.map((f) => h('div', { class: 'list-item' },
          h('div', { class: 'list-main' }, h('div', { class: 't' }, f.name || `#${f.id}`),
            h('div', { class: 's' }, PIN_FAIL[f.error] || f.error))))),
        h('p', { class: 'muted small' }, '같은 이름의 대원끼리 뒷 4자리가 같으면 로그인 때 구분할 수 없어 저장되지 않습니다. 그 대원은 다른 숫자를 쓰거나 [난수 PIN 발급]을 이용하세요.')));
    };
    const toggle = h('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center;margin-bottom:8px' },
      h('input', { type: 'checkbox', checked: onlyNoPin, onchange: (e) => { onlyNoPin = e.target.checked; draw(); } }),
      'PIN이 없는 대원만 보기');
    close = openSheet('초기 PIN 일괄 입력', h('div', null,
      h('div', { class: 'notice info', style: 'margin:0 0 10px' },
        '대원별로 휴대폰 번호 뒷 4자리(또는 정한 숫자)를 입력하세요. 휴대폰 번호는 저장되지 않고, 입력한 PIN만 암호화되어 저장됩니다. 대원은 첫 로그인 때 반드시 새 PIN으로 바꿔야 합니다.'),
      toggle, listBox,
      h('button', { type: 'button', class: 'btn primary block', style: 'margin-top:12px', onclick: save }, '저장')));
    draw();
  }

  function importForm() {
    const ta = h('textarea', { placeholder: '홍길동, 테너, 2026-01-04, 1234\n김영희, 소프라노, , 5678\n이철수, B, 2025-09-07\n박지휘, 지휘자\n최반주, 반주자' });
    const preview = h('div', { class: 'muted small', style: 'margin:8px 0' });
    const parse = () => {
      const rows = []; const errors = [];
      ta.value.split(/\r?\n/).forEach((line, i) => {
        if (!line.trim()) return;
        const cols = line.split(/[,\t]/).map((c) => c.trim());
        const [nm, pt, sd, pn] = cols;
        const p = PART_ALIAS[(pt || '').toLowerCase()];
        if (!nm || !p) { errors.push(`${i + 1}번째 줄: "${line.trim()}" — 이름과 파트(소프라노/알토/테너/베이스/지휘자/반주자)를 확인하세요.`); return; }
        if (sd && !/^\d{4}-\d{2}-\d{2}$/.test(sd)) { errors.push(`${i + 1}번째 줄: 시작일은 2026-01-04 형식으로 입력하세요.`); return; }
        if (pn && !/^[0-9]{4,8}$/.test(pn)) { errors.push(`${i + 1}번째 줄: 초기 PIN은 숫자 4~8자리로 입력하세요.`); return; }
        rows.push({ name: nm, part: p, start_date: sd || today(), ...(pn ? { pin: pn } : {}) });
      });
      return { rows, errors };
    };
    const update = () => {
      const { rows, errors } = parse();
      preview.replaceChildren(`등록 예정 ${rows.length}명`, ...errors.map((e) => h('div', { style: 'color:var(--bad)' }, e)));
    };
    ta.addEventListener('input', update);
    let close;
    const submit = async () => {
      const { rows, errors } = parse();
      if (errors.length) return toast('잘못된 줄을 먼저 고쳐 주세요.', true);
      if (!rows.length) return toast('등록할 내용이 없습니다.', true);
      if (!window.confirm(`${rows.length}명을 등록할까요?`)) return;
      const r = await run(() => api('gloria_members_import', { p_token: S.token, p_rows: rows }));
      if (!r) return;
      close();
      renderMembers();
      const failed = r.pin_failed || [];
      if (!failed.length) return toast(`${r.inserted}명을 등록했습니다.`);
      openSheet(`${r.inserted}명 등록 · 초기 PIN ${failed.length}명 실패`, h('div', null,
        h('div', { class: 'card' }, failed.map((f) => h('div', { class: 'list-item' },
          h('div', { class: 'list-main' }, h('div', { class: 't' }, f.name),
            h('div', { class: 's' }, PIN_FAIL[f.error] || f.error))))),
        h('p', { class: 'muted small' }, '대원 등록은 되었고 PIN만 빠졌습니다. [초기 PIN 일괄 입력]에서 다른 숫자로 다시 지정하세요.')));
    };
    close = openSheet('대원 일괄 등록', h('div', null,
      h('p', { class: 'small muted' }, '한 줄에 한 명씩 "이름, 파트, 시작일, 초기 PIN" 순서로 입력하세요. 파트가 없는 분은 파트 자리에 "지휘자" 또는 "반주자"라고 쓰세요. 시작일을 비우면 오늘 날짜, 초기 PIN(예: 휴대폰 뒷 4자리)은 비워도 됩니다. 엑셀에서 열을 복사해 붙여넣어도 됩니다. 휴대폰 번호는 저장되지 않습니다.'),
      ta, preview,
      h('button', { type: 'button', class: 'btn primary block', onclick: submit }, '등록')));
    update();
  }

  // ------------------------------------------------------------------
  // 관리자: 일정 관리
  // ------------------------------------------------------------------
  async function renderSchedule() {
    if (!S.month) S.month = monthStart(today());
    const from = S.month; const to = monthEnd(S.month);
    const list = await run(() => api('gloria_events', { p_token: S.token, p_from: from, p_to: to }));
    if (S.tab !== 'schedule') return;
    const d = parseYmd(S.month);

    const move = (n) => { S.month = addMonths(S.month, n); renderSchedule(); };
    const items = (list || []).map((e) => {
      const isSpecial = e.kind === 'special';
      const toggle = async () => {
        const msg = e.cancelled ? `${fmtDate(e.event_date)} ${e.title} 취소를 해제할까요?` : `${fmtDate(e.event_date)} ${e.title}을(를) 취소할까요?\n취소된 일정은 출석 체크와 통계에서 빠집니다.`;
        if (!window.confirm(msg)) return;
        const ok = await run(() => api('gloria_event_set_cancelled', { p_token: S.token, p_id: e.id, p_cancelled: !e.cancelled }).then(() => true));
        if (ok) { toast(e.cancelled ? '취소를 해제했습니다.' : '일정을 취소했습니다.'); renderSchedule(); }
      };
      return h('div', { class: 'list-item' + (e.cancelled ? ' cancelled' : '') },
        h('div', { class: 'list-main' },
          h('div', { class: 't' }, `${fmtDate(e.event_date)} ${e.title}`),
          h('div', { class: 's' },
            isSpecial ? h('span', { class: 'tag special', style: 'margin-left:0' }, '특별') : null,
            e.cancelled ? h('span', { class: 'tag cancel', style: isSpecial ? null : 'margin-left:0' }, '취소됨') : null,
            e.memo ? ` ${e.memo}` : null)),
        h('div', { class: 'list-actions' },
          h('button', { type: 'button', class: 'btn small', onclick: () => eventForm(e) }, '수정'),
          h('button', { type: 'button', class: 'btn small' + (e.cancelled ? '' : ' danger'), onclick: toggle }, e.cancelled ? '복구' : '취소')));
    });

    view(h('h1', null, '일정 관리'),
      h('div', { class: 'card' },
        h('div', { class: 'month-nav' },
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': '이전 달', onclick: () => move(-1) }, '‹'),
          h('b', null, `${d.getFullYear()}년 ${d.getMonth() + 1}월`),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': '다음 달', onclick: () => move(1) }, '›')),
        h('button', { type: 'button', class: 'btn primary block', onclick: () => eventForm(null) }, '+ 특별 일정 추가')),
      h('div', { class: 'card' }, items,
        !items.length ? h('div', { class: 'empty' }, '이 달의 일정이 없습니다.') : null),
      h('p', { class: 'muted small' }, '매주 주일 오전·오후 연습은 자동으로 만들어집니다(오늘부터 8주 뒤까지). 오후 연습이 없는 주는 [취소]를 누르세요. 주일 정기 연습은 삭제 대신 취소만 할 수 있습니다.'));
  }

  function eventForm(e) {
    const isNew = !e;
    const isSpecial = isNew || e.kind === 'special';
    const date = h('input', { type: 'date', value: e ? e.event_date : today(), required: true, disabled: !isSpecial });
    const presetSel = h('select', null,
      SPECIAL_PRESETS.map((p) => h('option', { value: p }, p)),
      h('option', { value: '' }, '직접 입력'));
    const title = h('input', { type: 'text', maxlength: '40', value: e ? e.title : SPECIAL_PRESETS[0], required: true });
    presetSel.addEventListener('change', () => { if (presetSel.value) title.value = presetSel.value; else { title.value = ''; title.focus(); } });
    const memo = h('input', { type: 'text', maxlength: '200', value: e && e.memo ? e.memo : '', placeholder: '예: 오전 6시, 본당' });
    let close;
    const save = async (ev) => {
      ev.preventDefault();
      if (!title.value.trim()) return toast('제목을 입력해 주세요.', true);
      const r = await run(() => api('gloria_event_save', {
        p_token: S.token, p_id: e ? e.id : null, p_date: date.value || null, p_title: title.value, p_memo: memo.value,
      }));
      if (!r) return;
      close();
      toast(isNew ? '일정을 추가했습니다.' : '저장했습니다.');
      if (isNew) S.month = monthStart(date.value);
      renderSchedule();
    };
    const del = async () => {
      if (!window.confirm(`${fmtDate(e.event_date)} ${e.title} 일정을 삭제할까요?\n이 일정의 출석 기록도 함께 삭제됩니다.`)) return;
      const ok = await run(() => api('gloria_event_delete', { p_token: S.token, p_id: e.id }).then(() => true));
      if (!ok) return;
      close();
      toast('삭제했습니다.');
      renderSchedule();
    };
    close = openSheet(isNew ? '특별 일정 추가' : '일정 수정', h('form', { onsubmit: save },
      h('label', { class: 'field' }, h('span', null, '날짜'), date),
      isNew ? h('label', { class: 'field' }, h('span', null, '종류'), presetSel) : null,
      h('label', { class: 'field' }, h('span', null, '제목'), title),
      h('label', { class: 'field' }, h('span', null, '메모 (시간·장소 등)'), memo),
      !isSpecial ? h('p', { class: 'muted small' }, '주일 정기 연습은 날짜를 바꿀 수 없습니다.') : null,
      h('div', { class: 'btn-row' },
        !isNew && isSpecial ? h('button', { type: 'button', class: 'btn danger', onclick: del }, '삭제') : null,
        h('button', { type: 'submit', class: 'btn primary' }, '저장'))));
  }

  // ------------------------------------------------------------------
  // 관리자: 설정
  // ------------------------------------------------------------------
  async function renderSettings() {
    const st = await run(() => api('gloria_settings', { p_token: S.token }));
    if (S.tab !== 'settings') return;
    if (!st) return view(h('h1', null, '설정'), h('div', { class: 'empty' }, '불러오지 못했습니다.'));

    const pin1 = h('input', { type: 'password', inputmode: 'numeric', maxlength: '8', autocomplete: 'new-password', placeholder: '숫자 4~8자리' });
    const pin2 = h('input', { type: 'password', inputmode: 'numeric', maxlength: '8', autocomplete: 'new-password', placeholder: '한 번 더 입력' });
    const savePin = async (e) => {
      e.preventDefault();
      if (!/^[0-9]{4,8}$/.test(pin1.value)) return toast('PIN은 숫자 4~8자리여야 합니다.', true);
      if (pin1.value !== pin2.value) return toast('두 PIN이 서로 다릅니다.', true);
      if (!window.confirm('비상용 관리자 PIN을 변경할까요?\n관리자로 로그인된 기기는 모두 로그아웃됩니다.')) return;
      const ok = await run(() => api('gloria_set_pin', { p_token: S.token, p_role: 'admin', p_pin: pin1.value }).then(() => true));
      if (!ok) return;
      toast('PIN을 변경했습니다.');
      logout(false);
    };

    const startInput = h('input', { type: 'date', value: st.schedule_start });
    const saveStart = async () => {
      if (!startInput.value) return toast('날짜를 입력해 주세요.', true);
      if (startInput.value < today() && startInput.value < st.schedule_start
        && !window.confirm('지난 주일 연습 일정도 만들어집니다. 출석을 입력하지 않으면 그날은 전원 결석으로 계산되고, 만든 뒤에는 일정을 하나씩 취소해야 합니다. 계속할까요?')) return;
      const ok = await run(() => api('gloria_set_schedule_start', { p_token: S.token, p_date: startInput.value }).then(() => true));
      if (ok) toast('저장했습니다.');
    };

    view(h('h1', null, '설정'),
      h('form', { class: 'card', onsubmit: savePin },
        h('h2', null, '비상용 관리자 PIN 변경'),
        h('p', { class: 'muted small' }, '로그인 화면 맨 아래 [비상용 관리자 로그인]에 쓰는 번호입니다. 파트장은 이 PIN이 필요 없고, 대원 탭에서 임원 지정을 하면 개인 PIN으로 로그인합니다.'),
        h('div', { class: 'row-2' },
          h('label', { class: 'field' }, h('span', null, '새 PIN'), pin1),
          h('label', { class: 'field' }, h('span', null, '새 PIN 확인'), pin2)),
        h('button', { type: 'submit', class: 'btn primary block' }, 'PIN 변경'),
        h('p', { class: 'muted small' }, 'PIN은 서버에 암호화(해시)되어 저장되며, 관리자도 원래 PIN을 볼 수 없습니다. 잊어버리면 새로 설정하세요.')),
      h('div', { class: 'card' },
        h('h2', null, '자동 일정 시작일'),
        h('p', { class: 'muted small' }, '이 날짜 이후의 주일마다 오전·오후 연습 일정이 자동으로 만들어집니다. 과거 출석을 입력할 때만 날짜를 앞당기세요. 지난 주일을 입력하지 않으면 전원 결석으로 계산됩니다.'),
        h('div', { style: 'display:flex;gap:8px' }, startInput,
          h('button', { type: 'button', class: 'btn primary', onclick: saveStart }, '저장'))),
      h('div', { class: 'card' },
        h('h2', null, '홈 화면에 추가'),
        h('p', { class: 'small' }, '아이폰(사파리): 아래 공유 버튼 → "홈 화면에 추가"'),
        h('p', { class: 'small' }, '안드로이드(크롬): 오른쪽 위 ⋮ 메뉴 → "홈 화면에 추가" 또는 "앱 설치"')),
      h('button', { type: 'button', class: 'btn block', onclick: () => { if (window.confirm('로그아웃할까요?')) logout(true); } }, '로그아웃'));
  }

  // ------------------------------------------------------------------
  // 대원 개인: 내 출석 / 내 정보
  // ------------------------------------------------------------------
  function myRange() {
    const t = today();
    switch (S.myPreset) {
      case 'month': return [monthStart(t), monthEnd(t)];
      case '3m': return [addMonths(t, -2), monthEnd(t)];
      case 'term': return termRange(t);
      default: return [addDays(t, -3650), t]; // 전체 (실제 계산은 서버에서 본인 시작일부터)
    }
  }

  const statusTag = (present) => (present === true
    ? h('span', { class: 'tag ok' }, '출석')
    : h('span', { class: 'tag absent' }, '결석'));

  async function renderMine() {
    const [from, to] = myRange();
    const d = await run(() => api('gloria_my_status', { p_token: S.token, p_from: from, p_to: to }));
    if (S.tab !== 'mine') return;
    const presets = chips([['term', '11월~10월'], ['month', '이번 달'], ['3m', '최근 3개월'], ['all', '전체']],
      S.myPreset, (v) => { S.myPreset = v; renderMine(); });
    if (!d) return view(h('h1', null, '내 출석'), h('div', { class: 'card' }, presets), h('div', { class: 'empty' }, '불러오지 못했습니다.'));

    const m = d.member; const s = d.summary;
    S.myInfo = m;
    const r = rateOf(s.present, s.absent);
    const pr = rateOf(d.part.present, d.part.absent);

    const head = h('div', { class: 'card' },
      h('div', { class: 'card-title' },
        h('h2', null, m.name, h('span', { class: 'tag part' }, PART_NAME[m.part])),
        h('span', { class: 'muted small' }, `시작 ${m.start_date}`)),
      presets,
      h('div', { class: 'muted small' }, S.myPreset === 'term' ? `${fmtDateLong(from)} ~ ${fmtDateLong(to)}`
        : d.from <= d.to ? `${fmtDateLong(d.from)} ~ ${fmtDateLong(d.to)}` : '이 기간에는 대상 일정이 없습니다.'));

    const big = h('div', { class: 'big-stats' },
      h('div', null, h('b', null, r == null ? '-' : `${r}%`), h('span', null, '내 출석률')),
      h('div', null, h('b', { style: 'color:var(--ok)' }, s.present), h('span', null, '출석')),
      h('div', null, h('b', { style: 'color:var(--bad)' }, s.absent), h('span', null, '결석')));

    // 전체 평균·등수는 새 schema.sql 을 실행한 서버에서만 옴
    const rankBox = (label, n, count, tied) => h('div', null,
      h('span', null, label),
      h('b', null, `${tied ? '공동 ' : ''}${n}등`),
      h('span', null, `${count}명 중`));
    const ranks = d.rank ? h('div', { class: 'big-stats two' },
      rankBox(`${PART_NAME[m.part]} 파트 등수`, d.rank.part, d.rank.part_count, d.rank.part_tied),
      rankBox('전체 등수', d.rank.all, d.rank.all_count, d.rank.all_tied)) : null;

    const compare = h('div', { class: 'card' },
      h('h2', null, '비교'),
      h('div', { class: 'person' },
        h('div', { class: 'nm' }, '나'), rateEl(s.present, s.absent),
        h('div', { class: 'bar' }, h('i', { style: `width:${r || 0}%` }))),
      h('div', { class: 'person' },
        h('div', { class: 'nm' }, `${PART_NAME[m.part]} 파트 평균`), rateEl(d.part.present, d.part.absent),
        h('div', { class: 'bar' }, h('i', { style: `width:${pr || 0}%;background:var(--primary)` }))),
      d.overall ? h('div', { class: 'person' },
        h('div', { class: 'nm' }, '찬양대 전체 평균'), rateEl(d.overall.present, d.overall.absent),
        h('div', { class: 'bar' }, h('i', { style: `width:${rateOf(d.overall.present, d.overall.absent) || 0}%;background:var(--muted)` }))) : null);

    const monthCard = d.months.length > 1 ? h('div', { class: 'card' }, h('h2', null, '월별'),
      h('div', { class: 'table-wrap' }, h('table', null,
        h('thead', null, h('tr', null, ['월', '출석', '결석', '출석률'].map((x) => h('th', null, x)))),
        h('tbody', null, d.months.map((x) => {
          const [y, mm] = x.month.split('-');
          return h('tr', null, h('td', null, `${y}.${mm}`), h('td', null, x.present), h('td', null, x.absent),
            h('td', null, rateEl(x.present, x.absent)));
        }))))) : null;

    const list = h('div', { class: 'card' }, h('h2', null, `일정별 기록 (${d.events.length}회)`),
      d.events.map((e) => h('div', { class: 'list-item' },
        h('div', { class: 'list-main' },
          h('div', { class: 't' }, `${fmtDate(e.event_date)} ${e.title}`)),
        statusTag(e.present))),
      !d.events.length ? h('div', { class: 'empty' }, '이 기간에는 대상 일정이 없습니다.') : null);

    const holdNote = d.hold ? h('div', { class: 'notice info', style: 'margin:0 0 12px' },
      `지금은 홀드(쉬는 기간)입니다. ${holdText(d.hold)}. 이 기간은 출석률에서 빠지며, 연습곡은 그대로 볼 수 있습니다.`) : null;

    view(h('h1', null, '내 출석 현황'), holdNote, head, big, ranks, compare, monthCard, list,
      h('p', { class: 'muted small' }, '출석률 = 출석 ÷ (출석 + 결석). 취소된 일정과 아직 진행되지 않은 일정은 빠집니다. ' + (d.rank ? '등수는 고른 기간의 출석률 순서이고, 출석률이 같으면 같은 등수입니다. 내 등수는 나에게만 보입니다. ' : '') + '기록이 잘못되었으면 파트장에게 알려 주세요.'),
      isStaff() ? h('button', { type: 'button', class: 'btn block', onclick: () => go('account') }, icon('card'), '내 정보 · PIN 변경') : null);
  }

  function renderAccount() {
    const mk = (ph) => h('input', { type: 'password', inputmode: 'numeric', maxlength: '8', autocomplete: 'off', placeholder: ph });
    const forced = S.mustChange;
    const cur = mk(forced ? '처음 받은 PIN' : '지금 쓰는 PIN');
    const n1 = mk('숫자 4~8자리');
    const n2 = mk('한 번 더 입력');
    const save = async (e) => {
      e.preventDefault();
      if (!/^[0-9]{4,8}$/.test(cur.value)) return toast('현재 PIN을 입력해 주세요.', true);
      if (!/^[0-9]{4,8}$/.test(n1.value)) return toast('새 PIN은 숫자 4~8자리여야 합니다.', true);
      if (n1.value !== n2.value) return toast('새 PIN 두 개가 서로 다릅니다.', true);
      if (n1.value === cur.value) return toast(ERR.SAME_PIN, true);
      const ok = await run(() => api('gloria_my_change_pin', { p_token: S.token, p_old: cur.value, p_new: n1.value }).then(() => true));
      if (!ok) return;
      cur.value = ''; n1.value = ''; n2.value = '';
      toast('PIN을 변경했습니다. 다음 로그인부터 새 PIN을 쓰세요.');
      if (forced) await openApp();
    };
    // 첫 로그인 절차를 마치고 원래 화면 열기
    const openApp = async () => {
      setMustChange(false); S.canKeepPin = false;
      const me = await run(() => api('gloria_me', { p_token: S.token }));
      if (me) { S.role = me.role; const sv = restore(); if (sv) store({ ...sv, role: me.role }); }
      await loadProxy();
      S.tab = homeTab(); renderShell(); render();
    };
    const keep = async () => {
      const ok = await run(() => api('gloria_my_keep_pin', { p_token: S.token }).then(() => true));
      if (!ok) return;
      toast('지금 PIN을 그대로 씁니다. [내 정보]에서 언제든 바꿀 수 있습니다.');
      await openApp();
    };
    const canKeep = forced && S.canKeepPin;
    const form = h('form', { class: 'card', style: 'scroll-margin-top:72px', onsubmit: save },
      h('h2', null, '개인 PIN 변경'),
      h('label', { class: 'field' }, h('span', null, forced ? '처음 받은 PIN' : '현재 PIN'), cur),
      h('div', { class: 'row-2' },
        h('label', { class: 'field' }, h('span', null, '새 PIN'), n1),
        h('label', { class: 'field' }, h('span', null, '새 PIN 확인'), n2)),
      h('button', { type: 'submit', class: 'btn primary block' }, 'PIN 변경'),
      h('p', { class: 'muted small' }, 'PIN을 잊어버리면 지휘자 또는 총무에게 재발급을 요청하세요.'));
    form.hidden = canKeep;   // 두 버튼 중 [새 PIN으로 바꾸기]를 누르면 열림
    const info = S.myInfo;
    view(h('h1', null, canKeep ? 'PIN 정하기' : forced ? '새 PIN 정하기' : '내 정보'),
      forced && !canKeep ? h('div', { class: 'notice warn', style: 'margin:0 0 12px' },
        '처음 받은 PIN(휴대폰 뒷 4자리 등)은 다른 사람이 짐작하기 쉬우니 나만 아는 새 PIN을 권합니다. '
          + '새 PIN으로 바꾸면 ' + (takesAttendance(S.selfPart) ? '연습곡과 출석 현황을' : '연습곡을') + ' 볼 수 있습니다.') : null,
      h('div', { class: 'card' },
        h('div', { class: 't', style: 'font-weight:700;font-size:18px' }, S.name || '',
          PART_NAME[S.selfPart || (info && info.part)] ? h('span', { class: 'tag part' }, PART_NAME[S.selfPart || info.part]) : null),
        info ? h('div', { class: 'muted small' }, `시작일 ${info.start_date}` + (info.end_date ? ` · 탈퇴일 ${info.end_date}` : '')) : null),
      canKeep ? h('div', { class: 'card' },
        h('h2', null, '둘 중 하나를 고르세요'),
        h('button', { type: 'button', class: 'btn primary block', onclick: keep }, '지금 PIN 그대로 사용하기'),
        h('button', { type: 'button', class: 'btn primary block', style: 'margin-top:10px', onclick: () => {
          form.hidden = false; form.scrollIntoView({ behavior: 'smooth', block: 'start' }); cur.focus({ preventScroll: true });
        } }, '새 PIN으로 바꾸기'),
        h('p', { class: 'muted small', style: 'margin-bottom:0' }, '휴대폰 뒷 4자리는 다른 사람이 짐작하기 쉬워 새 PIN을 권합니다.')) : null,
      form,
      h('div', { class: 'card' },
        h('h2', null, '홈 화면에 추가'),
        h('p', { class: 'small' }, '아이폰(사파리): 아래 공유 버튼 → "홈 화면에 추가"'),
        h('p', { class: 'small' }, '안드로이드(크롬): 오른쪽 위 ⋮ 메뉴 → "홈 화면에 추가"')),
      h('button', { type: 'button', class: 'btn block', onclick: () => { if (window.confirm('로그아웃할까요?')) logout(true); } }, '로그아웃'));
  }

  // ------------------------------------------------------------------
  // 시작
  // ------------------------------------------------------------------
  async function boot() {
    $('#logoutBtn').addEventListener('click', () => {
      if (!confirmLeave()) return;
      if (window.confirm('로그아웃할까요?')) logout(true);
    });
    window.addEventListener('beforeunload', (e) => {
      if (S.draft.size) { e.preventDefault(); e.returnValue = ''; }
    });

    try {
      const k = localStorage.getItem(WORD_KEY);
      if (k !== null) { S.hasWords = true; S.wordLatest = k || null; }
    } catch (_) { /* 저장소 사용 불가 */ }
    // 음원 창을 연 채 새로고침됐으면 창은 사라지고 기록 한 칸만 남아 있으니 치움
    if (history.state && history.state.player) history.back();
    const saved = restore();
    if (saved && saved.token && CFG.SUPABASE_URL) {
      S.token = saved.token; S.role = saved.role; S.name = saved.name || null; S.mustChange = !!saved.mustChange;
      S.isMember = !!saved.isMember || saved.role === 'member';
      S.selfPart = saved.part || null;
      S.tab = homeTab();
      renderShell();
      // 토큰이 만료됐으면 api()가 자동으로 로그아웃 처리. 네트워크 오류일 때는 로그인 유지.
      const me = await run(() => api('gloria_me', { p_token: S.token }));
      if (me && S.token) {
        S.role = me.role; S.name = me.name || null; S.isMember = !!me.is_member || me.role === 'member';
        S.selfPart = me.part || null;
        setMustChange(me.must_change); S.canKeepPin = !!me.can_keep_pin;
        const sv = restore(); if (sv) store({ ...sv, role: me.role, isMember: S.isMember, part: S.selfPart });
        await Promise.all([loadProxy(), checkWords()]);
        S.tab = homeTab();
      }
    }
    renderShell();
    render();

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  boot();
})();
