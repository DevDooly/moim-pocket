'use client';

import { useState } from 'react';
import { cars } from '@/lib/vehicles';

export function VehicleSelect({ initial = '', className }: { initial?: string; className?: string }) {
  const known = cars.some(([model]) => model === initial);
  const [selection, setSelection] = useState(initial && !known ? 'custom' : initial);
  const [custom, setCustom] = useState(known ? '' : initial);
  const manual = selection === 'custom';

  return (
    <div className="min-w-0 space-y-2">
      <label className="block text-sm font-semibold text-slate-700">
        차종 <span className="text-xs font-normal text-slate-500">선택</span>
        <select name={manual ? undefined : 'vehicle'} value={selection} className={className}
          onChange={event => setSelection(event.target.value)}>
          <option value="">차량 없음 · 미등록</option>
          <option value="custom">직접 입력</option>
          <optgroup label="공인 연비·전비 등록 차종">
            {cars.map(([model]) => <option key={model} value={model}>{model}</option>)}
          </optgroup>
        </select>
      </label>
      {manual && (
        <label className="block text-sm font-semibold text-slate-700">
          차종 직접 입력
          <input autoComplete="off" className={className} maxLength={80} name="vehicle"
            value={custom} onChange={event => setCustom(event.target.value)} placeholder="예) 그랜저 2.5 가솔린" />
        </label>
      )}
      <p className="text-xs leading-5 text-slate-500">
        {manual ? '직접 입력한 차종은 정산할 때 연료와 연비를 확인해 주세요.' : '여행 정산에서 자차를 선택할 때 불러옵니다.'}
      </p>
    </div>
  );
}
