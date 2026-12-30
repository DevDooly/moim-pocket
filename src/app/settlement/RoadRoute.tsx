import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Route, X } from 'lucide-react';
import { MAX_WAYPOINTS, ecoDiscountEnabled, roadKm, roadToll, tollAmount, tollEstimate, type Rider, type TollPlan } from '@/lib/trip';
import { RouteAddressSearch } from '@/components/HomeAddress';

export type RoadRouteProps = {
  r: Rider;
  plan?: TollPlan;
  name: string;
  change: (patch: Partial<Rider>, recalculate?: boolean) => void;
  address: string;
  destination: string;
  locked: boolean;
  configured: boolean;
  calculating: boolean;
  routeError: string;
  onRoute: () => void;
  onWaypointBlur: () => void;
};

const km = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 3 }) + ' km';
const won = (value?: number | null) => value == null ? '미조회' : value.toLocaleString('ko-KR') + '원';

function Discount({ r, plan, name, change, locked }: Pick<RoadRouteProps, 'r' | 'plan' | 'name' | 'change' | 'locked'>) {
  const road = r.road;
  if (road?.tollClass === 'light') return (
    <div className="toll-discount">
      <strong>경차 · 고속도로 50% 할인</strong>
      <p>카카오의 경차 요금을 적용했습니다.{r.fuel === '전기' && ' 전기차 할인과 중복되지 않습니다.'}</p>
    </div>
  );
  if (road?.tollClass !== 'eco' || !plan) return null;
  const { outbound, returning } = plan;
  const label = r.fuel === '수소' ? '수소차' : '전기차';
  const rate = (d: TollPlan['outbound']) => d.date.slice(0, 4) + '년 ' + d.percent + '%';
  const available = outbound.percent > 0 || returning.percent > 0;
  const enabled = ecoDiscountEnabled(r);
  const estimate = tollEstimate(r, plan);
  const full = roadToll(road);
  const eligible = road.outboundExpressway == null || road.returnExpressway == null
    ? undefined : road.outboundExpressway + road.returnExpressway;
  return (
    <div className="toll-discount">
      <div className="flex flex-wrap justify-between gap-x-2">
        <strong>{label} · {outbound.date.slice(0, 4) === returning.date.slice(0, 4)
          ? rate(outbound) : '갈 때 ' + rate(outbound) + ' / 올 때 ' + rate(returning)}</strong>
        {!!estimate.saving && <strong>예상 할인 {won(estimate.saving)}</strong>}
      </div>
      {available && !locked && (
        <>
          <label>
            <input type="checkbox" checked={enabled}
              aria-label={name + ' ' + label + ' 하이패스 할인 적용'}
              onChange={e => change({ noEcoDiscount: e.target.checked === (r.profileHipass ?? true) ? undefined : !e.target.checked })} />
            {label} 하이패스 할인 적용
          </label>
          {r.profileHipass !== undefined && <p>
            {r.profileHipass ? '회원 정보에 할인 등록됨' : '이 차량의 할인 등록 정보 없음'}
            {r.noEcoDiscount !== undefined ? <> · 이번 여행만 변경
              <button type="button" className="ml-2 text-xs" onClick={() => change({ noEcoDiscount: undefined })}>회원 설정으로 복원</button>
            </> : ' · 체크를 바꾸면 이번 여행에만 반영됩니다.'}
          </p>}
        </>
      )}
      {!available ? <p>여행일에 적용할 할인율이 없어 일반 요금으로 계산합니다.</p>
        : !enabled ? <p>일반 요금을 적용했습니다.</p>
        : <>
            {full != null && eligible != null && full > 0 && (
              <p>{eligible === full ? '왕복 고속도로 요금 ' + won(full) + ' 전체가 할인 대상입니다.'
                : eligible ? '할인 전 ' + won(full) + ' 중 고속도로 ' + won(eligible) + '에만 적용됩니다.'
                : '이 경로에는 할인 대상 고속도로 요금이 없습니다.'}</p>
            )}
            {estimate.unknown && <p role="status" className="toll-warning">고속도로 요금을 구분하지 못한 구간은 할인 전 금액입니다. 실제 납부액을 확인하세요.</p>}
          </>}
    </div>
  );
}

export function RoadRoute({
  r,
  plan,
  name,
  change,
  address,
  destination,
  locked,
  configured,
  calculating,
  routeError,
  onRoute,
  onWaypointBlur,
}: RoadRouteProps) {
  const id = useId();
  const stops = r.waypoints ?? [];
  const mapped = r.road ? roadKm(r.road) : 0;
  const manual = r.km > 0 && (!r.road || r.manualKm || r.km !== mapped);
  const { out, back, total: estimate, saving } = tollEstimate(r, plan);
  const actual = r.tollOverride !== undefined;
  const toll = r.tollOverride ?? estimate;
  // Allow the field to be emptied while typing without replacing an explicit 0.
  const [blank, setBlank] = useState(false);
  const [tollError, setTollError] = useState(false);
  const missing = !address.trim()
    ? '회원 정보에서 집 주소를 등록하세요.'
    : !destination.trim()
      ? '위의 여행지에 주소나 장소명을 입력하세요.'
      : stops.some((s) => !s.trim())
        ? '빈 경유지를 입력하거나 삭제하세요.'
        : '';

  function move(index: number, direction: 1 | -1) {
    const next = [...stops];
    const target = index + direction;
    [next[index], next[target]] = [next[target], next[index]];
    change({ waypoints: next }, true);
  }

  return (
    <section aria-label={name + ' 왕복 주행거리와 통행료'} className="road-route">
      <div className="flex flex-wrap justify-between gap-2 items-center">
        <strong className="flex items-center gap-1.5">
          <Route size={17} aria-hidden /> 왕복 주행거리와 통행료
        </strong>
        {r.km > 0 && <span className="badge">{manual ? '실거리 입력' : '카카오 경로'}</span>}
      </div>
      {(!locked || r.road || stops.length > 0) && (
        <div className="text-sm">
          {[name + ' 집', ...stops.filter((s) => s.trim()), destination || '여행지'].join(' → ')}
        </div>
      )}
      {!locked && (
        <>
          {stops.map((stop, i) => {
            const key = id + '-stop-' + i;
            const label = '경유지 ' + (i + 1);
            return (
              <div key={key}>
                <div className="flex flex-wrap justify-between items-center gap-1 mb-1">
                  <label htmlFor={key}>{label}</label>
                  <div className="flex flex-wrap gap-1">
                    <RouteAddressSearch label={label} value={stop} onSelect={address =>
                      change({ waypoints: stops.map((s, n) => n === i ? address : s) }, true)} />
                    {stops.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="stop-action"
                          disabled={i === 0}
                          aria-label={label + ' 위로 이동'}
                          onClick={() => move(i, -1)}
                        >
                          <ArrowUp size={16} />
                        </button>
                        <button
                          type="button"
                          className="stop-action"
                          disabled={i === stops.length - 1}
                          aria-label={label + ' 아래로 이동'}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown size={16} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="stop-action remove"
                      aria-label={label + ' 삭제'}
                      onClick={() => change({ waypoints: stops.filter((_, n) => n !== i) }, true)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
                <input
                  id={key}
                  data-waypoint
                  autoComplete="off"
                  maxLength={250}
                  placeholder="도로명 주소 또는 장소명"
                  value={stop}
                  onBlur={(e) => {
                    // Let the new button or waypoint receive focus before starting a blocking request.
                    if (!e.relatedTarget?.closest('button, [data-waypoint]')) onWaypointBlur();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  onChange={(e) =>
                    change({ waypoints: stops.map((s, n) => (n === i ? e.target.value : s)) })
                  }
                />
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={stops.length >= MAX_WAYPOINTS}
              onClick={() => change({ waypoints: [...stops, ''] })}
            >
              <Plus size={14} className="inline" aria-hidden /> 경유지 추가 ({stops.length}/
              {MAX_WAYPOINTS})
            </button>
            {configured && (
              <button
                type="button"
                className="dark"
                disabled={!!missing || calculating}
                onClick={onRoute}
              >
                {calculating ? '경로 조회 중…' : r.road ? '경로 다시 계산' : '왕복 거리·통행료 계산'}
              </button>
            )}
          </div>
          {configured && missing && <p>{missing}</p>}
          {routeError && (
            <div role="alert" className="text-xs font-semibold text-rose-700">
              {routeError}
            </div>
          )}
        </>
      )}
      {stops.length > 0 && <p>오는 길은 경유지를 역순으로 지납니다.</p>}
      <div aria-live="polite" className="empty:hidden">
        {calculating && <p>가는 길과 오는 길을 조회하고 있습니다.</p>}
        {r.road && (
          <>
            <Discount r={r} plan={plan} name={name} change={change} locked={locked} />
            <table className="route-estimate" aria-label={name + ' 카카오 경로별 거리와 통행료'}>
              <thead>
                <tr><th scope="col">구간</th><th scope="col">도로 거리</th><th scope="col">예상 통행료</th></tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">가는 길</th>
                  <td>{km(r.road.outboundMeters / 1000)}</td>
                  <td>{!!out.saving && <s>{won(r.road.outboundToll)}</s>}{won(out.amount)}</td>
                </tr>
                <tr>
                  <th scope="row">오는 길</th>
                  <td>{km(r.road.returnMeters / 1000)}</td>
                  <td>{!!back.saving && <s>{won(r.road.returnToll)}</s>}{won(back.amount)}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr><th scope="row">{saving ? '할인 후 왕복' : '지도 왕복'}</th><td>{km(mapped)}</td><td>{won(estimate)}</td></tr>
              </tfoot>
            </table>
            <p>카카오 추천 경로 · {r.road.tollClass === 'light' ? '경차' : '1종 승용차'} 기준 · {new Date(r.road.calculatedAt).toLocaleString('ko-KR')} 조회</p>
          </>
        )}
      </div>
      {locked ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <strong>정산 거리 {km(r.km)}</strong>
          <strong>왕복 통행료 {toll == null ? '기록 없음' : won(toll)}{actual && ' (직접 입력)'}</strong>
        </div>
      ) : (
        <>
          <div className="trip-fields">
            <div>
              <label>
                정산 거리 (km)
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="50000"
                  step="any"
                  placeholder={configured ? '경로 조회 후 자동 입력' : '왕복 실거리'}
                  value={r.km || ''}
                  onChange={(e) => change({ km: +e.target.value, manualKm: +e.target.value > 0 })}
                />
              </label>
              {r.road && (manual || !r.km) && (
                <button className="mt-1" type="button" onClick={() => change({ km: mapped, manualKm: false })}>
                  지도 거리 {km(mapped)}로 복원
                </button>
              )}
            </div>
            <div>
              <label>
                왕복 통행료 (원){actual && ' · 직접 입력'}
                <input
                  aria-label={name + ' 왕복 통행료 (원)'}
                  type="number"
                  min="0"
                  max="999999999"
                  step="1"
                  inputMode="numeric"
                  placeholder={calculating ? '조회 중…' : '실제 납부액'}
                  value={blank ? '' : toll ?? ''}
                  onFocus={e => e.currentTarget.select()}
                  onBlur={() => setBlank(false)}
                  onChange={e => {
                    const value = e.currentTarget.value;
                    const amount = value === '' ? undefined : Number(value);
                    const invalid = amount !== undefined && !tollAmount.safeParse(amount).success;
                    setTollError(invalid);
                    if (invalid) return;
                    setBlank(value === '');
                    change({ tollOverride: amount });
                  }}
                />
              </label>
              {tollError && <div role="alert" className="text-xs text-rose-700">입력한 금액을 적용하지 않았습니다. 0원 이상 999,999,999원 이하의 정수를 입력하세요.</div>}
              {actual && estimate !== undefined && (
                <button className="mt-1" type="button" onClick={() => {
                  setTollError(false);
                  change({ tollOverride: undefined });
                }}>
                  {saving ? '할인 예상액' : '지도 통행료'} {won(estimate)}으로 복원
                </button>
              )}
            </div>
          </div>
          {!calculating && r.road && estimate === undefined && !actual && (
            <div role="status" className="text-xs font-semibold text-amber-900">
              왕복 통행료를 확인하지 못했습니다. 경로를 다시 계산하거나 실제 납부액을 입력하세요.
            </div>
          )}
          <p>{actual ? '직접 입력한 납부액으로 정산합니다. 추가 할인은 적용되지 않습니다.'
            : '실제 주행거리와 왕복 납부액으로 수정할 수 있습니다. 통행료를 면제받았다면 0원을 입력하세요.'}</p>
        </>
      )}
    </section>
  );
}
