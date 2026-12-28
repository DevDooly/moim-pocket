import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { normalizeTourRegion } from './tour-region.mjs';
import type { TourPlace } from './places';

// Server only. The catalogue is public and identical for all members. Never send
// departure points, trip history or addresses to TourAPI.
const endpoint = 'https://apis.data.go.kr/B551011/KorService2/areaBasedList2';
const day = 24 * 60 * 60 * 1000;
const pageSize = 500;

type Reason = 'auth' | 'quota' | 'temporary';
type CatalogEntry = TourPlace & { category?: string };
export type TourCatalog = {
  status: 'unconfigured' | 'loading' | 'ready' | 'stale' | 'error';
  places: CatalogEntry[];
  updatedAt: number | null;
  loaded: number;
  total: number;
  reason?: Reason;
};

const text = z.string().trim().min(1).max(250).refine(s => !/[\p{Cc}\p{Cs}]|:\/\//u.test(s));
const place = z.object({
  id: z.string().regex(/^\d+$/),
  city: text, spot: text, address: text,
  category: z.string().regex(/^[A-Z]{2}\d{6}$/).optional(),
  lat: z.number().min(32).max(39),
  lng: z.number().min(124).max(132),
});
const snapshot = z.object({
  updatedAt: z.number().int().positive().refine(value => value <= Date.now()),
  places: z.array(place).nonempty(),
});

function clean(value: unknown) {
  if (typeof value !== 'string') return '';
  return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ').trim();
}

function cityOf(address: string) {
  const [province, district] = normalizeTourRegion(address).split(' ');
  const short = province.replace(/^(충청|전라|경상)(남|북)도$/, (_, name, part) => name[0] + part).slice(0, 2);
  return /^[가-힣]+[시군구]$/.test(district) ? short + ' ' + district : short;
}

function parsePlace(raw: unknown) {
  if (!raw || typeof raw !== 'object') return;
  const item = raw as Record<string, unknown>;
  if (item.contenttypeid != null && String(item.contenttypeid) !== '12') return;
  const address = clean(item.addr1);
  const result = place.safeParse({
    id: String(item.contentid),
    ...(typeof item.lclsSystm3 === 'string' && /^[A-Z]{2}\d{6}$/.test(item.lclsSystm3)
      ? { category: item.lclsSystm3 } : {}),
    city: cityOf(address), spot: clean(item.title), address,
    lat: Number(item.mapy), lng: Number(item.mapx),
  });
  if (result.success) return result.data;
}

// data.go.kr may send an XML or plain-text gateway error despite _type=json.
// Do not propagate the URL, service key or raw error to a caller or log.
function failure(status: number, code: string): Reason {
  if (status === 429 || /^(22|LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR)$/.test(code)) return 'quota';
  if ([401, 403].includes(status) || /^(20|30|31|32|SERVICE_KEY_IS_NOT_REGISTERED_ERROR)$/.test(code)) return 'auth';
  return 'temporary';
}

const pageSchema = z.object({
  pageNo: z.coerce.number().int().positive(),
  totalCount: z.coerce.number().int().positive(),
  numOfRows: z.coerce.number().int().positive(),
  items: z.object({ item: z.union([z.array(z.unknown()), z.record(z.unknown())]) }),
});

async function getPage(key: string, page: number, size = pageSize) {
  const params = new URLSearchParams({
    serviceKey: decodeURIComponent(key), MobileOS: 'ETC', MobileApp: 'MoimPocket',
    _type: 'json', contentTypeId: '12', arrange: 'A', numOfRows: String(size), pageNo: String(page),
  });
  const response = await fetch(endpoint + '?' + params, {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000),
  });
  const raw = await response.text();
  if (!response.ok || !raw.trimStart().startsWith('{')) {
    const code = raw.match(/<(?:returnReasonCode|resultCode)>\s*(\w+)/)?.[1] ?? '';
    throw failure(response.status, code);
  }
  const data = JSON.parse(raw)?.response;
  const code = String(data?.header?.resultCode);
  if (!/^0+$/.test(code)) throw failure(response.status, code);
  return pageSchema.parse(data.body);
}

export async function checkTourKey(key: string): Promise<Reason | null> {
  try {
    await getPage(key, 1, 1);
    return null;
  } catch (error) {
    return error === 'auth' || error === 'quota' ? error : 'temporary';
  }
}

type State = {
  current: TourCatalog;
  running: boolean;
  retryAt: number;
  keyTag?: string;
  budgetSince: number;
  requests: number;
};

// Next may bundle this module into multiple handlers within one Node process.
const shared = globalThis as typeof globalThis & { moimTourCaches?: Map<string, Promise<State>> };
const caches = shared.moimTourCaches ??= new Map();
const empty = { places: [], updatedAt: null, loaded: 0, total: 0 };

async function openCache(file: string): Promise<State> {
  let current: TourCatalog = { status: 'loading', ...empty };
  try {
    const data = snapshot.parse(JSON.parse(await readFile(file, 'utf8')));
    // Upgrade labels in pre-existing snapshots without a full network refresh.
    for (const item of data.places) item.city = normalizeTourRegion(item.city);
    current = { ...data, status: 'ready', loaded: data.places.length, total: data.places.length };
  } catch {
    // A missing or corrupt cache is rebuilt from the first page.
  }
  return { current, running: false, retryAt: 0, budgetSince: Date.now(), requests: 0 };
}

async function refresh(state: State, key: string, dir: string, file: string) {
  const places = new Map<string, CatalogEntry>();
  const labels = new Set<string>();
  const previous = state.current;
  const stale = previous.updatedAt !== null;
  state.running = true;
  state.current = stale
    ? { ...previous, status: 'stale', reason: undefined }
    : { ...empty, status: 'loading' };
  try {
    let loaded = 0, total = 0;
    for (let page = 1; ; page++) {
      // Keep failed, repeated full imports below the development quota.
      if (Date.now() - state.budgetSince >= day) {
        state.budgetSince = Date.now();
        state.requests = 0;
      }
      if (++state.requests > 900) throw 'quota';
      const body = await getPage(key, page);
      if (!total) total = body.totalCount;
      const rows = Array.isArray(body.items.item) ? body.items.item : [body.items.item];
      if (body.pageNo !== page || body.totalCount !== total ||
          rows.length !== Math.min(body.numOfRows, total - loaded)) throw 'temporary';
      const before = places.size;
      for (const row of rows) {
        const item = parsePlace(row);
        if (!item || places.has(item.id)) continue;
        const label = item.city + ' ' + item.spot;
        if (labels.has(label)) continue;
        labels.add(label);
        places.set(item.id, item);
      }
      loaded += rows.length;
      if (!stale) state.current = { ...state.current, loaded, total };
      if (loaded === total) break;
      if (places.size === before) throw 'temporary';
    }
    // A response missing the current classification cannot replace a
    // working inventory. It would make every recommendation ineligible.
    if (![...places.values()].some(p => p.category)) throw 'temporary';
    const data = { updatedAt: Date.now(), places: [...places.values()] };
    await mkdir(dir, { recursive: true });
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, JSON.stringify(data), { mode: 0o600 });
      await rename(temporary, file);
    } catch {
      await unlink(temporary).catch(() => {});
      throw 'temporary';
    }
    state.current = { ...data, status: 'ready', loaded: places.size, total: places.size };
    state.retryAt = 0;
  } catch (error) {
    const reason = error === 'auth' || error === 'quota' ? error : 'temporary';
    state.current = stale
      ? { ...previous, status: 'stale', reason }
      : { ...empty, status: 'error', reason };
    state.retryAt = Date.now() + (reason === 'quota' ? 60 : 10) * 60000;
  } finally {
    state.running = false;
  }
}

export async function getTourCatalog(key: string, cacheDir: string): Promise<TourCatalog> {
  key = key.trim();
  if (!key) return { ...empty, status: 'unconfigured' };
  const file = join(cacheDir, 'tour-catalog-v2.json');
  if (!caches.has(file)) caches.set(file, openCache(file));
  const state = await caches.get(file)!;
  if (state.running || (state.current.updatedAt && Date.now() - state.current.updatedAt < day)) return state.current;
  const keyTag = createHash('sha256').update(key).digest('hex');
  if (state.keyTag !== keyTag || Date.now() >= state.retryAt) {
    state.keyTag = keyTag;
    void refresh(state, key, cacheDir, file);
  }
  return state.current;
}
