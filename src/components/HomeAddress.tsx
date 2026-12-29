'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, LoaderCircle, MapPin, Search, X } from 'lucide-react';

type Result = {
  address: string;
  road: string;
  lot: string;
  building: string;
  postcode: string;
};
type Results = { results: Result[]; hasMore: boolean; page: number };

function SearchDialog({ choose, close, initial }: { choose: (address: string) => void; close: () => void; initial: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const [term, setTerm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState<Results | null>(null);
  const title = useId();

  useEffect(() => {
    const modal = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modal.showModal();
    field.current?.focus();
    return () => {
      request.current?.abort();
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  async function search(page: number) {
    const query = term.trim();
    if (query.length < 2) {
      setError('도로명, 지번 또는 건물명을 두 글자 이상 입력해주세요.');
      field.current?.focus();
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/profile/address', {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, page }),
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(body.error || '주소 검색을 잠시 후 다시 시도해주세요.');
        return;
      }
      setData({ results: body.results, hasMore: body.hasMore, page });
      list.current?.scrollTo(0, 0);
    } catch {
      if (!controller.signal.aborted) setError('주소를 불러오지 못했습니다. 연결 상태를 확인해주세요.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={dialog} aria-labelledby={title} onCancel={close}
      className="m-auto w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/55">
      <div className="flex max-h-[85dvh] flex-col">
        <div className="shrink-0 border-b border-slate-200 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={title} className="flex items-center gap-2 text-lg font-extrabold">
              <span className="rounded-xl bg-[#FEE500] p-2"><MapPin size={19} /></span>카카오 주소 검색
            </h2>
            <button type="button" aria-label="주소 검색 닫기" className="rounded-lg p-2 hover:bg-slate-100" onClick={close}><X size={20} /></button>
          </div>
          <div role="search" className="mt-4 flex items-center gap-2">
            <input ref={field} type="search" enterKeyHint="search" value={term} autoComplete="off" maxLength={100}
              aria-label="주소 검색어" placeholder="도로명, 지번, 건물명"
              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-3 text-base outline-none focus:ring-2 focus:ring-slate-800"
              onChange={event => {
                request.current?.abort();
                setBusy(false);
                setTerm(event.target.value);
                setError('');
                setData(null);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!busy) void search(1);
                }
              }} />
            <button type="button" onClick={() => search(1)} disabled={busy}
              className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-70">
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Search size={16} />}검색
            </button>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-500">예) 세종대로 110, 역삼동 737, 서울시청<br />검색어가 카카오로 전송됩니다. 동·호수는 빼고 검색해주세요.</p>
        </div>
        <div ref={list} className="min-h-0 overflow-y-auto overscroll-contain" aria-busy={busy}>
          <div role="status" className="px-5 py-4 text-sm text-slate-600">
            {busy ? '주소를 찾고 있어요…' : error ? <span className="text-rose-700">{error}</span>
              : !data ? '검색 결과에서 주소를 선택해 주세요.'
              : !data.results.length ? '검색 결과가 없습니다. 지역명과 건물번호를 함께 입력해 보세요.'
              : '저장할 주소를 선택하세요.'}
          </div>
          {!busy && data?.results.map(result => (
            <button type="button" key={result.address} onClick={() => choose(result.address)}
              className="group flex w-full items-center gap-2 border-t border-slate-100 px-5 py-4 text-left hover:bg-amber-50 focus-visible:bg-amber-50">
              <span className="min-w-0 flex-1 space-y-1">
                {(result.postcode || result.building) && (
                  <span className="block text-xs font-semibold text-blue-700">{[result.postcode, result.building].filter(Boolean).join(' · ')}</span>
                )}
                <span className="block break-words text-sm font-bold">{result.address}</span>
                {result.lot && result.lot !== result.address && <span className="block text-xs text-slate-500">지번 {result.lot}</span>}
              </span>
              <ChevronRight size={18} className="shrink-0 text-slate-400" />
            </button>
          ))}
        </div>
        {data && (data.page > 1 || data.hasMore) && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm font-semibold">
            <button type="button" className="inline-flex items-center p-2 disabled:opacity-40" disabled={busy || data.page === 1} onClick={() => search(data.page - 1)}><ChevronLeft size={16} />이전</button>
            <span>{data.page} 페이지</span>
            <button type="button" className="inline-flex items-center p-2 disabled:opacity-40" disabled={busy || !data.hasMore} onClick={() => search(data.page + 1)}>다음<ChevronRight size={16} /></button>
          </div>
        )}
      </div>
    </dialog>, document.body,
  );
}

export function RouteAddressSearch({ label, value, onSelect }: {
  label: string;
  value: string;
  onSelect: (address: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <>
      <button type="button" ref={trigger} aria-haspopup="dialog" aria-label={label + ' 카카오 주소 검색'}
        className="inline-flex shrink-0 items-center gap-1" onClick={() => setOpen(true)}>
        <Search size={15} aria-hidden /> 주소 검색
      </button>
      {open && <SearchDialog initial={value.trim().slice(0, 100)}
        choose={address => { onSelect(address); close(); }} close={close} />}
    </>
  );
}

export function HomeAddress({ value, onChange, purpose = 'home', place = '', onEdit }: {
  value: string;
  onChange: (value: string) => void;
  purpose?: 'home' | 'destination';
  place?: string;
  onEdit?: () => void;
}) {
  const destination = purpose === 'destination';
  const label = destination ? '여행지 주소' : '집 주소';
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-semibold text-slate-700" htmlFor={id}>{label}</label>
        <div className="flex items-center gap-2">
          {value && <button type="button" className="text-xs font-medium text-slate-500" onClick={() => { onChange(''); setManual(false); }}>지우기</button>}
          {!manual && <button type="button" className="text-xs font-semibold text-blue-700" onClick={() => { onEdit?.(); setManual(true); }}>{value ? '직접 수정' : '직접 입력'}</button>}
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        {manual ? (
          <input id={id} name="address" value={value} maxLength={250} autoFocus autoComplete="off"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-base"
            onChange={event => onChange(event.target.value)} placeholder="도로명과 건물번호 또는 지번" />
        ) : <input type="hidden" name="address" value={value} />}
        <button type="button" ref={trigger} id={manual ? undefined : id}
          aria-haspopup="dialog" aria-label={label + (value ? ' 변경 검색' : ' 검색')}
          className={'flex min-h-12 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left text-sm font-semibold text-slate-800 hover:border-slate-400 ' + (manual ? 'shrink-0' : 'w-full')}
          onClick={() => { onEdit?.(); setOpen(true); }}>
          <Search size={17} className="shrink-0" />
          {!manual && <span className="min-w-0 flex-1 break-words">{value || (destination ? '카카오맵에서 여행지 주소 검색' : '카카오로 주소 검색')}</span>}
          {manual ? '검색' : value ? <span className="shrink-0 text-xs text-blue-700">다시 검색</span> : <ChevronRight size={16} />}
        </button>
      </div>
      <p className="mt-1.5 text-xs leading-5 text-slate-500">{destination
        ? '여행지 주소는 모임에 공개되며 자차 왕복 거리 계산에 사용해요.'
        : '여행지 추천과 주행거리 조회 시 기본 주소를 카카오로 전송해요. 동·호수는 생략해도 돼요.'}</p>
      {open && <SearchDialog initial={destination && !/^https?:/i.test(place) ? place.trim().slice(0, 100) : ''}
        choose={address => { onChange(address); setManual(false); close(); }} close={close} />}
    </div>
  );
}
