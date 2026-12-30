import { Rider, Rates, drivingCosts, evUrl, oilUrl, fuelPrice, fuels, modes, needsFuelPrice } from '@/lib/trip';
import { fuelUnit, keaUrl, resolveVehicle, transportChange, vehiclePreset } from '@/lib/vehicles';
import { VehicleSelect } from '@/components/VehicleSelect';
import { lpgUrl } from '@/lib/lpg';
import { RoadRoute, type RoadRouteProps } from './RoadRoute';
import { hydrogenUrl } from '@/lib/hydrogen';

export function Travel({
  r,
  name,
  change,
  rates,
  retryRates,
  vehicle,
  ...routing
}: RoadRouteProps & { rates: Rates | null; retryRates: () => void; vehicle?: string }) {
  const match = vehiclePreset(r.model, r.fuel);
  const preset = match && match[1] === r.fuel && match[2] === r.efficiency ? match : undefined;
  const plugIn = preset && resolveVehicle(r.model)?.spec.electric;
  const ev = r.fuel === '전기';
  const hydrogen = r.fuel === '수소';
  const unit = fuelUnit(r.fuel);
  const price = (fuel: Rider['fuel']) => fuelPrice(rates, fuel);
  const quote = price(r.fuel);
  const priceUrl = hydrogen ? hydrogenUrl : ev ? evUrl : r.fuel === 'LPG' ? lpgUrl : oilUrl;
  const average = r.source.includes('평균') || r.source.startsWith('오피넷');
  const basis = average ? (ev ? '공공요금 평균' : '전국 평균') : r.source === '직접 입력' ? r.source : '저장 단가';
  const unavailable = !!rates && !quote.rate && !routing.locked;
  const waiting = !routing.locked && needsFuelPrice(r, rates) ? '단가 조회 중…' : routing.calculating ? '경로 조회 중…' : '';
  const costs = drivingCosts(r, routing.plan);
  const fuelLabel = hydrogen ? '수소 충전비' : ev ? '충전비' : '연료비';
  return (
    <div className="trip-line">
      <div className="flex items-center gap-3">
        <strong className="flex-1 break-all">{name}</strong>
        <select
          aria-label={name + ' 이동수단'}
          style={{ width: '7rem' }}
          value={r.mode}
          onChange={(e) => change(transportChange(r, e.target.value as Rider['mode'], vehicle, price))}
        >
          {modes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        {r.mode === '자차' && <b>{waiting || (!r.rate ? '단가 확인 필요' : costs.travel.toLocaleString('ko-KR') + '원')}</b>}
      </div>
      {r.mode === '자차' ? (
        <>
          <RoadRoute r={r} name={name} change={change} {...routing} />
          <VehicleSelect initial={r.model} onSelect={(model) => {
            const c = vehiclePreset(model);
            if (c) change({ model, fuel: c[1], efficiency: c[2], ...price(c[1]) });
            else if (!model) change({ model, fuel: '보통휘발유', efficiency: 0, rate: 0, source: '', ratePending: false });
            else if (preset) change({ model, efficiency: 0, ratePending: false });
            else change({ model });
          }} />
          <details className="fuel-price" open={!routing.locked && (!preset || !!plugIn || unavailable)}>
            <summary>
              <span>
                {r.fuel} · {r.rate ? <>{basis} <span className="whitespace-nowrap">{r.rate.toLocaleString('ko-KR')}원/{unit}</span></>
                  : !rates ? '단가 조회 중…' : '단가 확인 필요'}
              </span>
              <span className="price-action">{routing.locked ? '계산 내역' : '단가 수정'}</span>
            </summary>
            <div className="space-y-2 pt-2">
              {plugIn && <p>플러그인 하이브리드는 휘발유와 전기 중 정산할 에너지원을 선택하세요.</p>}
              <div className="trip-fields">
                {(!preset || !!plugIn) && (
                  <label>
                    에너지원
                    <select value={r.fuel} onChange={e => {
                      const fuel = e.target.value as Rider['fuel'];
                      const efficiency = plugIn ? vehiclePreset(r.model, fuel)?.[2] : 0;
                      change({ fuel, efficiency: efficiency || 0, ...price(fuel) });
                    }}>
                      {fuels.filter(f => !plugIn || f === '전기' || f === '보통휘발유').map(f => (
                        <option key={f}>{f}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  공인 복합{ev ? '전비' : '연비'} (km/{unit})
                  <input type="number" readOnly={!!preset} step="any" min="0" value={r.efficiency || ''}
                    onChange={e => change({ efficiency: +e.target.value })} />
                </label>
                <label>
                  단가 (원/{unit})
                  <input type="number" min="0" step="any" placeholder="단가 입력" value={r.rate || ''}
                    onChange={e => change({ rate: +e.target.value, source: '직접 입력', ratePending: false })} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2 items-center text-xs">
                {preset && <a target="_blank" rel="noreferrer" href={preset[3]}>
                  {preset[3] === keaUrl ? '한국에너지공단 표시연비' : '제조사 제원'} ↗
                </a>}
                <a target="_blank" rel="noreferrer" href={priceUrl}>
                  {r.source && r.source !== '직접 입력' ? r.source : '평균 단가 출처'} ↗
                </a>
                {!routing.locked && quote.rate > 0 && (r.rate !== quote.rate || r.source !== quote.source) && (
                  <button type="button" onClick={() => change({ ...quote, ratePending: false })}>
                    평균가 {quote.rate.toLocaleString('ko-KR')}원/{unit} 적용
                  </button>
                )}
                {unavailable && (
                  <button type="button" onClick={() => {
                    if (!r.rate) change({ source: '', ratePending: true });
                    retryRates();
                  }}>
                    평균가 다시 조회
                  </button>
                )}
              </div>
              {!!(r.km && r.efficiency && r.rate) && (
                <p>{fuelLabel} {r.km} km ÷ {r.efficiency} km/{unit} × {r.rate.toLocaleString('ko-KR')}원/{unit} = {costs.fuel.toLocaleString('ko-KR')}원</p>
              )}
            </div>
          </details>
          {!waiting && (r.efficiency && r.km && r.rate ? (
            <div className="flex flex-wrap justify-between items-center gap-x-2 text-sm">
              <span>
                {fuelLabel} {costs.fuel.toLocaleString('ko-KR')}원
                {costs.toll === undefined ? ' · 통행료 미포함' : ' + 통행료 ' + costs.toll.toLocaleString('ko-KR') + '원'}
              </span>
              <strong>이동비 {costs.travel.toLocaleString('ko-KR')}원</strong>
            </div>
          ) : (
            <p role="status">{unavailable && !r.rate ? '평균가를 다시 조회하거나 단가를 직접 입력하세요.'
              : '왕복 거리, 연비와 단가를 확인하면 이동비가 계산됩니다.'}</p>
          ))}
        </>
      ) : (
        r.mode !== '미정' && (
          <input
            aria-label={name + ' 이동 메모'}
            placeholder="동승 차량, 노선 등 (운임은 사비에 추가)"
            value={r.note}
            onChange={(e) => change({ note: e.target.value })}
          />
        )
      )}
    </div>
  );
}
