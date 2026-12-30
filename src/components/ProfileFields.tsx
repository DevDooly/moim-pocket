'use client';

import { useState } from 'react';
import { Landmark, LockKeyhole } from 'lucide-react';
import { region, regions } from '@/lib/places';
import { BankSelect } from './BankSelect';
import { HomeAddress } from './HomeAddress';
import { VehicleSelect } from './VehicleSelect';

export const inputClass = 'block mt-1.5 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-base font-medium text-slate-900 placeholder:text-sm placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-800 disabled:opacity-60';
export const submitClass = 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-extrabold text-[#FEE500] transition hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60';
const labelClass = 'block min-w-0 text-sm font-semibold text-slate-700';

export type PrivateContact = {
  realName: string;
  vehicle: string;
  hipassRegistered: boolean;
  phone: string;
  address: string;
  region: string;
  bank: string;
  account: string;
  holder: string;
  version: number;
};

export class ProfileError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export async function requestProfile<T = { ok: true }>(body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/profile', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new ProfileError(result?.error || '잠시 후 다시 시도해 주세요.', response.status);
  }
  return result;
}

export function readProfile(data: FormData) {
  const get = (name: string) => String(data.get(name) ?? '').trim();
  const nickname = get('nickname');
  const realName = get('realName');
  const phone = get('phone');
  const account = get('account');
  if (!nickname || !realName) throw new ProfileError('닉네임과 이름을 입력해 주세요.');
  if (phone && !/^[0-9+() -]{8,24}$/.test(phone)) {
    throw new ProfileError('휴대폰 번호를 확인해 주세요. 예) 010-1234-5678');
  }
  if (account && !/^[0-9 -]{6,32}$/.test(account)) {
    throw new ProfileError('계좌번호는 숫자, 공백, 하이픈으로 6~32자까지 입력할 수 있어요.');
  }
  return { nickname, realName, phone, address: get('address'), region: get('region'), vehicle: get('vehicle'),
    hipassRegistered: data.has('hipassRegistered'), bank: get('bank'), account, holder: get('holder') };
}

export function readNewPin(data: FormData) {
  const pin = String(data.get('newPin') ?? '');
  if (!/^\d{6}$/.test(pin)) throw new ProfileError('개인 PIN은 숫자 6자리로 입력해 주세요.');
  if (pin !== data.get('confirmPin')) throw new ProfileError('개인 PIN과 확인 번호가 일치하지 않아요.');
  return pin;
}

export function PinField({ name, label, admin = false }: { name: string; label: string; admin?: boolean }) {
  return (
    <label className={labelClass}>
      {label}
      <input type="password" inputMode="numeric" autoComplete="off" required name={name}
        className={inputClass} minLength={6} maxLength={admin ? 12 : 6}
        pattern={admin ? '[0-9]{6,12}' : '[0-9]{6}'} placeholder={admin ? '총무 코드 입력' : '숫자 6자리'} />
    </label>
  );
}

export function NewPinFields({ first = false }: { first?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <PinField name="newPin" label={first ? '개인 PIN 설정' : '새 개인 PIN'} />
      <PinField name="confirmPin" label="개인 PIN 확인" />
    </div>
  );
}

export function ProfileFields({ nickname, contact, adminView = false }: { nickname?: string; contact?: PrivateContact; adminView?: boolean }) {
  const [address, setAddress] = useState(contact?.address ?? '');
  const [area, setArea] = useState(contact?.region ?? '');
  const city = region(address);

  return (
    <div className="space-y-5">
      <div>
        <label className={labelClass}>
          닉네임 <span className="text-xs text-blue-700">모임 공개 · 필수</span>
          <input name="nickname" required maxLength={20} className={inputClass} defaultValue={nickname} placeholder="실명 또는 별명" />
        </label>
        <p className="mt-1.5 text-xs text-slate-500">실명을 닉네임으로 써도 돼요. 닉네임은 회원 목록과 게시글에 공개돼요.</p>
      </div>
      <section className="space-y-4 border-t border-slate-100 pt-4">
        <div className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-900">
          <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-xs leading-5">
            <p className="font-bold">아래 정보는 본인과 총무만 볼 수 있어요.</p>
            <p>{adminView ? '수정한 내용은 회원의 내 정보에도 반영돼요. 개인 PIN은 변경되지 않아요.' : '이름 외에는 나중에 내 정보에서 입력해도 돼요.'}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>
            이름 <span className="text-xs text-slate-500">필수</span>
            <input name="realName" required maxLength={40} className={inputClass} defaultValue={contact?.realName} placeholder={adminView ? '회원 실명' : '본인 실명'} />
          </label>
          <label className={labelClass}>
            휴대폰 번호
            <input name="phone" type="tel" maxLength={24} className={inputClass} defaultValue={contact?.phone} placeholder="010-0000-0000" />
          </label>
        </div>
        <HomeAddress value={address} onChange={next => { setAddress(next); setArea(''); }} />
        <label className={labelClass}>
          여행지 추천 출발 지역
          <select name="region" className={inputClass} value={area} onChange={e => setArea(e.target.value)}>
            <option value="">집 주소에서 자동 인식{city ? ' · ' + city : ''}</option>
            {area && !regions.includes(area) && <option value={area}>{area}</option>}
            {regions.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <VehicleSelect initial={contact?.vehicle} initialHipass={contact?.hipassRegistered} className={inputClass} />
      </section>
      <section className="space-y-3 border-t border-slate-100 pt-4">
        <h3 className="flex items-center gap-2 text-sm font-extrabold"><Landmark className="h-4 w-4" />정산받을 계좌</h3>
        <div className="grid grid-cols-2 gap-3">
          <label className={labelClass}>은행
            <BankSelect initial={contact?.bank} className={inputClass} />
          </label>
          <label className={labelClass}>예금주
            <input name="holder" className={inputClass} maxLength={80} defaultValue={contact?.holder} placeholder="예금주 이름" />
          </label>
        </div>
        <label className={labelClass}>계좌번호
          <input name="account" inputMode="numeric" maxLength={32} className={inputClass} defaultValue={contact?.account} placeholder="계좌번호 입력" />
        </label>
      </section>
    </div>
  );
}
