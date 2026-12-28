'use client';

import { useEffect, useState } from 'react';
import { CarFront, CheckCircle2, Wallet, ReceiptText, LockKeyhole, Copy } from 'lucide-react';
import { useApp } from '@/components/AppContext';
import { Person, TravelEvent, Rates, Trip, rider, summarize, problem, tripSchema } from '@/lib/trip';
import { Directory, Planner } from './Directory';
import { Travel } from './Travel';
import './trip.css';

const won = (amount: number) => amount.toLocaleString('ko-KR') + '원';
const tabs = ['여행 정산', '여행지 추천', '회원 정보'];
const api = '/api/settlement';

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

function draft(event: TravelEvent, people: Person[]): Trip {
  return (
    event.settlement?.data || {
      destination: event.location?.startsWith('http') ? '' : event.location?.slice(0, 80) || '',
      mode: 'fund',
      riders: people.filter((p) => event.rsvps.some((r) => r.memberId === p.id)).map((p) => rider(p.id)),
      costs: [],
      locked: false,
      paid: [],
    }
  );
}

export default function Page() {
  const { isAdmin } = useApp();
  return isAdmin ? (
    <Workspace />
  ) : (
    <div className="trips">
      <section className="panel space-y-3">
        <h2>
          <LockKeyhole />
          여행 정산 · 총무 전용
        </h2>
        <p>주소와 계좌를 보호하기 위해 상단의 총무전환에서 인증한 후 이용할 수 있습니다.</p>
      </section>
    </div>
  );
}

function Workspace() {
  const [people, setPeople] = useState<Person[]>([]);
  const [events, setEvents] = useState<TravelEvent[]>([]);
  const [id, setId] = useState('');
  const [tab, setTab] = useState(0);
  const [trip, setTrip] = useState<Trip>();
  const [dirty, setDirty] = useState(false);
  const [rates, setRates] = useState<Rates | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const current = events.find((e) => e.id === id);
  const name = (key: string) => people.find((m) => m.id === key)?.name || '모임통장';
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    request(api)
      .then(({ people, events }: { people: Person[]; events: TravelEvent[] }) => {
        setPeople(people);
        setEvents(events);
        const ev = events.find((e) => e.id === q.get('event')) || events[0];
        if (ev) {
          setId(ev.id);
          setTrip(draft(ev, people));
        }
        setTab(q.get('tab') === 'contacts' ? 2 : ev ? 0 : 1);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
    request(api + '/prices')
      .then(setRates)
      .catch(() => setRates({ oil: [], date: '', electric: [], online: false }));
  }, []);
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
      setTrip(draft(ev, people));
      setId(key);
      setDirty(false);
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
  function change(v: Partial<Trip>) {
    if (!trip || trip.locked) return;
    setTrip({ ...trip, ...v });
    setDirty(true);
    setMessage('');
    setError('');
  }
  function submit(action: string, extra: Record<string, unknown> = {}) {
    run(async () => {
      const result = await request(api, {
        action,
        eventId: id,
        version: current?.settlement?.version || 0,
        ...extra,
      });
      setTrip(result.settlement.data);
      setEvents(events.map((e) => (e.id === id ? { ...e, settlement: result.settlement } : e)));
      setDirty(false);
      setMessage(action === 'payment' ? '송금 상태를 저장했습니다.' : '정산 내역을 저장했습니다.');
    });
  }
  function save(locked: boolean) {
    const parsed = tripSchema.safeParse({ ...trip, locked });
    if (!parsed.success) {
      setError('사비의 결제자·항목·금액과 이동 정보의 입력 범위를 확인하세요.');
      return;
    }
    const issue = problem(parsed.data);
    if (issue) {
      setError(issue);
      return;
    }
    submit('save', { trip: parsed.data });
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
  const remaining = summary?.transfers.filter((x) => !trip?.paid.includes(x.key)) || [];
  return (
    <div className="trips space-y-4">
      <div className="flex flex-wrap gap-2">
        {tabs.map((t, i) => (
          <button
            key={t}
            disabled={busy}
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
      {(error || message || busy) && (
        <div
          role="status"
          className={
            'sticky top-16 z-20 rounded-xl p-3 text-sm font-bold shadow-sm ' +
            (error ? 'bg-red-100 text-red-900' : 'bg-teal-100 text-teal-900')
          }
        >
          {error || (busy ? '저장 중…' : message)}
        </div>
      )}
      {!loaded && !error && <p>정산 정보를 불러오는 중…</p>}
      {loaded && (
        <fieldset disabled={busy}>
          {tab === 2 && (
            <Directory
              people={people}
              save={(contact) =>
                run(async () => {
                  const result = await request(api, { action: 'contact', contact });
                  setPeople(
                    people.map((p) =>
                      p.id === contact.memberId ? { ...p, contact: result.contact } : p,
                    ),
                  );
                  setMessage('회원 정보를 저장했습니다.');
                })
              }
            />
          )}
          {tab === 1 && (
            <Planner
              people={people}
              initial={ids}
              events={events}
              select={switchEvent}
              create={(title, location, date, participants) => {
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
                    startAt: date + 'T10:00:00+09:00',
                  });
                  const ev = { ...event, rsvps: [], transactions: [], settlement: null };
                  setEvents([ev, ...events]);
                  setTrip({ ...draft(ev, people), riders: participants.map(rider) });
                  setId(ev.id);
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
                  <select value={id} onChange={(e) => switchEvent(e.target.value)}>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {new Date(ev.startAt).toLocaleDateString('ko-KR')} · {ev.title}{' '}
                        {ev.settlement?.data.locked ? '(확정)' : ev.settlement ? '(작성 중)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <button onClick={() => setTab(1)}>+ 여행 등록</button>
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
                        <label>
                          여행지
                          <input
                            maxLength={80}
                            placeholder="이전 여행지로 기록할 장소"
                            value={trip.destination}
                            onChange={(e) => change({ destination: e.target.value })}
                          />
                        </label>
                        <div className="flex gap-3 flex-wrap">
                          {people
                            .filter((p) => p.isActive || ids.includes(p.id))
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
                                    change({
                                      riders: e.target.checked
                                        ? [...trip.riders, rider(p.id)]
                                        : trip.riders.filter((r) => r.memberId !== p.id),
                                    });
                                  }}
                                />
                                {p.name}
                              </label>
                            ))}
                        </div>
                        <p>
                          첫 작성 시 참석 응답을 반영합니다. 운전자만 자차를 선택하세요. 휘발유 차량은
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
                            · 공공 충전요금은 출력별로 적용되며 실제 단가로 수정할 수 있습니다.
                          </p>
                        )}
                        {trip.riders.map((r) => (
                          <Travel
                            key={r.memberId}
                            r={r}
                            name={name(r.memberId)}
                            rates={rates}
                            change={(v) =>
                              change({ riders: trip.riders.map((x) => (x === r ? { ...r, ...v } : x)) })
                            }
                          />
                        ))}
                      </section>
                      <section className="panel space-y-3">
                        <h2>
                          <ReceiptText />
                          사비 기록
                        </h2>
                        <p>
                          영수증을 확인한 항목만 체크하세요. 확인한 금액만 포함됩니다. 주유·충전비는 중복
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
                              이동비 {won(r.travel)} · 사비 {won(r.personal)}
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
                          <button onClick={() => save(false)}>임시 저장</button>
                          <button className="primary flex-1" onClick={() => save(true)}>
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
