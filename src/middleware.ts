import { NextRequest, NextResponse } from 'next/server';

// Keep old public bookmarks useful without asking people to type PINs over HTTP.
export function middleware(req: NextRequest) {
  const origin = process.env.MOIM_PUBLIC_ORIGIN;
  if (!origin || req.headers.get('x-moim-deployment') === 'live') return NextResponse.next();
  const host = req.headers.get('host') || '';
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)) return NextResponse.next();
  const target = new URL(origin);
  if (target.protocol !== 'https:' || !['GET', 'HEAD'].includes(req.method)) {
    return NextResponse.json({ error: 'HTTPS 운영 주소로 다시 접속해주세요.' }, { status: 403 });
  }
  target.pathname = req.nextUrl.pathname;
  target.search = req.nextUrl.search;
  return NextResponse.redirect(target, 307);
}
