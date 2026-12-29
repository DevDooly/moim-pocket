import { cp, rm } from 'node:fs/promises';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));

const exclude = new Set([
  'app/api/recommend/tour/key', 'app/api/backup', 'lib/tour-key.ts', 'lib/imap-client.ts',
].map(p => resolve('../src', p)));

// Only these generated directories are disposable. Never copy a .env, DB, uploads or the live proxy.
for (const dir of ['app', 'components', 'lib', 'public']) {
  await rm(dir, { force: true, recursive: true });
  const source = dir === 'public' ? '../public' : '../src/' + dir;
  await cp(source, dir, {
    recursive: true,
    filter: path => !basename(path).startsWith('.') && !exclude.has(resolve(path)),
  });
}
await cp('overrides', '.', { recursive: true });

const schema = readFileSync('../prisma/schema.prisma', 'utf8');
mkdirSync('prisma', { recursive: true });
writeFileSync('prisma/schema.prisma', schema.replace('provider = "prisma-client-js"', [
  'provider = "prisma-client"', '  output = "../generated/prisma"', '  runtime = "cloudflare"',
  '  moduleFormat = "esm"', '  engineType = "client"',
].join('\n')));

for (const dir of ['app', 'components', 'lib']) {
  for (const file of readdirSync(dir, { recursive: true })) {
    if (!/\.tsx?$/.test(file) || file === 'DemoNavigation.ts') continue;
    const path = dir + '/' + file;
    const text = readFileSync(path, 'utf8');
    const output = text.replaceAll('@prisma/client', '@/generated/prisma/client')
      .replace(/from ['"]next\/(link|navigation)['"]/g, "from '@/components/DemoNavigation'");
    if (output !== text) writeFileSync(path, output);
  }
}

// Fail the build if a shared login form or validator changes shape.
function adapt(path, ...edits) {
  let code = readFileSync(path, 'utf8');
  for (const [pattern, replacement] of edits) {
    const updated = code.replace(pattern, replacement);
    if (updated === code) throw new Error('Review demo adaptation in ' + path + ' for ' + pattern);
    code = updated;
  }
  writeFileSync(path, code);
}

adapt('app/api/auth/route.ts', ['live ? process.env.LIVE_GROUP_PIN : process.env.GROUP_PIN', "'1234'"]);
adapt('app/api/recommend/route.ts',
  ['const lastGroupDraw = new WeakMap<object, string[]>();', "import { lastGroupDraw } from '@/lib/admin';"]);
adapt('app/api/profile/route.ts', ['{6,12}', '{4,12}']);
adapt('components/ProfileFields.tsx', ['minLength={6}', 'minLength={admin ? 4 : 6}'], ['[0-9]{6,12}', '[0-9]{4,12}']);
adapt('components/AppShell.tsx',
  ['공유받은 모임 입장 코드(PIN)를 입력해 입장하세요', '공개 데모 입장 코드 <strong>1234</strong>'],
  ['모임통장 & 커뮤니티 대시보드', '모임포켓 · 공개 데모'],
  ["[pinInput, setPinInput] = useState('');", "[pinInput, setPinInput] = useState('1234');"],
  ['총무 코드를 입력하세요.', '데모 총무 코드 9999를 입력하세요.']);
adapt('components/MemberGate.tsx',
  ['<div className="space-y-5 p-5 sm:p-7">', '$&\n          <p className="rounded-xl bg-amber-50 p-3 text-sm leading-6 text-slate-800">모임원 A·B·C 개인 PIN <b>123456</b> · 체험 총무 코드 <b>9999</b><br/>변경 내용이 공개됩니다. 가상 정보만 입력해 주세요.</p>']);
adapt('app/layout.tsx',
  ['<body>', '$&\n        <div role="note" className="bg-amber-100 px-3 py-2 text-center text-xs font-medium text-amber-950">공개 데모 · 모든 방문자가 공유합니다. 실제 개인정보와 금융 자료를 입력하지 마세요.</div>'],
  ['모임포켓 (Moim-Pocket)', '모임포켓 공개 데모']);
adapt('components/HomeAddress.tsx',
  ['카카오 주소 검색', '데모 주소 검색'], ['카카오로 주소 검색', '예시 주소 검색'],
  ['검색어가 카카오로 전송됩니다. 동·호수는 빼고 검색해주세요.', '시청 등 예시 주소와 한국관광공사 관광지 주소를 검색할 수 있어요.'],
  ['카카오맵에서 여행지 주소 검색', '관광지 주소 검색'],
  ['여행지 추천과 주행거리 조회 시 기본 주소를 카카오로 전송해요. 동·호수는 생략해도 돼요.', '체험용 주소를 사용하세요. 예를 들어 서울시청을 검색해 보세요.']);
for (const path of ['lib/destination-address.ts', 'app/schedule/EventDialog.tsx', 'app/settlement/useDestinationAddress.ts']) {
  adapt(path, [/카카오맵에서 /g, '데모 목록에서 ']);
}
adapt('app/settlement/Directory.tsx',
  ['카카오맵에서 회원의 출발지를 찾고 있어요…', '회원의 예시 출발지를 확인하고 있어요…'],
  ['그 외에는 기본 주소를 카카오맵에서 조회합니다. 추천 거리는 대략적인 직선거리이며 정산에는 실제 도로 거리를 사용합니다.', '공개 데모에서는 예시 출발지의 직선거리로 추천하고 정산에는 입력한 왕복 거리를 사용합니다.']);
adapt('app/settlement/RecommendationChoices.tsx', ['한국관광공사 TourAPI</a>', '한국관광공사 TourAPI</a> 공개 목록']);
adapt('app/settlement/page.tsx',
  [/<details className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">[\s\S]*?<\/details>/, '<p>공개 데모에서는 예시 왕복 거리를 입력해 차량별 교통비를 계산해 보세요.</p>']);
adapt('app/settings/page.tsx',
  [/\{\/\* ③ 데이터 백업[\s\S]*?(?=\{\/\* 기기 잠금)/, '<p className="text-sm text-slate-500">공개 데모에서는 데이터베이스 백업과 복원을 제공하지 않습니다.</p>\n']);
adapt('app/ledger/page.tsx',
  ["onClick={() => setKakaoTab('imap')}", 'hidden'], ["onClick={() => setKakaoTab('webhook')}", 'hidden'],
  ['카카오뱅크 엑셀 / 이메일 가져오기', '가상 거래내역 파일 가져오기'],
  ['카카오뱅크 거래내역 엑셀 & 이메일 연동', '공개 데모 · 가상 거래내역만 사용하세요'],
  ['이메일로 받은 원본 암호화 엑셀 파일을 그대로 업로드하면 서버가 입력하거나 저장한 비밀번호로 자동 복호화합니다', '실제 은행 거래내역과 비밀번호는 입력하지 마세요.']);
