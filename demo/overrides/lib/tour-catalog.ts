import snapshot from './attractions.json' with { type: 'json' };
import type { TourPlace } from './places';
import type { TourCatalog as RawCatalog } from './tour-provider';

export type TourCatalog = Omit<RawCatalog, 'places'> & { places: TourPlace[] };

// A public, prefiltered TourAPI snapshot keeps the demo independent of production credentials.
export async function tourCatalog(): Promise<TourCatalog> {
  const { places, updatedAt } = snapshot;
  return { status: 'ready', places, updatedAt, total: places.length, loaded: places.length };
}

export async function pollAttraction(label: string) {
  const matches = snapshot.places.filter(p => p.city + ' ' + p.spot === label);
  return matches.length === 1 ? matches[0] : null;
}
