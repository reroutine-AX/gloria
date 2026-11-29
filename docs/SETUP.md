# 설치·배포 안내 (처음 한 번만)

전체 흐름: **① Supabase 준비 → ② 관리자 PIN 설정 → ③ config.js 입력 → ④ GitHub Pages 켜기 → ⑤ 앱에서 대원·PIN 등록**

예상 소요 시간: 약 20~30분

---

## ① Supabase 프로젝트 준비

1. <https://supabase.com/dashboard> 에 로그인 → **New project**
   - Name: `gloria` (자유)
   - Region: **Northeast Asia (Seoul)** 권장
   - Database Password: 아무 강한 비밀번호 (앱에서는 쓰지 않음, 따로 보관)
   - ⚠️ 무료 요금제는 **동시에 활성화된 프로젝트가 2개까지**입니다. 이미 2개가 활성 상태라면 하나를 일시정지(Pause)해야 새로 만들 수 있습니다.
2. 프로젝트가 만들어지면 왼쪽 메뉴 **SQL Editor** → **New query**
3. 저장소의 [`supabase/schema.sql`](../supabase/schema.sql) 내용을 **전부 복사해 붙여넣고 Run**
   - "Success. No rows returned" 가 나오면 성공입니다.
   - 나중에 앱을 업데이트할 때도 같은 파일을 다시 실행하면 됩니다(기존 데이터 유지).

## ② 관리자 PIN 설정 (SQL Editor에서 1회)

PIN은 코드에 넣지 않고, 서버에 **암호화(해시)된 형태로만** 저장됩니다.
SQL Editor에서 아래 한 줄을 **본인이 정한 숫자로 바꿔서** 실행하세요. (숫자 4~8자리, **6자리 이상 권장**)

```sql
select private.set_pin('admin', '여기에_관리자PIN');
```

- 결과에 `OK: admin` 이 나오면 완료.
- 실행한 뒤에는 SQL Editor 탭의 내용을 지워 두세요(PIN이 화면/기록에 남지 않도록).
- 파트장 PIN(소프라노·알토·테너·베이스)은 앱에 관리자로 로그인한 뒤 **설정 탭**에서 정하는 것이 편합니다.
  SQL로 하려면: `select private.set_pin('soprano', '…');` (`alto`, `tenor`, `bass` 동일)

### 자동 일정 시작일 (선택)

매주 주일 오전·오후 연습은 **설치한 날부터** 자동으로 만들어집니다.
과거 출석부터 입력하려면 앱의 **설정 탭 → 자동 일정 시작일**을 앞당기세요.

## ③ config.js 에 연결 정보 입력

1. Supabase 대시보드 → **Project Settings → API Keys** (또는 Data API)
2. 다음 두 값을 복사합니다.
   - **Project URL** (예: `https://abcdefgh.supabase.co`)
   - **Publishable key** (`sb_publishable_…`) — 없으면 Legacy 탭의 **anon public** 키
3. 저장소의 [`config.js`](../config.js) 를 열어 입력 후 커밋합니다.

```js
window.GLORIA_CONFIG = {
  SUPABASE_URL: 'https://abcdefgh.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_xxxxxxxx',
};
```

> 이 두 값은 **공개되어도 되는 값**입니다. 이 키만으로는 아무 데이터도 볼 수 없고,
> 반드시 PIN 로그인 → 서버 함수의 권한 확인을 거쳐야 합니다.
> 단, **`service_role` / `secret` 키는 절대 넣지 마세요.**

## ④ GitHub Pages 켜기

1. GitHub 저장소 → **Settings → Pages**
2. **Source: Deploy from a branch**, **Branch: `main` / `/ (root)`** → Save
3. 1~2분 뒤 주소가 표시됩니다: `https://reroutine-ax.github.io/gloria/`
4. 이 주소를 파트장·지휘자·총무에게 공유합니다.

## ⑤ 앱에서 초기 등록 (관리자)

1. 위 주소 접속 → **관리자** 선택 → PIN 입력
2. **설정 탭** → 파트장 PIN 4개 설정
3. **대원 탭** → **일괄 등록** 에 명단 붙여넣기 (한 줄에 한 명)
   ```
   홍길동, 테너, 2024-03-03
   김영희, 소프라노
   이철수, B, 2025-09-07
   ```
   - 파트는 `소프라노/알토/테너/베이스` 또는 `S/A/T/B`
   - 시작일을 비우면 오늘 날짜. 엑셀에서 세 열을 복사해 붙여넣어도 됩니다.
4. **일정 탭** → 오후 연습이 없는 주는 **취소**, 새벽예배·금요예배·성탄예배·부흥회 등은 **+ 특별 일정 추가**

## 휴대폰 홈 화면에 추가

- **아이폰(사파리)**: 주소 접속 → 하단 공유 버튼(□↑) → **홈 화면에 추가**
- **안드로이드(크롬)**: 주소 접속 → 오른쪽 위 ⋮ → **홈 화면에 추가** 또는 **앱 설치**

한 번 로그인하면 30일간 유지됩니다.

---

## (권장) Supabase 무료 프로젝트 자동 일시정지 방지

Supabase 무료 요금제는 **약 1주일 동안 사용이 없으면 프로젝트가 자동 일시정지**됩니다.
찬양대는 주 1회 사용이라 경계선에 있으므로, 저장소에 포함된 GitHub Actions(`.github/workflows/keepalive.yml`)가
3일마다 서버에 가벼운 요청을 보내도록 해 두었습니다. 사용하려면:

1. GitHub 저장소 → **Settings → Secrets and variables → Actions → New repository secret**
2. 두 개 등록: `SUPABASE_URL`, `SUPABASE_ANON_KEY` (③과 같은 값)
3. **Actions 탭**에서 워크플로가 활성화되어 있는지 확인

일시정지되더라도 Supabase 대시보드에서 **Restore**를 누르면 데이터 그대로 복구됩니다.

## 문제 해결

| 증상 | 해결 |
|---|---|
| "서버 연결 설정이 필요합니다" | config.js 값을 입력하고 커밋했는지 확인 |
| "서버 설정이 끝나지 않았습니다" | schema.sql 을 SQL Editor에서 실행했는지 확인 |
| "PIN이 올바르지 않습니다" | PIN 재설정: 관리자 → 설정 탭 / 관리자 PIN 분실 시 ②의 SQL 다시 실행 |
| "잠시 잠겼습니다" | 같은 곳에서 10분 안에 5번 틀리면 10분간 잠김. 기다렸다가 다시 시도 |
| 앱이 예전 화면 그대로 | 앱을 완전히 닫았다가 다시 열기(새 버전은 다음 실행 때 반영) |
