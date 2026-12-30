import { z } from 'zod';
import type { HydrogenPrices } from './hydrogen';

export const fuels = ['보통휘발유', '경유', '전기', 'LPG', '수소'] as const;
export const modes = ['미정', '자차', '동승', '기차', '버스', '비행기', '렌터카', '기타'] as const;
export const oilUrl = 'https://www.opinet.co.kr/user/dopttot/doptTotSelect.do';
export const evUrl = 'https://www.korea.kr/multi/visualNewsView.do?newsId=148967839';
export type Rates = {
  oil: number[]; date: string; electric: number[]; online: boolean;
  lpg?: number; lpgDate?: string; hydrogen?: HydrogenPrices;
};

const id = z.string().min(1).max(100);
const short = z.string().trim().max(80);
const vehicleName = z.string().trim().max(200);
export const MAX_WAYPOINTS = 5;
const place = z.string().trim().max(250);
const originTag = z.string().length(64);
const waypoints = z.array(place.min(1)).max(MAX_WAYPOINTS);
export const tollClass = z.enum(['standard', 'light', 'eco']);
export type TollClass = z.infer<typeof tollClass>;
export const roadRequest = z
  .object({
    memberId: id,
    originTag,
    destination: place.min(1),
    waypoints,
    tollClass: tollClass.optional(),
  })
  .strict();
export const tollAmount = z.number().int().min(0).max(999999999);
export const roadSchema = z.object({
  outboundMeters: z.number().int().positive().max(1500000),
  returnMeters: z.number().int().positive().max(1500000),
  // Older routes have neither key. A new lookup can explicitly report an
  // unknown toll (null), as distinct from a confirmed free route (0).
  outboundToll: tollAmount.nullish(),
  returnToll: tollAmount.nullish(),
  // Kakao light-car fares are already reduced. For EVs only the identified
  // expressway portion of the normal fare is eligible for a further reduction.
  tollClass: tollClass.optional(),
  outboundExpressway: tollAmount.nullish(),
  returnExpressway: tollAmount.nullish(),
  calculatedAt: z.string().datetime(),
  originTag,
});
export type Road = z.infer<typeof roadSchema>;
export const profile = z.object({
  memberId: id,
  realName: z.string().trim().max(40).optional(),
  vehicle: vehicleName.optional(),
  hipassRegistered: z.boolean().optional(),
  address: z.string().trim().max(250),
  region: short,
  phone: z
    .string()
    .trim()
    .regex(/^(?:[0-9+() -]{8,24})?$/),
  bank: short,
  account: z
    .string()
    .trim()
    .regex(/^(?:[0-9 -]{6,32})?$/),
  holder: short,
  version: z.number().int().nonnegative(),
});
export type Profile = z.infer<typeof profile>;
const tollDay = z.object({
  date: z.string().regex(/^\d{4}-\d\d-\d\d$/),
  percent: z.number().int().min(0).max(50),
});
const tollPlanSchema = z.object({ outbound: tollDay, returning: tollDay });
export type TollPlan = z.infer<typeof tollPlanSchema>;
export const tripSchema = z.object({
  destination: place,
  // Keep the original rates when the dates of a settled event change.
  tollPlan: tollPlanSchema.optional(),
  // Keep the basis of completed transfers visible if the schedule changes later.
  paidDestination: place.optional(),
  mode: z.enum(['fund', 'split']),
  riders: z
    .array(
      z.object({
        memberId: id,
        mode: z.enum(modes),
        model: vehicleName,
        fuel: z.enum(fuels),
        km: z.number().min(0).max(50000),
        // Existing settlements only carry km. Keep these as manually recorded distances.
        waypoints: waypoints.optional(),
        road: roadSchema.optional(),
        manualKm: z.boolean().optional(),
        // Actual round-trip payment, including a possible exemption (0).
        // Omit to follow the map estimate, including after recalculation.
        tollOverride: tollAmount.optional(),
        // Capture the matching vehicle's registration separately from the trip override.
        profileHipass: z.boolean().optional(),
        noEcoDiscount: z.boolean().optional(),
        efficiency: z.number().min(0).max(200),
        // Preserve earlier settlements' charging tier. New quotes use the mean.
        tier: z.number().int().min(0).max(4),
        rate: z.number().min(0).max(99999),
        source: short,
        note: short,
      }),
    )
    .max(500),
  costs: z
    .array(
      z.object({
        memberId: id,
        label: short.min(1),
        amount: z.number().int().positive().max(999999999),
        checked: z.boolean(),
      }),
    )
    .max(1000),
  locked: z.boolean(),
  paid: z.array(z.string().max(210)).max(500),
});
type SavedTrip = z.infer<typeof tripSchema>;
// Only an explicit price request in the current draft may consume a late response.
// This flag is not in tripSchema and never becomes part of a saved settlement.
export type Rider = SavedTrip['riders'][number] & { ratePending?: boolean };
export type Trip = Omit<SavedTrip, 'riders'> & { riders: Rider[] };
export type TravelEvent = {
  id: string;
  title: string;
  startAt: string;
  endAt?: string | null;
  location: string | null;
  address?: string | null;
  rsvps: { memberId: string }[];
  transactions: { description: string; amount: number }[];
  settlement: { data: Trip; version: number } | null;
};
export type Person = {
  id: string;
  name: string;
  isActive: boolean;
  deleted?: boolean;
  contact: Profile | null;
  originTag?: string;
};

export function roadKm(road: Road) {
  return (road.outboundMeters + road.returnMeters) / 1000;
}

export function roadToll(road?: Road) {
  if (road?.outboundToll == null || road.returnToll == null) return undefined;
  return road.outboundToll + road.returnToll;
}

// 유료도로법 시행령 제8조. Use the trip dates in Korea, never the time
// the treasurer opens the settlement, nor the model year of the car.
export function tollPlan(event: { startAt: string | Date; endAt?: string | Date | null }): TollPlan {
  function day(when: string | Date) {
    const date = new Date(new Date(when).getTime() + 9 * 3600000).toISOString().slice(0, 10);
    const percent = date < '2017-09-18' || date >= '2028-01-01' ? 0
      : date < '2025-01-01' ? 50 : date < '2026-01-01' ? 40 : date < '2027-01-01' ? 30 : 20;
    return { date, percent };
  }
  return { outbound: day(event.startAt), returning: day(event.endAt || event.startAt) };
}

export function ecoDiscountEnabled(r: Rider) {
  // Older confirmed trips predate the profile setting and assumed registration.
  return r.noEcoDiscount === undefined ? (r.profileHipass ?? true) : !r.noEcoDiscount;
}

export function tollEstimate(r: Rider, plan?: TollPlan) {
  const { road } = r;
  const eco = road?.tollClass === 'eco' && ecoDiscountEnabled(r);
  function leg(fare?: number | null, highway?: number | null, day?: TollPlan['outbound']) {
    const percent = eco ? day?.percent ?? 0 : 0;
    const unknown = !!(fare && percent && (highway == null || highway > fare));
    // Electronic payments are collected in units of 10 won, separately per leg.
    const saving = !highway || !fare || !percent || unknown ? 0
      : Math.max(0, highway - Math.round(highway * (100 - percent) / 1000) * 10);
    return { amount: fare == null ? undefined : fare - saving, saving, unknown };
  }
  const out = leg(road?.outboundToll, road?.outboundExpressway, plan?.outbound);
  const back = leg(road?.returnToll, road?.returnExpressway, plan?.returning);
  const total = out.amount == null || back.amount == null ? undefined : out.amount + back.amount;
  return { out, back, total, saving: out.saving + back.saving, unknown: out.unknown || back.unknown };
}

function hasActual(r: Rider) {
  return r.km > 0 && (r.manualKm ?? !r.road);
}

export function withRoad(r: Rider, road: Road): Rider {
  const manualKm = hasActual(r);
  return { ...r, road, manualKm, km: manualKm ? r.km : roadKm(road) };
}

export function clearRoad(r: Rider): Rider {
  if (!r.road) return r;
  return { ...r, road: undefined, km: hasActual(r) ? r.km : 0 };
}

export function eventDestination(event: { address?: string | null; location?: string | null }) {
  const location = event.location?.trim() ?? '';
  return event.address?.trim() || (/^https?:/i.test(location) ? '' : location.slice(0, 250));
}

// Never move a paid transfer onto a new route. Reopening after clearing the
// payment flags invalidates the old route while retaining manual mileage.
export function moveTrip(trip: Trip, destination: string): Trip {
  if (trip.paid.length) {
    const paidDestination = trip.paidDestination ?? trip.destination;
    const { paidDestination: _, ...base } = trip;
    return destination === paidDestination ? { ...base, destination } : { ...base, destination, paidDestination };
  }
  const { paidDestination: _, ...base } = trip;
  return { ...base, destination, locked: false, riders: trip.riders.map(clearRoad) };
}

export function refreshOrigins(trip: Trip, people: Person[]): Trip {
  if (trip.locked) return trip;
  const riders = trip.riders.map((r) => {
    if (!r.road) return r;
    const person = people.find((p) => p.id === r.memberId);
    // An anonymized participant can no longer be routed. Retain the saved mileage.
    if (person?.deleted || r.road.originTag === person?.originTag) return r;
    return clearRoad(r);
  });
  return { ...trip, riders };
}

export function rider(memberId: string): Rider {
  return {
    memberId,
    mode: '미정',
    model: '',
    fuel: '보통휘발유',
    km: 0,
    efficiency: 0,
    tier: 2,
    rate: 0,
    source: '',
    note: '',
  };
}

export function fuelPrice(rates: Rates | null, fuel: Rider['fuel']) {
  if (!rates) return { rate: 0, source: '', ratePending: true };
  if (fuel === '수소') return rates.hydrogen ? {
    rate: rates.hydrogen.average,
    source: '수소유통정보시스템 · 전국 평균 · ' + rates.hydrogen.checkedAt + ' 조회',
  } : { rate: 0, source: '' };
  if (fuel === '전기') {
    const bands = rates.electric;
    if (bands.length !== 5 || !bands.every(n => Number.isFinite(n) && n > 0)) return { rate: 0, source: '' };
    // Each public tariff has the same weight, regardless of the driver's charger.
    const rate = Math.round(bands.reduce((sum, n) => sum + n, 0) * 100 / bands.length) / 100;
    return { rate, source: '공공 충전요금 5개 구간 평균' + (rates.online ? '' : ' (저장본)') };
  }
  const rate = (fuel === 'LPG' ? rates.lpg : rates.oil[fuels.indexOf(fuel)]) || 0;
  const date = fuel === 'LPG' ? rates.lpgDate : rates.date;
  return { rate, source: rate ? ('오피넷 전국 평균 ' + (date || '')).trim() : '' };
}

export function needsFuelPrice(r: Rider, rates: Rates | null) {
  // Older hydrogen drafts have no quote. Never replace a saved or manually edited price.
  return !!r.ratePending || (r.mode === '자차' && r.fuel === '수소' && !r.rate && !r.source &&
    (!rates || !!rates.hydrogen?.average));
}

export function applyPendingRates(trip: Trip, rates: Rates): Trip {
  if (trip.locked || !trip.riders.some(r => needsFuelPrice(r, rates))) return trip;
  const riders = trip.riders.map(r => {
    if (!needsFuelPrice(r, rates)) return r;
    const { ratePending: _, ...row } = r;
    if (row.source || row.rate) return row;
    return { ...row, ...fuelPrice(rates, row.fuel) };
  });
  return { ...trip, riders };
}

export function drivingCosts(r: Rider, plan?: TollPlan) {
  const driving = r.mode === '자차';
  const fuel = driving && r.efficiency > 0 ? Math.round((r.km * r.rate) / r.efficiency) : 0;
  const toll = driving ? (r.tollOverride ?? tollEstimate(r, plan).total) : undefined;
  return { fuel, toll, travel: fuel + (toll ?? 0) };
}

export function drive(r: Rider, plan?: TollPlan) {
  return drivingCosts(r, plan).travel;
}

export function summarize(t: Trip) {
  const rows = t.riders.map((r) => {
    const personal = t.costs
      .filter((c) => c.checked && c.memberId === r.memberId)
      .reduce((a, c) => a + c.amount, 0);
    const costs = drivingCosts(r, t.tollPlan);
    return { id: r.memberId, ...costs, personal, amount: personal + costs.travel, share: 0 };
  });
  const total = rows.reduce((a, b) => a + b.amount, 0);
  const transfers: { key: string; from: string; to: string; amount: number }[] = [];
  const add = (from: string, to: string, amount: number) =>
    transfers.push({ key: from + '>' + to, from, to, amount });
  if (t.mode === 'fund') {
    for (const r of rows) if (r.amount) add('', r.id, r.amount);
  } else {
    // Assign whole-won remainders in the saved participant order.
    const balances = rows.map((r, i) => {
      r.share = Math.floor(total / rows.length) + Number(i < total % rows.length);
      return { id: r.id, net: r.amount - r.share };
    });
    const owed = balances.filter((b) => b.net > 0);
    let i = 0;
    for (const debtor of balances)
      while (debtor.net < 0) {
        const creditor = owed[i];
        const amount = Math.min(-debtor.net, creditor.net);
        add(debtor.id, creditor.id, amount);
        debtor.net += amount;
        creditor.net -= amount;
        if (!creditor.net) i++;
      }
  }
  return { rows, total, transfers };
}

export function problem(t: Trip) {
  if (t.riders.some(({ road }) => road && (
    (road.outboundExpressway != null && (road.outboundToll == null || road.outboundExpressway > road.outboundToll)) ||
    (road.returnExpressway != null && (road.returnToll == null || road.returnExpressway > road.returnToll))
  ))) return '고속도로 통행료를 다시 조회하세요.';
  if (t.riders.some((r) => r.road && (!(t.paidDestination ?? t.destination) || (!r.manualKm && r.km !== roadKm(r.road))))) {
    return '여행지와 왕복 거리를 다시 확인하세요.';
  }
  const ids = new Set(t.riders.map((r) => r.memberId));
  if (ids.size !== t.riders.length || t.costs.some((c) => !ids.has(c.memberId)))
    return '참석자와 결제자를 확인하세요.';
  if (t.riders.some((r) => r.mode === '자차' && r.efficiency > 0 && r.efficiency < 0.1))
    return '효율은 0.1 이상이어야 합니다.';
  if (t.locked) {
    if (!ids.size || t.riders.some((r) => r.mode === '미정')) return '참석자별 이동수단을 선택하세요.';
    if (t.riders.some(r => r.mode === '자차' && r.tollOverride === undefined && r.road &&
      (r.road.outboundToll !== undefined || r.road.returnToll !== undefined) && roadToll(r.road) === undefined))
      return '왕복 통행료를 확인하지 못했습니다. 경로를 다시 계산하거나 실제 납부액을 입력하세요. 무료인 경우 0원을 입력하세요.';
    if (
      t.riders.some(
        (r) => r.mode === '자차' && (!r.model.trim() || !r.km || !r.rate || r.efficiency < 0.1),
      )
    )
      return '자차의 차종, 거리, 복합연비와 단가를 확인하세요.';
    if (t.costs.some((c) => !c.checked)) return '미확인 사비를 검토하고 체크하거나 삭제하세요.';
  }
  const keys = new Set(summarize(t).transfers.map((x) => x.key));
  if (
    new Set(t.paid).size !== t.paid.length ||
    t.paid.some((k) => !keys.has(k)) ||
    (!t.locked && t.paid.length)
  )
    return '송금 내역을 확인하세요.';
  return '';
}
