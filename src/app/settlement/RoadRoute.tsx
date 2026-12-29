import { useId } from 'react';
import { ArrowDown, ArrowUp, Plus, Route, X } from 'lucide-react';
import { MAX_WAYPOINTS, roadKm, type Rider } from '@/lib/trip';
import { RouteAddressSearch } from '@/components/HomeAddress';

export type RoadRouteProps = {
  r: Rider;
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

export function RoadRoute({
  r,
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
    <section aria-label={name + ' 왕복 주행거리'} className="road-route">
      <div className="flex flex-wrap justify-between gap-2 items-center">
        <strong className="flex items-center gap-1.5">
          <Route size={17} aria-hidden /> 왕복 주행거리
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
                {calculating ? '경로 조회 중…' : r.road ? '경로 다시 계산' : '왕복 거리 계산'}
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
            <p>
              가는 길 {km(r.road.outboundMeters / 1000)} · 오는 길 {km(r.road.returnMeters / 1000)}
            </p>
            <strong>지도 왕복 {km(mapped)}</strong>
            <p>카카오 자동차 추천 경로 · {new Date(r.road.calculatedAt).toLocaleString('ko-KR')} 조회</p>
          </>
        )}
      </div>
      {locked ? (
        <strong>정산 거리 {km(r.km)}</strong>
      ) : (
        <>
          <label>
            정산 거리 (km) · 실제 주행거리와 다르면 수정하세요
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
            <button type="button" onClick={() => change({ km: mapped, manualKm: false })}>
              지도 거리 {km(mapped)}로 복원
            </button>
          )}
        </>
      )}
    </section>
  );
}
