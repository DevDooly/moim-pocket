'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { HomeAddress } from '@/components/HomeAddress';
import { eventDestination } from '@/lib/trip';

export type ScheduleEvent = {
  id: string;
  title: string;
  startAt: string;
  endAt: string | null;
  location: string | null;
  address: string | null;
  description: string | null;
  revision?: string;
  isSettled?: boolean;
  settlementLocked?: boolean;
  hasPayments?: boolean;
};

export type EventAction =
  | { action: 'create_event'; event?: never }
  | { action: 'update_event' | 'delete_event'; event: ScheduleEvent };

function localTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

// The picker has minute precision. Keep the original seconds when editing other fields.
function toISO(value: string, original?: string | null) {
  if (!value) return null;
  return original && value === localTime(original) ? original : new Date(value).toISOString();
}

export function EventDialog({ command, onClose, onSaved, onRefresh }: {
  command: EventAction;
  onClose: () => void;
  onSaved: (start?: Date) => void;
  onRefresh: () => void;
}) {
  const { action, event } = command;
  const deleting = action === 'delete_event';
  const heading = deleting ? '일정 삭제' : event ? '일정 수정' : '새 모임 일정 등록';
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(event?.title ?? '');
  const [startAt, setStartAt] = useState(localTime(event?.startAt));
  const [endAt, setEndAt] = useState(localTime(event?.endAt));
  const [location, setLocation] = useState(event?.location ?? '');
  const [address, setAddress] = useState(event?.address ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const destination = eventDestination({ address, location });
  const changedDestination = event && destination !== eventDestination(event);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving || conflict) return;
    if (event && !event.revision) {
      setConflict(true);
      setError('최신 일정을 불러온 뒤 다시 시도해 주세요.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const target = event ? { id: event.id, revision: event.revision! } : undefined;
      const response = deleting
        ? await fetch('/api/schedule?' + new URLSearchParams(target), { method: 'DELETE' })
        : await fetch('/api/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action, ...target, title, location, address: address.trim() || null, description,
              startAt: toISO(startAt, event?.startAt),
              endAt: toISO(endAt, event?.endAt),
            }),
          });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) {
        if ([404, 409].includes(response.status)) setConflict(true);
        setError(result?.error || (deleting ? '일정을 삭제하지 못했습니다.' : '일정을 저장하지 못했습니다.'));
        return;
      }
      onSaved(deleting ? undefined : new Date(startAt));
    } catch {
      setError('처리 결과를 확인할 수 없습니다. 연결을 확인하고 목록을 새로고침해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="schedule-dialog-title"
      onCancel={e => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 shadow-2xl backdrop:bg-slate-900/60">
      <div className="mb-4 flex items-center justify-between">
        <h3 id="schedule-dialog-title" className="font-extrabold text-base text-slate-900">{heading}</h3>
        <button type="button" aria-label={heading + ' 닫기'} disabled={saving} onClick={onClose}
          className="rounded-full p-1 hover:bg-slate-100">
          <X className="h-5 w-5 text-slate-500" />
        </button>
      </div>

      <form onSubmit={submit} className="text-sm">
        <fieldset disabled={saving} className="space-y-3 min-w-0">
          {deleting ? (
            <div className="space-y-3 leading-6">
              <div>
                <p className="text-xs text-slate-500">{new Date(event.startAt).toLocaleString('ko-KR')}</p>
                <p className="mt-1 text-base font-bold [overflow-wrap:anywhere]">‘{event.title}’ 일정을 삭제할까요?</p>
              </div>
              <p className="rounded-xl bg-rose-50 p-3 text-rose-900">
                일정과 참석 응답을 삭제합니다.{' '}
                {event.isSettled && (event.hasPayments
                  ? '송금 완료 표시를 포함한 여행 정산 기록도 삭제됩니다. '
                  : event.settlementLocked ? '확정한 여행 정산 기록도 삭제됩니다. ' : '저장한 여행 정산 기록도 삭제됩니다. ')}
                삭제한 기록은 복구할 수 없습니다.
              </p>
              <p className="text-xs text-slate-600">장부 내역과 사진은 그대로 남고 일정 연결만 해제됩니다.</p>
            </div>
          ) : <>
            <div>
              <label htmlFor="event-title" className="block font-bold text-slate-600 mb-1">일정 제목</label>
              <input
                id="event-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="여름 가평 글램핑 여행"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                required
              />
            </div>

            <div className="grid gap-3">
              <div className="min-w-0">
                <label htmlFor="event-start" className="block font-bold text-slate-600 mb-1">시작 일시</label>
                <input
                  id="event-start"
                  type="datetime-local"
                  value={startAt}
                  onChange={(e) => setStartAt(e.target.value)}
                  className="min-w-0 w-full px-3 py-2 rounded-xl border border-slate-200"
                  required
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="event-end" className="block font-bold text-slate-600 mb-1">종료 일시 (선택)</label>
                <input
                  id="event-end"
                  type="datetime-local"
                  min={startAt || undefined}
                  value={endAt}
                  onChange={(e) => setEndAt(e.target.value)}
                  className="min-w-0 w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>

            <div>
              <label htmlFor="event-location" className="block font-bold text-slate-600 mb-1">
                여행지 (선택)
              </label>
              <input
                id="event-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="장소 이름 또는 네이버·카카오 지도 링크"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>

            <HomeAddress value={address} onChange={setAddress} purpose="destination" place={location} />
            {changedDestination && (
              <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-950">
                {event.hasPayments ? (
                  <>송금 완료 표시가 있어 정산의 도착지만 바뀝니다. 확정 금액과 지급 기록은 그대로 유지됩니다.</>
                ) : (
                  <>
                    {event.settlementLocked && <strong>정산 도착지가 바뀌면 확정이 해제됩니다. </strong>}
                    {destination ? '새 도착지가 정산에 반영됩니다.' : '정산에서 도착지가 지워집니다.'}
                    {event.isSettled && (destination
                      ? ' 지도에서 계산한 주행거리는 다시 조회하며 직접 입력한 거리는 유지합니다.'
                      : ' 직접 입력한 거리는 유지하며 지도에서 계산한 거리는 지워집니다.')}
                  </>
                )}
              </p>
            )}

            <div>
              <label htmlFor="event-description" className="block font-bold text-slate-600 mb-1">상세 설명</label>
              <textarea
                id="event-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="준비물, 회비 지원 안내 등"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </>}

          {error && <p role="alert" className="text-sm font-medium text-rose-700">{error}</p>}
          {conflict && <p className="text-xs text-slate-600">목록을 새로고침한 후 최신 일정을 확인해 주세요.</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-600 font-bold">
              취소
            </button>
            {conflict ? (
              <button type="button" onClick={onRefresh}
                className="flex-1 py-2.5 rounded-xl bg-slate-900 text-white font-extrabold">
                목록 새로고침
              </button>
            ) : (
              <button type="submit"
                className={'flex-1 py-2.5 rounded-xl font-extrabold ' +
                  (deleting ? 'bg-rose-600 text-white' : 'bg-slate-900 text-[#FEE500]')}>
                {deleting ? (saving ? '삭제 중…' : '영구 삭제')
                  : saving ? '저장 중…' : event ? '수정 저장' : '등록하기'}
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
