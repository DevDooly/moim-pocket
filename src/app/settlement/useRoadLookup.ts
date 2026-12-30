import { useEffect, useRef, useState } from 'react';
import { Person, Rider, Road, roadRequest, roadSchema } from '@/lib/trip';
import { vehicleTollClass } from '@/lib/vehicles';

// Queue drivers so that a group lookup does not burst the provider's quota.
export function useRoadLookup(
  enabled: boolean,
  people: Person[],
  apply: (memberId: string, road: Road) => void,
) {
  const pending = useRef(new Map<string, AbortController>());
  const tail = useRef(Promise.resolve());
  const [status, setStatus] = useState<Record<string, string>>({});
  const loading = 'pending';

  useEffect(() => {
    const tasks = pending.current;
    return () => {
      tasks.forEach((controller) => controller.abort());
      tasks.clear();
    };
  }, []);

  function reset(id?: string) {
    if (!id) {
      pending.current.forEach((controller) => controller.abort());
      pending.current.clear();
      setStatus({});
    } else {
      pending.current.get(id)?.abort();
      pending.current.delete(id);
      setStatus((s) => ({ ...s, [id]: '' }));
    }
  }

  function lookup(destination: string, rider: Rider, force = false) {
    const id = rider.memberId;
    if (!enabled || rider.mode !== '자차' || (!force && rider.road) || pending.current.has(id)) return;
    const originTag = people.find((p) => p.id === id)?.originTag;
    const input = roadRequest.safeParse({
      memberId: id,
      originTag,
      destination,
      waypoints: rider.waypoints ?? [],
      tollClass: vehicleTollClass(rider),
    });
    if (!input.success) return;

    const controller = new AbortController();
    const signal = controller.signal;
    pending.current.set(id, controller);
    setStatus((s) => ({ ...s, [id]: loading }));
    tail.current = tail.current.then(async () => {
      if (signal.aborted) return;
      let error = '';
      try {
        const res = await fetch('/api/settlement/road', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(input.data),
          signal,
        });
        const body = await res.json();
        if (!res.ok) error = body.error || '왕복 거리와 통행료를 조회하지 못했습니다.';
        else if (!signal.aborted) {
          const road = roadSchema.parse(body.road);
          if ((road.tollClass ?? 'standard') !== input.data.tollClass) error = '차종별 통행료를 다시 조회하세요.';
          else apply(id, road);
        }
      } catch {
        error = '왕복 거리와 통행료를 조회하지 못했습니다. 연결 상태를 확인하고 다시 시도하세요.';
      } finally {
        if (!signal.aborted) {
          pending.current.delete(id);
          setStatus((s) => ({ ...s, [id]: error }));
        }
      }
    });
  }

  return {
    lookup,
    reset,
    count: Object.values(status).filter((s) => s === loading).length,
    calculating: (id: string) => status[id] === loading,
    error: (id: string) => (status[id] === loading ? '' : status[id] || ''),
  };
}
