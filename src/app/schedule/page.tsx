'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Calendar as CalendarIcon,
  List,
  Plus,
  MapPin,
  ExternalLink,
  Calculator,
  Trash2,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useApp } from '@/components/AppContext';
import { EventDialog, type EventAction, type ScheduleEvent } from './EventDialog';

type Rsvp = { id: string; memberId: string; status: string; member: { name: string } };
type EventCard = ScheduleEvent & {
  rsvps: Rsvp[];
  previousRsvps: Rsvp[];
  transactions: { type: string; amount: number }[];
};

function mapLink(location: string | null) {
  if (!location || !/^https?:\/\//i.test(location)) return null;
  try {
    const url = new URL(location);
    if (url.username || url.password || url.port) return null;
    const allowed = ['map.kakao.com', 'm.map.kakao.com', 'place.map.kakao.com', 'kko.kakao.com',
      'map.naver.com', 'm.map.naver.com', 'place.naver.com', 'm.place.naver.com', 'naver.me'];
    return allowed.includes(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

export default function SchedulePage() {
  return <React.Suspense fallback={<p>일정을 불러오는 중…</p>}><Schedule /></React.Suspense>;
}

function Schedule() {
  const selectedId = useSearchParams().get('event');
  const selectedCard = useRef<HTMLDivElement>(null);
  const { currentMember, isAdmin, refreshBootstrap } = useApp();
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [events, setEvents] = useState<EventCard[]>([]);
  const selected = events.find(ev => ev.id === selectedId);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // 월간 캘린더 기준 연/월
  const [calDate, setCalDate] = useState(() => new Date());
  useEffect(() => {
    if (!selected?.startAt) return;
    setCalDate(new Date(selected.startAt));
    selectedCard.current?.scrollIntoView({ block: 'start' });
  }, [selectedId, selected?.startAt]);

  const [command, setCommand] = useState<EventAction | null>(null);
  const request = useRef<AbortController | null>(null);

  const fetchSchedule = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/schedule', { cache: 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!controller.signal.aborted) setEvents(data.events || []);
    } catch {
      if (controller.signal.aborted) return;
      setEvents([]);
      setLoadError('일정을 불러오지 못했습니다.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setCommand(null);
    setEvents([]);
    void fetchSchedule();
    return () => request.current?.abort();
  }, [fetchSchedule, isAdmin, currentMember?.id]);

  const refreshEvents = () => {
    setCommand(null);
    void fetchSchedule();
    void refreshBootstrap();
  };

  const handleSaved = (start?: Date) => {
    if (start) setCalDate(start);
    refreshEvents();
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('moim-schedule');
      channel.postMessage('changed');
      channel.close();
    }
  };

  const handleRsvp = async (eventId: string, status: 'ATTEND' | 'ABSENT' | 'MAYBE') => {
    if (!currentMember) return;
    await fetch('/api/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'rsvp',
        eventId,
        memberId: currentMember.id,
        status,
      }),
    });
    fetchSchedule();
  };

  // 월간 캘린더 날짜 배열 계산
  const calYear = calDate.getFullYear();
  const calMonth = calDate.getMonth();
  const firstDayOfWeek = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  const calendarCells: (number | null)[] = [
    ...Array.from({ length: firstDayOfWeek }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const getEventsOnDay = (day: number) =>
    events.filter((ev) => {
      const d = new Date(ev.startAt);
      return d.getFullYear() === calYear && d.getMonth() === calMonth && d.getDate() === day;
    });

  return (
    <div className="space-y-4">
      {/* 상단 세그먼트 탭: 일정표 vs 투표 */}
      <div className="flex bg-slate-200/80 p-1 rounded-2xl">
        <Link
          href="/schedule"
          className="flex-1 py-2 text-center text-xs font-extrabold rounded-xl bg-white text-slate-900 shadow-xs"
        >
          📅 모임 일정표
        </Link>
        <Link
          href="/polls"
          className="flex-1 py-2 text-center text-xs font-extrabold rounded-xl text-slate-500 hover:text-slate-900"
        >
          🗳️ 실시간 투표
        </Link>
      </div>

      {/* 뷰 전환 (리스트 뷰 / 캘린더 뷰) + 일정 등록 버튼 */}
      <div className="flex items-center justify-between">
        <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
          <button
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              viewMode === 'list' ? 'bg-slate-900 text-white' : 'text-slate-500'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>리스트 뷰</span>
          </button>
          <button
            onClick={() => setViewMode('calendar')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
              viewMode === 'calendar' ? 'bg-slate-900 text-white' : 'text-slate-500'
            }`}
          >
            <CalendarIcon className="w-3.5 h-3.5" />
            <span>월간 캘린더</span>
          </button>
        </div>

        <button
          onClick={() => setCommand({ action: 'create_event' })}
          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-slate-900 text-[#FEE500] text-xs font-extrabold shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>일정 등록</span>
        </button>
      </div>

      {/* 월간 캘린더 뷰 */}
      {viewMode === 'calendar' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <button
              onClick={() => setCalDate(new Date(calYear, calMonth - 1, 1))}
              className="p-1.5 rounded-xl hover:bg-slate-100"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h3 className="font-extrabold text-sm text-slate-900">
              {calYear}년 {calMonth + 1}월
            </h3>
            <button
              onClick={() => setCalDate(new Date(calYear, calMonth + 1, 1))}
              className="p-1.5 rounded-xl hover:bg-slate-100"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-400">
            <div className="text-rose-500">일</div>
            <div>월</div>
            <div>화</div>
            <div>수</div>
            <div>목</div>
            <div>금</div>
            <div className="text-sky-600">토</div>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {calendarCells.map((day, idx) => {
              if (!day) {
                return <div key={`empty-${idx}`} className="h-16 sm:h-24 lg:h-28 rounded-xl bg-slate-50/40" />;
              }
              const dayEvents = getEventsOnDay(day);
              return (
                <div
                  key={day}
                  className={`h-16 sm:h-24 lg:h-28 rounded-xl border p-1.5 sm:p-2 flex flex-col justify-between text-xs ${
                    dayEvents.length > 0
                      ? 'border-amber-300 bg-amber-50/60'
                      : 'border-slate-100 bg-white'
                  }`}
                >
                  <span className="font-bold text-slate-700 text-[11px] sm:text-xs">{day}</span>
                  <div className="space-y-1 overflow-hidden">
                    {dayEvents.map((ev) => (
                      <a
                        key={ev.id}
                        href={'#event-' + ev.id}
                        className="block px-1.5 py-0.5 rounded bg-slate-900 text-[#FEE500] text-[9px] sm:text-[11px] font-bold truncate"
                        title={[ev.title, ev.address].filter(Boolean).join(' · ')}
                      >
                        {ev.title}
                      </a>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 일정 상세 카드 리스트 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
        {events.map((ev) => {
          const rsvps = ev.rsvps || [];
          const attendList = rsvps.filter((r) => r.status === 'ATTEND');
          const absentList = rsvps.filter((r) => r.status === 'ABSENT');
          const maybeList = rsvps.filter((r) => r.status === 'MAYBE');
          const myRsvp = rsvps.find((r) => r.memberId === currentMember?.id)?.status;

          // 모임 지출 연동: 이 일정에 태그된 출금 내역 총합 및 참석자 1인당 평균 사용액 계산
          const expenseTxs = (ev.transactions || []).filter((t) => t.type === 'EXPENSE');
          const totalEventExpense = expenseTxs.reduce(
            (sum, t) => sum + Number(t.amount || 0),
            0
          );
          const attendeeCount = Math.max(attendList.length, 1);
          const perPersonCost = Math.round(totalEventExpense / attendeeCount);

          const locationLink = mapLink(ev.location);

          return (
            <div
              key={ev.id}
              id={'event-' + ev.id}
              ref={selectedId === ev.id ? selectedCard : undefined}
              className={'scroll-mt-24 min-w-0 bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3 target:ring-2 target:ring-amber-300' +
                (selectedId === ev.id ? ' ring-2 ring-amber-300' : '')}
            >
              <div>
                <span className="inline-block px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px] mb-1">
                  {new Date(ev.startAt).toLocaleString('ko-KR', {
                    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                  {ev.endAt && ' ~ ' + new Date(ev.endAt).toLocaleString('ko-KR', {
                    month: 'long', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </span>
                <h3 className="font-extrabold text-base text-slate-900 [overflow-wrap:anywhere]">{ev.title}</h3>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                  <a href={`/settlement?event=${ev.id}`} className="py-2 text-blue-700">교통비 · 사비 정산 →</a>
                  <div className="ml-auto flex gap-1.5">
                    <button type="button" aria-label={ev.title + ' 일정 수정'}
                      onClick={() => setCommand({ action: 'update_event', event: ev })}
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2.5 text-slate-700 hover:bg-slate-200">
                      <Pencil className="h-3.5 w-3.5" />수정
                    </button>
                    <button type="button" aria-label={ev.title + ' 일정 삭제'}
                      onClick={() => setCommand({ action: 'delete_event', event: ev })}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2.5 text-rose-700 hover:bg-rose-100">
                      <Trash2 className="h-3.5 w-3.5" />삭제
                    </button>
                  </div>
                </div>
              )}

              {ev.description && (
                <p className="whitespace-pre-wrap text-xs text-slate-600 leading-relaxed [overflow-wrap:anywhere]">{ev.description}</p>
              )}

              {(ev.location || ev.address) && (
                <div className="flex items-start gap-2 text-xs leading-5 text-slate-600 bg-slate-50 px-3 py-2 rounded-xl">
                  <MapPin className="mt-0.5 w-4 h-4 text-rose-500 shrink-0" />
                  <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                    {locationLink ? (
                      <a href={locationLink} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-sky-700 underline">
                        여행지 지도 링크 <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : ev.location && <p className="font-bold text-slate-800">{ev.location}</p>}
                    {ev.address && (
                      <div>
                        <p>{ev.address}</p>
                        <a href={'https://map.kakao.com/link/search/' + encodeURIComponent(ev.address)}
                          target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 py-1 font-bold text-blue-700">
                          카카오맵에서 보기 <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 참석 여부 (RSVP) 투표 버튼 */}
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => handleRsvp(ev.id, 'ATTEND')}
                    className={`py-2 rounded-xl text-xs font-extrabold border transition ${
                      myRsvp === 'ATTEND'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                    }`}
                  >
                    🙋 참석 ({attendList.length})
                  </button>
                  <button
                    onClick={() => handleRsvp(ev.id, 'ABSENT')}
                    className={`py-2 rounded-xl text-xs font-extrabold border transition ${
                      myRsvp === 'ABSENT'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50'
                    }`}
                  >
                    😢 불참 ({absentList.length})
                  </button>
                  <button
                    onClick={() => handleRsvp(ev.id, 'MAYBE')}
                    className={`py-2 rounded-xl text-xs font-extrabold border transition ${
                      myRsvp === 'MAYBE'
                        ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                    }`}
                  >
                    🤔 미정 ({maybeList.length})
                  </button>
                </div>

                {/* 상태별 멤버 명단 표시 */}
                <div className="bg-slate-50 rounded-xl p-3 text-[11px] space-y-1">
                  {ev.previousRsvps?.map((r) => (
                    <p className="text-slate-500" key={r.id}>
                      연결 전 응답 (집계 제외) · {r.member.name} ·{' '}
                      {r.status === 'ATTEND' ? '참석' : r.status === 'ABSENT' ? '불참' : '미정'}
                    </p>
                  ))}
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-emerald-700 shrink-0">참석:</span>
                    <span className="text-slate-700">
                      {attendList.length > 0
                        ? attendList.map((r) => r.member?.name).join(', ')
                        : '-'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-rose-600 shrink-0">불참:</span>
                    <span className="text-slate-700">
                      {absentList.length > 0
                        ? absentList.map((r) => r.member?.name).join(', ')
                        : '-'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-amber-600 shrink-0">미정:</span>
                    <span className="text-slate-700">
                      {maybeList.length > 0
                        ? maybeList.map((r) => r.member?.name).join(', ')
                        : '-'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 모임 지출 연동 요약 (이 모임 총 지출액 / 참석자 1인당 평균 사용액) */}
              {isAdmin && (
                <div className="rounded-xl bg-slate-900 text-white p-3 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Calculator className="w-4 h-4 text-[#FEE500]" />
                    <div>
                      <div className="text-[10px] text-slate-300">이 모임 연동 총 지출액</div>
                      <div className="font-extrabold text-sm">
                        ₩{totalEventExpense.toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-slate-300">
                      참석자({attendList.length}명) 1인당 평균
                    </div>
                    <div className="font-extrabold text-sm text-[#FEE500]">
                      ₩{(attendList.length > 0 ? perPersonCost : 0).toLocaleString()}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {loadError && (
          <div role="alert" className="rounded-2xl bg-white p-5 text-sm text-slate-700">
            {loadError}
            <button className="ml-2 font-bold text-blue-700" onClick={fetchSchedule}>다시 시도</button>
          </div>
        )}
        {!loading && !loadError && events.length === 0 && (
          <div className="bg-white rounded-2xl p-8 text-center text-xs text-slate-400">
            등록된 모임 일정이 없습니다. 우측 상단 버튼으로 새 일정을 등록해보세요!
          </div>
        )}
      </div>

      {command && (command.action === 'create_event' || isAdmin) && (
        <EventDialog command={command} onClose={() => setCommand(null)}
          onSaved={handleSaved} onRefresh={refreshEvents} />
      )}
    </div>
  );
}
