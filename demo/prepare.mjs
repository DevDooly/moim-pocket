import { cp, rm } from 'node:fs/promises';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));

const exclude = new Set([
  'app/api/demo-travel', 'app/api/recommend/tour/key', 'app/api/backup', 'lib/tour-key.ts',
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
