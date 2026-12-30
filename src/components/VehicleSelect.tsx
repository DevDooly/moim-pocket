'use client';

import { useRef, useState } from 'react';
import { CarFront, Search } from 'lucide-react';
import { fuelUnit, profileEcoFuel, resolveVehicle, vehicleLabel, vehiclePreset, vehicleTollClass } from '@/lib/vehicles';
import { VehicleDialog } from './VehicleDialog';

type Props = {
  initial?: string;
  initialHipass?: boolean;
  className?: string;
  onSelect?: (value: string) => void;
};

export function VehicleSelect({ initial = '', initialHipass = false, className, onSelect }: Props) {
  const [saved, setSaved] = useState(initial);
  const [registered, setRegistered] = useState(initialHipass);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const value = onSelect ? initial : saved;
  const selected = resolveVehicle(value);
  const preset = vehiclePreset(value);
  const manual = editing || (!!value && !preset);
  const label = selected ? vehicleLabel(selected.spec,selected.year) : value;
  const ecoFuel = !onSelect && profileEcoFuel(value);
  const fuel = preset?.[1] || ecoFuel;
  const toll = !onSelect && fuel && vehicleTollClass({ model: value, fuel });

  function update(next: string) {
    if (onSelect) onSelect(next);
    else {
      if (value.trim() !== next.trim()) setRegistered(false);
      setSaved(next);
    }
  }
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="min-w-0 space-y-2">
      {!onSelect && <input type="hidden" name="vehicle" value={value} />}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-700">
        <span>차종 {!onSelect && <span className="text-xs font-normal text-slate-500">선택 사항</span>}</span>
        <div className="flex gap-3 text-xs">
          {(value || manual) && <button type="button" className="text-slate-500" onClick={() => {setEditing(false);update('');}}>차량 지우기</button>}
          {!manual && <button type="button" className="text-blue-700" onClick={() => {setEditing(true);update(label);}}>직접 입력</button>}
        </div>
      </div>
      <button type="button" aria-haspopup="dialog" ref={trigger} onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-left text-sm font-semibold text-slate-800 hover:border-slate-400">
        {preset ? <CarFront className="shrink-0" size={18} /> : <Search size={17} className="shrink-0" />}
        <span className="min-w-0 flex-1 break-words">{preset && !manual ? label : '차종 검색 또는 제조사별 선택'}</span>
        {preset && !manual && <span className="shrink-0 text-xs text-blue-700">변경</span>}
      </button>
      {manual ? (
        <label className="block text-sm font-semibold text-slate-700">
          차종 직접 입력
          <input autoComplete="off" autoFocus={editing} className={className} maxLength={200}
            value={value} onChange={e => update(e.target.value)} placeholder="연식 · 모델 · 트림" />
        </label>
      ) : preset && !onSelect ? (
        <div className="rounded-xl bg-blue-50 px-3 py-2 text-xs leading-5 text-blue-900">
          {selected && 'members' in selected.spec ? (
            <strong>같은 연비·전비의 사양을 묶어 선택했습니다.</strong>
          ) : (
            <>
              {selected && 'id' in selected.spec && <div>{selected.spec.year ? '공단 모델연도 ' + selected.spec.year + '년' : selected.spec.release + '년 출시 · 공단 연식 미표기'} · {selected.spec.tags}</div>}
              <strong>{selected?.spec.electric ? 'PHEV · ' : ''}{preset[1]} · 공인 복합{preset[1] === '전기' ? '전비' : '연비'} {preset[2]} km/{fuelUnit(preset[1])}
                {selected?.spec.electric ? ' · 전기 ' + selected.spec.electric + ' km/kWh' : ''}</strong>
            </>
          )}
          <a href={preset[3]} target="_blank" rel="noreferrer" className="ml-2 underline">{selected ? '한국에너지공단' : '제조사 제원'} ↗</a>
          {toll === 'light' && <div>경차 요금으로 정산합니다. 고속도로 통행료는 50% 할인됩니다.</div>}
        </div>
      ) : null}
      {ecoFuel && (
        <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-teal-50 px-3 py-3 text-sm text-teal-950">
          <input type="checkbox" name="hipassRegistered" className="mt-0.5 size-4 shrink-0 accent-teal-700"
            aria-label={ecoFuel + '차 하이패스 할인 등록'}
            checked={registered} onChange={e => setRegistered(e.target.checked)} />
          <span>
            <strong>{ecoFuel}차 하이패스 할인 등록</strong>
            <span className="block text-xs leading-5 text-teal-800">
              {toll === 'light' ? '정산에는 더 큰 경차 할인만 적용됩니다.'
                : '하이패스에 할인 등록을 마쳤다면 체크하세요. 자차 정산 시 자동으로 할인됩니다.'}
            </span>
          </span>
        </label>
      )}
      {!onSelect && <p className="text-xs leading-5 text-slate-500">
        {manual ? '전기차·수소차는 차종에 전기 또는 수소를 함께 적어 주세요. 정산할 때 연료와 연비를 확인해 주세요.' : value ? '여행 정산에서 자차를 선택하면 이 사양을 불러옵니다.' : '차량이 없으면 비워두세요.'}
      </p>}
      {open && <VehicleDialog value={value} close={close} choose={next => {setEditing(false);update(next);close();}} />}
    </div>
  );
}
