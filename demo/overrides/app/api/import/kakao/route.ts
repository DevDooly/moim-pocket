import { NextRequest, NextResponse } from "next/server";
import { parseKakaoBankFile, importKakaoTransactionsToDb } from "@/lib/kakaobank-parser";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    hasSampleFile: false, sampleFileName: null, excelPassword: "",
    imapHost: "", imapPort: 993, imapUser: "", imapPass: "", hasImapPass: false,
    capabilities: { fileUpload: true, imap: false },
    message: "Cloudflare 버전은 가상 거래내역 파일을 직접 업로드해 체험합니다."
  });
}

export async function POST(request: NextRequest) {
  if (!(request.headers.get("content-type") || "").includes("multipart/form-data")) {
    return NextResponse.json({ error: "Cloudflare 버전은 파일 직접 업로드를 지원합니다. IMAP 메일함 연결은 제공하지 않습니다." }, { status: 400 });
  }
  const data = await request.formData();
  const file = data.get("file");
  if (!(file instanceof File) || file.size > 2 * 1024 * 1024) {
    return NextResponse.json({ error: "2MB 이하의 거래내역 파일을 선택해주세요." }, { status: 400 });
  }
  try {
    const parsed = await parseKakaoBankFile(Buffer.from(await file.arrayBuffer()), String(data.get("password") || ""));
    const result = await importKakaoTransactionsToDb(parsed, {
      autoRegisterMembers: data.get("autoRegisterMembers") !== "false"
    });
    return NextResponse.json({ ok: true, source: "FILE_UPLOAD", filename: file.name, ...result });
  } catch {
    return NextResponse.json({ error: "파일 형식과 암호를 확인해주세요." }, { status: 400 });
  }
}
