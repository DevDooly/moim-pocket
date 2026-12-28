'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Save, X } from 'lucide-react';
import type { Member } from '@/components/AppContext';
import { type PrivateContact, ProfileError, ProfileFields, readProfile, submitClass } from '@/components/ProfileFields';

type RecordData = {
  member: Pick<Member, 'id' | 'name' | 'role' | 'isActive'>;
  contact: PrivateContact;
};

async function requestMember(id: string, signal: AbortSignal, body?: object): Promise<RecordData> {
  const base = '/api/settings/member';
  const response = await fetch(body ? base : base + '?id=' + encodeURIComponent(id), {
    signal, cache: 'no-store', method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.member?.id !== id || !data.contact) {
    throw new ProfileError(data?.error || '회원 정보를 확인하지 못했어요. 다시 시도해 주세요.', response.status);
  }
  return data;
}

export function MemberEditor({ member, onClose, onSaved, onDenied }: {
  member: Member;
  onClose: () => void;
  onSaved: (updated: RecordData['member']) => void;
  onDenied: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [record, setRecord] = useState<RecordData | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const element = dialog.current!;
    const overflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      element.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    setRecord(null);
    setError('');
    setReload(false);
    requestMember(member.id, request.signal).then(data => {
      if (!request.signal.aborted) setRecord(data);
    }).catch(err => {
      if (request.signal.aborted) return;
      if (err instanceof ProfileError && err.status === 403) return onDenied();
      setError(err instanceof ProfileError ? err.message : '회원 정보를 불러오지 못했어요.');
      setReload(true);
    });
    return () => request.abort();
  }, [member.id, revision, onDenied]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = controller.current?.signal;
    if (!record || saving || !signal || signal.aborted) return;
    setError('');
    setSaving(true);
    try {
      const updated = await requestMember(member.id, signal, {
        memberId: member.id,
        version: record.contact.version,
        expectedNickname: record.member.name,
        ...readProfile(new FormData(event.currentTarget)),
      });
      if (!signal.aborted) onSaved(updated.member);
    } catch (err) {
      if (signal.aborted) return;
      if (err instanceof ProfileError && err.status === 403) return onDenied();
      setError(err instanceof ProfileError ? err.message : '저장 결과를 확인할 수 없어요. 다시 불러와 확인해 주세요.');
      setReload(!(err instanceof ProfileError) || err.status === 409);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="member-editor-title"
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!saving) onClose();
      }}
      className="!m-auto max-h-none w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/55">
      <form className="flex max-h-[calc(100vh-2rem)] flex-col supports-[height:100dvh]:max-h-[calc(100dvh-2rem)]" onSubmit={save} autoComplete="off">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 sm:py-4">
          <div className="min-w-0">
            <h2 id="member-editor-title" className="text-lg font-extrabold">회원 정보 보기·수정</h2>
            <p className="truncate text-sm text-slate-600">{record?.member.name ?? member.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="회원 정보 닫기" disabled={saving}
            className="rounded-xl p-2 hover:bg-slate-100"><X size={21} /></button>
        </header>
        {record ? (
          // Keep scrolling on a normal flex item. Fieldset contents can overflow its box without scrolling.
          <div role="region" aria-label="회원 정보 입력란" tabIndex={0}
            className="min-h-0 flex-auto overflow-y-auto overscroll-contain bg-white p-4 sm:p-5">
            <fieldset className="min-w-0" disabled={saving}>
              <ProfileFields nickname={record.member.name} contact={record.contact} adminView />
            </fieldset>
          </div>
        ) : !error && <p role="status" className="p-5 text-sm">회원 정보를 불러오고 있어요…</p>}
        <footer className="shrink-0 space-y-3 border-t border-slate-100 bg-white p-3 sm:p-4">
          {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={saving}
              className="min-h-12 shrink-0 rounded-xl bg-slate-100 px-5 text-sm font-bold">닫기</button>
            {reload && <button type="button" onClick={() => setRevision(value => value + 1)} disabled={saving}
              className="min-h-12 shrink-0 rounded-xl bg-blue-50 px-3 text-sm font-bold text-blue-800">다시 불러오기</button>}
            {record && <button type="submit" className={submitClass} disabled={saving}>
              <Save size={16} />{saving ? '저장 중…' : '저장'}
            </button>}
          </div>
        </footer>
      </form>
    </dialog>
  );
}
