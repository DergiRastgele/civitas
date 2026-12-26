/**
 * dergirastgele Mahalle: the municipality ("Rastgele Belediyesi"). The site's ticket says who holds office (auth.ts); the mayor
 * lays streets, puts up parks and public buildings and takes them down again inside the open neighbourhoods. Members' own lots
 * are out of reach, so is what the page needs to work (venue buildings, the town hall, the street round the square, the one
 * street a house has). Works cost nothing for now and are kept in a public log. Around the first neighbourhood lie the areas
 * later ones are opened in by the mayor (about one per hundred members). Each neighbourhood may have a muhtar, a home owner the
 * mayor names; the muhtar does the same works, inside their own neighbourhood only.
 */
import { CIVIC_TOOLS, KIND_NAMES, Terrain, Zone, familyOf, footprintOf, footprintTile, isMultiTile, isRoad, packTile, eachTile, planStructure, subFor, terrainOf, zoneOf, type Placed } from '@msimcity/shared';
import { DECOR, FIRST_HOOD, HOOD, HOOD_SPOTS, decorate, homeOf, hoodAt, hoodLots, inHoodNo, inOpen, lotFree, openHoods, plantFreeLots, venueDoor } from './mahalle';
import { emptyStats, type World } from './world';

export interface Work { at: number; who: string; op: 'build' | 'road' | 'raze' | 'open' | 'muhtar'; /** a building's kind; the neighbourhood's name for 'open' and 'muhtar' */ kind: string; x: number; y: number; n: number; /** who became muhtar ('' = the office was emptied) */ to?: string }
/** `at`: when it was opened (the first one always is); `hall`: its muhtarlık's door */
export interface Hood { name?: string; at?: number; hall?: [number, number]; muhtar?: { id: string; name: string } }
/** saved with the world (snapshot.ts): `hall` is the town hall's door; its presence also says the first furnishing is done, so what the mayor takes down stays down */
export interface MuniSave { hall?: [number, number]; works: Work[]; hoods?: Record<number, Hood> }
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
  yours: 'Muhtar yalnızca kendi mahallesinde iş yapabilir.', mayor: 'Bunu yalnızca belediye başkanı yapabilir.', opened: 'Bu mahalle zaten açık.', name: 'Mahalle adı 2–24 harf olmalı.', same: 'Bu adda bir mahalle var.',
  muhtar: 'Muhtar olacak kişinin mahallede bir evi olmalı.', closed: 'Önce mahalleyi aç.', land: 'Bu alanda bir üyenin arsası var, mahalle açılamaz.',
};

export interface District { name: string; x: number; y: number; w: number; h: number; open: boolean; muhtar: string | null; muhtarId?: string; homes?: number; free?: number; rows?: string[] }
export const FIRST_NAME = 'Merkez Mahallesi';
export const hoodName = (w: World, i: number) => w.muni?.hoods?.[i]?.name ?? (i === FIRST_HOOD ? FIRST_NAME : '');
const LAND = [0, 1, 2, 3, 4, 5, 6, 7, 8];
/** the municipality's land: the first neighbourhood in the middle, eight areas round it for the next ones (they share their edge street) */
export function districts(w: World): District[] {
  const open = new Set(openHoods(w)), homes = [...w.parcels.values()].filter((p) => p.name && p.owner !== 'sys');
  return LAND.map((i) => {
    const [x, y] = hoodAt(i), m = w.muni?.hoods?.[i]?.muhtar, d: District = { name: hoodName(w, i), x, y, w: HOOD.size, h: HOOD.size, open: open.has(i), muhtar: m?.name ?? null };
    if (!d.open) return d;
    return { ...d, muhtarId: m?.id, homes: homes.filter((p) => inHoodNo(i, p.x, p.y)).length, free: hoodLots(i).filter(([a, b]) => lotFree(w, a, b)).length, rows: rowsOf(w, d) };
  });
}
/** the neighbourhood this player is muhtar of, or null */
export const muhtarOf = (w: World, id: string): number | null => LAND.find((i) => w.muni?.hoods?.[i]?.muhtar?.id === id) ?? null;

const PARK = CIVIC_TOOLS.citypark;
const isTree = (w: World, x: number, y: number) => w.kindIdAt(x, y) === PARK && !w.auxAt(x, y);
const bare = (w: World, x: number, y: number) => packTile(terrainOf(w.getTile(x, y)), false, 0, 0);
/** null when the office holder may work on this tile; `by` = the muhtar's neighbourhood, left out for the mayor */
const land = (w: World, x: number, y: number, by?: number): string | null => {
  if (!inOpen(w, x, y)) return MSG.out;
  if (by !== undefined && !inHoodNo(by, x, y)) return MSG.yours;
  const p = w.parcelAt(x, y);
  return p && p.owner !== 'sys' ? MSG.member : null;
};

/** the kind laid over the tapped tile, its door on a street; single trees in the way are cleared. Tries the tap as the north-west corner first. */
function layOver(w: World, kind: number, x: number, y: number, by?: number): Placed | null {
  const env = {
    tile: (a: number, b: number) => (isTree(w, a, b) ? bare(w, a, b) : w.getTile(a, b)), aux: (a: number, b: number) => w.auxAt(a, b),
    sub: (a: number, b: number) => (isTree(w, a, b) ? 0 : w.subAt(a, b)), land: (a: number, b: number) => land(w, a, b, by),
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

export function muniBuild(w: World, tool: string, x: number, y: number, by?: number): Result {
  if (!MUNI_TOOLS.has(tool)) return no(MSG.tool);
  const why = land(w, x, y, by);
  if (why) return no(why);
  const kind = CIVIC_TOOLS[tool], t = w.getTile(x, y);
  if (isRoad(t)) return no(MSG.road);
  if (w.auxAt(x, y) || (zoneOf(t) !== Zone.None && !isTree(w, x, y))) return no(MSG.taken);
  if (!isMultiTile(kind)) {
    if (kind === PARK && isTree(w, x, y)) return no(MSG.taken);
    if (!GREEN.has(tool) && !w.hasRoadAccess(x, y)) return no(MSG.street);
    w.setTile(x, y, packTile(terrainOf(t), false, familyOf(kind), 1), subFor(kind));
  } else {
    const placed = layOver(w, kind, x, y, by);
    if (!placed) return no(MSG.fit);
    put(w, kind, placed);
  }
  return { ok: true, kind: KIND_NAMES[kind], n: 1 };
}

/** a street from (x, y) to (x2, y2): along the longer way first, then one corner. All or nothing. */
export function muniRoad(w: World, x: number, y: number, x2: number, y2: number, by?: number): Result {
  const path: [number, number][] = [[x, y]], sx = Math.sign(x2 - x), sy = Math.sign(y2 - y);
  if (Math.abs(x2 - x) + Math.abs(y2 - y) > 2 * HOOD.size) return no(MSG.out);
  let cx = x, cy = y;
  const goX = () => { while (cx !== x2) path.push([cx += sx, cy]); }, goY = () => { while (cy !== y2) path.push([cx, cy += sy]); };
  if (Math.abs(x2 - x) >= Math.abs(y2 - y)) { goX(); goY(); } else { goY(); goX(); }
  const fresh = path.filter(([a, b]) => !isRoad(w.getTile(a, b)));
  for (const [a, b] of path) if (!inOpen(w, a, b)) return no(MSG.out);
  for (const [a, b] of fresh) {
    const why = land(w, a, b, by);
    if (why) return no(why);
    if (w.auxAt(a, b) || (zoneOf(w.getTile(a, b)) !== Zone.None && !isTree(w, a, b))) return no(MSG.taken);
  }
  if (!fresh.length) return no(MSG.road);
  for (const [a, b] of fresh) w.setTile(a, b, packTile(terrainOf(w.getTile(a, b)), true, 0, 0));
  return { ok: true, kind: 'road', n: fresh.length };
}

/** the doors of the town hall and every muhtarlık */
const halls = (w: World) => new Set([w.muni?.hall, ...Object.values(w.muni?.hoods ?? {}).map((h) => h.hall)].filter(Boolean).map((d) => d!.join()));

/** what a demolition at (x, y) would take down, or why it may not */
export function muniTarget(w: World, x: number, y: number, by?: number): Result {
  const why = land(w, x, y, by);
  if (why) return no(why);
  const t = w.getTile(x, y);
  if (isRoad(t)) {
    const b = HOOD.block + 1, lo = 2 * b, hi = lo + b;
    for (const i of openHoods(w)) {
      const [hx, hy] = hoodAt(i), rx = x - hx, ry = y - hy;
      if (rx >= lo && rx <= hi && ry >= lo && ry <= hi && (rx === lo || rx === hi || ry === lo || ry === hi)) return no(MSG.ring);
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const hx = x + dx, hy = y + dy, p = w.parcelAt(hx, hy);
      if (!p || p.owner === 'sys' || isRoad(w.getTile(hx, hy)) || zoneOf(w.getTile(hx, hy)) !== Zone.Residential) continue;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, c]) => (hx + a !== x || hy + c !== y) && isRoad(w.getTile(hx + a, hy + c)))) return no(MSG.home);
    }
    return { ok: true, kind: 'road', n: 1 };
  }
  if (zoneOf(t) === Zone.None && !w.auxAt(x, y)) return no(MSG.none);
  const [dx, dy] = w.doorOf(x, y);
  if (halls(w).has(`${dx},${dy}`)) return no(MSG.hall);
  for (const s of HOOD_SPOTS) { if (s.name === 'Meydan') continue; const [vx, vy] = venueDoor(s.bx, s.by); if (dx === vx && dy === vy) return no(MSG.venue); }
  return { ok: true, kind: KIND_NAMES[w.kindIdAt(dx, dy)] ?? '', n: 1 };
}
export function muniRaze(w: World, x: number, y: number, by?: number): Result {
  const r = muniTarget(w, x, y, by);
  if (!r.ok) return r;
  const s = w.auxAt(x, y) ? w.structureAt(x, y) : null;
  if (s) w.removeStructure(s); else w.setTile(x, y, bare(w, x, y));
  return r;
}
/** what the demolition tool marks: everything the office may take down that touches the rectangle, each once. Streets only when tapped alone, so an area never cuts them. */
export interface Mark { x: number; y: number; w: number; h: number; kind: string }
export const MARKS = 400;
export function muniMarks(w: World, x: number, y: number, x2: number, y2: number, by?: number): Mark[] {
  const out: Mark[] = [], seen = new Set<string>(), one = x === x2 && y === y2, s = HOOD.size - 1, clamp = (v: number, lo: number) => Math.max(lo - s, Math.min(lo + 2 * s, v));
  for (let b = clamp(Math.min(y, y2), HOOD.y0); b <= clamp(Math.max(y, y2), HOOD.y0); b++) for (let a = clamp(Math.min(x, x2), HOOD.x0); a <= clamp(Math.max(x, x2), HOOD.x0); a++) {
    if (out.length >= MARKS || (!one && isRoad(w.getTile(a, b)))) continue;
    const r = muniTarget(w, a, b, by);
    if (!r.ok) continue;
    const p = w.auxAt(a, b) ? w.structureAt(a, b) : null;
    let ax = a, ay = b, bx = a, bb = b;
    if (p) eachTile(p, (tx, ty) => { ax = Math.min(ax, tx); ay = Math.min(ay, ty); bx = Math.max(bx, tx); bb = Math.max(bb, ty); });
    if (seen.has(`${ax},${ay}`)) continue;
    seen.add(`${ax},${ay}`);
    out.push({ x: ax, y: ay, w: bx - ax + 1, h: bb - ay + 1, kind: r.kind });
  }
  return out;
}

/** the new neighbourhood's name as it is shown ("Çınar" → "Çınar Mahallesi"), or null */
const cleanName = (v: string) => { const n = v.replace(/\s+/g, ' ').trim().replace(/ mahallesi$/i, ''); return /^[\p{L}\d][\p{L}\d .'-]{1,23}$/u.test(n) ? n + ' Mahallesi' : null; };
export const OFFICE = (hood: string) => hood + ' Muhtarlığı';
/** opens one of the eight areas: streets, a square with its muhtarlık, home lots with a little green. Hills and water there are levelled. */
export function openHood(w: World, i: number, rawName: string, at: number): Result {
  if (!LAND.includes(i)) return no(MSG.out);
  if (openHoods(w).includes(i)) return no(MSG.opened);
  const name = cleanName(rawName);
  if (!name) return no(MSG.name);
  if (openHoods(w).some((o) => hoodName(w, o).toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) return no(MSG.same);
  const [hx, hy] = hoodAt(i), b = HOOD.block + 1, fresh: [number, number][] = [];
  for (let y = hy; y < hy + HOOD.size; y++) for (let x = hx; x < hx + HOOD.size; x++) if (!inOpen(w, x, y)) fresh.push([x, y]); // the shared edge street stays as it is
  if (fresh.some(([x, y]) => w.parcelAt(x, y))) return no(MSG.land);
  for (const [x, y] of fresh) { const s = w.auxAt(x, y) ? w.structureAt(x, y) : null; if (s) w.removeStructure(s); }
  for (const [x, y] of fresh) w.setTile(x, y, packTile(Terrain.Grass, (x - hx) % b === 0 || (y - hy) % b === 0, 0, 0));
  const hood: Hood = (((w.muni ??= { works: [] }).hoods ??= {})[i] = { name, at });
  const x0 = hx + 1 + 2 * b, y0 = hy + 1 + 2 * b, parcel = { id: w.nextId++, owner: 'sys', name: OFFICE(name), x: x0, y: y0, w: HOOD.block, h: HOOD.block, taxRate: 0, stats: emptyStats() };
  w.parcels.set(parcel.id, parcel);
  for (let y = y0; y < y0 + HOOD.block; y++) for (let x = x0; x < x0 + HOOD.block; x++) w.setParcelId(x, y, parcel.id);
  w.dirtyParcels.add(parcel.id);
  decorate(w, x0, y0, [['oldcityhall', 2, 0], ...DECOR.Meydan], name);
  hood.hall = w.doorOf(x0 + 2, y0);
  plantFreeLots(w, hoodLots(i));
  return { ok: true, kind: name, n: 1 };
}
/** names (or with '' dismisses) a neighbourhood's muhtar: any member with a home; one person holds one office */
export function setMuhtar(w: World, i: number, id: string): Result & { was?: string } {
  if (!openHoods(w).includes(i)) return no(MSG.closed);
  const p = id ? w.players.get(id) : undefined;
  if (id && (!p || !homeOf(w, id))) return no(MSG.muhtar);
  const hoods = ((w.muni ??= { works: [] }).hoods ??= {}), was = hoods[i]?.muhtar?.id;
  if (p) for (const h of Object.values(hoods)) if (h.muhtar?.id === id) delete h.muhtar;
  const h = (hoods[i] ??= {});
  if (p) h.muhtar = { id, name: p.name }; else delete h.muhtar;
  return { ok: true, kind: hoodName(w, i), n: 1, was };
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

const GREENS = new Set(['citypark', 'playground', 'lakepark', 'fishinglake', 'botanic', 'allotments', 'cityfarm', 'naturereserve', 'skatepark'].map((k) => CIVIC_TOOLS[k]));
/** a neighbourhood tile by tile: '.' ground, 'r' street, 'g' green, 'b' building, 'v' venue, 'm' town hall or muhtarlık, 'h' home */
function rowsOf(w: World, d: { x: number; y: number; w: number; h: number }): string[] {
  const rows: string[] = [], office = halls(w), venues = new Set(HOOD_SPOTS.filter((s) => s.name !== 'Meydan').map((s) => venueDoor(s.bx, s.by).join()));
  for (let y = d.y; y < d.y + d.h; y++) {
    let r = '';
    for (let x = d.x; x < d.x + d.w; x++) {
      const t = w.getTile(x, y), [dx, dy] = w.doorOf(x, y), door = `${dx},${dy}`;
      r += isRoad(t) ? 'r' : zoneOf(t) === Zone.None && !w.auxAt(x, y) ? '.' : office.has(door) ? 'm' : venues.has(door) ? 'v' : GREENS.has(w.kindIdAt(dx, dy)) ? 'g' : zoneOf(t) === Zone.Residential ? 'h' : 'b';
    }
    rows.push(r);
  }
  return rows;
}
/** the administrative map, for the site's panel. `rows` = the first neighbourhood's, for a page from before the others could open. */
export function muniMap(w: World) {
  const d = districts(w), lots = [...w.parcels.values()].filter((p) => p.name).map((p) => ({ name: p.name, x: p.x, y: p.y, w: p.w, h: p.h, home: p.owner !== 'sys', ...(p.owner === 'sys' ? {} : { owner: p.owner, who: w.players.get(p.owner)?.name ?? '' }) }));
  return { districts: d, rows: d[FIRST_HOOD].rows!, lots, hall: w.muni?.hall ?? null, works: w.muni?.works ?? [] };
}
