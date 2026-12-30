export const hydrogenUrl = 'https://www.h2nbiz.or.kr/rt/sts/pce/rtAmountInfo.do';

export type HydrogenPrices = { average: number; checkedAt: string };

function text(html: string) {
  return html.replace(/<[^>]*>|&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

// Use the published national figure. Regional values and station rows are not inputs.
export function parseHydrogen(html: string, now = new Date()): HydrogenPrices | undefined {
  const start = html.search(/<caption\b[^>]*>\s*수소충전소\s*가격정보/i);
  if (start < 0) return;
  const intro = text(html.slice(Math.max(0, start - 4000), start));
  const value = intro.match(/전국\s*평균\s*(\d{4,5}|\d{1,2},\d{3})\s*원\s*선택지역\s*평균/)?.[1];
  const average = Number(value?.replace(',', ''));
  const header = text(html.slice(start, start + 4000).split(/<tbody\b|<\/table>/i, 1)[0]);
  if (!average || average < 1000 || !header.includes('판매가격') || /원\s*\/\s*(?!kg\b)\S/i.test(header)) return;
  const checkedAt = new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  return { average, checkedAt };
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
