/**
 * dergirastgele Mahalle V2 (MAHALLE_SOCIAL=1): the city game cut down to a social neighbourhood.
 * - Only the commands the site's tool bar uses get through (#1201); everything else is ignored.
 * - The city simulation does not run (#1202, game.ts) and placed parks and squares open at once (net.ts).
 * - There is no city budget: a mayor's money mirrors their site RG wallet, read before each purchase, and what the
 *   purchase spent is charged to the wallet (#1203). The site API is reached inside the compose network.
 */
import { MANIFEST } from '@msimcity/shared';
import { env } from './env';
import { packTile, Terrain, TICKS_PER_HOUR } from '@msimcity/shared';
import { World, emptyStats } from './world';

export const SOCIAL = env('MAHALLE_SOCIAL') === '1';
const SITE = (env('SITE_API_URL') ?? 'http://api:5000').replace(/\/+$/, '');
const SECRET = env('SITE_AUTH_SECRET')?.trim() ?? '';

/** select, buy and bulldoze, plus the leisure kinds (parks, squares, play areas) */
const NOT_HERE = new Set(['churchyard', 'cemetery', 'gardencemetery', 'crematorium']);
export const SOCIAL_TOOLS = new Set<string>(['bulldoze', ...MANIFEST.filter((k) => k.tool && !k.draft && !k.landmark && k.family === 'leisure' && !NOT_HERE.has(k.tool.id)).map((k) => k.tool!.id)]);
const ALLOWED = new Set(['sub', 'unsub', 'buy', 'build', 'parcel', 'inspect', 'map']);

/** may this message run on a social server? (the client still sends panel/goal requests: those are dropped quietly) */
export function socialAllowed(m: { t: string; tool?: unknown; under?: unknown }): boolean {
  if (!ALLOWED.has(m.t)) return false;
  if (m.t === 'build') return typeof m.tool === 'string' && SOCIAL_TOOLS.has(m.tool) && m.under !== true;
  return true;
}

async function site(path: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(SITE + path, { ...init, headers: { 'content-type': 'application/json', 'x-site-key': SECRET, customerid: '00000000-0000-0000-0000-000000000000' } /* the site API wants one on every call */, signal: AbortSignal.timeout(5000) });
  } catch { return null; }
}

/** the member's RG wallet in city units (RG × rate), or null when the site cannot be reached */
export async function walletUnits(sub: string): Promise<number | null> {
  const r = await site('/api/mahalle/internal/balance?sub=' + encodeURIComponent(sub));
  if (!r?.ok) return null;
  const j = (await r.json().catch(() => null)) as { units?: unknown } | null;
  return typeof j?.units === 'number' && Number.isFinite(j.units) ? Math.max(0, Math.floor(j.units)) : null;
}

/** take `units` from the member's wallet (negative gives back, e.g. a refund on bulldozing); once per refId */
export async function charge(sub: string, units: number, refId: string): Promise<boolean> {
  const r = await site('/api/mahalle/internal/charge', { method: 'POST', body: JSON.stringify({ sub, units, refId }) });
  return !!r?.ok;
}

// ── #1204 the neighbourhood a fresh social world starts with ──────────────────────────────────────────────────────

/** 5 × 5 blocks of 6 × 6 tiles between one-tile streets: local (0..35) around the origin */
export const HOOD = { blocks: 5, block: 6, x0: -18, y0: -18, get size() { return this.blocks * (this.block + 1) + 1; } };
/** the square in the middle and the venue blocks around it stay the neighbourhood's (#1215 puts the venues there) */
export const HOOD_SPOTS: { bx: number; by: number; name: string }[] = [
  { bx: 2, by: 2, name: 'Meydan' },
  { bx: 2, by: 1, name: 'Kahvehane' }, { bx: 1, by: 2, name: 'Kütüphane' }, { bx: 3, by: 2, name: 'Gazete bayii' },
  { bx: 2, by: 3, name: 'Sahne' }, { bx: 1, by: 1, name: 'Kafe' },
];
const inHood = (x: number, y: number) => x >= HOOD.x0 && y >= HOOD.y0 && x < HOOD.x0 + HOOD.size && y < HOOD.y0 + HOOD.size;
const isStreet = (x: number, y: number) => (x - HOOD.x0) % (HOOD.block + 1) === 0 || (y - HOOD.y0) % (HOOD.block + 1) === 0;

export function seedMahalle(w: World) {
  const { x0, y0, size, block } = HOOD;
  for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) w.setTile(x, y, packTile(Terrain.Grass, isStreet(x, y), 0, 0));
  const sys = w.getOrCreatePlayer('sys', 'Mahalle', 0);
  sys.color = 0x9e9e9e;
  for (const s of HOOD_SPOTS) {
    const px = x0 + 1 + s.bx * (block + 1), py = y0 + 1 + s.by * (block + 1);
    const parcel = { id: w.nextId++, owner: sys.id, name: s.name, x: px, y: py, w: block, h: block, taxRate: 0, stats: emptyStats() };
    w.parcels.set(parcel.id, parcel);
    for (let y = py; y < py + block; y++) for (let x = px; x < px + block; x++) w.setParcelId(x, y, parcel.id);
    w.dirtyParcels.add(parcel.id);
  }
  w.home = [0, 0];
  w.tick = 10 * TICKS_PER_HOUR; // a bright morning; the clock does not move on a social server
}

/** Mahalle land is bought inside the neighbourhood's blocks only, never on its streets */
export function buyRefusal(x: number, y: number, ww: number, hh: number): string | null {
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) {
    if (!inHood(xx, yy)) return 'Mahalle sınırının dışı alınamaz.';
    if (isStreet(xx, yy)) return 'Sokaklar herkesin; arsayı bir bloğun içinden seç.';
  }
  return null;
}
