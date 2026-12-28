'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, RefreshCw, Save, UserRound } from 'lucide-react';
import { useApp } from '@/components/AppContext';
import { TreasurerMode } from '@/components/TreasurerMode';
import {
  NewPinFields, PinField, ProfileError, ProfileFields, type PrivateContact,
  readNewPin, readProfile, requestProfile, submitClass,
} from '@/components/ProfileFields';

type MyProfile = {
  member: { id: string; name: string; role: string };
  contact: PrivateContact;
};
type Section = 'profile' | 'pin';
type Notice = { section: Section; text: string; success?: boolean; refresh?: boolean };

export default function ProfilePage() {
  const { currentMember } = useApp();
  return currentMember && <MyDetails key={currentMember.id} memberId={currentMember.id} />;
}

function MyDetails({ memberId }: { memberId: string }) {
  const { reloadIdentity } = useApp();
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<Section | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    requestProfile<MyProfile>(undefined, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (data.member.id !== memberId) throw new ProfileError('로그인한 회원이 바뀌었어요.', 403);
      setProfile(data);
    }).catch(err => {
      if (controller.signal.aborted) return;
      setProfile(null);
      setFailed(true);
      if (err instanceof ProfileError && [401, 403].includes(err.status)) {
        void reloadIdentity().catch(() => {});
      }
    });
    return () => controller.abort();
  }, [memberId, refresh, reloadIdentity]);

  function reload() {
    setProfile(null);
    setRefresh(n => n + 1);
  }

  async function submit(event: FormEvent<HTMLFormElement>, section: Section) {
    event.preventDefault();
    if (!profile || saving) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setSaving(section);
    setNotice(null);
    try {
      if (section === 'pin') {
        const oldPin = data.get('oldPin');
        const pin = readNewPin(data);
        if (pin === oldPin) throw new ProfileError('기존과 다른 개인 PIN을 입력해 주세요.');
        await requestProfile({ action: 'change_pin', expectedMemberId: memberId, oldPin, pin });
        form.reset();
        setNotice({ section, success: true, text: '개인 PIN을 변경했어요. 다음 로그인부터 새 번호를 사용하세요.' });
      } else {
        await requestProfile({
          action: 'update', expectedMemberId: memberId,
          ...readProfile(data), version: profile.contact?.version ?? 0,
        });
        setNotice({ section, success: true, text: '내 정보를 저장했어요.' });
        reload();
      }
      await reloadIdentity().catch(() => {
        setNotice({ section, text: '저장은 완료했지만 화면을 갱신하지 못했어요. 새로고침해 주세요.' });
      });
    } catch (err) {
      const status = err instanceof ProfileError ? err.status : 0;
      const text = err instanceof ProfileError ? err.message : '서버 연결을 확인하고 다시 시도해 주세요.';
      if (status === 403 || (section === 'profile' && status === 401)) {
        setProfile(null);
        setFailed(true);
        await reloadIdentity().catch(() => {});
      } else {
        setNotice({ section, text, refresh: status === 409 });
      }
    } finally {
      setSaving(null);
    }
  }

  function feedback(section: Section) {
    if (!notice || notice.section !== section) return null;
    return (
      <div role={notice.success ? 'status' : 'alert'}
        className={`rounded-xl p-3 text-sm ${notice.success ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-700'}`}>
        {notice.text}
        {notice.refresh && (
          <button type="button" className="mt-2 block font-bold underline" onClick={() => { setNotice(null); reload(); }}>
            작성 중인 내용을 버리고 다시 불러오기
          </button>
        )}
      </div>
    );
  }

  if (!profile) return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
      {failed ? (
        <>
          <p role="alert">내 정보를 불러오지 못했어요. 로그인 상태와 연결을 확인해 주세요.</p>
          <button className="mt-4 inline-flex items-center gap-2 font-bold" type="button" onClick={reload}>
            <RefreshCw className="h-4 w-4" />다시 시도
          </button>
        </>
      ) : <p role="status">내 정보를 불러오는 중...</p>}
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#FEE500]"><UserRound className="h-6 w-6" /></div>
        <div>
          <h1 className="text-xl font-extrabold">내 정보</h1>
          <p className="text-xs text-slate-500">닉네임과 정산에 사용할 정보를 관리하세요.</p>
        </div>
      </header>
      <TreasurerMode />
      {notice?.success && feedback('profile')}
      <form autoComplete="off" onSubmit={e => submit(e, 'profile')} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <fieldset disabled={!!saving} className="min-w-0 space-y-5">
          <ProfileFields nickname={profile.member.name} contact={profile.contact} />
          {!notice?.success && feedback('profile')}
          <button type="submit" className={submitClass}>
            <Save className="h-4 w-4" />{saving === 'profile' ? '저장 중...' : '내 정보 저장'}
          </button>
        </fieldset>
      </form>
      {profile.member.role !== 'ADMIN' && (
        <form autoComplete="off" onSubmit={e => submit(e, 'pin')} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <fieldset disabled={!!saving} className="min-w-0 space-y-4">
            <h2 className="flex items-center gap-2 font-extrabold"><KeyRound className="h-5 w-5" />개인 PIN 변경</h2>
            <PinField name="oldPin" label="현재 개인 PIN" />
            <NewPinFields />
            {feedback('pin')}
            <button type="submit" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold hover:bg-slate-50 disabled:opacity-60">
              {saving === 'pin' ? '변경 중...' : '개인 PIN 변경'}
            </button>
          </fieldset>
        </form>
      )}
    </div>
  );
}
