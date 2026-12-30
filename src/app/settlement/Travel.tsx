import { Rider, Rates, drivingCosts, evUrl, oilUrl, fuelPrice, fuels, modes, needsFuelPrice, tiers } from '@/lib/trip';
import { fuelUnit, keaUrl, resolveVehicle, transportChange, vehiclePreset } from '@/lib/vehicles';
import { VehicleSelect } from '@/components/VehicleSelect';
import { lpgUrl } from '@/lib/lpg';
import { RoadRoute, type RoadRouteProps } from './RoadRoute';
import { HydrogenPrice } from './HydrogenPrice';

export function Travel({
  r,
  name,
  change,
  rates,
  retryRates,
  vehicle,
  ...routing
}: RoadRouteProps & { rates: Rates | null; retryRates: () => void; vehicle?: string }) {
  const match = vehiclePreset(r.model,r.fuel);
  const preset = match && match[1] === r.fuel && match[2] === r.efficiency ? match : undefined;
  const plugIn = preset && resolveVehicle(r.model)?.spec.electric;
  const ev = r.fuel === '전기';
  const hydrogen = r.fuel === '수소';
  const unit = fuelUnit(r.fuel);
  const price = (fuel: Rider['fuel'], tier: number) => fuelPrice(rates, fuel, tier);
  const quote = price(r.fuel, r.tier);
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
        {r.mode === '자차' && <b>{waiting || (hydrogen && !r.rate ? '단가 확인 필요' : costs.travel.toLocaleString('ko-KR') + '원')}</b>}
      </div>
      {r.mode === '자차' ? (
        <>
          <RoadRoute r={r} name={name} change={change} {...routing} />
          <VehicleSelect initial={r.model} onSelect={(model) => {
            const c = vehiclePreset(model);
            if (c) change({ model, fuel: c[1], efficiency: c[2], ...price(c[1], r.tier) });
            else if (!model) change({ model, fuel: '보통휘발유', efficiency: 0, rate: 0, source: '', ratePending: false });
            else if (preset) change({ model, efficiency: 0, ratePending: false });
            else change({ model });
          }} />
          {plugIn && <p>플러그인 하이브리드입니다. 휘발유 유지 모드와 전기 소모 모드 중 정산에 사용할 에너지원을 선택하세요.</p>}
          <div className="trip-fields">
            <label>
              에너지원
              <select
                value={r.fuel}
                disabled={!!preset && !plugIn}
                onChange={(e) => {
                  const fuel = e.target.value as Rider['fuel'];
                  const efficiency = plugIn ? vehiclePreset(r.model, fuel)?.[2] : 0;
                  change({ fuel, efficiency: efficiency || 0, ...price(fuel, r.tier) });
                }}
              >
                {fuels.filter(f => !plugIn || f === '전기' || f === '보통휘발유').map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            {ev && (
              <label>
                충전 출력 (kW)
                <select
                  value={r.tier}
                  onChange={(e) => change({ tier: +e.target.value, ...price(r.fuel, +e.target.value) })}
                >
                  {tiers.map((v, i) => (
                    <option key={v} value={i}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              공인 복합{ev ? '전비' : '연비'} (km/{unit})
              <input
                type="number"
                readOnly={!!preset}
                step="any"
                min="0"
                value={r.efficiency || ''}
                onChange={(e) => change({ efficiency: +e.target.value })}
              />
            </label>
            <label>
              단가 (원/{unit})
              <input
                type="number"
                min="0"
                step="any"
                placeholder="단가 입력"
                value={r.rate || ''}
                onChange={(e) => change({ rate: +e.target.value, source: '직접 입력', ratePending: false })}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2 items-center text-xs">
            {preset && (
              <a target="_blank" rel="noreferrer" href={preset[3]}>
                {preset[3] === keaUrl ? '한국에너지공단 표시연비' : '제조사 제원'} ↗
              </a>
            )}
            {!hydrogen && (
              <a target="_blank" rel="noreferrer" href={ev ? evUrl : r.fuel === 'LPG' ? lpgUrl : oilUrl}>
                {r.source || '단가 출처'} ↗
              </a>
            )}
            {!hydrogen && quote.rate > 0 && (
              <button type="button" onClick={() => change(quote)}>
                조회 단가 {quote.rate}원 적용
              </button>
            )}
          </div>
          {hydrogen && (
            <HydrogenPrice name={name} source={r.source} prices={rates?.hydrogen} loading={!rates}
              locked={routing.locked} retry={retryRates} apply={value => change({ ...value, ratePending: false })} />
          )}
          {!waiting && (
            hydrogen && (!r.efficiency || !r.km || !r.rate)
              ? <p role="status">왕복 거리, 공인 복합연비와 kg당 단가를 모두 확인하면 충전비가 계산됩니다.</p>
              : r.efficiency && !r.rate && !quote.rate && rates
              ? <p role="status">단가를 확인할 수 없습니다. 적용할 단가를 입력해 주세요.</p>
              : <div className="space-y-1">
                  {hydrogen ? (
                    <p>수소 충전비 {r.km} km ÷ {r.efficiency} km/kg × {r.rate.toLocaleString('ko-KR')}원/kg = {costs.fuel.toLocaleString('ko-KR')}원</p>
                  ) : <p>{fuelLabel} {r.km} km ÷ {r.efficiency || '효율'} × {r.rate || '단가'} = {costs.fuel.toLocaleString('ko-KR')}원</p>}
                  <div className="flex flex-wrap justify-between items-center gap-x-2 text-sm">
                    <span>
                      {fuelLabel} {costs.fuel.toLocaleString('ko-KR')}원
                      {costs.toll === undefined ? ' · 통행료 미포함' : ' + 통행료 ' + costs.toll.toLocaleString('ko-KR') + '원'}
                    </span>
                    <strong>이동비 {costs.travel.toLocaleString('ko-KR')}원</strong>
                  </div>
                </div>
          )}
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
