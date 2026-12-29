import { z } from 'zod';
import snapshot from './attractions.json' with { type: 'json' };

export class AddressSearchError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const schema = z.object({
  query: z.string().trim().min(2).max(100).regex(/^[^\p{Cc}]+$/u),
  page: z.number().int().min(1).max(45).default(1),
  purpose: z.literal('attraction').optional(),
}).strict();

// Public examples for trying member registration without entering a real home address.
const examples = [
  { spot: '서울시청', address: '서울특별시 중구 세종대로 110' },
  { spot: '수원시청', address: '경기도 수원시 팔달구 효원로 241' },
  { spot: '인천시청', address: '인천광역시 남동구 정각로 29' },
  { spot: '대전시청', address: '대전광역시 서구 둔산로 100' },
  { spot: '부산시청', address: '부산광역시 연제구 중앙대로 1001' },
  { spot: '강남파이낸스센터', address: '서울특별시 강남구 테헤란로 152', lot: '서울특별시 강남구 역삼동 737' },
];

const compact = (value: string) => value.replace(/\s+/g, '').toLowerCase();
function entry({ city = '', spot, address, lot = '' }: { city?: string; spot: string; address: string; lot?: string }) {
  const label = (city + ' ' + spot).trim();
  const terms = [compact(label), compact(address), compact(lot)];
  return { label, terms, result: { address, road: address, lot, building: spot, postcode: '' } };
}
const index = [...examples.map(entry), ...snapshot.places.map(entry)];

export async function searchAddresses(body: unknown) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AddressSearchError(400, '지역명 또는 장소명을 2~100자로 입력해 주세요.');
  const { query, page } = parsed.data;
  const key = compact(query);
  const words = query.toLowerCase().split(/\s+/);
  const matches = index.filter(({ terms }) => terms.some(t => t.includes(key)) ||
    words.every(w => terms.some(t => t.includes(w))));
  // Prefer the exact poll label even if other attractions contain the same words.
  matches.sort((a, b) => Number(b.label === query) - Number(a.label === query));
  const seen = new Set<string>();
  const unique = matches.filter(({ result }) => !seen.has(result.address) && seen.add(result.address));
  const start = (page - 1) * 10;
  return { results: unique.slice(start, start + 10).map(m => m.result), hasMore: start + 10 < unique.length };
}
