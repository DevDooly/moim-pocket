import type { Rider } from './trip';

const kia = (model: string) => 'https://www.kia.com/kr/vehicles/' + model + '/specification/';
const hyundai = 'https://www.hyundai.com/kr/ko/vehicles/palisade/18lc/specifications.html';
export const cars: [string, Rider['fuel'], number, string][] = [
  [
    '아반떼 2026 1.6 17″',
    '보통휘발유',
    14.3,
    'https://www.hyundai.com/contents/repn-car/catalog/avante-2026-price.pdf',
  ],
  ['팰리세이드 LX2 2.2 2WD 20″', '경유', 12, hyundai],
  ['팰리세이드 LX2 3.8 2WD 18″', '보통휘발유', 9.6, hyundai],
  ['K5 1.6 터보 17″', '보통휘발유', 13.7, kia('k5')],
  ['K5 2.0 17″', '보통휘발유', 12.6, kia('k5')],
  ['K8 2.5 17″', '보통휘발유', 12, kia('k8')],
  ['니로 하이브리드 16″', '보통휘발유', 20.2, kia('niro')],
  ['쏘렌토 2.5 터보 2WD 18″', '보통휘발유', 10.8, kia('sorento')],
  ['스포티지 1.6 터보 2WD 17″', '보통휘발유', 12.3, kia('sportage')],
  ['셀토스 1.6 터보 2WD 16″', '보통휘발유', 12.5, kia('seltos')],
  ['모닝 1.0 14″', '보통휘발유', 14.7, kia('morning')],
  ['레이 1.0 14″', '보통휘발유', 12.9, kia('ray')],
  ['EV3 스탠다드 17″', '전기', 5.2, kia('ev3')],
  ['EV3 롱레인지 2WD 19″', '전기', 5.1, kia('ev3')],
  ['EV3 롱레인지 4WD 19″', '전기', 4.8, kia('ev3')],
  ['EV6 스탠다드 2WD 19″', '전기', 5.5, kia('ev6')],
  ['EV6 롱레인지 2WD 19″', '전기', 5.3, kia('ev6')],
];

// Apply profile defaults only when a user first chooses to drive. A draft or
// previous trip can carry its own vehicle, efficiency or manually entered rate.
export function transportChange(
  r: Rider,
  mode: Rider['mode'],
  vehicle: string | undefined,
  quote: (fuel: Rider['fuel'], tier: number) => Pick<Rider, 'rate' | 'source'>,
): Partial<Rider> {
  const model = vehicle?.trim();
  const configured = r.model || r.efficiency || r.rate || r.source || r.fuel !== '보통휘발유';
  if (mode !== '자차' || r.mode === mode || !model || configured) return { mode };
  const preset = cars.find(([name]) => name === model);
  if (!preset) return { mode, model };
  const [, fuel, efficiency] = preset;
  return { mode, model, fuel, efficiency, ...quote(fuel, r.tier) };
}
