'use client';

import { useEffect, useState } from 'react';
import type { Destination } from '@/lib/destination-address';
import type { TourCatalog } from '@/lib/tour-catalog';
import type { TravelEvent } from '@/lib/trip';

type Recommendations = {
  events: Pick<TravelEvent, 'id' | 'title' | 'startAt' | 'location' | 'address'>[];
  ranked?: Destination[];
  myRegion: string;
  tour: TourCatalog;
};

// Device coordinates stay in this browser. Group rankings and the associated
// catalog arrive in the same snapshot without any other member's origin.
export function useRecommendations(mode: 'member' | 'planner') {
  const [data, setData] = useState<Recommendations>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    async function load() {
      try {
        const member = mode === 'member';
        const res = await fetch(member ? '/api/recommend?tour=1' : '/api/recommend/tour', {
          cache: 'no-store', signal,
        });
        if (!res.ok) throw new Error();
        const body = await res.json();
        if (signal.aborted) return;
        const result: Recommendations = member ? body : { tour: body, events: [], myRegion: '' };
        setData(result);
        setFailed(false);
        if (result.tour.status === 'loading') timer = window.setTimeout(load, 4000);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [mode, attempt]);

  return { data, failed, retry: () => { setFailed(false); setAttempt(n => n + 1); } };
}
