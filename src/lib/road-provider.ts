import { z } from 'zod';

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
const navigation = z.object({
  routes: z
    .array(
      z.object({
        result_code: z.number().int(),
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

export async function getRoadDistance(origin: string, destination: string, waypoints: string[] = []) {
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

  async function leg(points: string[], label: string) {
    const via = points.slice(1, -1);
    const data = navigation.safeParse(
      await request(directions, {
        origin: points[0],
        destination: points[points.length - 1],
        ...(via.length ? { waypoints: via.join('|') } : {}),
        priority: 'RECOMMEND',
        summary: 'true',
      }),
    );
    if (!data.success) throw badResponse();
    const route = data.data.routes[0];
    if (route.result_code !== 0) throw new RoadError(422, label + ' 자동차 경로를 찾지 못했습니다.');
    if (!route.summary) throw badResponse();
    return { meters: route.summary.distance, toll: route.summary.fare?.toll ?? null };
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
  };
}
