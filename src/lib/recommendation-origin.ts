import { z } from 'zod';

export const originRequest = z.object({
  memberIds: z.array(z.string().trim().min(1).max(100)).min(1).max(20)
    .refine(ids => new Set(ids).size === ids.length),
}).strict();

type Member = { id: string; contact: { address: string; region: string } | null };
type Point = { lat: number; lng: number; label: string };

const provinces = [
  ['서울', '서울특별시', '서울시'], ['세종', '세종특별자치시', '세종시'],
  ...['부산', '대구', '인천', '광주', '대전', '울산'].map(p => [p, p + '광역시', p + '시']),
  ['경기', '경기도'], ['강원', '강원특별자치도', '강원도'], ['제주', '제주특별자치도'],
  ['충북', '충청북도'], ['충남', '충청남도'], ['전북', '전북특별자치도', '전라북도'],
  ['전남', '전라남도'], ['경북', '경상북도'], ['경남', '경상남도'],
];
const aliases = new Map(provinces.flatMap(group => group.map(name => [name, group[0]] as const)));
const provincePrefix = new RegExp('^(' + [...aliases.keys()].sort((a, b) => b.length - a.length).join('|') +
  ')(?=$|\\s|[가-힣]{1,8}[시군구](?:\\s|$))');
const district = /^[가-힣]{1,8}[시군구](?:\s+[가-힣]{1,8}구)?$/;
const metro = /^(서울|세종|부산|대구|인천|광주|대전|울산)$/;

// Only forward a numbered road/lot or a city/district prefix. Never send the
// remainder of a pasted address, building name, unit number, or free-form text.
export function queryFor(address: string) {
  const clean = address.trim().replace(/^(?:\(\d{5}\)|\[\d{5}\]|\d{5})\s*/, '')
    .split(/[,，(（\r\n]/, 1)[0].trim().replace(/\s+/g, ' ');
  const province = clean.match(provincePrefix)?.[1] || '';
  const rest = clean.slice(province.length).trim();
  const numbered = rest.match(/^(?:[가-힣][가-힣0-9·.]{0,10}[시군구읍면동리가] ){0,5}(?:[가-힣0-9·.-]{1,32}[로길]|[가-힣][가-힣0-9·.]{0,16}[동리가])\s*(?:지하\s*|산\s*)?\d+(?:-\d+)?(?=$|\s|번지)/)?.[0];
  if (numbered) return [province, numbered].filter(Boolean).join(' ');
  const area = rest.match(/^[가-힣]{1,8}[시군구](?: [가-힣]{1,8}구)?(?=$| )/)?.[0];
  if (area) return [province, area].filter(Boolean).join(' ');
  if (aliases.get(province) === '경기' && /^광주(?: |$)/.test(rest)) return '경기 광주시';
  return metro.test(aliases.get(province) || '') ? province : '';
}

const areaSchema = z.object({
  region_1depth_name: z.string().trim(),
  region_2depth_name: z.string().trim().optional(),
});
const page = z.object({
  meta: z.object({ total_count: z.literal(1) }),
  documents: z.array(z.object({
    x: z.string(), y: z.string(),
    address: areaSchema.nullish(), road_address: areaSchema.nullish(),
  })).length(1),
});

function pointOf(body: unknown): Point | null {
  const result = page.safeParse(body);
  if (!result.success) return null;
  const doc = result.data.documents[0];
  const lng = Number(doc.x), lat = Number(doc.y);
  if (!(lng >= 123 && lng <= 133 && lat >= 32 && lat <= 39.5)) return null;
  const area = doc.address || doc.road_address;
  // A new administrative name must not discard an otherwise unambiguous location.
  // Only use district-level text in labels, never a provider's full address.
  const province = area?.region_1depth_name || '';
  const prefix = aliases.get(province) || (/^[가-힣]{2,16}(?:도|시)$/.test(province) ? province : '');
  const name = area?.region_2depth_name || '';
  if (name ? !district.test(name) : !metro.test(prefix)) return null;
  const label = prefix === '경기' && name === '광주시' ? '경기 광주' : (prefix + ' ' + name).trim();
  return { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100, label };
}

// No persistent cache. Members sharing a building share just this batch's lookup.
export async function recommendationOrigins(members: Member[], canRequest: () => boolean) {
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key || members.length > 20) return [];
  const pending = members.flatMap(({ id, contact }) => {
    if (!contact?.address || contact.region.trim()) return [];
    const query = queryFor(contact.address);
    return query ? [{ memberId: id, query }] : [];
  });
  const queue = [...new Set(pending.map(p => p.query))];
  const points = new Map<string, Point>();
  const deadline = AbortSignal.timeout(8000);
  let limited = false;
  async function worker() {
    while (!limited && !deadline.aborted) {
      const query = queue.shift();
      if (!query || !canRequest()) return;
      try {
        const params = new URLSearchParams({ query, analyze_type: 'exact', size: '2' });
        const response = await fetch('https://dapi.kakao.com/v2/local/search/address.json?' + params, {
          cache: 'no-store', redirect: 'error',
          headers: { Authorization: 'KakaoAK ' + key },
          signal: AbortSignal.any([deadline, AbortSignal.timeout(3000)]),
        });
        if (!response.ok) {
          if ([401, 403, 429].includes(response.status) ||
            (response.status === 400 && (await response.json())?.code === -10)) limited = true;
          continue;
        }
        const point = pointOf(await response.json());
        if (point) points.set(query, point);
      } catch {
        // Provider errors can contain a request URL. Skip that member without logging.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  return pending.flatMap(({ memberId, query }) => {
    const point = points.get(query);
    return point ? [{ memberId, ...point }] : [];
  });
}
