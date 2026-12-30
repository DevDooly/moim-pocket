import type { Profile, Rider, TollClass } from './trip';
import raw from './vehicle-catalog.json' with { type: 'json' };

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


export const keaUrl = 'https://min24.energy.or.kr/trans_hp/AHP/HP_03/HP_03_01_010.do';
type Fuel = Rider['fuel'];
type CatalogRow = [string, string, string, string, number, number, Fuel | '전기+휘발유', number, string, number?, number?];

export function fuelUnit(fuel: Fuel) {
  return fuel === '전기' ? 'kWh' : fuel === '수소' ? 'kg' : 'L';
}

const aliases: Record<string, string> = {
  현대: '현대자동차 hyundai', 기아: 'kia 기아자동차', 제네시스: 'genesis 현대',
  벤츠: '메르세데스 mercedes benz', BMW: '비엠더블유 비엠', 테슬라: 'tesla',
  KGM: 'kg모빌리티 케이지모빌리티 쌍용', 르노코리아: '르노삼성 renault',
  쉐보레: '한국지엠 chevrolet gm', 미니: 'mini', MINI: '미니', 렉서스: 'lexus',
  토요타: '도요타 toyota', 혼다: 'honda', 포드: 'ford', 폭스바겐: 'vw volkswagen',
  아우디: 'audi', 볼보: 'volvo', 포르쉐: 'porsche', 지프: 'jeep 크라이슬러',
  랜드로버: 'landrover', 폴스타: 'polestar', BYD: '비와이디', 푸조: 'peugeot',
  아이오닉: 'ioniq', 아반떼: 'avante 아반테', 쏘나타: 'sonata 소나타', 싼타페: '산타페 santa fe',
  쏘렌토: '소렌토 sorento', 그랜저: '그랜져 grandeur', 팰리세이드: '펠리세이드 palisade',
  투싼: 'tucson', 카니발: 'carnival', 스포티지: 'sportage', 니로: 'niro', 코나: 'kona',
};
function normalize(s: string) {
  return s.normalize('NFKC').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
}

export const catalog = (raw as CatalogRow[]).map(
  ([id, make, family, name, release, year, energy, combined, tags, gas, electric]) => {
    const fuel: Fuel = energy === '전기+휘발유' ? '보통휘발유' : energy;
    return { id, make, family, name, release, year, fuel, combined, tags, efficiency: gas ?? combined, electric };
  },
);
export type Vehicle = (typeof catalog)[number];
const byId = new Map(catalog.map(v => [v.id, v]));
export const maxYear = Math.max(new Date().getFullYear() + 1, ...catalog.map(v => v.year || v.release));
export const makes = Array.from(new Set(catalog.map(v => v.make))).sort((a,b) => {
  const priority = ['현대', '기아', '제네시스', 'KGM', '르노코리아', '쉐보레', 'BMW', '벤츠', '아우디', '테슬라'];
  const rank = (name: string) => priority.includes(name) ? priority.indexOf(name) : priority.length;
  return rank(a) - rank(b) || a.localeCompare(b, 'ko');
});

export function specsFor(model: Vehicle[], year: number) {
  // Never substitute a different certified MY. Non-MY entries require explicit trim selection.
  return model.filter(v => !year || (v.year ? v.year === year : v.release <= year))
    .sort((a,b) => Number(b.year === year && !!year) - Number(a.year === year && !!year)
      || b.release - a.release || a.name.localeCompare(b.name, 'ko', { numeric: true }));
}

type Efficiency = Pick<Vehicle, 'make' | 'family' | 'fuel' | 'efficiency' | 'electric'>;
type VehicleGroup = Efficiency & { year: number; members: Vehicle[] };

export function efficiencyLabel(v: Efficiency) {
  return v.electric
    ? 'PHEV · 휘발유 ' + v.efficiency + ' km/L · 전기 ' + v.electric + ' km/kWh'
    : v.fuel + ' · ' + v.efficiency + ' km/' + fuelUnit(v.fuel);
}

function groupLabel(v: Efficiency, year: number) {
  return v.make + ' ' + v.family + (year ? ' ' + year + '년식' : '') + ' · ' + efficiencyLabel(v);
}

// Apply search and trim filters first. A group carries only shared values, so
// selecting one never assigns a particular engine, wheel size or receipt ID.
export function vehicleGroups(visible: Vehicle[], year: number) {
  const groups = new Map<string, VehicleGroup>();
  for (const v of visible) {
    const modelYear = v.year || year;
    const key = groupLabel(v, modelYear);
    const existing = groups.get(key);
    if (existing) existing.members.push(v);
    else {
      const { make, family, fuel, efficiency, electric } = v;
      groups.set(key, { make, family, fuel, efficiency, electric, year: modelYear, members: [v] });
    }
  }
  return [...groups.values()];
}

export function vehicleLabel(v: Vehicle | VehicleGroup, year: number) {
  const modelYear = v.year || year;
  if ('members' in v) return groupLabel(v, modelYear);
  return [v.name.startsWith(v.make + ' ') ? '' : v.make, modelYear ? modelYear + '년식' : '', v.name].filter(Boolean).join(' ');
}

// Keep the profile and settlement columns human readable, including the user's year.
// The KEA receipt code distinguishes identical trim names with different certifications.
export function vehicleValue(v: Vehicle | VehicleGroup, year: number) {
  return vehicleLabel(v, year) + ' [KEA:' + ('members' in v ? 'GROUP' : v.id) + ']';
}

let byEfficiency: Map<string, Vehicle[]> | undefined;

export function resolveVehicle(value: string) {
  const match = value.match(/ \[KEA:(\d{9}|GROUP)\]$/);
  if (!match) return;
  const year = Number(value.match(/(?:^| )(\d{4})년식 /)?.[1] || 0);
  if (year > maxYear) return;
  if (match[1] === 'GROUP') {
    // Match the shared efficiency against the catalog, independent of result
    // ordering or the user's previous text filter. Never trust a typed rate.
    if (!byEfficiency) {
      byEfficiency = new Map();
      for (const v of catalog) {
        const key = groupLabel(v, 0);
        const rows = byEfficiency.get(key);
        if (rows) rows.push(v);
        else byEfficiency.set(key, [v]);
      }
    }
    const key = value.slice(0, -match[0].length).replace(/ \d{4}년식 /, ' ');
    const rows = byEfficiency.get(key);
    if (!rows) return;
    const eligible = year ? specsFor(rows, year) : rows.filter(v => !v.year);
    const [spec] = vehicleGroups(eligible, year);
    if (spec && vehicleValue(spec, year) === value) return { spec, year };
    return;
  }
  const spec = byId.get(match[1]);
  if (spec && vehicleValue(spec, year) === value && (!year || spec.year || spec.release <= year)) {
    return { spec, year };
  }
}

export function vehiclePreset(value: string, selected?: Fuel): (typeof cars)[number] | undefined {
  const item = resolveVehicle(value);
  if (!item) return cars.find(([name]) => name === value);
  const { spec } = item;
  if (spec.electric && selected === '전기') return [value, '전기', spec.electric, keaUrl];
  return [value, spec.fuel, spec.efficiency, keaUrl];
}

// Use KEA's size grade, not a guess from engine size. Electric models have
// efficiency grades instead. Ray EV and Labo EV meet the light-car dimensions,
// while the longer/wider Casper Electric does not. Never stack both discounts.
export function vehicleTollClass({ model, fuel }: Pick<Rider, 'model' | 'fuel'>): TollClass {
  if (!model.trim()) return 'standard';
  const spec = resolveVehicle(model)?.spec;
  if (spec) {
    const rows = 'members' in spec ? spec.members : [spec];
    if (rows.every(v => v.tags.startsWith('경형') ||
      (v.fuel === '전기' && ((v.make === '기아' && v.family === '레이') ||
        (v.make === '파워프라자' && v.family === '라보 EV'))))) return 'light';
    // PHEVs can use electricity for trip costs but are not battery EVs.
    if (spec.electric || rows.some(v => v.tags.startsWith('초소형'))) return 'standard';
    return spec.fuel === '전기' || spec.fuel === '수소' ? 'eco' : 'standard';
  }

  // Legacy presets and manually typed vehicles. Match whole model names,
  // never a substring like 레이 in 레인지로버 or 스파크 in another trim.
  const name = model.normalize('NFKC').trim();
  if (/(?:PHEV|플러그인|하이브리드|HEV\b|hybrid)/i.test(name)) return 'standard';
  if (/(?:^|\s)(?:모닝|레이(?:EV)?|마티즈|스파크|다마스|라보|티코|비스토|아토스)(?=$|[\s(])/i.test(name)) return 'light';
  if (/(?:^|\s)캐스퍼(?=$|[\s(]|EV|일렉트릭)/i.test(name)) {
    return fuel === '전기' || /EV|일렉트릭|전기/i.test(name) ? 'eco' : 'light';
  }
  const energy = vehiclePreset(model)?.[1] ?? fuel;
  return energy === '전기' || energy === '수소' ? 'eco' : 'standard';
}

// Profiles store the catalog selection (or a typed model), not a separate
// fuel. Never treat a plug-in hybrid's electric driving mode as an EV.
export function profileEcoFuel(model: string) {
  const fuel = vehiclePreset(model)?.[1];
  if (fuel) return (fuel === '전기' || fuel === '수소') &&
    vehicleTollClass({ model, fuel }) !== 'standard' ? fuel : undefined;
  const name = model.normalize('NFKC').trim();
  if (/\[KEA:|PHEV|플러그인|하이브리드|HEV\b|hybrid|휘발유|가솔린|경유|디젤|LPG/i.test(name)) return;
  if (/수소|넥쏘|NEXO|FCEV/i.test(name)) return '수소';
  if (/전기|일렉트릭|electric|테슬라|tesla|아이오닉\s*[569]|(?:^|[^a-z])B?EV(?=$|[^a-z])/i.test(name)) return '전기';
}

type VehicleContact = Pick<Profile, 'vehicle' | 'hipassRegistered'>;

export function profileHipassValue(fields: VehicleContact, prior?: VehicleContact | null) {
  const model = fields.vehicle ?? prior?.vehicle;
  if (!model || !profileEcoFuel(model)) return false;
  // Older clients may edit other details without sending this setting.
  return fields.hipassRegistered ?? (model === prior?.vehicle && prior.hipassRegistered === true);
}

export function driverHipass(r: Rider, contact?: VehicleContact | null) {
  if (r.mode !== '자차' || vehicleTollClass(r) !== 'eco') return undefined;
  return r.model.trim() === contact?.vehicle && contact.hipassRegistered === true;
}

function searchIndex() {
  return catalog.map(v => {
    const key = normalize(v.make + v.family);
    const [base, ...suffix] = v.family.split(' ');
    const alias = aliases[base]?.split(' ').map(a => a + suffix.join('')).join(' ') || '';
    const fuel = v.electric ? 'PHEV 전기 하이브리드' : v.fuel;
    const extra = v.fuel === '보통휘발유' ? '가솔린' : v.fuel === '경유' ? '디젤' : v.fuel === '전기' ? 'EV' : '';
    const bare = v.name.replace(/^Mercedes[- ](?:Benz|AMG|Maybach)/i, '');
    const text = [key, v.family, v.name, v.tags, fuel, extra, aliases[v.make], alias,
      v.make + bare, v.make + v.name, v.tags.includes('하이브리드') || v.name.includes('HEV') ? '하이브리드 HEV hybrid' : '',
      v.name.includes('항속형') ? '롱레인지' : v.name.includes('기본형') ? '스탠다드' : ''].map(s => normalize(s || '')).join(' ');
    const alt = normalize(aliases[v.make] || '') + normalize(alias);
    return { v, key, text, alt, family: normalize(v.family) };
  });
}
let index: ReturnType<typeof searchIndex> | undefined;

// Return model families, never silently select the first of several matching trims.
export function suggestions(input: string) {
  const match = /^(?:(?:푸조|peugeot)\s*)?2008$/i.test(input.trim()) ? null :
    input.match(/(?:^|\s)(20\d{2})(?:년식|년형|년)?(?=\s|$)/);
  const query = match ? input.replace(match[0], '') : input;
  const year = Number(match?.[1] || 0);
  const terms = query.split(/\s+/).map(normalize).filter(Boolean);
  const compact = terms.join('');
  if (!compact) return [];
  const found = new Map<string, { make: string; family: string; score: number; year: number; ids: string[]; filter: string }>();
  const eligible = new Set<string>();
  index ??= searchIndex();
  const today = new Date().getFullYear();
  for (const { v, key, text, family, alt } of index) {
    if (!terms.every(t => text.includes(t))) continue;
    // Keep all matching IDs for this family so changing year preserves the trim query.
    if (!year || (v.year ? v.year === year : v.release <= year && year <= Math.max(today,v.release))) eligible.add(key);
    const existing = found.get(key);
    if (existing) {
      existing.ids.push(v.id);
      continue;
    }
    const score = family === compact || key === compact ? 0 : family.startsWith(compact) || key.startsWith(compact) ? 1 :
      key.includes(compact) || alt.endsWith(compact) ? 2 : 3;
    found.set(key, { make: v.make, family: v.family, score, year, ids: [v.id], filter: query.trim() });
  }
  return [...eligible].map(key => found.get(key)!).sort((a,b) =>
    a.score - b.score || a.family.localeCompare(b.family, 'ko', { numeric: true })).slice(0,10);
}

// Apply profile defaults only when a user first chooses to drive. A draft or
// previous trip can carry its own vehicle, efficiency or manually entered rate.
export function transportChange(
  r: Rider,
  mode: Rider['mode'],
  vehicle: string | undefined,
  quote: (fuel: Rider['fuel'], tier: number) => Pick<Rider, 'rate' | 'source' | 'ratePending'>,
): Partial<Rider> {
  const model = vehicle?.trim();
  const configured = r.model || r.efficiency || r.rate || r.source || r.fuel !== '보통휘발유';
  if (mode !== '자차' || r.mode === mode || !model || configured) return { mode };
  const preset = vehiclePreset(model);
  if (!preset) {
    const fuel = profileEcoFuel(model);
    return fuel ? { mode, model, fuel, ...quote(fuel, r.tier) } : { mode, model };
  }
  const [, fuel, efficiency] = preset;
  return { mode, model, fuel, efficiency, ...quote(fuel, r.tier) };
}
