'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CarFront, Check, ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { catalog, efficiencyLabel, keaUrl, makes, resolveVehicle, specsFor, suggestions, vehicleGroups, vehicleValue, type Vehicle } from '@/lib/vehicles';

const field = 'mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-medium text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400';
const norm = (s: string) => s.toLowerCase().replace(/[\s_\-]+/g, '');

export function VehicleDialog({ value, close, choose }: {
  value: string;
  close: () => void;
  choose: (value: string) => void;
}) {
  const current = useMemo(() => resolveVehicle(value), [value]);
  const selectedId = current && 'id' in current.spec ? current.spec.id : undefined;
  const [make, setMake] = useState(current?.spec.make || '');
  const [family, setFamily] = useState(current?.spec.family || '');
  const [year, setYear] = useState(current?.year ?? -1);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState<{ text: string; ids: Set<string> } | null>(null);
  const [active, setActive] = useState(-1);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const modelYear = useRef<HTMLSelectElement>(null);
  const id = useId();
  const hits = useMemo(() => suggestions(query), [query]);
  const families = useMemo(() => Array.from(new Set(catalog.filter(v => v.make === make).map(v => v.family)))
    .sort((a,b) => a.localeCompare(b,'ko',{ numeric: true })), [make]);
  const model = useMemo(() => catalog.filter(v => v.make === make && v.family === family), [make,family]);
  const years = useMemo(() => {
    const available = new Set<number>();
    for (const v of model) {
      if (v.year) available.add(v.year);
      else for (let y = v.release; y <= Math.max(new Date().getFullYear(), v.release); y++) available.add(y);
    }
    if (current && current.spec.make === make && current.spec.family === family && current.year) available.add(current.year);
    return [...available].sort((a,b) => b-a);
  }, [model, current?.year, current?.spec, make, family]);
  const options = useMemo(() => year < 0 ? [] : specsFor(model, year), [year,model]);
  const matches = search ? options.filter(v => search.ids.has(v.id)) : options;
  const terms = filter.trim().split(/\s+/).map(norm);
  const visible = matches.filter(v => {
    const text = norm([v.name,v.tags,efficiencyLabel(v),v.release,v.id].join(' '));
    return terms.every(t => text.includes(t));
  });
  const groups = vehicleGroups(visible, year);

  useEffect(() => {
    const modal = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modal.showModal();
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  useEffect(() => { list.current?.scrollTo(0,0); }, [make,family,year,filter,search]);
  useEffect(() => {
    if (active >= 0) document.getElementById(id + '-hit-' + active)?.scrollIntoView({block:'nearest'});
  }, [active,id]);

  function selectModel(brand: string, model: string, selected = -1) {
    setMake(brand);
    setFamily(model);
    setYear(selected);
    setFilter('');
    setSearch(null);
    setQuery('');
    setActive(-1);
  }
  function pick(hit: (typeof hits)[number]) {
    selectModel(hit.make, hit.family, hit.year || -1);
    setSearch({text: hit.filter, ids: new Set(hit.ids)});
    if (!hit.year) requestAnimationFrame(() => modelYear.current?.focus());
  }

  function trimButton(v: Vehicle) {
    const selected = selectedId === v.id && (!year || year === current?.year);
    return (
      <button type="button" key={v.id} aria-pressed={selected}
        className="flex w-full items-center gap-2 rounded-xl px-2 py-3 text-left hover:bg-blue-50 focus-visible:bg-blue-50 aria-pressed:bg-blue-50"
        onClick={() => choose(vehicleValue(v, year))}>
        <span className="min-w-0 flex-1 break-words">
          <span className="block text-xs font-semibold text-slate-500">{v.year ? v.year + '년형' : v.release + '년 출시 · 연식 미표기'} · #{v.id}</span>
          <span className="my-1 block text-sm font-bold">{v.name}</span>
          <span className="block text-xs leading-5 text-slate-500">{v.tags}</span>
          <span className="block text-sm font-bold text-blue-700">{efficiencyLabel(v)}</span>
        </span>
        {selected ? <Check className="text-blue-700" size={18} /> : <ChevronRight size={16} className="text-slate-400" />}
      </button>
    );
  }

  return createPortal(
    <dialog ref={dialog} aria-labelledby={id} onCancel={close}
      className="m-auto w-[calc(100%-1.25rem)] max-w-xl overflow-hidden rounded-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/55">
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 id={id} className="flex items-center gap-2 text-lg font-extrabold"><CarFront size={21} />차량 선택</h2>
          <button type="button" onClick={close} aria-label="차량 선택 닫기" className="rounded-lg p-2 hover:bg-slate-100"><X size={20} /></button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          <div className="relative flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 focus-within:border-blue-500">
            <Search size={18} className="shrink-0 text-slate-500" />
            <input type="text" role="combobox" aria-label="차종 검색" aria-autocomplete="list" autoComplete="off"
              aria-controls={id + '-hits'} aria-expanded={!!query.trim()} aria-activedescendant={active < 0 ? undefined : id + '-hit-' + active}
              className="min-w-0 flex-1 bg-transparent px-2 py-3 text-base outline-none" maxLength={80}
              value={query} placeholder="차종 검색 · 쏘렌토, 520i, 모델 Y"
              onChange={e => {setQuery(e.target.value);setActive(-1);}}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape' && query) {e.preventDefault(); setQuery(''); setActive(-1);}
                if (e.key === 'Enter') {e.preventDefault(); if (hits.length) pick(hits[Math.max(active,0)]);}
                if (hits.length && ['ArrowDown','ArrowUp'].includes(e.key)) {
                  e.preventDefault();
                  setActive(e.key === 'ArrowDown' ? (active + 1) % hits.length : (active <= 0 ? hits.length : active) - 1);
                }
              }} />
            {query && <button type="button" aria-label="검색어 지우기" onClick={() => {setQuery('');setActive(-1);}}><X size={18} /></button>}
          </div>
          <div role="listbox" aria-label="차종 자동완성" id={id + '-hits'} hidden={!query.trim()} className="mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200">
            {hits.map((hit,i) => (
              <button type="button" role="option" aria-selected={active === i} key={hit.make + '/' + hit.family}
                id={id + '-hit-' + i} onClick={() => pick(hit)}
                className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm hover:bg-slate-50 aria-selected:bg-blue-50">
                <span className="text-slate-500">{hit.make}</span>
                <strong className="flex-1">{hit.family}{hit.year ? ' · ' + hit.year + '년식' : ''}</strong>
                <ChevronRight size={16} />
              </button>
            ))}
            {!hits.length && <p className="p-3 text-sm text-slate-500">일치하는 차종이 없습니다. 차종명만 입력하거나 아래에서 선택하세요.</p>}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-sm font-semibold">
            <label className="min-w-0">제조사
              <select className={field} value={make} onChange={e => selectModel(e.target.value,'')}>
                <option value="">제조사 선택</option>
                {makes.map(m => <option key={m}>{m}</option>)}
              </select>
            </label>
            <label className="min-w-0">차종
              <select className={field} value={family} disabled={!make} onChange={e => selectModel(make,e.target.value)}>
                <option value="">차종 선택</option>
                {families.map(m => <option key={m}>{m}</option>)}
              </select>
            </label>
            <label className="col-span-2">연식
              <select ref={modelYear} className={field} value={year} disabled={!family}
                onChange={e => { setYear(Number(e.target.value)); setFilter(''); }}>
                <option value={-1}>연식 선택</option>
                {years.map(y => <option key={y} value={y}>{y}년식</option>)}
                <option value={0}>연식 모름 · 전체 사양 보기</option>
              </select>
            </label>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <h3 className="text-sm font-bold">세부 모델 {year >= 0 && <span className="text-blue-700">{groups.length}개</span>}</h3>
            <a href={keaUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-slate-500 underline">한국에너지공단 표시연비 ↗</a>
          </div>
          {year < 0 ? <p className="mt-2 text-sm leading-6 text-slate-500">차종을 검색하거나 제조사부터 선택하세요. 세부 모델을 고르면 공인 연비·전비를 불러옵니다.</p> : (
            <>
              {options.some(v => !v.year) && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                연식이 기재되지 않은 사양은 출시연도를 표시합니다. 내 차의 구동 방식과 타이어 크기 등을 확인하고 선택하세요.
              </p>}
              {search && matches.length !== options.length && (
                <button type="button" className="mt-2 inline-flex max-w-full items-center gap-2 rounded-xl bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800"
                  onClick={() => setSearch(null)}><span className="truncate">{search.text}</span> <span className="shrink-0">검색 해제</span><X size={14} /></button>
              )}
              {options.length > 3 && <input className={field} aria-label="세부 모델 필터" placeholder="사양 좁히기 · 4WD, 17인치, 경유" value={filter}
                onChange={e => setFilter(e.target.value)} onKeyDown={e => {if (e.key === 'Enter') e.preventDefault();}} />}
              {groups.length < visible.length && (
                <p className="mt-2 text-xs leading-5 text-slate-600">
                  {visible.length}개 사양 중 연료와 연비·전비가 같은 사양을 묶었습니다. 묶음으로 선택하거나 펼쳐서 내 차를 고르세요.
                </p>
              )}
              <div className="mt-2 max-h-[40dvh] divide-y divide-slate-100 overflow-y-auto" ref={list}>
                {!visible.length && <p className="py-4 text-sm text-slate-500">일치하는 사양이 없습니다. 필터 또는 연식을 바꿔보세요.</p>}
                {groups.map(group => {
                  if (group.members.length === 1) return trimButton(group.members[0]);
                  const groupedValue = vehicleValue(group, year);
                  const selected = groupedValue === value;
                  const hasSelected = (!year || year === current?.year) && group.members.some(v => v.id === selectedId);
                  return (
                    <div key={groupedValue} className="py-1">
                      <button type="button" aria-pressed={selected} onClick={() => choose(groupedValue)}
                        className="flex w-full items-center gap-2 rounded-xl px-2 py-3 text-left hover:bg-blue-50 focus-visible:bg-blue-50 aria-pressed:bg-blue-50">
                        <span className="min-w-0 flex-1 text-sm font-bold text-blue-700">
                          {!year && <span className="block text-xs text-slate-500">{group.year ? group.year + '년형' : '연식 미표기'}</span>}
                          {efficiencyLabel(group)}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700">
                          {selected ? <>묶음 선택됨<Check size={16} /></> : <>묶음 선택<ChevronRight size={16} /></>}
                        </span>
                      </button>
                      <details className="group" open={hasSelected}>
                        <summary className="flex cursor-pointer list-none items-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                          <ChevronDown size={15} className="group-open:rotate-180" />
                          세부 사양 {group.members.length}개
                          {hasSelected && <span className="text-blue-700">· 내 차 선택됨</span>}
                        </summary>
                        <div className="ml-3 divide-y divide-slate-100 border-l-2 border-slate-100 pl-2">{group.members.map(trimButton)}</div>
                      </details>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>, document.body,
  );
}
