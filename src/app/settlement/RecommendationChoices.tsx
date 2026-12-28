'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ListOrdered, Shuffle, Vote, X } from 'lucide-react';
import type { Destination } from '@/lib/destination-address';
import type { TourCatalog } from '@/lib/tour-catalog';
import {
  defaultPlaceCount, nationalSuggestions, nationalTour, randomSuggestions, randomTour,
  suggest, suggestTour, type OriginPoint,
} from '@/lib/places';

type Props = {
  tour?: TourCatalog;
  failed: boolean;
  retry: () => void;
  origins: (string | OriginPoint)[];
  visited: string[];
  loading: boolean;
  ranked?: Destination[];
  onSelect?: (choice: Destination) => void;
  selectedPlace?: string;
  lookingUp?: boolean;
  unsaved?: boolean;
};

const placeName = (c: Destination) => c.city + ' ' + c.spot;

function CatalogStatus({ tour, failed, retry }: Pick<Props, 'tour' | 'failed' | 'retry'>) {
  const count = tour?.places.length ?? 0;
  const reason = failed ? '목록을 불러오지 못했어요.'
    : tour?.status === 'loading' ? '전국 관광지를 불러오고 있어요' +
      (tour.total ? ' (' + tour.loaded.toLocaleString('ko-KR') + ' / ' + tour.total.toLocaleString('ko-KR') + ')' : '…')
    : tour?.status === 'unconfigured' ? 'TourAPI 인증키 등록 대기 중'
    : tour?.reason === 'auth' ? 'TourAPI 인증키와 활용 승인을 확인해 주세요.'
    : tour?.reason === 'quota' ? 'TourAPI 일일 요청 한도에 도달했어요.'
    : tour?.status === 'error' ? '관광공사에서 목록을 받지 못했어요.'
    : tour?.status === 'stale' ? '마지막으로 저장한 목록을 사용하고 있어요.' : '';
  if (!tour && !failed) return <p role="status">전국 관광지 목록 확인 중…</p>;
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2" role="status">
      <div>
        <div className="text-xs font-semibold text-slate-700">
          {count ? <><a href="https://www.data.go.kr/data/15101578/openapi.do" target="_blank"
            rel="noreferrer">한국관광공사 TourAPI</a> · 전국 관광지 {count.toLocaleString('ko-KR')}곳</>
            : <>기본 명소 {defaultPlaceCount}곳</>}
        </div>
        {tour?.updatedAt && !!count && <p>{new Date(tour.updatedAt).toLocaleDateString('ko-KR')} 기준</p>}
        {reason && <p>{reason}</p>}
      </div>
      {(failed || tour?.status === 'error' || tour?.status === 'stale') &&
        <button type="button" className="shrink-0" onClick={retry}>다시 확인</button>}
    </div>
  );
}

export function RecommendationChoices({
  tour, failed, retry, origins, visited, loading, ranked, onSelect, selectedPlace, lookingUp, unsaved,
}: Props) {
  const router = useRouter();
  const [selection, setDraw] = useState<{ items: Destination[]; version: number | null }>();
  const version = tour?.updatedAt ?? null;
  const draw = selection?.version === version ? selection.items : undefined;
  const [options, setOptions] = useState<string[]>([]);
  const [title, setTitle] = useState('다음 여행지는 어디로 갈까요?');
  const [allowMultiple, setMultiple] = useState(false);
  const [allowAddOption, setAddOption] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const checking = !tour && !failed;
  const waiting = checking || (!draw && loading);
  const places = tour?.places;
  const choices = useMemo<(Destination & { average?: number; max?: number })[]>(() => {
    if (draw) return draw;
    if (!places?.length) return ranked ?? (origins.length ? suggest(origins, visited) : nationalSuggestions(visited));
    if (ranked) return ranked.map(c => places.find(p => placeName(p) === placeName(c)) ?? c);
    return origins.length ? suggestTour(places, origins, visited) : nationalTour(places, visited);
  }, [places, draw, ranked, origins, visited]);
  const remaining = choices.map(placeName).filter(name => !options.includes(name));

  // The first sync can finish while someone is already choosing poll options.
  // Keep the mode and checked names, and replace the provisional random list.
  useEffect(() => {
    if (selection && selection.version !== version && places?.length) {
      setDraw({ version, items: randomTour(places, visited) });
    }
  }, [selection, version, places, visited]);

  function redraw() {
    const items = places?.length
      ? randomTour(places, visited, draw?.map(c => c.id || ''))
      : randomSuggestions(visited, draw?.map(c => c.city));
    setDraw({ items, version });
  }

  function remove(name: string) {
    setOptions(prev => prev.filter(item => item !== name));
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || options.length < 2 || !title.trim()) return;
    if (unsaved && !confirm('저장하지 않은 정산 변경 사항이 사라집니다. 투표를 등록하고 이동할까요?')) return;
    setBusy(true);
    setError('');
    try {
      // Publish only public place names. Never include the selection's origins or distances.
      const response = await fetch('/api/polls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_poll', isTravel: true, title: title.trim(), options, allowMultiple, allowAddOption,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.poll?.id) {
        setError(result.error || '투표를 등록하지 못했어요. 다시 시도해 주세요.');
        setBusy(false);
        return;
      }
      router.push('/polls?pollId=' + encodeURIComponent(result.poll.id));
    } catch {
      setError('등록 결과를 확인할 수 없어요. 다시 등록하기 전에 실시간 투표 목록을 확인해 주세요.');
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <CatalogStatus tour={tour} failed={failed} retry={retry} />
      <div role="group" aria-label="추천 방식" className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={!draw} className={!draw ? 'dark' : ''} onClick={() => setDraw(undefined)}>
          <ListOrdered className="mr-1 inline" size={16} />거리순
        </button>
        <button type="button" disabled={checking} aria-pressed={!!draw} className={draw ? 'dark' : ''} onClick={() => !draw && redraw()}>
          <Shuffle className="mr-1 inline" size={16} />국내 랜덤
        </button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p role="status">
          {checking ? '' : draw ? '이전 여행지를 제외하고 전국에서 무작위로 뽑았어요.'
            : waiting ? '출발지를 확인하고 있어요…'
            : ranked || origins.length > 1 ? places?.length
              ? '평균 직선거리가 가까운 순서예요. 같으면 최장 거리가 짧은 곳이 먼저예요.'
              : '평균 거리와 가장 먼 사람의 거리를 함께 고려했어요.'
            : origins.length ? '출발지에서 직선거리가 가까운 순서예요.'
            : '출발지가 없어 전국의 여행지를 골고루 보여드려요.'}
        </p>
        {draw && draw.length > 1 && (
          <button type="button" className="shrink-0" onClick={redraw}>다시 뽑기</button>
        )}
      </div>
      {!waiting && !choices.length && <p>이전 여행지를 제외하면 추천할 곳이 없어요.</p>}
      {!waiting && !!choices.length && (
        <div className="flex items-center justify-between gap-2">
          <p>투표에 넣을 곳을 체크하세요.{onSelect && ' ‘선택’을 누르면 일정에 입력돼요.'}</p>
          <button type="button" disabled={busy || !remaining.length} className="shrink-0"
            onClick={() => setOptions([...options, ...remaining])}>목록 모두 담기</button>
        </div>
      )}
      {!waiting && choices.map(c => {
        const name = placeName(c);
        const chosen = options.includes(name);
        return (
          <div className="flex items-center justify-between gap-2 border-t pt-3" key={name}>
            <div className="min-w-0">
              <label className="cursor-pointer py-1">
                <input type="checkbox" aria-label={name + ' 투표 후보'} checked={chosen} disabled={busy}
                  onChange={() => chosen ? remove(name) : setOptions([...options, name])} />
                <strong className="break-words text-sm text-slate-900">{c.city} · {c.spot}</strong>
              </label>
              {c.address && <p className="break-words">{c.address}</p>}
              {!ranked && c.average !== undefined && (
                <p>{origins.length > 1 ? '평균 ' : ''}편도 직선거리 약 {c.average} km{origins.length > 1 && ' · 최장 ' + c.max + ' km'}</p>
              )}
              <a href={'https://map.naver.com/p/search/' + encodeURIComponent(name)}
                target="_blank" rel="noreferrer">지도 보기 ↗</a>
            </div>
            {onSelect && (
              <button type="button" className="shrink-0" disabled={lookingUp && selectedPlace === name}
                onClick={() => onSelect(c)}>
                {selectedPlace !== name ? '선택' : lookingUp ? '조회 중…' : '선택됨'}
              </button>
            )}
          </div>
        );
      })}
      <form className="space-y-3 rounded-2xl border border-teal-100 bg-teal-50/60 p-3" onSubmit={publish}>
        <div className="flex items-center gap-2">
          <Vote className="text-teal-700" size={18} />
          <strong>실시간 투표</strong>
          <span className="badge" aria-live="polite">후보 {options.length}곳</span>
        </div>
        {options.length < 2 && <p>여행지를 2곳 이상 담아 주세요. 다시 뽑아도 담아 둔 후보는 유지돼요.</p>}
        {!!options.length && (
          <div className="flex flex-wrap gap-2 [&>button]:max-w-full [&>button]:break-words">
            {options.map(name => (
              <button key={name} type="button" aria-label={name + ' 후보 제외'} disabled={busy}
                onClick={() => remove(name)}>
                {name} <X className="inline" size={14} />
              </button>
            ))}
          </div>
        )}
        {options.length >= 2 && (
          <>
            <label>
              투표 제목
              <input required value={title} disabled={busy} onChange={e => setTitle(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-3">
              <label>
                <input type="checkbox" checked={allowMultiple} disabled={busy}
                  onChange={e => setMultiple(e.target.checked)} />복수 선택
              </label>
              <label>
                <input type="checkbox" checked={allowAddOption} disabled={busy}
                  onChange={e => setAddOption(e.target.checked)} />회원의 후보 추가 허용
              </label>
            </div>
          </>
        )}
        {error && <div className="text-xs font-bold text-rose-700" role="alert">{error}</div>}
        <button type="submit" className="primary w-full" disabled={busy || !title.trim() || options.length < 2}>
          {busy ? '등록 중…' : '실시간 투표 등록'}
        </button>
      </form>
    </div>
  );
}
