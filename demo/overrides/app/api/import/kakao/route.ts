import { NextRequest } from 'next/server';
import { z } from 'zod';
import { parseKakaoBankFile, importKakaoTransactionsToDb } from '@/lib/kakaobank-parser';
import { fetchLatestKakaoExcelFromImap } from '@/lib/imap-client';
import { allowAttempt, forbidden, isAdmin, isImportWebhook, privateJson, tooMany } from '@/lib/admin';

export const dynamic = 'force-dynamic';
const maxFile = 2 * 1024 * 1024;
const account = z.object({
  imapHost: z.enum(['imap.naver.com', 'imap.gmail.com']),
  imapPort: z.literal(993),
  imapUser: z.string().trim().min(1).max(254).regex(/^[^\s\p{Cc}]+$/u),
  imapPass: z.string().min(1).max(255).regex(/^[^\p{Cc}]+$/u),
});

export function GET(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  return privateJson({
    hasSampleFile: false, hasExcelPassword: false, hasImapPass: false,
    imapHost: 'imap.naver.com', imapPort: 993, imapUser: '',
  });
}

export async function POST(req: NextRequest) {
  const webhook = isImportWebhook(req);
  if (!webhook && !isAdmin(req)) return forbidden();
  if (!allowAttempt('demo-import', 10, 60_000)) return tooMany();
  const invalid = () => privateJson({ error: '2MB 이하의 가상 거래내역 파일과 입력 정보를 확인해 주세요.' }, 400);
  if (Number(req.headers.get('content-length')) > 3 * 1024 * 1024) return invalid();
  try {
    let data: Buffer;
    let password = '';
    let filename: string;
    let source = 'FILE_UPLOAD';
    let autoRegisterMembers = true;
    if (req.headers.get('content-type')?.startsWith('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      if (!(file instanceof File) || file.size > maxFile) return invalid();
      filename = file.name;
      data = Buffer.from(await file.arrayBuffer());
      password = String(form.get('password') || '');
      autoRegisterMembers = form.get('autoRegisterMembers') !== 'false';
    } else {
      const body = await req.json();
      password = String(body.password || '');
      autoRegisterMembers = body.autoRegisterMembers !== false;
      if (body.mode === 'imap' && !webhook) {
        const info = account.safeParse(body);
        if (!info.success) return privateJson({ error: '네이버 또는 Gmail 테스트 계정과 SSL 993 포트를 확인하세요.' }, 400);
        if (!allowAttempt('demo-mail', 3, 60_000)) return tooMany();
        // Never persist mailbox credentials in the publicly shared demo.
        const attachment = await fetchLatestKakaoExcelFromImap({
          host: info.data.imapHost, port: info.data.imapPort, user: info.data.imapUser,
          pass: info.data.imapPass, maxBytes: 8 * 1024 * 1024,
        });
        filename = attachment.filename;
        data = attachment.buffer;
        source = 'IMAP_EMAIL';
      } else if (body.mode === 'webhook' && typeof body.base64File === 'string') {
        filename = String(body.filename || 'webhook_kakaobank.xlsx');
        data = Buffer.from(body.base64File, 'base64');
        source = 'EMAIL_WEBHOOK';
      } else return invalid();
    }
    if (!data.length || data.length > maxFile) return invalid();
    const parsed = await parseKakaoBankFile(data, password);
    const result = await importKakaoTransactionsToDb(parsed, { autoRegisterMembers });
    return privateJson({ ok: true, source, filename, ...result });
  } catch {
    return privateJson({ error: '파일 형식, 메일 설정 또는 비밀번호를 확인해 주세요.' }, 400);
  }
}
