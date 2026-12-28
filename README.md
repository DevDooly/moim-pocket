# 💰 모임포켓 (Moim-Pocket)

> **카카오뱅크 모임통장 기반 계모임의 회비 납부 현황, 입출금 장부, 일정, 투표, 사진 갤러리, 회칙/게시판을 한곳에서 관리하는 초경량 모바일 퍼스트(Mobile-First) 웹 대시보드**

---

## ✨ 핵심 특징

1. **초경량 단일 컨테이너 배포 (`docker compose up -d`)**
   - 별도의 외부 DB 서버나 클라우드 스토리지 없이 **SQLite + 로컬 볼륨 마운트(`./data:/app/data`)** 만으로 즉시 구동 및 영구 데이터 보존.
2. **회원별 로그인과 개인 정보 관리**
   - 모임 입장 코드를 입력하고 **새 회원 등록**에서 공개 닉네임, 비공개 실명, 개인 PIN 6자리를 설정합니다. 기존 회원은 닉네임과 PIN으로 로그인합니다.
   - **내 정보**에서 휴대폰, 집 주소, 은행, 계좌번호, 예금주를 등록하거나 바꿀 수 있습니다. 앱에서는 본인과 총무만 이 정보를 볼 수 있습니다. 공용 기기에서는 회원 전환 후 모임을 잠그세요.
3. **총무 전용 원클릭 관리 기능**
   - 상단 `총무전환` 버튼에서 `ADMIN_PIN` 입력 시 **월별 회비 일괄 입금 등록(매트릭스 + 입출금 장부 동시 반영)**, **영수증 첨부 장부 관리**, **고정 회칙 편집**, **SQLite DB 원클릭 백업/복원** 지원.
4. **확장 가능한 장부 스키마**
   - 향후 카카오뱅크 거래내역 CSV 업로드 및 내역 캡처 OCR 연동을 위한 `sourceType` 및 `uniqueHash` 필드 기본 탑재.

---

## 🛠️ 기술 스택

- **Framework:** Next.js 15 (App Router, TypeScript, `output: 'standalone'`)
- **Styling & UI:** Tailwind CSS + Lucide React
- **Database & ORM:** SQLite + Prisma ORM (`prisma/schema.prisma`)
- **File Storage:** 컨테이너 볼륨(`/app/data/uploads`) + 스트리밍 서빙 API (`/api/files/[filename]`, `/api/uploads/[...path]`)
- **Archive:** `JSZip` 기반 앨범 전체 사진 ZIP 일괄 다운로드 (`/api/gallery/zip`)

---

총무 권한은 PIN 인증 후 8시간 동안 유지되며 서버를 재시작하면 해제됩니다. 외부 파일 업로드와 webhook 모드는 서버에 별도로 KAKAO_WEBHOOK_TOKEN을 지정하고 Authorization 헤더에 Bearer 토큰을 보내야 합니다.

## 🚀 빠른 실행 방법 (Docker Compose 권장)

먼저 `.env.local`에 `GROUP_PIN`, `ADMIN_PIN`(숫자 6~12자리), `PROFILE_PEPPER`(32바이트 무작위 값을 16진수로 인코딩한 값)를 설정하세요. `node prisma/prepare.mjs`로 누락된 값을 자동 생성할 수 있습니다. 개인 PIN 검증에 쓰는 `PROFILE_PEPPER`는 DB와 별도로 안전하게 보관하고 재배포 때 유지합니다.

기존 회원의 이름은 첫 업데이트 때 비공개로 이동합니다. 총무는 **총무** 닉네임을 선택하고 기존 총무 코드로 로그인합니다. 기존 일반 회원과 총무가 직접 추가한 회원은 본인 확인 후 **설정 → 회원 관리 → 임시 PIN 발급**으로 첫 로그인 번호를 받습니다. 24시간 안에 새 개인 PIN을 설정해야 합니다. 임시 PIN을 재발급하면 기존 PIN과 로그인 세션이 무효화됩니다.

```bash
# 1. 기본 갤러리 저장 경로(/media/rudy/moim-gallery)로 컨테이너 빌드 및 실행
docker compose --env-file .env.local up -d --build

# 2. (선택) 원하는 호스트 갤러리 폴더 경로를 직접 지정하여 실행할 때
GALLERY_HOST_PATH=/media/rudy/my-custom-gallery docker compose --env-file .env.local up -d

# 3. 실행 로그 확인 (DB 스키마 자동 push 및 초기 시드 데이터 생성 확인)
docker logs -f gyemoim-dashboard
```

> **💡 갤러리 폴더 자동 연동 안내:**
> - 기본 갤러리 호스트 폴더는 **`/media/rudy/moim-gallery`** 이며, 컨테이너 내부의 `/app/data/uploads`와 마운트됩니다.
> - 웹 UI에서 업로드한 사진이 해당 폴더에 저장될 뿐만 아니라, **리눅스 서버의 `/media/rudy/moim-gallery` 폴더에 직접 이미지 파일(`.jpg`, `.png`, `.webp`, `.svg` 등)을 넣으면 웹 갤러리(`/gallery`) 접속 시 자동으로 스캔되어 앨범에 표시**됩니다.
> - 영구적으로 다른 경로를 사용하려면 `.env` 파일 또는 `docker-compose.yml`의 `GALLERY_HOST_PATH` 값을 변경하세요.

브라우저에서 **`http://localhost:3000`** 으로 접속합니다.

- **모임 입장 코드 (`GROUP_PIN`)** 는 `.env.local`에서 확인합니다.
- **총무(관리자) 전환 코드 (`ADMIN_PIN`):** `.env.local` 참조

### Cloudflare 운영 주소

`cloudflare/wrangler.jsonc`는 운영 Worker `moim-pocket-live`만 배포합니다. 모의 페이지 `moim-pocket`과 설정을 공유하지 않습니다. 데이터는 미니PC의 기존 앱과 SQLite에 보관합니다.

1. 미니PC의 `.env.local`에 운영 주소용 `LIVE_GROUP_PIN`과 `MOIM_PUBLIC_ORIGIN`(Worker HTTPS 주소)을 설정하고 위의 Compose 명령으로 앱을 실행합니다. 기존 외부 주소의 조회 요청은 HTTPS로 이동합니다. 서버를 재시작하면 로그아웃됩니다.
2. 미니PC에서 HTTPS 인증서가 있는 전용 호스트를 앱 포트로 연결합니다. 프록시에서 사용자 `moim-worker`의 Basic 인증을 요구하고, 앱에 전달하기 전 Authorization 헤더를 제거합니다. 직접 접속 포트도 별도로 관리하세요.
3. Worker 비밀 설정 `ORIGIN_HOST`에는 호스트 이름만, `ORIGIN_PASSWORD`에는 위 프록시 전용 암호를 등록합니다. 첫 배포에는 이 두 값이 담긴 로컬 JSON을 `--secrets-file`로 지정합니다. 파일은 Git과 Docker 빌드에서 제외하세요.
4. 이후 `npx wrangler deploy --config cloudflare/wrangler.jsonc`로 재배포합니다. 새 주소에서 입장 전 `/api/bootstrap`이 403을 반환하고 입장 후에만 열리는지 확인합니다.

---

## 💻 로컬 개발 환경 실행

```bash
# 1. 의존성 설치
npm install

# 2. SQLite 스키마 동기화 및 시드 데이터 생성
npm run db:push
npm run db:seed

# 3. 개발 서버 실행
npm run dev
```

---

## 📂 주요 화면 및 라우트 구성

| 메뉴 | 경로 | 주요 기능 |
| :--- | :--- | :--- |
| **홈** | `/` | 모임통장 총 잔액, 당월 입금/지출 요약, 원클릭 계좌번호 복사, 내 당월 회비 상태 배너, 다가오는 일정(D-Day), 진행 중 투표, 최신 공지 및 최근 거래 3건 |
| **장부/회비** | `/ledger` | 연도별 1~12월 회비 납부 매트릭스, **[총무 전용] 다중 선택 일괄 회비 입금 처리**, 월별/유형별 입출금 내역 검색, 영수증 사진 첨부 및 모달 뷰어 |
| **일정/투표** | `/schedule`, `/polls` | 월간 캘린더 뷰 & 리스트 뷰 전환, 참석/불참/미정 RSVP 투표, **연동 지출 기반 참석자 1인당 평균 비용 자동 정산**, 실시간 퍼센트 투표 및 **미투표자 명단 표시** |
| **갤러리** | `/gallery` | 모임/일정별 앨범 생성, 다중 사진 업로드(해상도 최적화/원본 선택), 전체화면 라이트박스 뷰어, 개별 다운로드 및 **앨범 전체 ZIP 다운로드** |
| **게시판/더보기** | `/board`, `/settings` | 상단 고정 모임 회칙(총무 편집), 공지/자유게시판(이미지 첨부, 댓글, 좋아요), 모임 기본 설정, 멤버 관리(Soft Delete), **SQLite DB 원클릭 백업 다운로드 & 복원** |

## 여행 정산

기존 설치는 서버를 중지한 뒤 `npm ci`, `npm run db:push`, `npm run build` 순으로 갱신합니다. Docker는 재빌드 후 시작할 때 스키마를 동기화합니다.

1. 회원은 **내 정보**에서 직접 연락처와 계좌를 관리하고, 총무는 **여행 정산 → 회원 정보**에서 회원별로 조회하고 수정합니다. SQLite 파일과 DB 백업에는 개인정보가 평문으로 포함되므로 접근을 제한하세요.
2. **여행지 추천**에서 출발 인원을 선택합니다. 주소의 시·군을 인식하지 못하면 회원 정보에서 가까운 지역을 직접 지정합니다. 지원 지역 중심점의 평균 및 최장 직선거리 합이 작은 후보를 우선하고, 과거 일정의 여행지나 장소에 지역명 또는 명소명이 있는 곳은 제외합니다. 새 여행을 등록하면 이름과 장소가 모임 일정에 공개됩니다.
3. **여행 정산**에서 일정을 고릅니다. 첫 작성 시 참석 응답을 가져옵니다. 여행지 주소를 확인하고 운전자의 이동수단을 **자차**로 선택하면 아래 카카오 연동 설정을 이용해 왕복 도로 거리를 조회합니다. 차량 사양을 선택하면 거리 ÷ 공인 복합연비 또는 전비 × 단가를 원 단위로 반올림합니다. 동승자에게는 차량비를 중복 계산하지 않습니다.
4. 가격 조회는 [오피넷 전국 주유소 평균](https://www.opinet.co.kr/user/dopttot/doptTotSelect.do)과 [정책브리핑 공공충전 요금표](https://www.korea.kr/multi/visualNewsView.do?newsId=148967839)를 사용합니다. 휘발유는 보통휘발유 기준입니다. 유가 조회에 실패하면 직접 입력하고, 전기요금은 조회 실패 시 2026년 8월 시행표를 사용합니다. 충전 출력 구간은 하한 포함, 상한 미만입니다. 과거 여행에는 해당 시점의 단가를 확인해 입력하세요. 공공 요금표 개정 시 출처와 저장본을 업데이트해야 합니다.
5. 사비는 결제자와 금액을 입력하고 확인란을 체크합니다. 이미 모임통장으로 지급한 항목은 제외하세요. 환급 또는 균등 분담을 선택하고 임시 저장하거나 확정합니다. 균등 분담의 나머지는 명단 순서대로 1원씩 배분합니다.
6. 확정 후 현재 회원 정보의 계좌와 금액을 복사해 은행 앱에서 이체하고 송금 완료를 표시합니다. 실제 이체 및 장부 기록은 자동 실행되지 않습니다. 완료 건이 있으면 정산 변경이 제한됩니다.

### 카카오 자동차 경로 연동

1. [카카오 디벨로퍼스](https://developers.kakao.com/console/app)에서 앱을 선택하고 [카카오맵 사용 설정](https://developers.kakao.com/docs/ko/kakaomap/common)을 켭니다. [길찾기 시작 안내](https://developers.kakaomobility.com/guide/navi-api/start)에 따라 해당 앱의 REST API 키와 호출 허용 IP 설정을 확인합니다.
2. 프로젝트의 Git 제외 파일 `.env.local`에 `KAKAO_REST_API_KEY=발급받은값`을 추가합니다. 서버 전용 키이므로 `NEXT_PUBLIC_`을 붙이지 마세요. 기존 `ADMIN_PIN`은 유지합니다.
3. 서버를 다시 시작합니다. Docker Compose에서는 `docker compose --env-file .env.local up -d --build`로 적용합니다. Next.js standalone 서버를 직접 실행할 때는 프로젝트 루트에서 `node --env-file=.env.local .next/standalone/server.js`와 같이 키를 주입합니다. 이때 기존 서버의 DB, 업로드 경로, 포트와 정적 파일 복사 설정을 그대로 사용하세요.

**사용법**

- 회원 정보에 동·호수를 생략한 도로명과 건물번호 또는 지번을 등록하세요. 여행지와 경유지는 정확한 주소나 한 곳으로 식별되는 장소명으로 입력합니다. 지도 링크나 시·군명만으로는 정확한 도착지를 알 수 없습니다.
- 자차 선택, 여행지·경유지 입력 후 Enter 또는 입력란을 벗어나면 조회합니다. 기존 기록은 운전자별 버튼이나 **자차 전체 왕복 거리 계산**으로 다시 조회할 수 있습니다. 경유지는 차량당 최대 5곳까지 추가하고 순서를 바꿀 수 있습니다. 귀로는 역순입니다.
- 서버는 [카카오 주소·장소 검색](https://developers.kakao.com/docs/ko/local/dev-guide)에 출발지, 여행지, 경유지를 보내고, 좌표로 [자동차 길찾기](https://developers.kakaomobility.com/guide/navi-api/directions.html)를 두 번 호출합니다. 회원 이름, 연락처, 계좌는 전송하지 않습니다. 출발지와 목적지가 같아도 도로 상황에 따라 조회 시점별로 거리가 달라질 수 있습니다. API 사용량은 앱의 쿼터에 포함됩니다.
- 지도 거리는 가는 길과 오는 길의 미터 합계를 km로 변환한 값입니다. **정산 거리**를 직접 수정하면 계산 결과보다 우선하며, 다시 조회해도 유지됩니다. **지도 거리로 복원**을 누르면 지도 기준으로 되돌아갑니다. 임시 저장 또는 확정 시 이동 거리와 경유지, 조회 시각을 함께 기록합니다.
- 키가 없거나 조회에 실패할 때는 직선거리로 대신 정산하지 않습니다. 주소를 확인한 뒤 다시 조회하거나 실측 거리를 입력하세요.

Node 24 환경에서 `node --test tests/*.test.mjs`로 정산과 추천, 모의 카카오 응답 테스트를 실행합니다.
