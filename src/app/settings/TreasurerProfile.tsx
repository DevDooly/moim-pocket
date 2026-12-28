'use client';

import { useState, type FormEvent } from 'react';
import { Link2, ShieldCheck } from 'lucide-react';
import { useApp, type Member } from '@/components/AppContext';
import {
  inputClass, NewPinFields, PinField, ProfileFields, readNewPin, readProfile, requestProfile, submitClass,
  type PrivateContact,
} from '@/components/ProfileFields';

export function TreasurerProfile({ members, linkedId }: { members: Member[]; linkedId: string | null }) {
  const { currentMember, reloadIdentity, disableAdmin } = useApp();
  const candidates = members.filter(m => m.role === 'MEMBER' && m.isActive && m.id !== linkedId);
  const [target, setTarget] = useState('');
  const [contact, setContact] = useState<PrivateContact | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function startRegistration() {
    setBusy(true);
    setError('');
    try {
      const data = await requestProfile<{member: Member; contact: PrivateContact}>();
      if (data.member.id !== currentMember?.id || data.member.role !== 'ADMIN') {
        await reloadIdentity();
        return;
      }
      setTarget('');
      setContact(data.contact);
    } catch {
      setError('내 정보를 불러오지 못했습니다. 잠시 후 다시 시도하세요.');
    } finally {
      setBusy(false);
    }
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    if (!event && !confirm('회원 연결을 끊으면 총무 계정과 개인 회원이 별도로 표시됩니다. 두 계정의 기록은 유지됩니다.')) return;
    const form = event?.currentTarget;
    const data = form && new FormData(form);
    setBusy(true);
    setError('');
    try {
      if (data && contact) {
        await requestProfile({ action: 'register_treasurer', ...readProfile(data), pin: readNewPin(data) });
      } else {
        const res = await fetch('/api/settings', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data ? { action: 'link_treasurer', memberId: target, pin: data.get('pin') }
            : { action: 'unlink_treasurer' }),
        });
        if (!res.ok) throw new Error((await res.json()).error || '연결을 변경하지 못했어요.');
      }
      form?.reset();
      await reloadIdentity();
    } catch (err) {
      setError(err instanceof Error ? err.message : '연결 상태를 확인하고 다시 시도하세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <h3 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
        <Link2 className="h-4 w-4" />총무 회원 연결
      </h3>
      {linkedId ? (
        <div className="space-y-2 rounded-xl bg-emerald-50 p-3 text-xs leading-5 text-emerald-950">
          <p className="flex items-center gap-1 font-bold"><ShieldCheck size={16} />{currentMember?.name}님과 연결됨</p>
          <p>총무 모드를 끄면 이 회원으로 계속 이용합니다. 회비·투표·여행에는 한 명으로 반영됩니다.</p>
          <button type="button" disabled={busy} className="rounded-lg bg-emerald-700 px-3 py-2 font-bold text-white"
            onClick={disableAdmin}>총무 모드 끄고 회원으로 전환</button>
        </div>
      ) : (
        <p className="text-xs leading-5 text-slate-600">
          총무로 로그인한 뒤에도 본인 닉네임으로 활동할 수 있어요. 이미 가입했다면 본인 회원을 선택하세요.
          개인 회원이 없다면 아래에서 새로 등록하세요.
        </p>
      )}
      <form onSubmit={save} autoComplete="off">
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {contact ? (
            <>
              <p className="rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">
                기존 총무의 내 정보를 불러왔습니다. 본인 정보를 확인한 후 회원으로 사용할 닉네임과 개인 PIN을 설정하세요.
              </p>
              <ProfileFields contact={contact} />
              <NewPinFields first />
              <button type="submit" className={submitClass}>{busy ? '확인 중…' : '내 회원 등록하고 연결'}</button>
            </>
          ) : candidates.length > 0 && (
            <>
              <label className="block text-sm font-semibold text-slate-700">
                {linkedId ? '연결할 회원 변경' : '총무 본인 회원 선택'}
                <select className={inputClass} value={target} required onChange={e => { setTarget(e.target.value); setError(''); }}>
                  <option value="">본인 닉네임 선택</option>
                  {candidates.map(m => <option value={m.id} key={m.id}>{m.name}</option>)}
                </select>
              </label>
              {target && <div className="space-y-2" key={target}>
                <PinField label="선택한 본인 회원의 개인 PIN" name="pin" />
                <p className="text-xs leading-5 text-slate-500">연결할 때 한 번만 확인합니다. 총무 모드를 다시 켤 때는 총무 코드가 필요합니다.</p>
                <button type="submit" className={submitClass}>{busy ? '확인 중…' : linkedId ? '연결 변경' : '내 회원 연결'}</button>
              </div>}
            </>
          )}
        </fieldset>
      </form>
      {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      {linkedId ? (
        <button type="button" disabled={busy} onClick={() => save()} className="text-xs font-bold text-slate-500 underline">회원 연결 끊기</button>
      ) : (
        <button type="button" className="text-sm font-bold text-blue-700" disabled={busy}
          onClick={contact ? () => {setContact(null);setError('');} : startRegistration}>
          {contact ? '등록 취소' : '내 회원 새로 등록하기'}
        </button>
      )}
    </section>
  );
}
