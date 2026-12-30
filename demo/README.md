# 모임포켓 공개 데모

[공개 데모 열기](https://moim-pocket.devdooly.workers.dev/) · [여행지 추천 바로가기](https://moim-pocket.devdooly.workers.dev/recommend)

공개 코드 `1234`로 입장하세요. 모임원 A·B·C의 PIN은 `123456`, 체험 총무의 코드는 `9999`입니다. 변경 내용은 방문자들이 공유합니다. 실제 이름, 집 주소, 전화번호, 은행 자료, 사진, 다른 곳에서 쓰는 PIN은 입력하지 마세요.

## 차량별 자동 정산 체험

[서울숲 예시 일정](https://moim-pocket.devdooly.workers.dev/settlement?event=demo-event)에서 체험 총무로 입장합니다. 정산할 회원을 체크하고 각 회원의 이동수단에서 **자차**를 고릅니다. 기본 가상 회원은 체험 총무가 현대 아반떼(휘발유), 모임원 A가 기아 쏘렌토(경유), B가 테슬라 모델 Y(전기), C가 르노코리아 QM6(LPG)를 사용합니다.

카카오에서 조회한 왕복 거리를 차량의 공인 복합연비 또는 전비로 나눈 뒤 단가를 곱합니다. 이 금액을 원 단위로 반올림한 뒤 가는 길과 오는 길의 통행료를 더합니다.

**회원 정보**에서 모임원 B의 테슬라에 **전기차 하이패스 할인 등록**이 체크되어 있습니다. 여행 정산에서 모임원 B를 자차로 선택하고 여행지 주소를 대전시청으로 바꾸면 일정 날짜에 맞춰 고속도로 구간 할인을 확인할 수 있습니다. 정산에서 할인 체크를 바꿔도 회원 정보는 그대로 유지됩니다. 직접 등록한 전기차·수소차는 기본적으로 미등록입니다.

수소차를 체험하려면 모임원 C를 **자차**로 바꾼 후 정산 화면에서 **차량 변경**을 눌러 현대 넥쏘를 선택하세요. 카카오 왕복 거리와 공인 복합연비, [수소유통정보시스템](https://www.h2nbiz.or.kr/rt/sts/pce/rtAmountInfo.do)의 전국 평균 단가로 수소 충전비가 계산됩니다. **충전소별 가격 선택**에서 충전소명이나 지역을 검색해 개별 단가를 적용하고, 전국 평균 버튼으로 되돌릴 수 있습니다. 영수증에 적힌 원/kg 단가도 직접 입력할 수 있습니다.

모임원 C의 대전시청에서 서울숲까지 경로에서 **차량 변경**으로 모닝이나 레이 EV를 선택하면 카카오 경차 요금으로 다시 조회합니다. 경차와 전기차 할인을 중복 적용하지 않습니다. **왕복 통행료 (원)**에 실제 납부액을 0원부터 입력하거나 자동 계산액을 복원할 수 있습니다. 경로를 다시 조회해도 직접 입력한 단가와 통행료가 유지됩니다. 다른 방문자가 이용하는 공용 예시이므로 확인만 할 때는 저장하지 마세요.

## 구현 범위

- `prepare.mjs`가 매번 저장소의 `src/app`, `src/components`, `src/lib`와 Prisma 스키마를 가져옵니다. 공통 화면과 추천·투표·일정·정산 로직은 루트 프로젝트에서 변경합니다. 생성된 폴더를 직접 수정하면 다음 빌드 때 사라집니다.
- `overrides/`에는 공개 세션과 체험 계정, D1, R2, 여행 정보 조회 연결 등 데모 전용 구현을 둡니다. D1은 Prisma 대화형 트랜잭션을 지원하지 않아 여러 단계의 저장에 쓰기 잠금을 사용합니다. 중간에 실패한 변경 전체를 자동으로 되돌릴 수 없으므로 가상 자료만 사용하세요.
- 회원 가입·수정, 일정 등록·수정, 여행 정산에서 카카오 주소와 장소를 검색합니다. 총무가 정산에서 자차를 선택하면 등록한 주소와 여행지 사이의 가는 길과 오는 길을 각각 조회합니다. 경유지는 최대 5곳이며 돌아올 때 역순으로 지납니다. 실측 거리를 직접 입력하거나 지도 거리로 복원할 수 있습니다.
- 추천과 투표는 운영판과 같은 [한국관광공사 관광정보](https://www.data.go.kr/data/15101578/openapi.do)를 사용합니다. 공개 목록 조회에 실패하면 최근 목록이나 빌드에 포함된 공개 자료로 추천합니다. 도로 거리 조회가 실패하면 오류를 표시하고 재시도 또는 직접 입력을 안내합니다.
- `moim-pocket` Worker는 가상 모임의 정보와 파일을 전용 `moim-pocket-db` D1 및 `moim-pocket-files` R2에 저장합니다. [Cloudflare 서비스 바인딩](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/) `TRAVEL`이 운영 Worker의 `Travel.lookup`으로 주소·도로 경로·추천 출발지·관광지·단가만 요청합니다. 운영 DB와 세션, 회원 식별 정보, 카카오 및 TourAPI 키를 공유하지 않습니다. 조회에는 기존 API 할당량을 사용하며 데모에 별도 횟수 제한을 적용합니다.
- 총무 백업은 이 데모에서만 복원할 수 있는 암호화된 `.moim-demo` 파일입니다. 원본 사진, 세션, 메일 인증 정보는 제외됩니다. 복원 시 공개 데모 데이터가 교체되고 모든 데모 세션이 종료됩니다. 운영 DB 파일은 받지 않습니다. 메일 가져오기는 네이버·Gmail의 테스트 전용 계정으로만 사용하세요. 데모는 비밀번호를 저장하지 않습니다.

## 로컬 확인

Node.js 24 최신 패치 버전을 권장합니다. 저장소 루트에서 실행합니다.

```sh
npm ci
npm --prefix demo ci
node --test tests/*.test.mjs demo/tests/*.test.mjs
cd demo
npm run db:migrate:local
npm run build
npm run typecheck
node -e "require('fs').writeFileSync('dist/server/.dev.vars','SESSION_SECRET='+require('crypto').randomBytes(32).toString('hex'))"
npm run preview
```

다른 터미널에서 저장소 루트를 기준으로 `node demo/tests/smoke.mjs 8787`을 실행합니다. 포트는 미리보기가 출력한 번호로 맞추세요. 테스트는 로컬에서만 투표와 일정을 만들고 삭제합니다. `node demo/tests/backup.mjs 8787`은 로컬 D1에서만 실행하며 테스트 중 가상 자료를 복원합니다. 단독 미리보기에는 별도 `TRAVEL` 서비스가 연결되지 않으므로 실제 지도 조회는 두 Worker와 미니PC 조회 서비스가 연결된 환경에서 확인합니다.

## 공개 데모 갱신

1. 먼저 [운영판과 조회용 비밀 설정](../README.md#cloudflare-운영-주소)을 배포합니다. 필요한 경우 저장소 루트에서 `node demo/refresh-tour.mjs <공개-tour-catalog-v2.json-경로>`로 관광지 목록을 갱신합니다. 관광지의 장소명·주소·좌표·테마 등 공개 항목만 포함됩니다.
2. 로컬 미리보기를 종료한 뒤 `demo` 폴더에서 `npm run build`, `npm run typecheck`, `npm run deploy:check`를 실행합니다. 생성된 `dist/server/wrangler.json`의 대상이 `moim-pocket`이고 `TRAVEL`이 `moim-pocket-live`의 `Travel`에 연결되는지 확인하세요. `dist/server/.dev.vars` 등 테스트용 파일이 남아 있으면 배포하지 마세요.
3. 최초 배포 시 Worker 전용 `SESSION_SECRET`을 Cloudflare 비밀 설정으로 등록합니다. 기존 배포에서는 그대로 유지합니다.
4. D1 변경이 있으면 복구 지점을 확인한 뒤 `npm run db:migrate:remote`를 실행합니다. `npm run deploy`로 배포하고 회원과 총무 화면을 확인합니다. GitHub에 푸시하는 것만으로 Worker가 갱신되지는 않습니다.
5. 저장소 루트에서 `node demo/tests/maps.mjs --public-demo`로 실제 주소 검색, 권한, 서울시청에서 서울숲까지의 왕복 및 동대문디자인플라자 경유 경로, 대전시청에서 서울숲까지의 왕복 통행료를 확인합니다. 이 검사는 데모 로그인 세션만 열고 닫으며 회원, 일정, 정산을 수정하지 않습니다.
