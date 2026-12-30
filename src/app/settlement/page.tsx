'use client';

import { useEffect, useState } from 'react';
import { CarFront, CheckCircle2, Wallet, ReceiptText, Copy } from 'lucide-react';
import { MemberRecommendations } from '../recommend/MemberRecommendations';
import { useApp } from '@/components/AppContext';
import { RouteAddressSearch } from '@/components/HomeAddress';
import {
  Person,
  TravelEvent,
  Rates,
  applyPendingRates,
  needsFuelPrice,
  Rider,
  Trip,
  rider,
  summarize,
  problem,
  tripSchema,
  clearRoad,
  roadToll,
  tollEstimate,
  tollPlan,
  eventDestination,
  refreshOrigins,
  withRoad,
} from '@/lib/trip';
import { driverHipass, vehicleTollClass } from '@/lib/vehicles';
import { useRoadLookup } from './useRoadLookup';
import { Directory, Planner } from './Directory';
import { Travel } from './Travel';
import './trip.css';

const won = (amount: number) => amount.toLocaleString('ko-KR') + '원';
const tabs = ['여행 정산', '여행지 추천', '회원 정보'];
const api = '/api/settlement';
type Participant = Person & { replacedBy?: string };

async function request(url: string, data?: unknown) {
  const res = await fetch(
    url,
    data
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
      : { cache: 'no-store' },
  );
  if (res.status === 403) throw new Error('총무 권한을 해제한 뒤 다시 인증해 주세요.');
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || '다시 시도해 주세요.');
  return body;
}

function refreshDrivers(trip: Trip, people: Person[]): Trip {
  if (trip.locked) return trip;
  const riders = refreshOrigins(trip, people).riders.map(r => {
    const person = people.find(p => p.id === r.memberId);
    if (person?.deleted || r.mode !== '자차') return r;
    // Refresh an older quote obtained before toll classes were available.
    const driver = r.road && (r.road.tollClass ?? 'standard') !== vehicleTollClass(r) ? clearRoad(r) : r;
    return { ...driver, profileHipass: driverHipass(driver, person?.contact) };
  });
  return { ...trip, riders };
}

function draft(event: TravelEvent, people: Person[]): Trip {
  const trip: Trip = event.settlement
    ? event.settlement.data
    : {
        destination: eventDestination(event),
        mode: 'fund',
        riders: people
          .filter((p) => !p.deleted && event.rsvps.some((r) => r.memberId === p.id))
          .map((p) => rider(p.id)),
        costs: [],
        locked: false,
        paid: [],
      };
  if (trip.locked) return trip;
  return { ...refreshDrivers(trip, people), tollPlan: tollPlan(event) };
}

export default function Page() {
  const { isAdmin } = useApp();
  return isAdmin ? <Workspace /> : <MemberRecommendations />;
}

function scheduleKey(e?: TravelEvent) {
  return JSON.stringify(e && [e.id, e.title, e.startAt, e.endAt, e.location, e.address, e.settlement?.version]);
}

function Workspace() {
  const { refreshBootstrap } = useApp();
  const [people, setPeople] = useState<Participant[]>([]);
  const [events, setEvents] = useState<TravelEvent[]>([]);
  const [id, setId] = useState('');
  const [tab, setTab] = useState(0);
  const [trip, setTrip] = useState<Trip>();
  const [dirty, setDirty] = useState(false);
  const [stale, setStale] = useState(false);
  const [rates, setRates] = useState<Rates | null>(null);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const current = events.find((e) => e.id === id);
  const deleted = new Map(people.filter((p) => p.deleted).map((p, i, all) =>
    [p.id, all.length > 1 ? '삭제된 회원 ' + (i + 1) : '삭제된 회원'],
  ));
  const name = (key: string) => deleted.get(key) || people.find((m) => m.id === key)?.name || '모임통장';
  const routes = useRoadLookup(configured && !trip?.locked, people, (memberId, road) => {
    setTrip((t) =>
      t && !t.locked
        ? {
            ...t,
            riders: t.riders.map((r) =>
              r.memberId === memberId && r.mode === '자차' ? withRoad(r, road) : r,
            ),
          }
        : t,
    );
    setDirty(true);
    setMessage('');
  });
  const routing = routes.count > 0;
  const pricing = !!trip && !trip.locked && trip.riders.some(r => needsFuelPrice(r, rates));
  function loadRates() {
    setRates(null);
    request(api + '/prices')
      .then(setRates)
      .catch(() => setRates({ oil: [], date: '', electric: [], online: false }));
  }
  // Drivers can be selected before the independent price request completes.
  useEffect(() => {
    if (pricing && rates) setTrip(t => t && applyPendingRates(t, rates));
  }, [pricing, rates]);
  const drivers = trip?.riders.filter((r) => r.mode === '자차' && !deleted.has(r.memberId)) ?? [];
  // Open a changed schedule with fresh routes. Never recalculate while typing
  // an address, while reading recommendations, or against a locked payment.
  useEffect(() => {
    if (tab || !configured || !trip?.destination || trip.locked || dirty) return;
    drivers.forEach(r => routes.lookup(trip.destination, r));
  }, [tab, configured, id, current?.settlement?.version, current?.address, current?.location, current?.startAt, current?.endAt]);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    request(api)
      .then(
        ({
          people,
          events,
          roadsEnabled,
        }: {
          people: Participant[];
          events: TravelEvent[];
          roadsEnabled: boolean;
        }) => {
          setConfigured(roadsEnabled);
          setPeople(people);
          setEvents(events);
          const ev = events.find((e) => e.id === q.get('event')) || events[0];
          if (ev) {
            setId(ev.id);
            setTrip(draft(ev, people));
          }
          setTab(q.get('tab') === 'contacts' ? 2 : q.get('tab') === 'recommend' || !ev ? 1 : 0);
          setLoaded(true);
        },
      )
      .catch((e) => setError(e.message));
    loadRates();
  }, []);

  // Recheck lightweight event metadata on tab switches and after edits made
  // in other tabs. A concurrent change must never discard unsaved expenses.
  useEffect(() => {
    if (!loaded || busy) return;
    let disposed = false;
    let pending = false;
    async function sync() {
      if (pending || disposed) return;
      pending = true;
      try {
        const { events: latest, contactVersions }: { events: TravelEvent[], contactVersions?: Record<string, number> } =
          await request(api + '?view=schedule');
        // Leave the contact editor's version intact while its form is open.
        const profilesChanged = tab !== 2 && contactVersions && people.some(p => !p.deleted &&
          (p.contact?.version ?? 0) !== (contactVersions[p.id] ?? 0));
        if (disposed || (!profilesChanged && latest.length === events.length &&
          latest.every((row, i) => scheduleKey(row) === scheduleKey(events[i])))) return;
        const data: { events: TravelEvent[]; people: Participant[] } = await request(api);
        if (disposed) return;
        const updated = data.events.find(e => e.id === id);
        const changed = scheduleKey(updated) !== scheduleKey(current);
        if (changed && dirty) {
          routes.reset();
          setStale(true);
          return;
        }
        setEvents(data.events);
        if (changed || !id) {
          routes.reset();
          const selected = updated || data.events[0];
          setPeople(data.people);
          setTrip(selected && draft(selected, data.people));
          setId(selected?.id || '');
          if (!selected && tab === 0) setTab(1);
          setMessage(updated ? '변경된 일정과 정산을 반영했어요.' : '최신 일정 목록을 불러왔어요.');
          setError('');
        } else if (profilesChanged) {
          setPeople(data.people);
          setTrip(t => t && refreshDrivers(t, data.people));
          setMessage('변경된 회원 정보를 반영했어요.');
        }
      } catch {
        // Explicit saves still validate the version if a background check fails.
      } finally { pending = false; }
    }
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('moim-schedule') : null;
    if (channel) channel.onmessage = sync;
    const timer = window.setInterval(() => { if (!document.hidden) void sync(); }, 30000);
    window.addEventListener('focus', sync);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      channel?.close();
    };
  }, [busy, loaded, events, people, id, dirty, tab]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function switchEvent(key: string) {
    if (key === id) {
      setTab(0);
      return;
    }
    if (dirty && !confirm('저장하지 않은 정산 변경 사항을 버릴까요?')) return;
    const ev = events.find((e) => e.id === key);
    if (ev) {
      routes.reset();
      setTrip(draft(ev, people));
      setId(key);
      setDirty(false);
      setStale(false);
      setTab(0);
      setError('');
      setMessage('');
    }
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장에 실패했습니다.');
    } finally {
      setBusy(false);
    }
  }
  function change(v: Partial<Trip> | ((t: Trip) => Partial<Trip>)) {
    if (!trip || trip.locked) return;
    setTrip((t) => (t ? { ...t, ...(typeof v === 'function' ? v(t) : v) } : t));
    setDirty(true);
    setMessage('');
    setError('');
  }
  function routeChanged(r: Rider): Rider {
    // A changed route cannot be queried again without the deleted member's address.
    if (deleted.has(r.memberId) && r.road) return {
      ...r, road: undefined, manualKm: r.km > 0, tollOverride: r.tollOverride ?? tollEstimate(r, trip?.tollPlan).total,
    };
    return clearRoad(r);
  }
  function changeDestination(destination: string, recalculate = false) {
    if (!trip || trip.locked) return;
    routes.reset();
    change({ destination, riders: trip.riders.map(routeChanged) });
    if (recalculate) drivers.forEach(r => routes.lookup(destination, routeChanged(r)));
  }
  function editDriver(r: Rider, patch: Partial<Rider>, recalculate = false) {
    if (!trip || trip.locked) return;
    const changedClass = (patch.model !== undefined || patch.fuel !== undefined) &&
      vehicleTollClass(r) !== vehicleTollClass({ ...r, ...patch });
    if (patch.mode || patch.waypoints || changedClass) routes.reset(r.memberId);
    const person = people.find(p => p.id === r.memberId);
    const update = (x: Rider) => {
      const next = { ...(patch.waypoints || changedClass ? routeChanged(x) : x), ...patch };
      if (changedClass || next.model !== x.model) delete next.noEcoDiscount;
      if (!person?.deleted) next.profileHipass = driverHipass(next, person?.contact);
      return next;
    };
    // Another driver's lookup can finish while this driver is being edited.
    change((t) => ({ riders: t.riders.map((x) => (x.memberId === r.memberId ? update(x) : x)) }));
    if (!deleted.has(r.memberId) && (patch.mode === '자차' || recalculate || changedClass))
      routes.lookup(trip.destination, update(r), patch.mode === '자차' && roadToll(r.road) === undefined);
  }
  function submit(action: string, extra: Record<string, unknown> = {}) {
    run(async () => {
      const result = await request(api, {
        action,
        eventId: id,
        version: current?.settlement?.version || 0,
        ...extra,
      });
      if (current) setTrip(draft({ ...current, settlement: result.settlement }, people));
      setEvents(events.map((e) => (e.id === id ? { ...e, settlement: result.settlement } : e)));
      setDirty(false);
      setMessage(action === 'payment' ? '송금 상태를 저장했습니다.' : '정산 내역을 저장했습니다.');
    });
  }
  function save(locked: boolean) {
    if (routing || pricing) return;
    if (trip?.riders.some((r) => r.mode === '자차' && r.waypoints?.some((w) => !w.trim()))) {
      setError('빈 경유지를 입력하거나 삭제하세요.');
      return;
    }
    const parsed = tripSchema.safeParse({
      ...trip,
      locked,
      riders: trip?.riders.map((r) =>
        r.mode === '자차' || deleted.has(r.memberId)
          ? r
          : { ...r, waypoints: undefined, road: undefined, km: 0, manualKm: false, tollOverride: undefined, profileHipass: undefined, noEcoDiscount: undefined },
      ),
    });
    if (!parsed.success) {
      setError('사비의 결제자·항목·금액과 이동 정보의 입력 범위를 확인하세요.');
      return;
    }
    const issue = problem(parsed.data);
    if (issue) {
      setError(issue);
      return;
    }
    if (stale) return;
    submit('save', { trip: parsed.data, expectedDestination: current && eventDestination(current) });
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('복사했습니다.');
      setError('');
    } catch {
      window.prompt('선택한 값을 복사하세요.', value);
    }
  }
  const summary = trip ? summarize(trip) : null;
  const ids = trip?.riders.map((r) => r.memberId) || [];
  const roster = people.filter((p) => !p.replacedBy && !p.deleted);
  const historical = new Set(people.filter((p) => p.replacedBy && ids.includes(p.id)).map((p) => p.replacedBy));
  const remaining = summary?.transfers.filter((x) => !trip?.paid.includes(x.key)) || [];
  return (
    <div className="trips space-y-4">
      <div className="flex flex-wrap gap-2">
        {tabs.map((t, i) => (
          <button
            key={t}
            disabled={busy || routing}
            className={tab === i ? 'dark' : ''}
            onClick={() => {
              setTab(i);
              setMessage('');
              setError('');
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {(error || message || busy || routing) && (
        <div
          role="status"
          className={
            'sticky top-16 z-20 rounded-xl p-3 text-sm font-bold shadow-sm ' +
            (error ? 'bg-red-100 text-red-900' : 'bg-teal-100 text-teal-900')
          }
        >
          {error ||
            (busy
              ? '저장 중…'
              : routing
                ? '왕복 거리·통행료 조회 중 · 남은 차량 ' + routes.count + '대'
                : message)}
        </div>
      )}
      {!loaded && !error && <p>정산 정보를 불러오는 중…</p>}
      {stale && <div className="panel space-y-2" role="alert">
        다른 화면에서 이 일정이나 정산이 변경됐습니다. 작성 중인 내용은 저장되지 않았습니다.
        <button type="button" className="block" onClick={() => window.location.reload()}>최신 일정 다시 불러오기</button>
      </div>}
      {loaded && (
        <fieldset disabled={busy}>
          {tab === 2 && (
            <Directory
              people={roster}
              save={(contact) =>
                run(async () => {
                  const result = await request(api, { action: 'contact', contact });
                  const updated = people.map((p) =>
                    p.id === contact.memberId
                      ? { ...p, contact: result.contact, originTag: result.originTag }
                      : p,
                  );
                  setPeople(updated);
                  routes.reset(contact.memberId);
                  if (trip) setTrip(refreshDrivers(trip, updated));
                  setMessage('회원 정보를 저장했습니다.');
                })
              }
            />
          )}
          {tab === 1 && (
            <Planner
              unsaved={dirty}
              people={roster}
              initial={roster.filter((p) => p.isActive && (ids.includes(p.id) || historical.has(p.id))).map((p) => p.id)}
              events={events}
              select={switchEvent}
              create={(title, location, address, date, participants) => {
                if (!location) {
                  setError('여행지를 입력하세요.');
                  return;
                }
                if (dirty && !confirm('저장하지 않은 정산 변경 사항을 버리고 새 일정을 만드시겠어요?'))
                  return;
                run(async () => {
                  const { event } = await request('/api/schedule', {
                    action: 'create_event',
                    title,
                    location,
                    address,
                    startAt: date + 'T10:00:00+09:00',
                  });
                  const ev = { ...event, rsvps: [], transactions: [], settlement: null };
                  routes.reset();
                  setEvents([ev, ...events]);
                  setTrip({ ...draft(ev, people), riders: participants.map(rider) });
                  setId(ev.id);
                  setStale(false);
                  void refreshBootstrap();
                  setTab(0);
                  setDirty(true);
                  setMessage('일정을 등록했습니다. 이동수단을 확인하고 정산 초안을 저장하세요.');
                });
              }}
            />
          )}
          {tab === 0 && (
            <div className="space-y-4">
              <section className="panel flex flex-wrap gap-3 items-end">
                <label className="flex-1 min-w-0">
                  여행 · 모임 선택
                  <select value={id} disabled={routing} onChange={(e) => switchEvent(e.target.value)}>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {new Date(ev.startAt).toLocaleDateString('ko-KR')} · {ev.title}{' '}
                        {ev.settlement?.data.locked ? '(확정)' : ev.settlement ? '(작성 중)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={routing} onClick={() => setTab(1)}>
                  + 여행 등록
                </button>
              </section>
              {trip && current && summary && (
                <>
                  <section className="bg-[#123444] text-white rounded-2xl p-5 grid grid-cols-2 md:grid-cols-4 gap-4">
                    {['정산 대상 합계', '자차 이동비', '확인한 사비', '남은 송금'].map((t, i) => (
                      <div key={t}>
                        <div className="text-xs text-slate-300 mb-1">{t}</div>
                        <div className={'amount text-xl sm:text-2xl ' + (!i ? 'text-yellow-300' : '')}>
                          {won(
                            [
                              summary.total,
                              summary.rows.reduce((a, r) => a + r.travel, 0),
                              summary.rows.reduce((a, r) => a + r.personal, 0),
                              remaining.reduce((a, r) => a + r.amount, 0),
                            ][i],
                          )}
                        </div>
                      </div>
                    ))}
                  </section>
                  <div className="grid xl:grid-cols-[1.2fr_1fr] gap-4 items-start">
                    <fieldset disabled={trip.locked} className="space-y-4">
                      <section className="panel space-y-4">
                        <h2>
                          <CarFront />
                          참석자와 이동수단 <span className="badge">{ids.length}명</span>
                        </h2>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <label htmlFor="trip-destination">여행지 주소 또는 장소명</label>
                            {!trip.locked && <RouteAddressSearch label="여행지" value={trip.destination}
                              onSelect={address => changeDestination(address, true)} />}
                          </div>
                          <input
                            id="trip-destination"
                            maxLength={250}
                            placeholder="도로명과 건물번호 또는 정확한 장소명"
                            value={trip.destination}
                            onChange={(e) => changeDestination(e.target.value)}
                            onBlur={(e) => {
                              if (!e.relatedTarget?.closest('button'))
                                drivers.forEach((r) => routes.lookup(trip.destination, r));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing)
                                e.currentTarget.blur();
                            }}
                          />
                        </div>
                        {trip.paidDestination !== undefined && (
                          <div className="rounded-xl bg-amber-50 p-3 text-sm" role="status">
                            일정의 도착지가 변경됐어요. 기존 송금 내역과 금액은 변경 전 도착지
                            ({trip.paidDestination || '주소 미등록'}) 기준입니다. 송금 완료 표시를 모두 해제한 뒤
                            확정을 취소하면 새 도착지로 거리를 다시 조회합니다.
                          </div>
                        )}
                        <div className="flex gap-3 flex-wrap">
                          {people
                            .filter((p) => (p.isActive && !p.deleted && !historical.has(p.id)) || ids.includes(p.id))
                            .map((p) => (
                              <label key={p.id}>
                                <input
                                  type="checkbox"
                                  checked={ids.includes(p.id)}
                                  onChange={(e) => {
                                    if (
                                      !e.target.checked &&
                                      trip.costs.some((c) => c.memberId === p.id)
                                    ) {
                                      setError('이 회원의 사비를 먼저 옮기거나 삭제하세요.');
                                      return;
                                    }
                                    if (p.deleted && !e.target.checked &&
                                      !confirm('삭제된 회원을 정산에서 제외하면 다시 추가할 수 없습니다. 제외할까요?')) return;
                                    routes.reset(p.id);
                                    const selected = e.target.checked;
                                    change((t) => ({
                                      riders: selected
                                        ? [...t.riders, rider(p.id)]
                                        : t.riders.filter((r) => r.memberId !== p.id),
                                    }));
                                  }}
                                />
                                {name(p.id)}{p.replacedBy ? ' (연결 전 기록)' : ''}
                              </label>
                            ))}
                        </div>
                        {ids.some(k => deleted.has(k)) && (
                          <p className="rounded-xl bg-amber-50 p-3 text-sm">
                            삭제된 회원의 기존 비용과 거리는 정산에 남습니다. 집 주소와 계좌는 삭제되었습니다.
                            {!trip.locked && ' 이동 경로가 바뀌면 저장된 거리를 확인하고 실거리를 직접 수정하세요.'}
                          </p>
                        )}
                        <p>
                          운전자만 자차를 선택하세요. 등록한 차종이 있으면 자동으로 채워집니다. 휘발유 차량은
                          고급유 권장 여부와 무관하게 일반유로 계산합니다.
                        </p>
                        {!trip.locked && (
                          <p>
                            {!rates
                              ? '단가 조회 중…'
                              : rates.oil.length
                                ? '오피넷 전국 평균 · ' +
                                  rates.date +
                                  ' · 휘발유 ' +
                                  rates.oil[0] +
                                  '원 / 경유 ' +
                                  rates.oil[1] +
                                  '원'
                                : '유가 조회 실패 · 직접 입력하세요.'}{' '}
                            · 전기차는 충전 출력별 요금, 수소차는 전국 평균가를 적용합니다. 실제 단가로 수정할 수 있습니다.
                          </p>
                        )}
                        {!trip.locked &&
                          (configured ? (
                            <div className="space-y-2">
                              <p>
                                자차 선택과 경로 변경 시 집 주소, 여행지, 경유지를 카카오로 보내 왕복
                                도로 거리와 통행료를 계산합니다. 직접 수정한 거리와 통행료는 다시 계산해도 유지됩니다.
                              </p>
                              {drivers.length > 0 && (
                                <button
                                  type="button"
                                  disabled={
                                    routing ||
                                    !trip.destination.trim() ||
                                    !drivers.some(
                                      (r) =>
                                        people.find((p) => p.id === r.memberId)?.originTag &&
                                        !r.waypoints?.some((w) => !w.trim()),
                                    )
                                  }
                                  onClick={() =>
                                    drivers.forEach((r) => routes.lookup(trip.destination, r, true))
                                  }
                                >
                                  자차 전체 왕복 거리·통행료 계산
                                </button>
                              )}
                            </div>
                          ) : (
                            <details className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
                              <summary className="cursor-pointer font-bold">
                                도로 거리·통행료 자동 조회 · 카카오 키 설정 필요
                              </summary>
                              <p className="mt-2">
                                <a
                                  href="https://developers.kakao.com/console/app"
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  카카오 디벨로퍼스
                                </a>
                                에서 카카오맵을 활성화하고 서버의 .env.local에 KAKAO_REST_API_KEY를
                                설정한 뒤 재시작하세요. 연결 전에도 거리와 통행료는 직접 입력할 수 있습니다.
                              </p>
                            </details>
                          ))}
                        {trip.riders.map((r) => (
                          <Travel
                            key={id + ':' + r.memberId}
                            r={r}
                            plan={trip.tollPlan}
                            name={name(r.memberId)}
                            rates={rates}
                            retryRates={loadRates}
                            address={people.find((p) => p.id === r.memberId)?.contact?.address || ''}
                            vehicle={people.find((p) => p.id === r.memberId)?.contact?.vehicle}
                            destination={trip.destination}
                            configured={configured && !deleted.has(r.memberId)}
                            locked={trip.locked}
                            calculating={routes.calculating(r.memberId)}
                            routeError={routes.error(r.memberId)}
                            onRoute={() => routes.lookup(trip.destination, r, true)}
                            onWaypointBlur={() => routes.lookup(trip.destination, r)}
                            change={(v, recalculate) => editDriver(r, v, recalculate)}
                          />
                        ))}
                      </section>
                      <section className="panel space-y-3">
                        <h2>
                          <ReceiptText />
                          사비 기록
                        </h2>
                        <p>
                          영수증을 확인한 항목만 체크하세요. 확인한 금액만 포함됩니다. 자차에서 계산한 주유·충전비와 통행료는 중복
                          등록하지 마세요.
                        </p>
                        {trip.costs.map((c, i) => {
                          const patch = (v: Partial<typeof c>) =>
                            change({ costs: trip.costs.map((x) => (x === c ? { ...x, ...v } : x)) });
                          return (
                            <div className="trip-line" key={i}>
                              <div className="trip-fields">
                                <label>
                                  결제자
                                  <select
                                    value={c.memberId}
                                    onChange={(e) => patch({ memberId: e.target.value, checked: false })}
                                  >
                                    {ids.map((k) => (
                                      <option key={k} value={k}>
                                        {name(k)}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label>
                                  금액 (원)
                                  <input
                                    type="number"
                                    min="1"
                                    value={c.amount || ''}
                                    onChange={(e) => patch({ amount: +e.target.value, checked: false })}
                                  />
                                </label>
                              </div>
                              <input
                                aria-label="사비 항목"
                                placeholder="식사, 숙박, 통행료, 기차표 등"
                                maxLength={80}
                                value={c.label}
                                onChange={(e) => patch({ label: e.target.value, checked: false })}
                              />
                              <div className="flex justify-between items-center">
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={c.checked}
                                    onChange={(e) => patch({ checked: e.target.checked })}
                                  />
                                  확인 완료
                                </label>
                                <button
                                  className="remove"
                                  onClick={() => change({ costs: trip.costs.filter((x) => x !== c) })}
                                >
                                  삭제
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        <button
                          disabled={!ids.length}
                          onClick={() =>
                            change({
                              costs: [
                                ...trip.costs,
                                { memberId: ids[0], amount: 0, label: '', checked: false },
                              ],
                            })
                          }
                        >
                          + 사비 추가
                        </button>
                        <details>
                          <summary>
                            모임통장 지출 {won(current.transactions.reduce((a, t) => a + t.amount, 0))} ·
                            정산 제외
                          </summary>
                          {current.transactions.map((t, i) => (
                            <p key={i}>
                              {t.description} · {won(t.amount)}
                            </p>
                          ))}
                        </details>
                      </section>
                    </fieldset>
                    <section className="panel space-y-4">
                      <h2>
                        <Wallet />
                        정산과 송금{' '}
                        <span className="badge">
                          {trip.locked ? '확정' : dirty ? '저장 전' : '작성 중'}
                        </span>
                      </h2>
                      <select
                        disabled={trip.locked}
                        aria-label="정산 방식"
                        value={trip.mode}
                        onChange={(e) => change({ mode: e.target.value as Trip['mode'] })}
                      >
                        <option value="fund">모임통장에서 개인에게 환급</option>
                        <option value="split">참석자끼리 균등 분담</option>
                      </select>
                      <p>
                        {trip.mode === 'fund'
                          ? '확인된 사비와 자차 비용 전액을 돌려줍니다.'
                          : '원 단위 나머지는 아래 명단 순서대로 1원씩 더 부담합니다.'}
                      </p>
                      {summary.rows.map((r) => (
                        <div className="flex justify-between items-center gap-2" key={r.id}>
                          <div>
                            <b>{name(r.id)}</b>
                            <p>
                              {(r.fuel > 0 || r.toll !== undefined) && (
                                <>연료·충전비 {won(r.fuel)} · {r.toll === undefined ? '통행료 미포함' : '통행료 ' + won(r.toll)} · </>
                              )}
                              사비 {won(r.personal)}
                            </p>
                            {trip.mode === 'split' && <p>분담금 {won(r.share)}</p>}
                          </div>
                          <b className={r.amount >= r.share ? 'text-teal-700' : 'text-orange-700'}>
                            {r.amount >= r.share ? '받기 ' : '보내기 '}
                            {won(Math.abs(r.amount - r.share))}
                          </b>
                        </div>
                      ))}
                      {!trip.locked ? (
                        <div className="flex gap-2">
                          <button disabled={routing || pricing || stale} onClick={() => save(false)}>
                            임시 저장
                          </button>
                          <button
                            disabled={routing || pricing || stale}
                            className="primary flex-1"
                            onClick={() => save(true)}
                          >
                            정산 확정
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between">
                          <strong className="text-teal-700 flex items-center gap-1">
                            <CheckCircle2 size={16} />
                            송금 {trip.paid.length}/{summary.transfers.length}건 완료
                          </strong>
                          {!trip.paid.length && (
                            <button onClick={() => submit('reopen')}>확정 취소</button>
                          )}
                        </div>
                      )}
                      <p>
                        확정 후 계좌와 금액을 복사할 수 있습니다. 은행에서 이체한 뒤 완료를 체크하세요.
                        실제 송금과 장부 등록은 별도입니다. 계좌는 현재 회원 정보 기준이므로 이체 전
                        확인하세요.
                      </p>
                      {summary.transfers.map((x) => {
                        const c = people.find((p) => p.id === x.to)?.contact;
                        const account = c?.account.replace(/[- ]/g, '');
                        const paid = trip.paid.includes(x.key);
                        return (
                          <div key={x.key} className="trip-line">
                            <div className="flex justify-between gap-2">
                              <b>
                                {name(x.from)} → {name(x.to)}
                              </b>
                              <b>{won(x.amount)}</b>
                            </div>
                            {trip.locked && (
                              <>
                                {c?.bank && account ? (
                                  <>
                                    <p>
                                      {c.bank} {c.account} · {c.holder || name(x.to)}
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      <button onClick={() => copy(account)}>
                                        <Copy size={13} className="inline" /> 계좌 복사
                                      </button>
                                      <button onClick={() => copy(String(x.amount))}>금액 복사</button>
                                      <button
                                        onClick={() =>
                                          copy(
                                            [
                                              c.bank,
                                              account,
                                              c.holder || name(x.to),
                                              won(x.amount),
                                            ].join(' '),
                                          )
                                        }
                                      >
                                        전체 복사
                                      </button>
                                    </div>
                                  </>
                                ) : deleted.has(x.to) ? (
                                  <p>삭제된 회원의 입금 계좌는 별도로 확인하세요.</p>
                                ) : (
                                  <button onClick={() => setTab(2)}>받는 분 은행 · 계좌 등록</button>
                                )}
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={paid}
                                    onChange={(e) => {
                                      if (
                                        !paid ||
                                        confirm(
                                          '송금 완료 표시를 취소할까요? 실제 이체는 취소되지 않습니다.',
                                        )
                                      )
                                        submit('payment', { key: x.key, paid: e.target.checked });
                                    }}
                                  />
                                  송금 완료
                                </label>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </section>
                  </div>
                </>
              )}
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}
