import path from 'node:path';
import { getSqliteDbPath } from './storage';
import { readTourKey } from './tour-key';
import { getTourCatalog } from './tour-provider';

export function tourDirectory() {
  return path.join(path.dirname(getSqliteDbPath()), 'tour');
}

export async function tourCatalog() {
  const dir = tourDirectory();
  return getTourCatalog(await readTourKey(dir), dir);
}

export type { TourCatalog } from './tour-provider';
