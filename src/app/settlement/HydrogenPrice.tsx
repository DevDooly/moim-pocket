import { useId, useRef, useState } from 'react';
import { hydrogenUrl, type HydrogenPrices, type HydrogenStation } from '@/lib/hydrogen';
import { hydrogenQuote } from '@/lib/trip';

type Props = {
  name: string;
  source: string;
  prices?: HydrogenPrices;
  locked: boolean;
  loading: boolean;
  apply: (price: ReturnType<typeof hydrogenQuote>) => void;
  retry: () => void;
};

const unitPrice = (value: number) => value.toLocaleString('ko-KR') + '원/kg';
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

export function HydrogenPrice({ name, source, prices, locked, loading, apply, retry }: Props) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const query = normalize(search);
  const options = open && prices ? prices.stations.filter(s =>
    normalize(s.name).includes(query) || normalize(s.address).includes(query)) : [];
  function choose(station?: HydrogenStation) {
    if (!prices || locked) return;
    apply(hydrogenQuote(prices, station));
    if (open) toggle.current?.focus();
    setOpen(false);
    setSearch('');
  }

  return (
    <div className="space-y-2 rounded-xl bg-teal-50 px-3 py-3 text-xs leading-5 text-teal-950">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <strong className="text-sm">수소 충전 단가</strong>
        <a href={hydrogenUrl} target="_blank" rel="noreferrer">수소유통정보시스템 ↗</a>
      </div>
      {source && <div aria-live="polite" className="break-keep text-balance">
        {source.replace(/^수소유통정보시스템 · /, '')}
      </div>}
      {!locked && (loading ? <p role="status">수소 충전 단가 조회 중…</p> : !prices ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status">수소 가격을 불러오지 못했습니다. 다시 조회하거나 실제 단가를 입력하세요.</p>
          <button type="button" onClick={retry}>수소 가격 다시 조회</button>
        </div>
      ) : (
        <>
          <div className="hydrogen-actions flex flex-wrap gap-2">
            <button type="button" aria-label={'전국 평균 ' + unitPrice(prices.average) + ' 적용'}
              onClick={() => choose()}>전국 평균 {unitPrice(prices.average)}</button>
            <button type="button" className="dark" ref={toggle} aria-controls={id}
              aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? '목록 닫기' : '충전소별 가격 선택'}
            </button>
          </div>
          {open && (
            <div id={id} className="space-y-2" onKeyDown={e => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                setOpen(false);
                toggle.current?.focus();
              }
            }}>
              <label>
                충전소명 또는 지역 검색
                <input type="search" autoFocus autoComplete="off" maxLength={80} aria-label={name + ' 수소 충전소 검색'}
                  placeholder="예) 도봉, 인천공항" value={search} onChange={e => setSearch(e.target.value)} />
              </label>
              <p role="status">{prices.checkedAt} 조회 · {options.length ? options.length + '곳' : '검색 결과가 없습니다.'}</p>
              <ul className="max-h-60 space-y-1 overflow-y-auto overscroll-contain">
                {options.map(station => (
                  <li key={station.name + station.address}>
                    <button type="button" className="station-option" onClick={() => choose(station)}>
                      <span className="min-w-0">
                        {station.name}
                        <span className="block text-xs font-normal text-slate-600">{station.address}</span>
                      </span>
                      <strong className="shrink-0 text-teal-800">{unitPrice(station.rate)}</strong>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ))}
    </div>
  );
}
