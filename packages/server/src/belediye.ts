/**
 * dergirastgele Mahalle: the municipality ("Rastgele Belediyesi"). The site's ticket says who holds office (auth.ts); the mayor
 * lays streets, puts up parks and public buildings and takes them down again inside the open neighbourhoods. Members' own lots
 * are out of reach, so is what the page needs to work (venue buildings, the town hall, the street round the square, the one
 * street a house has). Works cost nothing for now and are kept in a public log. Around the first neighbourhood lie the areas
 * later ones will be opened in (one per hundred members, each with its own muhtar).
 */
import { CIVIC_TOOLS, KIND_NAMES, Terrain, Zone, familyOf, footprintOf, footprintTile, isMultiTile, isRoad, packTile, planStructure, subFor, terrainOf, zoneOf, type Placed } from '@msimcity/shared';
import { HOOD, HOOD_SPOTS, venueDoor } from './mahalle';
import { emptyStats, type World } from './world';

export interface Work { at: number; who: string; op: 'build' | 'road' | 'raze'; kind: string; x: number; y: number; n: number }
/** saved with the world (snapshot.ts): `hall` is the town hall's door; its presence also says the first furnishing is done, so what the mayor takes down stays down */
export interface MuniSave { hall?: [number, number]; works: Work[] }
const LOG = 40;
export const HALL = 'Rastgele Belediyesi';

/** what a mayor may put up (tools of the city game); the site shows the same list under Turkish names */
export const MUNI_TOOLS = new Set([
  'citypark', 'playground', 'lakepark', 'fishinglake', 'botanic', 'allotments', 'cityfarm', 'naturereserve', 'skatepark', 'tennisclub', 'sports', 'icerink', 'lido', 'funfair',
  'library', 'centrallibrary', 'museum', 'gallery', 'pottery', 'theatre', 'studiotheatre', 'concerthall', 'opera', 'cinema', 'cafecinema', 'planetarium', 'observatory', 'sciencecentre', 'aquarium',
  'gp', 'healthcentre', 'policepost', 'firepost', 'nursery', 'primary',
]);
const GREEN = new Set(['citypark', 'playground', 'skatepark']);
export const MSG = {
  office: 'Bu iş için belediye başkanı olman gerekiyor.', out: 'Burası belediyenin açık mahallelerinin dışında.', member: 'Burası bir üyenin arsası, belediye dokunamaz.',
  taken: 'Orada bir yapı var; önce yıkılması gerekir.', road: 'Orası sokak; yapı sokağın yanına konur.', street: 'Bu yapının yanında bir sokak olmalı.',
  fit: 'Bu yapı buraya sığmıyor: boş yer ve bir kenarında sokak gerekir.', none: 'Burada yıkılacak bir şey yok.', tool: 'Belediyenin böyle bir yapısı yok.',
  hall: 'Belediye binası yıkılamaz.', venue: 'Bu mekânın sayfası bu binadan açılıyor, yıkılamaz.', ring: 'Meydanın çevresindeki sokak kaldırılamaz.', home: 'Bu sokak bir evin tek yolu, kaldırılamaz.',
};

export interface District { name: string; x: number; y: number; w: number; h: number; open: boolean; muhtar: string | null }
/** the municipality's land: the first neighbourhood in the middle, eight areas round it for the next ones (they share their edge street) */
export function districts(): District[] {
  const s = HOOD.size - 1, out: District[] = [];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) out.push({ name: i || j ? '' : 'Merkez Mahallesi', x: HOOD.x0 + i * s, y: HOOD.y0 + j * s, w: HOOD.size, h: HOOD.size, open: !i && !j, muhtar: null });
  return out;
}
const openAt = (x: number, y: number) => districts().some((d) => d.open && x >= d.x && y >= d.y && x < d.x + d.w && y < d.y + d.h);

const PARK = CIVIC_TOOLS.citypark;
const isTree = (w: World, x: number, y: number) => w.kindIdAt(x, y) === PARK && !w.auxAt(x, y);
const bare = (w: World, x: number, y: number) => packTile(terrainOf(w.getTile(x, y)), false, 0, 0);
/** null when the mayor may work on this tile */
const land = (w: World, x: number, y: number): string | null => {
  if (!openAt(x, y)) return MSG.out;
  const p = w.parcelAt(x, y);
  return p && p.owner !== 'sys' ? MSG.member : null;
};

/** the kind laid over the tapped tile, its door on a street; single trees in the way are cleared. Tries the tap as the north-west corner first. */
function layOver(w: World, kind: number, x: number, y: number): Placed | null {
  const env = {
    tile: (a: number, b: number) => (isTree(w, a, b) ? bare(w, a, b) : w.getTile(a, b)), aux: (a: number, b: number) => w.auxAt(a, b),
    sub: (a: number, b: number) => (isTree(w, a, b) ? 0 : w.subAt(a, b)), land: (a: number, b: number) => land(w, a, b),
  };
  const fp = footprintOf(kind), seen = new Set<string>();
  let best: Placed | null = null, score = Infinity;
  for (let rot = 0; rot < 4; rot++) for (let dy = -fp.w - fp.h; dy <= fp.w + fp.h; dy++) for (let dx = -fp.w - fp.h; dx <= fp.w + fp.h; dx++) {
    const v = planStructure(kind, x + dx, y + dy, env, rot);
    if (!v.ok) continue;
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    for (let ly = 0; ly < fp.h; ly++) for (let lx = 0; lx < fp.w; lx++) { const [tx, ty] = footprintTile(v.placed, lx, ly); ax = Math.min(ax, tx); ay = Math.min(ay, ty); bx = Math.max(bx, tx); by = Math.max(by, ty); }
    if (x < ax || y < ay || x > bx || y > by) continue; // the tapped tile is always part of it
    const k = `${ax},${ay},${rot}`; if (seen.has(k)) continue; seen.add(k);
    const s = (x - ax) + (y - ay) + rot / 10;
    if (s < score) { score = s; best = v.placed; }
  }
  return best;
}
function put(w: World, kind: number, placed: Placed) {
  const fp = footprintOf(kind);
  for (let ly = 0; ly < fp.h; ly++) for (let lx = 0; lx < fp.w; lx++) { const [tx, ty] = footprintTile(placed, lx, ly); if (isTree(w, tx, ty)) w.setTile(tx, ty, bare(w, tx, ty)); }
  w.placeStructure(placed, { work: 1, priority: 0, built: true });
}

type Result = { ok: true; kind: string; n: number } | { ok: false; msg: string };
const no = (msg: string): Result => ({ ok: false, msg });

export function muniBuild(w: World, tool: string, x: number, y: number): Result {
  if (!MUNI_TOOLS.has(tool)) return no(MSG.tool);
  const why = land(w, x, y);
  if (why) return no(why);
  const kind = CIVIC_TOOLS[tool], t = w.getTile(x, y);
  if (isRoad(t)) return no(MSG.road);
  if (w.auxAt(x, y) || (zoneOf(t) !== Zone.None && !isTree(w, x, y))) return no(MSG.taken);
  if (!isMultiTile(kind)) {
    if (kind === PARK && isTree(w, x, y)) return no(MSG.taken);
    if (!GREEN.has(tool) && !w.hasRoadAccess(x, y)) return no(MSG.street);
    w.setTile(x, y, packTile(terrainOf(t), false, familyOf(kind), 1), subFor(kind));
  } else {
    const placed = layOver(w, kind, x, y);
    if (!placed) return no(MSG.fit);
    put(w, kind, placed);
  }
  return { ok: true, kind: KIND_NAMES[kind], n: 1 };
}

/** a street from (x, y) to (x2, y2): along the longer way first, then one corner. All or nothing. */
export function muniRoad(w: World, x: number, y: number, x2: number, y2: number): Result {
  const path: [number, number][] = [[x, y]], sx = Math.sign(x2 - x), sy = Math.sign(y2 - y);
  if (Math.abs(x2 - x) + Math.abs(y2 - y) > 2 * HOOD.size) return no(MSG.out);
  let cx = x, cy = y;
  const goX = () => { while (cx !== x2) path.push([cx += sx, cy]); }, goY = () => { while (cy !== y2) path.push([cx, cy += sy]); };
  if (Math.abs(x2 - x) >= Math.abs(y2 - y)) { goX(); goY(); } else { goY(); goX(); }
  const fresh = path.filter(([a, b]) => !isRoad(w.getTile(a, b)));
  for (const [a, b] of path) if (!openAt(a, b)) return no(MSG.out);
  for (const [a, b] of fresh) {
    const why = land(w, a, b);
    if (why) return no(why);
    if (w.auxAt(a, b) || (zoneOf(w.getTile(a, b)) !== Zone.None && !isTree(w, a, b))) return no(MSG.taken);
  }
  if (!fresh.length) return no(MSG.road);
  for (const [a, b] of fresh) w.setTile(a, b, packTile(terrainOf(w.getTile(a, b)), true, 0, 0));
  return { ok: true, kind: 'road', n: fresh.length };
}

/** what a demolition at (x, y) would take down, or why it may not */
export function muniTarget(w: World, x: number, y: number): Result {
  const why = land(w, x, y);
  if (why) return no(why);
  const t = w.getTile(x, y);
  if (isRoad(t)) {
    const b = HOOD.block + 1, lo = 2 * b, hi = lo + b, rx = x - HOOD.x0, ry = y - HOOD.y0;
    if (rx >= lo && rx <= hi && ry >= lo && ry <= hi && (rx === lo || rx === hi || ry === lo || ry === hi)) return no(MSG.ring);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const hx = x + dx, hy = y + dy, p = w.parcelAt(hx, hy);
      if (!p || p.owner === 'sys' || isRoad(w.getTile(hx, hy)) || zoneOf(w.getTile(hx, hy)) !== Zone.Residential) continue;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => (hx + a !== x || hy + c !== y) && isRoad(w.getTile(hx + a, hy + c)))) return no(MSG.home);
    }
    return { ok: true, kind: 'road', n: 1 };
  }
  if (zoneOf(t) === Zone.None && !w.auxAt(x, y)) return no(MSG.none);
  const [dx, dy] = w.doorOf(x, y), hall = w.muni?.hall;
  if (hall && dx === hall[0] && dy === hall[1]) return no(MSG.hall);
  for (const s of HOOD_SPOTS) { if (s.name === 'Meydan') continue; const [vx, vy] = venueDoor(s.bx, s.by); if (dx === vx && dy === vy) return no(MSG.venue); }
  return { ok: true, kind: KIND_NAMES[w.kindIdAt(dx, dy)] ?? '', n: 1 };
}
export function muniRaze(w: World, x: number, y: number): Result {
  const r = muniTarget(w, x, y);
  if (!r.ok) return r;
  const s = w.auxAt(x, y) ? w.structureAt(x, y) : null;
  if (s) w.removeStructure(s); else w.setTile(x, y, bare(w, x, y));
  return r;
}
export function logWork(w: World, work: Work) { const m = (w.muni ??= { works: [] }); m.works.unshift(work); if (m.works.length > LOG) m.works.length = LOG; }

/**
 * The town hall: on the first block beside the square no member lives on, made the municipality's own. Safe on every start.
 * ponytail: with a home on each of the four corner blocks there is no hall until a block is picked by hand
 */
export function ensureHall(w: World) {
  if (w.muni?.hall) return;
  for (const [bx, by] of [[3, 1], [3, 3], [1, 3]]) {
    const x0 = HOOD.x0 + 1 + bx * (HOOD.block + 1), y0 = HOOD.y0 + 1 + by * (HOOD.block + 1), tiles: [number, number][] = [];
    for (let y = y0; y < y0 + HOOD.block; y++) for (let x = x0; x < x0 + HOOD.block; x++) tiles.push([x, y]);
    if (tiles.some(([x, y]) => w.parcelAt(x, y) || isRoad(w.getTile(x, y)) || w.auxAt(x, y) || (zoneOf(w.getTile(x, y)) !== Zone.None && !isTree(w, x, y)))) continue;
    for (const [x, y] of tiles) if (isTree(w, x, y)) w.setTile(x, y, bare(w, x, y));
    const parcel = { id: w.nextId++, owner: 'sys', name: HALL, x: x0, y: y0, w: HOOD.block, h: HOOD.block, taxRate: 0, stats: emptyStats() };
    w.parcels.set(parcel.id, parcel);
    for (const [x, y] of tiles) w.setParcelId(x, y, parcel.id);
    w.dirtyParcels.add(parcel.id);
    // on the edge of the block that looks at the square
    const y = by < 2 ? y0 + HOOD.block - 2 : y0, placed = layOver(w, CIVIC_TOOLS.oldcityhall, x0 + 2, y);
    if (!placed) { console.warn('mahalle: the town hall does not fit'); return; }
    put(w, CIVIC_TOOLS.oldcityhall, placed);
    for (const [lx, ly] of [[0, 0], [2, 0], [3, 0], [5, 0], [0, 2], [5, 2], [0, 5], [5, 5]]) {
      const [x, y] = [x0 + lx, y0 + ly];
      if (zoneOf(w.getTile(x, y)) === Zone.None && !w.auxAt(x, y)) w.setTile(x, y, packTile(Terrain.Grass, false, familyOf(PARK), 1), subFor(PARK));
    }
    (w.muni ??= { works: [] }).hall = [placed.doorX, placed.doorY];
    return;
  }
  console.warn('mahalle: no free block beside the square for the town hall');
}

/** the administrative map: districts, and the open neighbourhood tile by tile ('.' ground, 'r' street, 'g' green, 'b' building, 'v' venue, 'm' town hall, 'h' home) */
export function muniMap(w: World) {
  const d = districts(), o = d.find((q) => q.open)!, hall = w.muni?.hall, rows: string[] = [];
  const green = new Set(['citypark', 'playground', 'lakepark', 'fishinglake', 'botanic', 'allotments', 'cityfarm', 'naturereserve', 'skatepark'].map((k) => CIVIC_TOOLS[k]));
  const venues = new Set(HOOD_SPOTS.filter((s) => s.name !== 'Meydan').map((s) => venueDoor(s.bx, s.by).join()));
  for (let y = o.y; y < o.y + o.h; y++) {
    let r = '';
    for (let x = o.x; x < o.x + o.w; x++) {
      const t = w.getTile(x, y), [dx, dy] = w.doorOf(x, y);
      r += isRoad(t) ? 'r' : hall && dx === hall[0] && dy === hall[1] ? 'm' : venues.has(`${dx},${dy}`) ? 'v' : zoneOf(t) === Zone.None && !w.auxAt(x, y) ? '.' : green.has(w.kindIdAt(dx, dy)) ? 'g' : zoneOf(t) === Zone.Residential ? 'h' : 'b';
    }
    rows.push(r);
  }
  const lots = [...w.parcels.values()].filter((p) => p.name).map((p) => ({ name: p.name, x: p.x, y: p.y, w: p.w, h: p.h, home: p.owner !== 'sys' }));
  return { districts: d, rows, lots, hall: hall ?? null, works: w.muni?.works ?? [] };
}
