'use client';

import { useState, type FormEvent } from 'react';
import { ChevronRight, LockKeyhole, UserPlus, UsersRound } from 'lucide-react';
import { useApp } from './AppContext';
import {
  inputClass, NewPinFields, PinField, ProfileError, ProfileFields,
  readNewPin, readProfile, requestProfile, submitClass,
} from './ProfileFields';

export default function MemberGate() {
  const { members, setting, logoutAll, reloadIdentity } = useApp();
  const active = members.filter(m => m.isActive);
  const [register, setRegister] = useState(!active.length);
  const [memberId, setMemberId] = useState('');
  const [changeRequired, setChangeRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const admin = active.find(m => m.id === memberId)?.role === 'ADMIN';

  function choose(id: string) {
    setMemberId(id);
    setChangeRequired(false);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    try {
      if (register) {
        await requestProfile({ action: 'register', ...readProfile(data), pin: readNewPin(data) });
      } else {
        const pin = data.get('pin');
        const newPin = changeRequired ? readNewPin(data) : undefined;
        if (changeRequired && newPin === pin) throw new ProfileError('임시 PIN과 다른 번호를 입력해 주세요.');
        await requestProfile({ action: 'login', memberId, pin, newPin });
      }
      form.reset();
      try {
        await reloadIdentity();
      } catch {
        setError('로그인했지만 화면을 불러오지 못했어요. 새로고침해 주세요.');
      }
    } catch (err) {
      if (err instanceof ProfileError && err.status === 428) {
        setChangeRequired(true);
      } else {
        setError(err instanceof ProfileError ? err.message : '서버 연결을 확인하고 다시 시도해 주세요.');
        if (err instanceof ProfileError && err.status === 403) await reloadIdentity().catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-900 px-4 py-8 sm:py-12">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 bg-[#FEE500] px-5 py-6 sm:px-7">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-slate-900 text-[#FEE500]">
            {register ? <UserPlus /> : <UsersRound />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-700">{setting.groupName}</p>
            <h1 className="text-xl font-extrabold">{register ? '내 프로필 만들기' : '내 프로필로 로그인'}</h1>
          </div>
        </div>
        <div className="space-y-5 p-5 sm:p-7">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            {['기존 회원 로그인', '새 회원 등록'].map((label, index) => {
              const creating = index === 1;
              return (
                <button type="button" key={label} aria-pressed={register === creating} disabled={busy}
                  onClick={() => { if (creating !== register) { setRegister(creating); choose(''); } }}
                  className={`rounded-lg px-1 py-3 text-sm font-bold ${register === creating ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  {label}
                </button>
              );
            })}
          </div>
          <form key={String(register)} onSubmit={submit} autoComplete="off">
            <fieldset disabled={busy} className="min-w-0 space-y-5">
              {register ? (
                <>
                  <ProfileFields />
                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <NewPinFields first />
                    <p className="text-xs leading-5 text-slate-500">다음 로그인에 사용할 번호예요. 다른 회원에게 알려주지 마세요.</p>
                  </div>
                </>
              ) : (
                <>
                  <label className="block text-sm font-semibold text-slate-700">
                    내 닉네임
                    <select required className={inputClass} value={memberId} onChange={e => choose(e.target.value)}>
                      <option value="">닉네임을 선택해 주세요</option>
                      {active.map(member => (
                        <option value={member.id} key={member.id}>{member.name}{member.role === 'ADMIN' && member.name !== '총무' ? ' · 총무' : ''}</option>
                      ))}
                    </select>
                  </label>
                  <div key={memberId} className="space-y-3">
                    <PinField name="pin" admin={admin} label={admin ? '총무 코드' : changeRequired ? '임시 PIN' : '개인 PIN'} />
                    {changeRequired ? (
                      <>
                        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">임시 PIN이 확인됐어요. 새 개인 PIN을 설정하면 로그인됩니다.</p>
                        <NewPinFields />
                      </>
                    ) : !admin && (
                      <p className="text-xs leading-5 text-slate-500">
                        명단에 있지만 PIN이 없거나 잊었다면 총무에게 임시 PIN을 요청하세요. 발급 후 24시간 동안 사용할 수 있어요.
                      </p>
                    )}
                  </div>
                </>
              )}
              {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
              <button type="submit" className={submitClass}>
                {busy ? '확인 중...' : register ? '등록하고 입장하기' : changeRequired ? 'PIN 설정하고 로그인' : '로그인'}
                <ChevronRight className="h-4 w-4" />
              </button>
            </fieldset>
          </form>
          <div className="text-center">
            <button type="button" disabled={busy} onClick={logoutAll}
              className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-slate-500 hover:text-slate-900">
              <LockKeyhole className="h-3.5 w-3.5" />모임 잠그기
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
