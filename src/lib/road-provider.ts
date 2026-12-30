import { z } from 'zod';
import type { TollClass } from './trip';

// Server only. Never expose a Local/Mobility request URL or provider response to the client.
export const MAX_WAYPOINTS = 5;
const local = 'https://dapi.kakao.com/v2/local/search/';
const directions = 'https://apis-navi.kakaomobility.com/v1/directions';

export class RoadError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const badResponse = () => new RoadError(502, '카카오 지도 응답을 확인할 수 없습니다. 다시 시도하세요.');

// Only the street and building number or lot number are needed for driving.
export function addressBase(input: string) {
  const plain = input
    .trim()
    .replace(/^(?:\(\d{5}\)|\[\d{5}\]|\d{5})\s*/, '')
    .split(/[,(（\n]/, 1)[0]
    .trim();
  const match = plain.match(/^(.+?(?:로|길|동|리|가)\s*(?:지하\s*|산\s*)?\d+(?:-\d+)?)(?=$|\s|번지)/);
  return match?.[1];
}

const results = z.object({
  meta: z.object({ total_count: z.number().int().nonnegative() }),
  documents: z.array(
    z.object({
      address_type: z.string().optional(),
      x: z.string(),
      y: z.string(),
    }),
  ),
});
// Only used in memory for separating expressway tolls from urban tolls.
// Do not retain the provider's coordinates, road geometry or turn-by-turn list.
const sections = z.array(z.object({
  roads: z.array(z.object({ name: z.string() })),
  guides: z.array(z.object({
    type: z.number(), name: z.string(), road_index: z.number().int(),
    x: z.number(), y: z.number(),
  })),
}));
const navigation = z.object({
  routes: z
    .array(
      z.object({
        result_code: z.number().int(),
        sections: sections.optional().catch(undefined),
        summary: z.object({
          distance: z.number().int().positive(),
          // A missing price is not a free road. Keep usable mileage even if
          // Kakao could not price the route, and never substitute the taxi fare.
          fare: z.object({ toll: z.number().int().min(0).max(999999999) }).optional().catch(undefined),
        }).optional(),
      }),
    )
    .nonempty(),
});

type Route = z.infer<typeof navigation>['routes'][number];
const expressway = (name: string) => !/도시고속/.test(name) && /고속도로|고속국도/.test(name);

// Kakao guide types 10–12 and 48–49 enter an expressway. 42–47 are
// urban expressways. An exit tollgate can follow the exit instruction.
function tollGates(route: Route) {
  const guides = (route.sections ?? []).flatMap(s => s.guides.map(g => ({
    ...g, road: s.roads[g.road_index]?.name ?? '',
  })));
  let onHighway = false;
  const gates = guides.flatMap((g, index) => {
    if ([10, 11, 12, 48, 49].includes(g.type)) onHighway = true;
    if ([7, 8, 9, 42, 43, 44, 45, 46, 47].includes(g.type)) onHighway = false;
    if (![84, 85, 300].includes(g.type)) return [];
    const highway = expressway(g.road) || (onHighway && !/도시고속|고속화도로/.test(g.road));
    return [{ index, highway, name: g.name }];
  });
  return { guides, gates };
}

async function expresswayToll(
  route: Route, toll: number, lookup: (points: string[]) => Promise<Route>,
) {
  if (!toll) return 0;
  const { guides, gates } = tollGates(route);
  if (!guides.length) return null;
  async function quote(start: number, end: number) {
    const points = guides.slice(start, end + 1)
      .filter((g, i) => !i || i === end - start || g.type === 1000)
      .map(g => g.x + ',' + g.y);
    if (points.length < 2 || points.length > MAX_WAYPOINTS + 2) return;
    // Preserve the main trip if the supplementary lookup fails.
    return lookup(points).catch(() => undefined);
  }
  if (!gates.length) {
    // Free-flow tolling (e.g. 신월여의지하도로) may have no gate instructions.
    // Verify the expressway stretch separately, even when that stretch is free.
    const indices = guides.flatMap((g, i) => expressway(g.road) ? [i] : []);
    if (!indices.length) return guides.some(g => [10, 11, 12, 48, 49].includes(g.type)) ? null : 0;
    const from = indices[0], to = indices[indices.length - 1];
    if (guides.slice(from, to).some(g => [45, 46, 47].includes(g.type))) return null;
    const part = await quote(Math.max(0, from - 1), Math.min(guides.length - 1, to + 1));
    const amount = part?.summary?.fare?.toll;
    if (!part || amount == null || amount > toll) return null;
    const names = (r: Route) => [...new Set(r.sections?.flatMap(s => s.roads.map(v => v.name).filter(expressway)))];
    const checked = tollGates(part);
    if (checked.gates.length || JSON.stringify(names(route)) !== JSON.stringify(names(part))) return null;
    return amount;
  }
  if (gates.every(g => g.highway)) return toll;
  if (gates.every(g => !g.highway)) return 0;

  // Kakao returns one total per direction, not prices for each tollgate.
  // On a mixed route isolate one contiguous group of gates, with at most
  // one extra query. Only use its fare if the ordered gates match exactly.
  for (const highway of [false, true]) {
    const group = gates.filter(g => g.highway === highway);
    const first = gates.indexOf(group[0]);
    const last = first + group.length - 1;
    if (gates[last] !== group[group.length - 1]) continue;
    function between(i: number) {
      if (!i) return 0;
      if (i === gates.length) return guides.length - 1;
      const a = gates[i - 1].index, b = gates[i].index;
      return b - a >= 2 ? Math.floor((a + b) / 2) : -1;
    }
    const start = between(first), end = between(last + 1);
    if (start < 0 || end <= start || group.some(g => !g.name.trim())) continue;
    const part = await quote(start, end);
    if (!part) return null;
    const checked = tollGates(part).gates;
    const amount = part.summary?.fare?.toll;
    if (amount == null || amount <= 0 || amount >= toll || checked.length !== group.length ||
      checked.some((g, i) => g.name !== group[i].name || g.highway !== highway)) return null;
    return highway ? amount : toll - amount;
  }
  return null;
}

export async function getRoadDistance(
  origin: string, destination: string, waypoints: string[] = [], tollClass: TollClass = 'standard',
) {
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key) throw new RoadError(503, '서버에 KAKAO_REST_API_KEY를 설정한 뒤 다시 시도하세요.');
  if (waypoints.length > MAX_WAYPOINTS)
    throw new RoadError(400, '경유지는 최대 5곳까지 추가할 수 있습니다.');
  if (!destination.trim() || waypoints.some((w) => !w.trim())) {
    throw new RoadError(400, '여행지와 모든 경유지를 입력하세요.');
  }
  const home = addressBase(origin);
  if (!home) throw new RoadError(422, '집 주소에 도로명과 건물번호 또는 지번을 입력하세요.');

  const signal = AbortSignal.timeout(12000);
  async function request(endpoint: string, params: Record<string, string>): Promise<unknown> {
    try {
      const response = await fetch(endpoint + '?' + new URLSearchParams(params), {
        headers: { Authorization: 'KakaoAK ' + key, 'Content-Type': 'application/json' },
        cache: 'no-store',
        redirect: 'error',
        signal,
      });
      if (response.status === 401 || response.status === 403) {
        throw new RoadError(503, '카카오 REST API 키와 지도·길찾기 사용 권한을 확인하세요.');
      }
      const limit = response.status === 400 && (await response.json().catch(() => null))?.code === -10;
      if (response.status === 429 || limit)
        throw new RoadError(429, '카카오 지도 요청 한도를 초과했습니다.');
      if (!response.ok) throw badResponse();
      return await response.json();
    } catch (error) {
      if (error instanceof RoadError) throw error;
      if (signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new RoadError(504, '도로 거리 조회 시간이 초과되었습니다. 다시 시도하세요.');
      }
      throw badResponse();
    }
  }

  async function locate(query: string, label: string, allowKeyword: boolean) {
    for (const type of allowKeyword ? ['address', 'keyword'] : ['address']) {
      const data = results.safeParse(
        await request(local + type + '.json', {
          query,
          size: '2',
          ...(type === 'address' ? { analyze_type: 'exact' } : {}),
        }),
      );
      if (!data.success) throw badResponse();
      const { meta, documents } = data.data;
      if (meta.total_count > 1 || documents.length > 1) {
        throw new RoadError(
          422,
          label + ' 검색 결과가 여러 곳입니다. 정확한 도로명과 건물번호를 입력하세요.',
        );
      }
      if (!meta.total_count && !documents.length) continue;
      const point = documents[0];
      if (!point || !meta.total_count) throw badResponse();
      if (type === 'address' && !['ROAD_ADDR', 'REGION_ADDR'].includes(point.address_type ?? '')) {
        throw new RoadError(422, label + '에 도로명과 건물번호 또는 지번을 입력하세요.');
      }
      const x = Number(point.x),
        y = Number(point.y);
      if (!(x > 0 && x <= 180 && y > 0 && y <= 90)) throw badResponse();
      return x + ',' + y;
    }
    throw new RoadError(422, label + ' 위치를 찾지 못했습니다. 주소를 확인하세요.');
  }

  async function directionsFor(points: string[], label: string) {
    const via = points.slice(1, -1);
    const data = navigation.safeParse(
      await request(directions, {
        origin: points[0],
        destination: points[points.length - 1],
        ...(via.length ? { waypoints: via.join('|') } : {}),
        priority: 'RECOMMEND',
        ...(tollClass === 'light' && { car_type: '6' }),
        summary: tollClass === 'eco' ? 'false' : 'true',
      }),
    );
    if (!data.success) throw badResponse();
    const route = data.data.routes[0];
    if (route.result_code !== 0) throw new RoadError(422, label + ' 자동차 경로를 찾지 못했습니다.');
    if (!route.summary) throw badResponse();
    return route;
  }

  async function leg(points: string[], label: string) {
    const route = await directionsFor(points, label);
    const toll = route.summary!.fare?.toll ?? null;
    const highway = tollClass === 'eco' && toll != null
      ? await expresswayToll(route, toll, part => directionsFor(part, label))
      : null;
    return { meters: route.summary!.distance, toll, highway };
  }

  const points = await Promise.all([
    locate(home, '집 주소', false),
    ...waypoints.map((w, i) => locate(addressBase(w) || w.trim(), i + 1 + '번째 경유지', true)),
    locate(addressBase(destination) || destination.trim(), '여행지', true),
  ]);
  // Both distance and tolls can differ on the return journey.
  const [outbound, back] = await Promise.all([
    leg(points, '가는 길'),
    leg([...points].reverse(), '오는 길'),
  ]);
  return {
    outboundMeters: outbound.meters, returnMeters: back.meters,
    outboundToll: outbound.toll, returnToll: back.toll,
    ...(tollClass !== 'standard' && { tollClass }),
    ...(tollClass === 'eco' && { outboundExpressway: outbound.highway, returnExpressway: back.highway }),
  };
}
