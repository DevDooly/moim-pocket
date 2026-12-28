import { NextRequest, NextResponse } from 'next/server';
import { forbidden, isAdmin } from '@/lib/admin';
import { oilUrl, evUrl } from '@/lib/trip';
import { lpgUrl, parseLpg } from '@/lib/lpg';

async function read(url: string) {
  try {
    const r = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(6500) });
    if (r.ok) return (await r.text()).replace(/<[^>]+>|&nbsp;/g, ' ').replace(/\s+/g, ' ');
  } catch {
    /* The form also supports manual prices. */
  }
  return '';
}

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return forbidden();
  const [gas, ev, lpg] = await Promise.all([read(oilUrl), read(evUrl), read(lpgUrl)]);
  const row = gas.match(/(\d{4}년\d{1,2}월\d{1,2}일) [\d.]+ ([\d.]+) ([\d.]+) [\d.]+ 전일대비/);
  const oil = row && gas.includes('고급휘발유 보통휘발유 자동차용경유') ? row.slice(2).map(Number) : [];
  const bands = [
    '30kW 미만',
    '30kW 이상 ~ 50kW 미만',
    '50kW 이상 ~ 100kW 미만',
    '100kW 이상 ~ 200kW 미만',
    '200kW 이상',
  ];
  const parsed = bands.map((b) => Number(ev.match(new RegExp(b + '[^:·]{0,55}: ([0-9.]+)'))?.[1]));
  const online = parsed.every((n) => n > 50 && n < 1500);
  return NextResponse.json(
    {
      date: row?.[1] || '',
      oil: oil.every((n) => n > 500 && n < 5000) ? oil : [],
      ...parseLpg(lpg),
      electric: online ? parsed : [295, 307.2, 325.6, 348.4, 393.1],
      online,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
