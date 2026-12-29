import { z } from 'zod';

// Server only. Keep search queries out of URLs on our site and API keys out of the browser.
const pageSize = 10;
const lastPage = 45;
export const addressInput = z.object({
  query: z.string().trim().min(2).max(100).regex(/^[^\p{Cc}]+$/u),
  page: z.number().int().min(1).max(lastPage).default(1),
  purpose: z.literal('attraction').optional(),
}).strict();

const text = z.string().trim().nullish();
const kakaoPage = z.object({
  meta: z.object({ is_end: z.boolean() }),
  documents: z.array(z.object({
    address_type: text,
    address_name: text,
    address: z.object({ address_name: text }).nullish(),
    road_address: z.object({ address_name: text, building_name: text, zone_no: text }).nullish(),
    road_address_name: text,
    place_name: text,
    category_group_code: text,
  })),
});

export class AddressSearchError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const unavailable = () => new AddressSearchError(502, '카카오 주소 검색에 실패했습니다. 잠시 후 다시 시도해주세요.');
const invalid = () => new AddressSearchError(400, '도로명, 지번 또는 건물명을 2~100자로 입력해주세요.');

// Match the address forms accepted by the driving-distance calculator.
const numbered = /^(.+?(?:로|길|동|리|가)\s*(?:지하\s*|산\s*)?\d+(?:-\d+)?)(?=$|\s|번지|[,（(])/;
function base(value?: string | null) {
  return value?.match(numbered)?.[1] || '';
}

export function searchTerm(value: string) {
  const clean = value.replace(/^(?:\(\d{5}\)|\[\d{5}\]|\d{5})\s+/, '').trim();
  // No need to forward an apartment number or floor when pasted with a home address.
  return base(clean) || clean.replace(/[\s,]+\d+\s*(?:동|호|층).*$/, '').trim();
}

function addresses(data: z.infer<typeof kakaoPage>, type: 'address' | 'keyword', page: number, attraction = false) {
  const seen = new Set<string>();
  const results = [];
  for (const doc of data.documents) {
    if (type === 'address' && doc.address_type !== 'ROAD_ADDR' && doc.address_type !== 'REGION_ADDR') continue;
    const road = base(doc.road_address?.address_name || doc.road_address_name ||
      (doc.address_type === 'ROAD_ADDR' ? doc.address_name : ''));
    const lot = base(doc.address?.address_name || (doc.address_type === 'ROAD_ADDR' ? '' : doc.address_name));
    const address = road || lot;
    if (!address || address.length > 250 || seen.has(address)) continue;
    seen.add(address);
    const building = doc.road_address?.building_name || doc.place_name || '';
    const zone = doc.road_address?.zone_no || '';
    results.push({ address, road, lot, building, postcode: /^\d{5}$/.test(zone) ? zone : '',
      ...(attraction && doc.category_group_code === 'AT4' && { attraction: true }) });
  }
  const hasMore = !data.meta.is_end && page < lastPage && (type === 'address' || page * pageSize < 45);
  return { results, hasMore };
}

export async function searchAddresses(body: unknown) {
  const parsed = addressInput.safeParse(body);
  if (!parsed.success) throw invalid();
  const query = searchTerm(parsed.data.query);
  const attraction = parsed.data.purpose === 'attraction';
  if (query.length < 2) throw invalid();
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key) throw new AddressSearchError(503, '카카오 주소 검색이 설정되지 않았습니다.');
  const signal = AbortSignal.timeout(8000);

  async function request(type: 'address' | 'keyword', page: number) {
    const params = new URLSearchParams({ query, page: String(page), size: String(pageSize) });
    const response = await fetch('https://dapi.kakao.com/v2/local/search/' + type + '.json?' + params, {
      headers: { Authorization: 'KakaoAK ' + key },
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
    if (response.status === 401 || response.status === 403)
      throw new AddressSearchError(503, '카카오 주소 검색을 사용할 수 없습니다. 총무에게 문의해주세요.');
    if (response.status === 429 || (response.status === 400 && (await response.json().catch(() => null))?.code === -10))
      throw new AddressSearchError(429, '카카오 주소 검색 한도에 도달했습니다. 잠시 후 다시 시도해주세요.');
    if (!response.ok) throw unavailable();
    const data = kakaoPage.safeParse(await response.json());
    if (!data.success) throw unavailable();
    if (attraction) {
      // Do not pick a restaurant, cafe, accommodation or convenience store named after a landmark.
      data.data.documents = data.data.documents.filter(doc =>
        !['FD6', 'CE7', 'AD5', 'CS2'].includes(doc.category_group_code || ''));
    }
    return addresses(data.data, type, page, attraction);
  }

  try {
    const page = parsed.data.page;
    if (attraction) {
      if ((page - 1) * pageSize >= 45) return { results: [], hasMore: false };
      return await request('keyword', page);
    }
    // Select the provider by the first page so later pages never switch to unrelated places.
    const first = await request('address', 1);
    if (first.results.length) {
      if (page === 1) return first;
      if (!first.hasMore) return { results: [], hasMore: false };
      return await request('address', page);
    }
    if ((page - 1) * pageSize >= 45) return { results: [], hasMore: false };
    return await request('keyword', page);
  } catch (error) {
    if (error instanceof AddressSearchError) throw error;
    if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError'))
      throw new AddressSearchError(504, '주소 검색 시간이 초과되었습니다. 다시 시도해주세요.');
    throw unavailable();
  }
}
