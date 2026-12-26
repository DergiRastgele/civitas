/**
 * dergirastgele Mahalle V2 (MAHALLE_SOCIAL=1): the city game cut down to a social neighbourhood.
 * - Only walking, talking and looking get through (#1201); there is no building tool, everything else is ignored.
 * - The city simulation does not run (#1202, game.ts) and placed parks and squares open at once (net.ts).
 * - There is no city budget: a mayor's money mirrors their site RG wallet, read before each purchase, and what the
 *   purchase spent is charged to the wallet (#1203). The site API is reached inside the compose network.
 */
import { CIVIC_TOOLS, isRoad, isMultiTile, planStructure, footprintTile, footprintOf, zoneOf, withLevel, type Placed } from '@msimcity/shared';
import { env } from './env';
import { packTile, Terrain, TICKS_PER_HOUR, familyOf, subFor, Zone } from '@msimcity/shared';
import { World, emptyStats } from './world';

export const SOCIAL = env('MAHALLE_SOCIAL') === '1';
const SITE = (env('SITE_API_URL') ?? 'http://api:5000').replace(/\/+$/, '');
const SECRET = env('SITE_AUTH_SECRET')?.trim() ?? '';

/** members walk, look, talk and open cards; nothing is built, bought, pulled down or renamed from the scene (homes come from the site's API) */
const ALLOWED = new Set(['sub', 'unsub', 'inspect', 'map', 'walk', 'look', 'say', 'home', 'muni']);

/** may this message run on a social server? (the client still sends panel/goal requests: those are dropped quietly) */
export const socialAllowed = (m: { t: string }) => ALLOWED.has(m.t);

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
/** the place in the street grid, which runs on into the neighbourhoods opened later (0 = a street) */
const grid = (v: number, from: number) => { const b = HOOD.block + 1; return (((v - from) % b) + b) % b; };
const isStreet = (x: number, y: number) => grid(x, HOOD.x0) === 0 || grid(y, HOOD.y0) === 0;

// the municipality's land is 3 × 3 neighbourhoods sharing their edge streets, numbered row by row; 4 is the first one, the rest are opened by the mayor (belediye.ts)
export const FIRST_HOOD = 4;
export const hoodAt = (i: number): [number, number] => [HOOD.x0 + ((i % 3) - 1) * (HOOD.size - 1), HOOD.y0 + (Math.floor(i / 3) - 1) * (HOOD.size - 1)];
export const openHoods = (w?: World): number[] => [FIRST_HOOD, ...Object.entries(w?.muni?.hoods ?? {}).filter(([i, h]) => h.at && Number(i) !== FIRST_HOOD).sort((a, b) => a[1].at! - b[1].at!).map(([i]) => Number(i))];
export const inHoodNo = (i: number, x: number, y: number) => { const [hx, hy] = hoodAt(i); return x >= hx && y >= hy && x < hx + HOOD.size && y < hy + HOOD.size; };
export const inOpen = (w: World, x: number, y: number) => openHoods(w).some((i) => inHoodNo(i, x, y));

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
export function buyRefusal(x: number, y: number, ww: number, hh: number, w?: World): string | null {
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) {
    if (!(w ? inOpen(w, xx, yy) : inHood(xx, yy))) return 'Mahalle sınırının dışı alınamaz.';
    if (isStreet(xx, yy)) return 'Sokaklar herkesin; arsayı bir bloğun içinden seç.';
  }
  return null;
}

// ── #1205–#1208 members walking about: where each one is, the way they walk, how they look ───────────────────────

/** what the site's character becomes in the scene: colours as 24-bit numbers, hair/clothes as feature names */
export interface AvLook { skin: number; hair: number; top: number; legs: number; shoes: number; style: string[] }
export interface Av { id: string; name: string; look: AvLook | null; path: [number, number][]; t0: number; sub?: string; /** their house's tile while they are inside it */ home?: [number, number] | null }
export const WALK_TILES_PER_S = 2.4;
const STYLES = new Set(['hairLong', 'hairBun', 'hairCap', 'hairQuiff', 'hairAfro', 'hairTail', 'skirt', 'shorts', 'shortSleeves', 'coat', 'cap', 'backpack']);

/** the member's look as the page sent it, or null when it does not hold together */
export function cleanLook(v: unknown): AvLook | null {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const col = (k: string) => { const n = Number(o[k]); return Number.isInteger(n) && n >= 0 && n <= 0xffffff ? n : null; };
  const [skin, hair, top, legs, shoes] = ['skin', 'hair', 'top', 'legs', 'shoes'].map(col);
  if (skin === null || hair === null || top === null || legs === null || shoes === null) return null;
  const style = Array.isArray(o.style) ? o.style.filter((s): s is string => typeof s === 'string' && STYLES.has(s)).slice(0, 6) : [];
  return { skin, hair, top, legs, shoes, style };
}

/** where an avatar stands at `now` (tile centres along its path, walking at WALK_TILES_PER_S) */
export function posOf(a: Av, now: number): [number, number] {
  let left = Math.max(0, (now - a.t0) / 1000) * WALK_TILES_PER_S;
  for (let i = 1; i < a.path.length; i++) {
    const [x0, y0] = a.path[i - 1], [x1, y1] = a.path[i], d = Math.hypot(x1 - x0, y1 - y0);
    if (left <= d) { const f = d ? left / d : 1; return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f]; }
    left -= d;
  }
  return a.path[a.path.length - 1];
}

/** the street ring round the square, where a member steps in */
export function spawnTile(): [number, number] {
  const b = HOOD.block + 1, lo = HOOD.x0 + 2 * b, hi = lo + b; // the square's block (2,2) is lo+1..hi-1
  const side = Math.floor(Math.random() * 4), t = lo + Math.floor(Math.random() * (b + 1));
  return side === 0 ? [t, lo] : side === 1 ? [t, hi] : side === 2 ? [lo, t] : [hi, t];
}

/**
 * The shortest way on foot from `from` to the walkable tile nearest `to` (4-neighbour BFS inside the neighbourhood;
 * `walkable` says which tiles a person can cross: streets, the square, open ground). ponytail: BFS over the 36×36 hood,
 * about 40 ms at worst with all nine open (belediye-check measures it); A* with a heap if that ever shows.
 */
export function walkPath(from: [number, number], to: [number, number], walkable: (x: number, y: number) => boolean, inside = inHood): [number, number][] | null {
  const ok = (x: number, y: number) => inside(x, y) && walkable(x, y);
  const key = (x: number, y: number) => `${x},${y}`;
  const bfs = (sx: number, sy: number, stop: (x: number, y: number) => boolean, through: (x: number, y: number) => boolean) => {
    const prev = new Map<string, string | null>([[key(sx, sy), null]]);
    const q: [number, number][] = [[sx, sy]];
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      if (stop(x, y)) return { end: [x, y] as [number, number], prev };
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (!prev.has(k) && inside(nx, ny) && through(nx, ny)) { prev.set(k, key(x, y)); q.push([nx, ny]); }
      }
    }
    return null;
  };
  // where to: the clicked tile, or the walkable one nearest it (a click on a house walks to its door)
  const goal = ok(to[0], to[1]) ? to : bfs(to[0], to[1], ok, () => true)?.end;
  if (!goal) return null;
  const sx = Math.round(from[0]), sy = Math.round(from[1]);
  const r = bfs(sx, sy, (x, y) => x === goal[0] && y === goal[1], ok);
  if (!r) return null;
  const out: [number, number][] = [];
  for (let k: string | null | undefined = key(r.end[0], r.end[1]); k; k = r.prev.get(k)) { const [x, y] = k.split(',').map(Number); out.push([x, y]); }
  out.reverse();
  out[0] = [from[0], from[1]]; // start where they stand, not at the tile centre
  return out;
}

// ── #1209 homes: one 3 × 3 lot per member in the neighbourhood's free blocks, the house up at once ────────────────

/** house looks a member picks from (a grown home of this level) */
export const HOME_STYLES: Record<number, { name: string; level: number }> = { 1: { name: 'Küçük ev', level: 1 }, 2: { name: 'Tuğla ev', level: 2 } };
const LOT = 3;
const spotBlock = (bx: number, by: number) => HOOD_SPOTS.some((s) => s.bx === bx && s.by === by);
/** every home lot: four per free block, each touching the street on two sides */
export function homeLots(w?: World): [number, number][] { return openHoods(w).flatMap(hoodLots); }
export function hoodLots(hood: number): [number, number][] {
  const out: [number, number][] = [], [hx, hy] = hoodAt(hood);
  for (let by = 0; by < HOOD.blocks; by++) for (let bx = 0; bx < HOOD.blocks; bx++) {
    if (hood === FIRST_HOOD ? spotBlock(bx, by) : bx === 2 && by === 2) continue; // a later neighbourhood has only its square
    const x0 = hx + 1 + bx * (HOOD.block + 1), y0 = hy + 1 + by * (HOOD.block + 1);
    for (let q = 0; q < 4; q++) out.push([x0 + (q % 2) * LOT, y0 + (q >> 1) * LOT]);
  }
  return out;
}
export const homeName = (name: string) => `${name} evi`;
/** the house on its lot: the middle of the side that faces the street */
const houseTile = (lx: number, ly: number): [number, number] => [grid(lx, HOOD.x0) === 1 ? lx : lx + LOT - 1, ly + 1];

/** free for a new home: nobody's land, bare or with a single tree on it (what the municipality built there keeps the lot) */
export const lotTile = (w: World, x: number, y: number) => !w.parcelAt(x, y) && !isRoad(w.getTile(x, y)) && !w.auxAt(x, y) && (zoneOf(w.getTile(x, y)) === Zone.None || w.kindIdAt(x, y) === CIVIC_TOOLS.citypark);

export const lotFree = (w: World, x: number, y: number) => { for (let yy = y; yy < y + LOT; yy++) for (let xx = x; xx < x + LOT; xx++) if (!lotTile(w, xx, yy)) return false; return true; };

/** the member's house tile, or null when they have no home */
export function homeOf(w: World, owner: string): [number, number] | null {
  for (const p of w.parcels.values()) if (p.owner === owner && p.w === LOT && p.h === LOT) return houseTile(p.x, p.y);
  return null;
}

/** gives the player a lot with a house on it, or says why not */
export function placeHome(w: World, owner: string, name: string, style: number): { x: number; y: number; w: number; h: number; door: [number, number] } | string {
  const look = HOME_STYLES[style] ?? HOME_STYLES[1];
  for (const p of w.parcels.values()) if (p.owner === owner && p.name === homeName(name)) return 'has home';
  const lot = homeLots(w).find(([x, y]) => lotFree(w, x, y)); // the first neighbourhood fills up first, then the later ones in the order they were opened
  if (!lot) return 'full';
  const [lx, ly] = lot;
  const parcel = { id: w.nextId++, owner, name: homeName(name), x: lx, y: ly, w: LOT, h: LOT, taxRate: 0, stats: emptyStats() };
  w.parcels.set(parcel.id, parcel);
  for (let y = ly; y < ly + LOT; y++) for (let x = lx; x < lx + LOT; x++) w.setParcelId(x, y, parcel.id);
  w.dirtyParcels.add(parcel.id);
  const [hx, hy] = houseTile(lx, ly);
  w.setTile(hx, hy, packTile(Terrain.Grass, false, familyOf(Zone.Residential), look.level), subFor(Zone.Residential));
  w.playersDirty = true;
  return { x: lx, y: ly, w: LOT, h: LOT, door: [hx, hy] };
}


// ── #1215 venues: a building on each venue block, facing the square; the page offers Gir when you stand beside one ──

/** the venue's door tile: the edge of its block nearest the square (Meydan is block 2,2) */
export function venueDoor(bx: number, by: number): [number, number] {
  const x0 = HOOD.x0 + 1 + bx * (HOOD.block + 1), y0 = HOOD.y0 + 1 + by * (HOOD.block + 1), m = HOOD.block - 1;
  const pick = (b: number, o: number) => (b < 2 ? o + m : b > 2 ? o : o + (m >> 1));
  return [pick(bx, x0), pick(by, y0)];
}
/** puts up any venue building a world (old or new) still lacks; safe on every start */
export function ensureVenues(w: World) {
  for (const s of HOOD_SPOTS) {
    if (s.name === 'Meydan') continue;
    const [x, y] = venueDoor(s.bx, s.by);
    if (w.parcelAt(x, y)?.owner !== 'sys') continue; // not this neighbourhood's land
    if ((w.getTile(x, y) >> 3 & 15) !== 0) continue; // something stands there already
    w.setTile(x, y, packTile(Terrain.Grass, false, familyOf(Zone.Commercial), 2), subFor(Zone.Commercial));
  }
}

// ── the square and the venue blocks, furnished ────────────────────────────────────────────────────────────────────

/** what a venue looks like from outside, where a plain shop does not say it (the newsstand and the coffee house stay shops) */
const TOOL_CIVIC: Record<string, number> = CIVIC_TOOLS;
const VENUE_KIND: Record<string, string> = { 'Kütüphane': 'library', Sahne: 'theatre', Kahvehane: 'gamescafe' };
/** per block, [tool, x, y] with x, y the north-west tile inside the block; the doors' tiles (venueDoor) and the square's cross of paths stay free */
export const DECOR: Record<string, [string, number, number][]> = {
  Meydan: [['fishinglake', 0, 0], ['playground', 5, 0], ['citypark', 4, 0], ['citypark', 4, 1], ['citypark', 5, 1], ['citypark', 0, 4], ['citypark', 1, 4], ['citypark', 0, 5], ['citypark', 1, 5], ['citypark', 4, 4], ['citypark', 5, 4], ['citypark', 4, 5], ['citypark', 5, 5]],
  Kahvehane: [['lakepark', 0, 0], ['tennisclub', 4, 0], ['citypark', 0, 5], ['citypark', 1, 5], ['citypark', 3, 5], ['citypark', 4, 5], ['playground', 5, 5], ['citypark', 5, 3]],
  'Kütüphane': [['botanic', 0, 1], ['citypark', 5, 0], ['citypark', 5, 1], ['citypark', 5, 3], ['citypark', 5, 4], ['citypark', 5, 5]],
  'Gazete bayii': [['citypark', 0, 0], ['citypark', 0, 1], ['citypark', 0, 3], ['citypark', 0, 4], ['gallery', 0, 5], ['cityfarm', 4, 0], ['allotments', 4, 4]],
  Sahne: [['citypark', 0, 0], ['citypark', 1, 0], ['citypark', 3, 0], ['concerthall', 4, 0], ['lakepark', 0, 3], ['citypark', 5, 3], ['citypark', 5, 5]],
  Kafe: [['citypark', 5, 3], ['citypark', 5, 4], ['citypark', 4, 5], ['citypark', 3, 5], ['pottery', 5, 0], ['fishinglake', 0, 0], ['allotments', 0, 4]],
};
/** the kind's footprint laid with its north-west tile on (x, y), its door on a street; null when it does not fit there */
function layAt(w: World, kind: number, x: number, y: number): Placed | null {
  const fp = footprintOf(kind), env = { tile: (a: number, b: number) => w.getTile(a, b), aux: (a: number, b: number) => w.auxAt(a, b), sub: (a: number, b: number) => w.subAt(a, b), land: () => null };
  for (let rot = 0; rot < 4; rot++) {
    const fw = rot % 2 ? fp.h : fp.w, fh = rot % 2 ? fp.w : fp.h;
    for (let dy = 0; dy < fh; dy++) for (let dx = 0; dx < fw; dx++) {
      const v = planStructure(kind, x + dx, y + dy, env, rot);
      if (!v.ok) continue;
      let ax = Infinity, ay = Infinity;
      for (let ly = 0; ly < fp.h; ly++) for (let lx = 0; lx < fp.w; lx++) { const [tx, ty] = footprintTile(v.placed, lx, ly); ax = Math.min(ax, tx); ay = Math.min(ay, ty); }
      if (ax === x && ay === y) return v.placed;
    }
  }
  return null;
}
const one = (w: World, kind: number, x: number, y: number) => w.setTile(x, y, packTile(Terrain.Grass, false, familyOf(kind), 1), subFor(kind));
/** the list's pieces on the block whose north-west tile is (x0, y0), only where nothing stands */
export function decorate(w: World, x0: number, y0: number, list: [string, number, number][], name: string) {
  for (const [tool, lx, ly] of list) {
    const kind = TOOL_CIVIC[tool], x = x0 + lx, y = y0 + ly;
    if (zoneOf(w.getTile(x, y)) !== Zone.None || w.auxAt(x, y)) continue;
    if (!isMultiTile(kind)) { one(w, kind, x, y); continue; }
    const placed = layAt(w, kind, x, y);
    if (placed) w.placeStructure(placed, { work: 1, priority: 0, built: true });
    else console.warn(`mahalle: ${tool} does not fit in ${name}`);
  }
}
/** furnishes the neighbourhood's own blocks: only on its land, only where nothing stands, so it is safe on every start */
export function furnish(w: World) {
  for (const s of HOOD_SPOTS) {
    const x0 = HOOD.x0 + 1 + s.bx * (HOOD.block + 1), y0 = HOOD.y0 + 1 + s.by * (HOOD.block + 1);
    if (w.parcelAt(x0, y0)?.owner !== 'sys') continue; // not this neighbourhood's land
    const own = VENUE_KIND[s.name];
    if (own) { const [x, y] = venueDoor(s.bx, s.by); if (zoneOf(w.getTile(x, y)) === Zone.Commercial) one(w, TOOL_CIVIC[own], x, y); }
    decorate(w, x0, y0, DECOR[s.name] ?? [], s.name);
  }
}
/** a little green on the lots nobody has taken yet, clear of where a house goes up: whoever moves in finds a tree in the garden */
export function plantFreeLots(w: World, lots = homeLots(w)) {
  const park = CIVIC_TOOLS.citypark;
  for (const [lx, ly] of lots) {
    const n = Math.abs(lx * 31 + ly * 17) % 5; // a fixed choice per lot, so a restart changes nothing
    if (n === 0) continue;
    const [hx] = houseTile(lx, ly), x = hx === lx ? lx + 2 : lx, y = ly + (n % 3);
    if (!w.parcelAt(x, y) && zoneOf(w.getTile(x, y)) === Zone.None && !w.auxAt(x, y)) w.setTile(x, y, packTile(Terrain.Grass, false, familyOf(park), 1), subFor(park));
  }
}

// ── #1216–#1217 chat: the site checks each line (chat on, not muted, bad words, kept a day); blocks hide both ways ──

export const SAY_MAX = 120;
/** how far a bubble carries, in tiles */
export const HEAR = 12;
/** the members `sub` must not see or hear (site blocks, both ways), as subs */
export async function hiddenFor(sub: string): Promise<Set<string>> {
  const r = await site(`/api/mahalle/internal/member?sub=${encodeURIComponent(sub)}`);
  const j = r?.ok ? await r.json().catch(() => null) as { hide?: unknown } | null : null;
  return new Set(Array.isArray(j?.hide) ? j!.hide.filter((x): x is string => typeof x === 'string') : []);
}
/** the site's verdict on a line: its id to show, or why not */
export async function checkSay(sub: string, text: string): Promise<{ id: string } | { error: string }> {
  const r = await site('/api/mahalle/internal/chat', { method: 'POST', body: JSON.stringify({ sub, text }) });
  const j = r?.ok ? await r.json().catch(() => null) as { id?: unknown; error?: unknown } | null : null;
  if (j && typeof j.id === 'string') return { id: j.id };
  return { error: typeof j?.error === 'string' ? j.error : 'down' };
}
export const SAY_REFUSAL: Record<string, string> = {
  muted: 'Mahalle sohbetin bir süreliğine kapatıldı.', filtered: 'Bu mesaj gönderilemedi: uygun olmayan bir söz var.',
  off: 'Mahalle sohbeti şu an kapalı.', down: 'Mesaj şu an gönderilemedi.',
};
