import { Rider, Rates, drive, evUrl, oilUrl, fuels, modes, tiers } from '@/lib/trip';
import { cars, transportChange } from '@/lib/vehicles';
import { RoadRoute, type RoadRouteProps } from './RoadRoute';

export function Travel({
  r,
  name,
  change,
  rates,
  vehicle,
  ...routing
}: RoadRouteProps & { rates: Rates | null; vehicle?: string }) {
  const preset = cars.find((c) => c[0] === r.model && c[1] === r.fuel && c[2] === r.efficiency);
  const ev = r.fuel === '전기';
  const unit = ev ? 'kWh' : 'L';
  function price(fuel: Rider['fuel'], tier: number) {
    const electric = fuel === '전기';
    const rate = (electric ? rates?.electric[tier] : rates?.oil[fuels.indexOf(fuel)]) || 0;
    const source = !rate
      ? ''
      : electric
        ? '공공요금 2026.08 시행' + (rates?.online ? '' : ' (저장본)')
        : '오피넷 ' + rates?.date;
    return { rate, source };
  }
  const quote = price(r.fuel, r.tier);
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
        {r.mode === '자차' && <b>{drive(r).toLocaleString()}원</b>}
      </div>
      {r.mode === '자차' ? (
        <>
          <RoadRoute r={r} name={name} change={change} {...routing} />
          <div className="trip-fields">
            <label>
              차종 · 사양
              <select
                value={preset?.[0] || ''}
                onChange={(e) => {
                  const c = cars.find((a) => a[0] === e.target.value);
                  if (c) change({ model: c[0], fuel: c[1], efficiency: c[2], ...price(c[1], r.tier) });
                  else change({ model: '', efficiency: 0 });
                }}
              >
                <option value="">직접 입력 / 차량 선택</option>
                {cars.map((c) => (
                  <option key={c[0]}>{c[0]}</option>
                ))}
              </select>
            </label>
            {!preset && (
              <label>
                차량명
                <input
                  value={r.model}
                  placeholder="연식 · 모델 · 트림"
                  onChange={(e) => change({ model: e.target.value })}
                />
              </label>
            )}
            <label>
              에너지원
              <select
                value={r.fuel}
                disabled={!!preset}
                onChange={(e) => {
                  const fuel = e.target.value as Rider['fuel'];
                  change({ fuel, efficiency: 0, ...price(fuel, r.tier) });
                }}
              >
                {fuels.map((f) => (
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
                onChange={(e) => change({ rate: +e.target.value, source: '직접 입력' })}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2 items-center text-xs">
            {preset && (
              <a target="_blank" rel="noreferrer" href={preset[3]}>
                제조사 제원 ↗
              </a>
            )}
            <a target="_blank" rel="noreferrer" href={ev ? evUrl : oilUrl}>
              {r.source || '단가 출처'} ↗
            </a>
            {quote.rate > 0 && (
              <button type="button" onClick={() => change(quote)}>
                조회 단가 {quote.rate}원 적용
              </button>
            )}
          </div>
          <p>
            {r.km} km ÷ {r.efficiency || '효율'} × {r.rate || '단가'} = {drive(r).toLocaleString()}원
          </p>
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
