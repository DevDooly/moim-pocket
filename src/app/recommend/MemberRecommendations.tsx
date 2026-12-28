'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MapPin } from 'lucide-react';
import type { Destination } from '@/lib/destination-address';
import { regions, type OriginPoint } from '@/lib/places';
import type { TravelEvent } from '@/lib/trip';
import { useApp } from '@/components/AppContext';
import { RecommendationChoices } from '../settlement/RecommendationChoices';
import '../settlement/trip.css';

type Recommendations = {
  events: Pick<TravelEvent, 'id' | 'title' | 'startAt' | 'location' | 'address'>[];
  ranked?: Destination[];
  myRegion: string;
};

export function MemberRecommendations() {
  const { isAdmin } = useApp();
  const [data, setData] = useState<Recommendations>();
  const [origin, setOrigin] = useState<string | OriginPoint>('');
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch('/api/recommend', { cache: 'no-store', signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error();
        const result: Recommendations = await res.json();
        if (controller.signal.aborted) return;
        setData(result);
        setOrigin(result.ranked ? 'group' : result.myRegion);
      })
      .catch(() => { if (!controller.signal.aborted) setError('여행지 추천을 불러오지 못했어요.'); });
    return () => controller.abort();
  }, [attempt]);

  function locate() {
    const failed = () => {
      setLocating(false);
      setError('위치를 확인할 수 없어요. 출발 지역을 선택해 주세요.');
    };
    if (!navigator.geolocation) return failed();
    setError('');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setOrigin({ lat: +coords.latitude.toFixed(2), lng: +coords.longitude.toFixed(2), label: '내 현재 위치' });
      setLocating(false);
    }, failed, { timeout: 8000, maximumAge: 300000 });
  }

  if (!data) return error ? (
    <div className="trips"><section className="panel space-y-3">
      <p role="alert">{error}</p>
      <button onClick={() => retry(n => n + 1)}>다시 시도</button>
    </section></div>
  ) : <p role="status">여행지 추천을 불러오는 중…</p>;

  const visited = data.events.flatMap(e => [e.location || '', e.address || '']);
  return (
    <div className="trips grid lg:grid-cols-[1.35fr_1fr] gap-4 items-start">
      <section className="panel space-y-4">
        <h2><MapPin />여행지 추천</h2>
        <div className="rounded-xl bg-slate-50 p-3 space-y-2">
          <div className="flex flex-wrap gap-2 items-end">
            <label className="flex-1 basis-36">
              추천 기준
              <select value={typeof origin === 'string' ? origin : 'device'} disabled={locating}
                onChange={e => { setError(''); setOrigin(e.target.value); }}>
                {data.ranked && <option value="group">모임 전체 출발 지역</option>}
                <option value="">전국 · 출발지 없음</option>
                {typeof origin === 'object' && <option disabled value="device">내 현재 위치</option>}
                {regions.map(r => <option key={r} value={r}>{r}{r === data.myRegion && ' (내 출발지)'}</option>)}
              </select>
            </label>
            <button type="button" onClick={locate} disabled={locating}>{locating ? '확인 중…' : '내 현재 위치 사용'}</button>
          </div>
          <p>{origin === 'group'
            ? '출발 지역을 알 수 있는 회원들의 시·군을 기준으로 추천해요. 회원별 위치는 공개하지 않아요.'
            : '출발 지역을 바꿔도 내 정보는 그대로예요. 현재 위치는 이 화면에서만 사용해요.'}</p>
          {error && <p role="alert">{error}</p>}
        </div>
        <RecommendationChoices visited={visited} loading={false} ranked={origin === 'group' ? data.ranked : undefined}
          origins={origin && origin !== 'group' ? [origin] : []} />
        {isAdmin && <Link href="/settlement?tab=recommend">총무용 여행 일정 등록 →</Link>}
      </section>
      <section className="panel space-y-3">
        <h2>이전 여행지 · 모임 장소</h2>
        {!data.events.length && <p>장소가 있는 지난 일정이 없습니다.</p>}
        {data.events.map(event => (
          <div key={event.id} className="trip-line">
            <strong>{event.location || event.address}</strong>
            {event.location && event.address && event.location !== event.address && <p>{event.address}</p>}
            <p>{new Date(event.startAt).toLocaleDateString('ko-KR')} · {event.title}</p>
          </div>
        ))}
        <Link href="/polls">실시간 투표 보기 →</Link>
      </section>
    </div>
  );
}
