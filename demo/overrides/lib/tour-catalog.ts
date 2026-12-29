import * as offline from './offline-tour';
import { lookup } from './travel-services';
import type { TourPlace } from './places';
import type { TourCatalog } from './offline-tour';

export type { TourCatalog };

// Cache only the public catalogue. Group ranks and addresses are never cached here.
let recent: { until: number; data: TourCatalog } | undefined;

export async function tourCatalog(): Promise<TourCatalog> {
  if (recent && recent.until > Date.now()) return recent.data;
  const remote = await lookup<TourCatalog>({ action: 'catalog' }).catch(() => null);
  if (remote?.places?.length) {
    recent = { until: Date.now() + 300_000, data: remote };
    return remote;
  }
  return recent?.data ?? offline.tourCatalog();
}

export async function pollAttraction(label: string) {
  const { places } = await tourCatalog();
  const matches = places.filter(p => p.city + ' ' + p.spot === label);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) return null;
  const result = await lookup<{ place: TourPlace | null }>({ action: 'attraction', label })
    .catch(() => null);
  return result ? result.place : offline.pollAttraction(label);
}
