export const hydrogenUrl = 'https://www.h2nbiz.or.kr/rt/sts/pce/rtAmountInfo.do';

export type HydrogenStation = { name: string; address: string; rate: number };
export type HydrogenPrices = { average: number; checkedAt: string; stations: HydrogenStation[] };

function text(html: string) {
  return html.replace(/<[^>]*>|&nbsp;/gi, ' ').replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}

function price(value: string) {
  const match = value.match(/^(\d{4,5}|\d{1,2},\d{3})(?:\s*원)?$/);
  const rate = Number(match?.[1].replace(',', ''));
  return rate >= 1000 && rate <= 99999 ? rate : undefined;
}

// The same page includes regional statistics, addresses and other tables.
// Only consume the explicit nationwide figure and each row's selling-price cell.
export function parseHydrogen(html: string, now = new Date()): HydrogenPrices | undefined {
  const start = html.search(/<caption\b[^>]*>\s*수소충전소\s*가격정보/i);
  const end = html.indexOf('</table>', start);
  if (start < 0 || end < 0) return;
  const intro = text(html.slice(Math.max(0, start - 4000), start));
  const average = price(intro.match(/전국\s*평균\s*([\d,]+)\s*원\s*선택지역\s*평균/)?.[1] ?? '');
  const table = html.slice(start, end);
  const header = text(table.split('<tbody', 1)[0]);
  if (!average || !header.includes('판매가격') || /원\s*\/\s*(?!kg\b)\S/i.test(header)) return;
  const stations: HydrogenStation[] = [];
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = Array.from(row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi), cell => cell[1]);
    if (cells.length !== 3) continue;
    const name = text(cells[1].match(/<strong\b[^>]*>([\s\S]*?)<\/strong>/i)?.[1] ?? '');
    const address = text(cells[1].match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '');
    const rate = price(text(cells[2]));
    // The chosen station name and lookup time must fit the saved source label.
    if (rate && name && name.length <= 42 && address && address.length <= 200)
      stations.push({ name, address, rate });
  }
  if (!stations.length) return;
  const checkedAt = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  return { average, checkedAt, stations };
}

// Cache only verified public prices. Never cache an error response as a quote.
let cached: { expires: number; prices: HydrogenPrices } | undefined;

export async function hydrogenPrices() {
  if (cached && Date.now() < cached.expires) return cached.prices;
  try {
    const response = await fetch(hydrogenUrl, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return;
    const prices = parseHydrogen(await response.text());
    if (prices) cached = { expires: Date.now() + 3600000, prices };
    return prices;
  } catch {
    // Other fuels, manual entry and an explicit retry remain available.
    return;
  }
}
