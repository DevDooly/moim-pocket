import { Rider, Rates, drive, evUrl, oilUrl, fuels, modes, tiers } from '@/lib/trip';

const kia = (model: string) => 'https://www.kia.com/kr/vehicles/' + model + '/specification/';
const hyundai = 'https://www.hyundai.com/kr/ko/vehicles/palisade/18lc/specifications.html';
const cars: [string, Rider['fuel'], number, string][] = [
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

export function Travel({
  r,
  name,
  change,
  rates,
}: {
  r: Rider;
  name: string;
  change: (v: Partial<Rider>) => void;
  rates: Rates | null;
}) {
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
          onChange={(e) => change({ mode: e.target.value as Rider['mode'] })}
        >
          {modes.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        {r.mode === '자차' && <b>{drive(r).toLocaleString()}원</b>}
      </div>
      {r.mode === '자차' ? (
        <>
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
              총 주행거리 (km)
              <input
                type="number"
                min="0"
                step="any"
                placeholder="왕복 실거리"
                value={r.km || ''}
                onChange={(e) => change({ km: +e.target.value })}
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
