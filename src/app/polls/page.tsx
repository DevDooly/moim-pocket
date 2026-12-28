'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, Plus, CheckCircle2, Trash2, UserX, X, PlusCircle } from 'lucide-react';
import { useApp } from '@/components/AppContext';
import { EventDialog } from '../schedule/EventDialog';

type Member = { id: string; name: string };
type Vote = { memberId: string; member: Member };
type Option = { id: string; text: string; votes: Vote[]; previousVotes: Vote[] };
type Poll = {
  id: string;
  title: string;
  isClosed: boolean;
  closesAt: string | null;
  allowAddOption: boolean;
  allowMultiple: boolean;
  isTravel: boolean;
  scheduledEventId: string | null;
  winnerOptionIds: string[];
  options: Option[];
};
type PollAction =
  | { action: 'vote'; pollId: string; memberId: string; optionIds: string[] }
  | { action: 'add_option'; pollId: string; text: string }
  | { action: 'close_poll' | 'delete_poll'; pollId: string }
  | { action: 'create_poll'; title: string; options: string[]; allowMultiple: boolean; allowAddOption: boolean; isTravel: boolean; closesAt: string | null };

const scheduleLink = (eventId: string) => '/schedule?event=' + encodeURIComponent(eventId);

function TravelResult({ poll, disabled, onSaved, onRefresh }: {
  poll: Poll;
  disabled: boolean;
  onSaved: (eventId?: string) => void;
  onRefresh: () => void;
}) {
  const { isAdmin } = useApp();
  const [choice, setChoice] = useState('');
  const [registering, setRegistering] = useState<Option | null>(null);
  // Use the server's winners and counted votes only. Historical responses are separate.
  const winners = poll.options.filter(o => o.votes.length > 0 && poll.winnerOptionIds.includes(o.id));
  const tied = winners.length > 1;
  const selected = tied ? winners.find(o => o.id === choice) : winners[0];
  const canRegister = isAdmin && !poll.scheduledEventId && !!winners.length;
  return (
    <section aria-label="여행지 투표 결과"
      className="space-y-2 rounded-xl border border-teal-100 bg-teal-50 p-3 text-xs text-teal-950">
      {!winners.length ? (
        <p>모든 여행지가 0표로 마감되어 선정된 곳이 없습니다.</p>
      ) : (
        <>
          <h4 className="font-bold">{tied ? '공동 1위' : '최다 득표 여행지'}</h4>
          {tied && canRegister && <p>일정에 등록할 여행지를 한 곳 선택해 주세요.</p>}
          <ul className="space-y-1.5">
            {winners.map(option => {
              const result = <span className="flex flex-1 min-w-0 justify-between gap-3 text-sm font-bold">
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.text}</span>
                <span className="shrink-0">{option.votes.length}표</span>
              </span>;
              return (
                <li key={option.id}>
                  {tied && canRegister ? (
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-2.5">
                      <input type="radio" name={'winner-' + poll.id} disabled={disabled}
                        checked={choice === option.id} onChange={() => setChoice(option.id)}
                        className="accent-teal-700" />
                      {result}
                    </label>
                  ) : result}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {poll.scheduledEventId ? (
        <Link href={scheduleLink(poll.scheduledEventId)}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-2.5 font-bold text-teal-800">
          <CalendarDays size={15} />등록된 일정 보기
        </Link>
      ) : canRegister && (
        <button type="button" disabled={disabled || !selected || !!registering}
          onClick={() => selected && setRegistering(selected)}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-800 px-3 py-2.5 font-bold text-white disabled:opacity-50">
          <CalendarDays size={16} />여행 일정 등록
        </button>
      )}
      {canRegister && registering && (
        <div className="contents">
          <EventDialog key={registering.id}
            command={{ action: 'create_from_poll', pollId: poll.id, optionId: registering.id, place: registering.text }}
            onClose={() => setRegistering(null)}
            onRefresh={() => { setRegistering(null); onRefresh(); }}
            onSaved={(_, eventId) => { setRegistering(null); onSaved(eventId); }} />
        </div>
      )}
    </section>
  );
}

export default function PollsPage() {
  return <Suspense fallback={<p>투표를 불러오는 중…</p>}><Polls /></Suspense>;
}

function Polls() {
  const { currentMember, isAdmin } = useApp();
  const router = useRouter();
  const selectedId = useSearchParams().get('pollId');
  const selectedCard = useRef<HTMLDivElement>(null);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [activeMembers, setActiveMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [removed, setRemoved] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const scheduleChannel = useRef<BroadcastChannel | null>(null);
  const [newOptionInputs, setNewOptionInputs] = useState<Record<string, string>>({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [allowAddOption, setAllowAddOption] = useState(true);
  const [isTravel, setIsTravel] = useState(false);
  const [options, setOptions] = useState<string[]>(['', '']);

  const fetchPolls = useCallback(async () => {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch('/api/polls', { cache: 'no-store', signal: controller.signal });
      const data = await res.json();
      if (!res.ok) throw new Error();
      if (controller.signal.aborted) return;
      setPolls(data.polls);
      setActiveMembers(data.activeMembers);
      setLoadError('');
    } catch {
      if (reading.current === controller) setLoadError('투표 목록을 갱신하지 못했어요. 잠시 후 다시 시도합니다.');
    } finally {
      window.clearTimeout(timeout);
      if (reading.current === controller) {
        reading.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void fetchPolls();
    const refresh = () => {
      if (!document.hidden && !writing.current && !reading.current) void fetchPolls();
    };
    document.addEventListener('visibilitychange', refresh);
    if (typeof BroadcastChannel !== 'undefined') {
      scheduleChannel.current = new BroadcastChannel('moim-schedule');
      scheduleChannel.current.onmessage = refresh;
    }
    const timer = window.setInterval(refresh, 8000);
    return () => {
      scheduleChannel.current?.close();
      scheduleChannel.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      reading.current?.abort();
      reading.current = null;
    };
  }, [fetchPolls]);

  function handleScheduled(pollId: string, eventId?: string) {
    if (eventId) {
      reading.current?.abort();
      reading.current = null;
      setPolls(prev => prev.map(p => p.id === pollId ? { ...p, scheduledEventId: eventId } : p));
    } else {
      void fetchPolls();
    }
    scheduleChannel.current?.postMessage('changed');
    if (eventId) router.push(scheduleLink(eventId));
  }

  // A shared link or a new destination poll should land directly on the right card.
  // Don't scroll again on every live refresh.
  const selected = !!selectedId && polls.some(p => p.id === selectedId);
  useEffect(() => {
    if (selected) selectedCard.current?.scrollIntoView({ block: 'start' });
  }, [selectedId, selected]);

  async function save(body: PollAction) {
    if (writing.current) return;
    writing.current = true;
    reading.current?.abort();
    reading.current = null;
    setBusy(true);
    setError('');
    setRemoved(false);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const { signal } = controller;
      const res = body.action === 'delete_poll'
        ? await fetch('/api/polls?id=' + encodeURIComponent(body.pollId), { method: 'DELETE', signal })
        : await fetch('/api/polls', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
          });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || '투표를 처리하지 못했습니다.');
        return;
      }
      if (body.action === 'delete_poll') {
        setPolls(prev => prev.filter(p => p.id !== body.pollId));
        setRemoved(true);
        if (selectedId === body.pollId) router.replace('/polls', { scroll: false });
      }
      return data;
    } catch {
      setError('결과를 확인하지 못했어요. 투표 목록을 확인하고 다시 시도해 주세요.');
    } finally {
      window.clearTimeout(timeout);
      setDeleting(null);
      // A second multi-select click needs the last accepted vote as its starting point.
      await fetchPolls();
      setBusy(false);
      writing.current = false;
    }
  }

  const handleToggleOptionVote = (poll: Poll, optionId: string) => {
    if (!currentMember || poll.isClosed) return;
    const mine = poll.options.filter(o => o.votes.some(v => v.memberId === currentMember.id)).map(o => o.id);
    const optionIds = mine.includes(optionId)
      ? mine.filter(id => id !== optionId)
      : poll.allowMultiple ? [...mine, optionId] : [optionId];
    void save({ action: 'vote', pollId: poll.id, memberId: currentMember.id, optionIds });
  };

  const handleAddOption = async (pollId: string) => {
    const text = (newOptionInputs[pollId] || '').trim();
    if (text && await save({ action: 'add_option', pollId, text })) {
      setNewOptionInputs(prev => ({ ...prev, [pollId]: '' }));
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const validOptions = options.map(o => o.trim()).filter(Boolean);
    if (!title.trim() || validOptions.length < 2) {
      setError('투표 제목과 최소 2개 이상의 선택지를 입력해 주세요.');
      return;
    }

    const data = await save({
      action: 'create_poll', title, options: validOptions, allowMultiple, allowAddOption, isTravel,
      closesAt: closesAt ? new Date(closesAt).toISOString() : null,
    });
    if (data) {
      setShowCreateModal(false);
      setTitle('');
      setClosesAt('');
      setAllowMultiple(false);
      setAllowAddOption(true);
      setIsTravel(false);
      setOptions(['', '']);
      router.replace('/polls?pollId=' + encodeURIComponent(data.poll.id), { scroll: false });
    }
  };

  return (
    <div className="space-y-4">
      {/* 상단 세그먼트 탭: 일정표 vs 투표 */}
      <div className="flex bg-slate-200/80 p-1 rounded-2xl">
        <Link
          href="/schedule"
          className="flex-1 py-2 text-center text-xs font-extrabold rounded-xl text-slate-500 hover:text-slate-900"
        >
          📅 모임 일정표
        </Link>
        <Link
          href="/polls"
          className="flex-1 py-2 text-center text-xs font-extrabold rounded-xl bg-white text-slate-900 shadow-xs"
        >
          🗳️ 실시간 투표
        </Link>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-extrabold text-sm text-slate-900">모임 의사결정 투표</h2>
          <p className="text-[11px] text-slate-400">
            항목을 터치해 투표하고 미투표 멤버를 한눈에 확인하세요
          </p>
        </div>
        <button
          disabled={busy}
          onClick={() => { setDeleting(null); setError(''); setRemoved(false); setShowCreateModal(true); }}
          className="inline-flex shrink-0 items-center gap-1 px-3.5 py-2 rounded-xl bg-slate-900 text-[#FEE500] text-xs font-extrabold shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>새 투표 만들기</span>
        </button>
      </div>

      {loading && <p role="status" className="text-xs text-slate-600">투표를 불러오는 중…</p>}
      {loadError && <p role="alert" className="text-xs text-rose-700">{loadError}</p>}
      {!showCreateModal && error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      {removed && <p role="status" className="text-xs font-semibold text-emerald-700">투표를 삭제했습니다.</p>}
      {selectedId && !selected && !loading && !loadError && !removed && (
        <p role="status" className="text-xs text-slate-600">선택한 투표가 삭제됐거나 존재하지 않습니다.</p>
      )}

      {/* 투표 카드 리스트 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
        {polls.map((poll) => {
          const totalVotes = poll.options.reduce(
            (sum: number, opt) => sum + opt.votes.length,
            0
          );

          const votedMemberIds = new Set<string>();
          poll.options.forEach((opt) => {
            opt.votes.forEach((v) => votedMemberIds.add(v.memberId));
          });

          const nonVoters = activeMembers.filter((m) => !votedMemberIds.has(m.id));

          return (
            <div
              key={poll.id}
              ref={poll.id === selectedId ? selectedCard : undefined}
              className={`min-w-0 scroll-mt-20 rounded-2xl border bg-white p-4 shadow-xs space-y-3 break-words ${
                poll.id === selectedId ? 'border-amber-400 ring-2 ring-amber-200' : 'border-slate-200/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="flex items-center gap-1.5 flex-wrap mb-1">
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        poll.isClosed
                          ? 'bg-slate-200 text-slate-600'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {poll.isClosed ? '마감됨' : '진행중'}
                    </span>
                    {poll.isTravel && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800">여행지 투표</span>
                    )}
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {poll.allowMultiple ? '복수 선택 가능' : '단일 선택'}
                    </span>
                    {poll.closesAt && (
                      <span className="text-[10px] text-slate-400">
                        마감 {new Date(poll.closesAt).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    )}
                  </div>
                  <h3 className="font-extrabold text-base text-slate-900">{poll.title}</h3>
                </div>

                {isAdmin && deleting !== poll.id && (
                  <div className="flex items-center gap-1.5 ml-auto">
                    {!poll.isClosed && (
                      <button
                        type="button" disabled={busy}
                        onClick={() => {
                          if (confirm('이 투표를 마감하시겠습니까?')) void save({ action: 'close_poll', pollId: poll.id });
                        }}
                        className="px-2 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                      >
                        투표 마감
                      </button>
                    )}
                    <button
                      type="button" disabled={busy}
                      aria-label={poll.title + ' 투표 삭제'}
                      onClick={() => { setError(''); setRemoved(false); setDeleting(poll.id); }}
                      className="inline-flex items-center gap-1 px-2 py-2 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 text-[11px] font-bold"
                    >
                      <Trash2 className="w-3.5 h-3.5" />삭제
                    </button>
                  </div>
                )}
              </div>
              {isAdmin && deleting === poll.id && (
                <div role="group" aria-label="투표 삭제 확인"
                  onKeyDown={e => { if (e.key === 'Escape' && !busy) setDeleting(null); }}
                  className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-950">
                  <p className="font-bold">‘{poll.title}’ 투표를 삭제할까요?</p>
                  <p>선택지와 모든 투표 기록이 함께 삭제되며 복구할 수 없습니다.</p>
                  {poll.scheduledEventId && <p>이 투표로 등록한 여행 일정은 유지됩니다.</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" disabled={busy} onClick={() => setDeleting(null)}
                      className="px-3 py-2 rounded-lg font-bold bg-white text-slate-700">취소</button>
                    <button type="button" disabled={busy} onClick={() => void save({ action: 'delete_poll', pollId: poll.id })}
                      className="px-3 py-2 rounded-lg font-bold bg-rose-700 text-white disabled:opacity-50">
                      {busy ? '삭제 중…' : '영구 삭제'}
                    </button>
                  </div>
                </div>
              )}

              {poll.isTravel && poll.isClosed && (
                <TravelResult key={poll.scheduledEventId ?? poll.id} poll={poll} disabled={busy || deleting === poll.id}
                  onSaved={eventId => handleScheduled(poll.id, eventId)} onRefresh={fetchPolls} />
              )}

              {/* 선택지 & 실시간 퍼센트 바 차트 */}
              <div className="space-y-2">
                {poll.options.map((opt) => {
                  const count = opt.votes.length;
                  const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                  const isMyChoice = opt.votes.some(
                    (v) => v.memberId === currentMember?.id
                  );
                  const voterNames = opt.votes
                    .map((v) => v.member?.name)
                    .filter(Boolean);

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={poll.isClosed || busy || deleting === poll.id}
                      onClick={() => handleToggleOptionVote(poll, opt.id)}
                      className={`w-full text-left rounded-2xl p-3 border relative overflow-hidden transition ${
                        isMyChoice
                          ? 'border-slate-900 bg-amber-50/40'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div
                        className="absolute inset-y-0 left-0 bg-[#FEE500]/35 transition-all pointer-events-none"
                        style={{ width: `${pct}%` }}
                      />

                      <div className="relative flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              isMyChoice ? 'text-slate-900 fill-[#FEE500]' : 'text-slate-300'
                            }`}
                          />
                          <span className="font-bold text-xs text-slate-900">{opt.text}</span>
                        </div>
                        <span className="text-xs font-extrabold text-slate-900 shrink-0">
                          {count}표 ({pct}%)
                        </span>
                      </div>

                      {voterNames.length > 0 && (
                        <p className="relative text-[11px] text-slate-500 mt-1 pl-6">
                          투표자: {voterNames.join(', ')}
                        </p>
                      )}
                      {!!opt.previousVotes?.length && (
                        <p className="relative text-[11px] text-slate-500 mt-1 pl-6">
                          연결 전 응답 (집계 제외) · {opt.previousVotes.map((v) => v.member.name).join(', ')}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* 멤버의 선택지 추가 허용 시 입력창 */}
              {!poll.isClosed && poll.allowAddOption && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text" disabled={busy || deleting === poll.id}
                    value={newOptionInputs[poll.id] || ''}
                    onChange={(e) =>
                      setNewOptionInputs((prev) => ({
                        ...prev,
                        [poll.id]: e.target.value,
                      }))
                    }
                    placeholder="새로운 투표 선택지 직접 추가..."
                    className="min-w-0 flex-1 px-3 py-2 rounded-xl bg-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                  <button
                    type="button"
                    disabled={busy || deleting === poll.id || !newOptionInputs[poll.id]?.trim()}
                    onClick={() => handleAddOption(poll.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>항목 추가</span>
                  </button>
                </div>
              )}

              {/* 미투표자 명단 표시 (독촉용) */}
              <div className="rounded-xl bg-rose-50/70 border border-rose-100 px-3 py-2 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1.5 text-rose-800">
                  <UserX className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span className="font-extrabold shrink-0">
                    미투표 멤버 ({nonVoters.length}명):
                  </span>
                  <span className="font-medium">
                    {nonVoters.length > 0
                      ? nonVoters.map((m) => m.name).join(', ')
                      : '전원 투표 완료! 🎉'}
                  </span>
                </div>
              </div>
            </div>
          );
        })}

        {!loading && !loadError && polls.length === 0 && (
          <div className="bg-white rounded-2xl p-8 text-center text-xs text-slate-400">
            생성된 투표가 없습니다.
          </div>
        )}
      </div>

      {/* 새 투표 생성 모달 */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">새 투표 만들기</h3>
              <button
                disabled={busy} onClick={() => { setError(''); setShowCreateModal(false); }}
                aria-label="닫기" className="p-1 rounded-full hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleCreatePoll} className="space-y-3 text-xs">
              <fieldset disabled={busy} className="space-y-3 min-w-0">
                <div className="rounded-xl bg-teal-50 px-3 py-2.5">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-teal-900">
                    <input type="checkbox" checked={isTravel} onChange={e => setIsTravel(e.target.checked)}
                      className="accent-teal-700" />
                    여행지 투표
                  </label>
                  <p className="mt-1 pl-5 text-[11px] leading-4 text-teal-800">
                    마감 후 총무가 최다 득표 여행지를 일정에 등록할 수 있어요.
                  </p>
                </div>
                <div>
                  <label htmlFor="poll-title" className="block font-bold text-slate-600 mb-1">투표 질문 제목</label>
                  <input
                    id="poll-title" type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={isTravel ? '다음 여행지는 어디로 갈까요?' : '연말 모임 날짜는 언제가 좋을까요?'}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="poll-date" className="block font-bold text-slate-600 mb-1">마감 일시 (선택)</label>
                  <input
                    id="poll-date" type="datetime-local"
                    value={closesAt}
                    onChange={(e) => setClosesAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                <div className="space-y-2">
                  <p className="block font-bold text-slate-600">{isTravel ? '여행지 후보' : '선택지 목록'}</p>
                  {options.map((opt, idx) => (
                    <div key={idx} className="flex gap-1.5">
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const copy = [...options];
                          copy[idx] = e.target.value;
                          setOptions(copy);
                        }}
                        placeholder={`${isTravel ? '여행지' : '선택지'} ${idx + 1}`}
                        className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-slate-200"
                        required={idx < 2}
                      />
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                          className="px-2.5 rounded-xl bg-slate-100 text-slate-500"
                        >
                          삭제
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setOptions([...options, ''])}
                    className="w-full py-2 rounded-xl border border-dashed border-slate-300 text-slate-600 font-bold"
                  >
                    + 선택지 칸 추가
                  </button>
                </div>

                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowMultiple}
                      onChange={(e) => setAllowMultiple(e.target.checked)}
                      className="rounded text-slate-900"
                    />
                    <span className="font-semibold text-slate-700">복수 선택 허용</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowAddOption}
                      onChange={(e) => setAllowAddOption(e.target.checked)}
                      className="rounded text-slate-900"
                    />
                    <span className="font-semibold text-slate-700">
                      일반 멤버의 선택지 직접 추가 허용
                    </span>
                  </label>
                </div>

                {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    disabled={busy} onClick={() => { setError(''); setShowCreateModal(false); }}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-600 font-bold"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 rounded-xl bg-slate-900 text-[#FEE500] font-extrabold"
                  >
                    {busy ? '등록 중…' : '투표 시작하기'}
                  </button>
                </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
