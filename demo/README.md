# 모임포켓 공개 데모

[공개 데모 열기](https://moim-pocket.devdooly.workers.dev/) · [여행지 추천 바로가기](https://moim-pocket.devdooly.workers.dev/recommend)

공개 코드 `1234`로 입장하세요. 모임원 A·B·C의 PIN은 `123456`, 체험 총무의 코드는 `9999`입니다. 변경 내용은 방문자들이 공유합니다. 실제 이름, 집 주소, 전화번호, 은행 자료, 사진, 다른 곳에서 쓰는 PIN은 입력하지 마세요.

## 구현 범위

- `prepare.mjs`가 매번 저장소의 `src/app`, `src/components`, `src/lib`와 Prisma 스키마를 가져옵니다. 공통 화면과 추천·투표·일정·정산 로직은 루트 프로젝트에서 변경합니다. 생성된 폴더를 직접 수정하면 다음 빌드 때 사라집니다.
- `overrides/`에는 공개 세션과 체험 계정, D1, R2, 주소 검색, 관광지 목록 등 데모 전용 구현을 둡니다. D1은 Prisma 대화형 트랜잭션을 지원하지 않아 여러 단계의 저장에 쓰기 잠금을 사용합니다. 중간에 실패한 변경 전체를 자동으로 되돌릴 수 없으므로 가상 자료만 사용하세요.
- 추천은 [한국관광공사 국문 관광정보 서비스](https://www.data.go.kr/data/15101578/openapi.do)의 공개 자료를 선별한 목록을 사용합니다. 예시 시청과 관광지 주소를 검색할 수 있습니다. 카카오 실시간 도로 거리 대신 예시 왕복 거리를 입력합니다. 실제 메일 계정 연결과 DB 백업·복원은 공개 데모에서 제공하지 않습니다.
- `moim-pocket` Worker, `moim-pocket-db` D1, `moim-pocket-files` R2만 사용합니다. 운영 프록시 `moim-pocket-live`, 미니PC의 데이터와 비밀 설정은 분리합니다.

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

다른 터미널에서 저장소 루트를 기준으로 `node demo/tests/smoke.mjs 8787`을 실행합니다. 포트는 미리보기가 출력한 번호로 맞추세요. 테스트는 로컬에서만 투표와 일정을 만들고 삭제합니다.

## 공개 데모 갱신

1. 필요한 경우 저장소 루트에서 `node demo/refresh-tour.mjs <공개-tour-catalog-v2.json-경로>`로 관광지 목록을 갱신합니다. 관광지의 장소명·주소·좌표·테마 등 공개 항목만 포함됩니다.
2. 로컬 미리보기를 종료한 뒤 `demo` 폴더에서 `npm run build`, `npm run typecheck`, `npm run deploy:check`를 실행합니다. 생성된 `dist/server/wrangler.json`의 대상이 `moim-pocket`인지 확인하세요.
3. 최초 배포 시 Worker 전용 `SESSION_SECRET`을 Cloudflare 비밀 설정으로 등록합니다. 기존 배포에서는 그대로 유지합니다.
4. D1 변경이 있으면 복구 지점을 확인한 뒤 `npm run db:migrate:remote`를 실행합니다. `npm run deploy`로 배포하고 회원과 총무 화면을 확인합니다. GitHub에 푸시하는 것만으로 Worker가 갱신되지는 않습니다.
