import path from 'node:path';
import { getSqliteDbPath } from './storage';
import { readTourKey } from './tour-key';
import { getTourCatalog, type TourCatalog as RawCatalog } from './tour-provider';
import { recommendationPlace } from './tour-themes';
import type { TourPlace } from './places';

export function tourDirectory() {
  return path.join(path.dirname(getSqliteDbPath()), 'tour');
}

async function rawCatalog() {
  const dir = tourDirectory();
  return getTourCatalog(await readTourKey(dir), dir);
}

export type TourCatalog = Omit<RawCatalog, 'places'> & { places: TourPlace[] };
const recommendations = new WeakMap<RawCatalog['places'], TourPlace[]>();

// Keep the full inventory on the server for polls created before curation.
// Only the curated spots and their Korean theme names go to the browser.
export async function tourCatalog(): Promise<TourCatalog> {
  const raw = await rawCatalog();
  if (!raw.places.length) return raw;
  let places = recommendations.get(raw.places);
  if (!places) {
    places = raw.places.map(recommendationPlace).filter((item): item is TourPlace => !!item);
    recommendations.set(raw.places, places);
  }
  if (!places.length) return { ...raw, status: 'error', reason: 'temporary', places, total: 0, loaded: 0 };
  return { ...raw, places, total: places.length, loaded: places.length };
}

export async function pollAttraction(label: string) {
  const raw = await rawCatalog();
  const matches = raw.places.filter(p => p.city + ' ' + p.spot === label);
  if (matches.length !== 1) return null;
  const { category: _, ...original } = matches[0];
  return recommendationPlace(matches[0]) ?? original;
}
