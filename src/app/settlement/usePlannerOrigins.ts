import { useEffect, useState } from 'react';
import { region, regions, type OriginPoint } from '@/lib/places';
import type { Person } from '@/lib/trip';

type Located = OriginPoint & { memberId: string };
type Override = Record<string, string | OriginPoint>;
type Lookup = Record<string, Located | null>;

function manualRegion(person: Person) {
  const name = person.contact?.region.trim();
  return name && regions.includes(name) ? name : '';
}

export function usePlannerOrigins(people: Person[], ids: string[]) {
  const [cache, setCache] = useState<Lookup>({});
  const [overrides, setOverrides] = useState<Override>({});
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState('');
  const selected = people.filter(p => ids.includes(p.id));
  // Only send selected member IDs. The server reads and sanitizes the stored address.
  const pending = selected.filter(p => !manualRegion(p) && p.contact?.address.trim()
    && !overrides[p.id] && !Object.hasOwn(cache, p.id)).map(p => p.id);
  const requestIds = JSON.stringify(pending);

  useEffect(() => {
    const targets: string[] = JSON.parse(requestIds);
    if (!targets.length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const next: Lookup = {};
      for (let i = 0; i < targets.length; i += 20) {
        const memberIds = targets.slice(i, i + 20);
        for (const id of memberIds) next[id] = null;
        try {
          const response = await fetch('/api/settlement/origins', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
            body: JSON.stringify({ memberIds }), signal: controller.signal,
          });
          if (response.ok) {
            const { origins }: { origins: Located[] } = await response.json();
            for (const point of origins) {
              if (memberIds.includes(point.memberId)) next[point.memberId] = point;
            }
          }
        } catch {
          // Offline or unrecognized addresses can still use a local city centre.
        }
        if (controller.signal.aborted) return;
      }
      setCache(prev => ({ ...prev, ...next }));
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [requestIds]);

  function resolve(p: Person) {
    return overrides[p.id] || manualRegion(p) || cache[p.id] || region(p.contact?.address || '');
  }
  function setOrigin(id: string, value: string | OriginPoint) {
    setOverrides(prev => ({ ...prev, [id]: value }));
    setMessage('');
  }
  function locateMe(id: string) {
    const fail = () => {
      setLocating(false);
      setMessage('현재 위치를 확인하지 못했어요. 출발 지역을 선택해 주세요.');
    };
    if (!navigator.geolocation) return fail();
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false);
      setOrigin(id, {
        label: '내 현재 위치', lat: +coords.latitude.toFixed(2), lng: +coords.longitude.toFixed(2),
      });
    }, fail, { timeout: 8000, maximumAge: 300000 });
  }

  const origins = selected.map(resolve).filter(Boolean);
  const missing = selected.filter(p => !pending.includes(p.id) && (!resolve(p) || overrides[p.id]));
  const partial = selected.some(p => cache[p.id] === null && !overrides[p.id]);
  return {
    origins, resolve, missing, overrides, setOrigin, locateMe, locating, message,
    loading: pending.length > 0, partial, retry: () => setCache(prev =>
      Object.fromEntries(Object.entries(prev).filter(([, value]) => value !== null))),
  };
}
