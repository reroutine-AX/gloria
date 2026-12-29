# 설치·배포 안내 (처음 한 번만)

전체 흐름: **① Supabase에 gloria 스키마 만들기 → ② 관리자 PIN 설정 → ③ config.js 입력 → ④ GitHub Pages 켜기 → ⑤ 앱에서 대원·PIN 등록**

예상 소요 시간: 약 20~30분

---

## ① Supabase에 gloria 스키마 만들기

기존 Supabase 프로젝트(`cumnaybyloppdwftvzcf`) 안에 **`gloria` 전용 스키마**를 만들어 사용합니다.
같은 프로젝트의 다른 데이터와 섞이지 않고, 새 프로젝트를 만들 필요도 없습니다.

1. <https://supabase.com/dashboard/project/cumnaybyloppdwftvzcf/sql/new> (SQL Editor) 접속
2. 저장소의 [`supabase/schema.sql`](../supabase/schema.sql) 내용을 **전부 복사해 붙여넣고 Run**
   - "Success. No rows returned" 가 나오면 성공입니다.
   - 실행하면 `gloria` 스키마(테이블 7개 + 내부 함수)와, 웹앱이 호출하는 `public.gloria_*` 함수 17개가 만들어집니다.
   - 나중에 앱을 업데이트할 때도 같은 파일을 다시 실행하면 됩니다(기존 데이터 유지).
3. **Data API 설정(Exposed schemas)에 `gloria`를 추가할 필요는 없습니다.** 추가하지 않는 편이 더 안전합니다.
   (웹앱은 `public.gloria_*` 함수만 호출하고, 그 함수가 서버 안에서 gloria 스키마의 데이터를 다룹니다.)

> 실행 전 확인: 이 프로젝트에 이미 `gloria` 라는 이름의 스키마가 다른 용도로 있다면 먼저 알려 주세요.
> (없으면 새로 만들어지므로 신경 쓰지 않아도 됩니다.)
> 확인 SQL: `select schema_name from information_schema.schemata where schema_name = 'gloria';`

## ② 관리자 PIN 설정 (SQL Editor에서 1회)

PIN은 코드에 넣지 않고, 서버에 **암호화(해시)된 형태로만** 저장됩니다.
SQL Editor에서 아래 한 줄을 **본인이 정한 숫자로 바꿔서** 실행하세요. (숫자 4~8자리, **6자리 이상 권장**)

```sql
select gloria.set_pin('admin', '여기에_관리자PIN');
```

- 결과에 `OK: admin` 이 나오면 완료.
- 실행한 뒤에는 SQL Editor 탭의 내용을 지워 두세요(PIN이 화면/기록에 남지 않도록).
- 파트장 PIN(소프라노·알토·테너·베이스)은 앱에 관리자로 로그인한 뒤 **설정 탭**에서 정하는 것이 편합니다.
  SQL로 하려면: `select gloria.set_pin('soprano', '…');` (`alto`, `tenor`, `bass` 동일)

### 자동 일정 시작일 (선택)

매주 주일 오전·오후 연습은 **설치한 날부터** 자동으로 만들어집니다.
과거 출석부터 입력하려면 앱의 **설정 탭 → 자동 일정 시작일**을 앞당기세요.

## ③ config.js 에 연결 정보 입력

1. Supabase 대시보드 → **Project Settings → API Keys** (또는 Data API)
2. 다음 두 값을 복사합니다.
   - **Project URL**: `https://cumnaybyloppdwftvzcf.supabase.co` (config.js에 이미 입력해 둠)
   - **Publishable key** (`sb_publishable_…`) — 없으면 Legacy 탭의 **anon public** 키
3. 저장소의 [`config.js`](../config.js) 를 열어 **SUPABASE_ANON_KEY** 만 입력 후 커밋합니다.

```js
window.GLORIA_CONFIG = {
  SUPABASE_URL: 'https://cumnaybyloppdwftvzcf.supabase.co',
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
5. **대원 개인 PIN 정하기** — 두 가지 방법 중 편한 쪽을 쓰세요.
   - **방법 ① 휴대폰 뒷 4자리(추천)**: 대원 탭 → **📱 초기 PIN 일괄 입력** → 대원별로 뒷 4자리 입력 → 저장
     - 일괄 등록 때 4번째 열에 넣어도 됩니다: `홍길동, 테너, 2026-01-04, 1234`
     - **휴대폰 번호는 저장되지 않고**, 입력한 숫자만 암호화되어 저장됩니다.
     - 대원에게는 "이름 + 휴대폰 뒷 4자리로 로그인하세요" 한 번만 공지하면 됩니다.
   - **방법 ② 난수 PIN**: 대원 탭 → **🔑 개인 PIN 일괄 발급** → 6자리 PIN이 한 번만 표시되므로 복사·CSV 저장 후 각자에게 개별 전달
   - 어느 방법이든 대원은 **첫 로그인 때 반드시 새 PIN으로 바꿔야** 출석 현황을 볼 수 있습니다. 아직 안 바꾼 대원은 대원 목록에 **PIN 변경 전**으로 표시됩니다.
   - 같은 이름의 대원끼리 뒷 4자리가 같으면 구분이 안 되어 저장되지 않습니다(화면에 알려줌). 이 경우 다른 숫자나 난수 PIN을 쓰세요.
   - PIN을 잊은 대원은 대원 탭에서 그 사람을 눌러 **초기 PIN 지정** 또는 **난수 PIN 재발급**

6. **임원(파트장·지휘자·총무) 지정** — 대원 탭에서 그 사람을 눌러 **임원 지정**을 고르고 저장
   - 지정된 사람은 다른 대원처럼 **개인 PIN**으로 로그인하면 파트장/관리자 화면이 함께 열립니다(자기 출석 현황도 볼 수 있음).
   - 임원이 바뀌면 지정만 바꾸면 됩니다. 역할 PIN을 새로 돌릴 필요가 없고, 로그인된 기기에도 바로 반영됩니다.
   - PIN을 아직 안 바꾼 사람, 탈퇴일이 지난 사람은 임원 화면이 열리지 않습니다.
   - 로그인 화면의 **역할 PIN**은 처음 설정용·비상용으로 남겨 두었습니다(관리자 역할 PIN은 잊지 않도록 보관).

## 휴대폰 홈 화면에 추가

- **아이폰(사파리)**: 주소 접속 → 하단 공유 버튼(□↑) → **홈 화면에 추가**
- **안드로이드(크롬)**: 주소 접속 → 오른쪽 위 ⋮ → **홈 화면에 추가** 또는 **앱 설치**

한 번 로그인하면 파트장·관리자는 30일, 대원은 90일간 유지됩니다.

---

## 서버 함수 업데이트 방법

기능이 추가되어 `supabase/schema.sql` 이 바뀌면, SQL Editor에서 **파일 전체를 다시 실행**하면 됩니다.
기존 대원·출석 데이터는 그대로 유지됩니다.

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
| "서버 설정이 끝나지 않았습니다" | schema.sql 을 SQL Editor에서 실행했는지 확인 (실행 직후라면 1~2분 뒤 다시 시도) |
| "PIN이 올바르지 않습니다" | PIN 재설정: 관리자 → 설정 탭 / 관리자 PIN 분실 시 ②의 SQL 다시 실행 |
| "잠시 잠겼습니다" | 같은 이름·역할로 10분 안에 10번 틀리면 잠김. 10분 기다렸다가 다시 시도 |
| 대원 "이름 또는 개인 PIN이 올바르지 않습니다" | 이름을 등록된 그대로(띄어쓰기 포함) 입력했는지 확인 / 관리자가 PIN 재발급 |
| 앱이 예전 화면 그대로 | 앱을 완전히 닫았다가 다시 열기(새 버전은 다음 실행 때 반영) |
