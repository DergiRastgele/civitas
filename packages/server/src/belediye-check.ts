/** `npm run belediye:check`: the municipality's rules on a fresh neighbourhood (belediye.ts), the save round trip and the ticket's office */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRoad } from '@msimcity/shared';
import { World } from './world';
import { seedMahalle, ensureVenues, furnish, plantFreeLots, placeHome, homeLots, hoodAt, hoodLots, homeOf, inOpen, walkPath, buyRefusal, venueDoor, HOOD } from './mahalle';
import { MSG, MUNI_TOOLS, ensureHall, logWork, muniBuild, muniMap, muniRaze, muniRoad, muniTarget, muniMarks, openHood, setMuhtar, muhtarOf } from './belediye';
import { snapshotOf, worldFromSnapshot } from './snapshot';
import { siteAuth } from './auth';

const w = new World(7);
seedMahalle(w); ensureVenues(w); furnish(w); plantFreeLots(w); w.muni = { works: [] }; ensureHall(w);
const msg = (r: { ok: boolean; msg?: string }) => (r.ok ? 'ok' : r.msg);
const hall = w.muni!.hall!;
assert(hall, 'a town hall stands'); assert.equal(msg(muniRaze(w, ...hall)), MSG.hall);
const parcels = w.parcels.size; ensureHall(w); assert.equal(w.parcels.size, parcels, 'only once');

const home = placeHome(w, 'm-1', 'Defne', 1); assert(typeof home !== 'string');
const [hx, hy] = home.door;
assert.equal(msg(muniRaze(w, hx, hy)), MSG.member); assert.equal(msg(muniBuild(w, 'citypark', home.x + 1, home.y + 1)), MSG.member);
assert.equal(msg(muniRoad(w, home.x, home.y - 1, home.x, home.y + 4)), MSG.member);
const side = [[1, 0], [-1, 0]].map(([a, b]) => [hx + a, hy + b] as const).find(([a, b]) => isRoad(w.getTile(a, b)))!;
assert.equal(msg(muniTarget(w, ...side)), MSG.home, 'the only street of a house stays');
assert.equal(msg(muniRaze(w, ...venueDoor(1, 1))), MSG.venue);
assert.equal(msg(muniRaze(w, HOOD.x0 + 14, HOOD.y0 + 15)), MSG.ring);
assert.equal(msg(muniBuild(w, 'citypark', 500, 500)), MSG.out); assert.equal(msg(muniBuild(w, 'airport', 0, 0)), MSG.tool);

// every building goes up on an empty block and comes down again; the ground is as it was
const x0 = HOOD.x0 + 1 + 4 * 7, y0 = HOOD.y0 + 1 + 4 * 7;
for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) if (muniTarget(w, x, y).ok) muniRaze(w, x, y);
const block = () => { let s = ''; for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) s += `${w.getTile(x, y)},${w.auxAt(x, y)} `; return s; };
const empty = block();
for (const tool of MUNI_TOOLS) {
  const r = muniBuild(w, tool, x0, y0);
  assert(r.ok, `${tool}: ${msg(r)}`); assert.notEqual(block(), empty);
  if (tool !== 'citypark') assert.equal(msg(muniBuild(w, 'library', x0, y0)), MSG.taken, tool); // a single tree makes way
  assert(muniRaze(w, x0, y0).ok, tool); assert.equal(block(), empty, `${tool} leaves the ground clean`);
}
// a street through the block, and off again; a lot the municipality built on is not given to a new member
assert.equal((muniRoad(w, x0 - 1, y0 + 2, x0 + 6, y0 + 2) as { n: number }).n, 6);
for (let x = x0; x < x0 + 6; x++) assert(muniRaze(w, x, y0 + 2).ok);
for (const [x, y] of homeLots()) if (!w.parcelAt(x, y) && !isRoad(w.getTile(x, y))) muniBuild(w, 'playground', x, y);
assert.equal(placeHome(w, 'm-2', 'Kaan', 1), 'full');

// many places at once: an area names each building once, leaves streets, members' lots and the town hall out
for (const m of muniMarks(w, x0, y0, x0 + 5, y0 + 5)) muniRaze(w, m.x, m.y);
muniBuild(w, 'funfair', x0, y0); muniBuild(w, 'fishinglake', x0 + 4, y0 + 4);
const area = muniMarks(w, x0 - 1, y0 - 1, x0 + 6, y0 + 6);
assert.deepEqual(area.map((m) => [m.x, m.y, m.w, m.h]).filter((m) => m[2] > 1), [[x0, y0, 3, 3], [x0 + 4, y0 + 4, 2, 2]]);
const all = muniMarks(w, -999, -999, 999, 999);
assert(all.length > 50 && !all.some((m) => m.kind === 'road' || m.kind === 'Old City Hall' || w.parcelAt(m.x, m.y)?.owner === 'm-1'));
for (const m of area) assert(muniRaze(w, m.x, m.y).ok); assert.equal(block(), empty);

// a new neighbourhood east of the first: refused names, streets joined, the muhtarlık safe, homes given out there once the first is full
const EAST = 5, [ex, ey] = hoodAt(EAST);
assert(buyRefusal(ex + 2, ey + 2, 1, 1, w)); assert.equal(msg(openHood(w, EAST, ' x ', 5)), MSG.name); assert.equal(msg(openHood(w, 9, 'Deniz', 5)), MSG.out); assert.equal(msg(openHood(w, EAST, 'merkez', 5)), MSG.same);
const edge = w.getTile(ex, ey + 3);
assert.equal((openHood(w, EAST, '  Çınar   mahallesi ', 5) as { kind: string }).kind, 'Çınar Mahallesi'); assert.equal(msg(openHood(w, EAST, 'Deniz', 6)), MSG.opened);
assert.equal(w.getTile(ex, ey + 3), edge, 'the shared street is left alone'); assert.equal(buyRefusal(ex + 2, ey + 2, 1, 1, w), null);
const mh = w.muni!.hoods![EAST].hall!; assert.equal(msg(muniRaze(w, ...mh)), MSG.hall); assert.equal(msg(muniRaze(w, ex + 14, ey + 15)), MSG.ring);
assert.equal(hoodLots(EAST).length, 96);
for (const [x, y] of hoodLots(4)) muniBuild(w, 'playground', x, y);
const kaan = placeHome(w, 'm-2', 'Kaan', 1); assert(typeof kaan !== 'string' && kaan.x > ex); assert(isRoad(w.getTile(homeOf(w, 'm-2')![0] - 1, homeOf(w, 'm-2')![1])) || isRoad(w.getTile(homeOf(w, 'm-2')![0] + 1, homeOf(w, 'm-2')![1])), 'the house looks at a street');
const walkable = (x: number, y: number) => isRoad(w.getTile(x, y)); // on the streets
assert(walkPath([-4, -4], [ex + 35, ey + 35], walkable, (a, b) => inOpen(w, a, b)), 'one can walk there'); assert.notDeepEqual(walkPath([-4, -4], [ex + 35, ey + 35], walkable)?.at(-1), [ex + 35, ey + 35]);

// the muhtar: a home owner, one office each, works at home only
w.getOrCreatePlayer('m-1', 'Defne', 0); w.getOrCreatePlayer('m-2', 'Kaan', 0); w.getOrCreatePlayer('m-3', 'Evsiz', 0);
assert.equal(msg(setMuhtar(w, EAST, 'm-3')), MSG.muhtar); assert.equal(msg(setMuhtar(w, 0, 'm-2')), MSG.closed);
assert(setMuhtar(w, 4, 'm-2').ok && setMuhtar(w, EAST, 'm-2').ok); assert.equal(muhtarOf(w, 'm-2'), EAST); assert.equal(w.muni!.hoods![4].muhtar, undefined);
const free = hoodLots(EAST).at(-1)!;
assert.equal(msg(muniBuild(w, 'library', x0, y0, EAST)), MSG.yours); assert(muniBuild(w, 'funfair', free[0], free[1], EAST).ok); assert.equal(msg(muniRaze(w, x0 - 1, y0 + 2, EAST)), MSG.yours);
assert(!muniMarks(w, -999, -999, 999, 999, EAST).some((m) => m.x < ex)); assert(muniRaze(w, free[0], free[1], EAST).ok);

logWork(w, { at: 1, who: 'Emir', op: 'road', kind: 'road', x: 0, y: 0, n: 6 });
const back = worldFromSnapshot(JSON.parse(JSON.stringify(snapshotOf(w))))!;
assert.deepEqual(back.muni, w.muni); assert.deepEqual(muniMap(back), muniMap(w), 'saved and loaded');
const map = muniMap(w); assert.equal(map.rows.length, 36); assert.equal(map.districts.filter((d) => d.open).length, 2);
assert.equal(map.districts[EAST].muhtar, 'Kaan'); assert.equal(map.districts[EAST].homes, 1); assert(map.districts[EAST].rows!.join('').includes('m'));
assert(setMuhtar(w, EAST, '').ok); assert.equal(muhtarOf(w, 'm-2'), null);
// all nine open: every one fits, and the longest walk stays quick
for (const i of [0, 1, 2, 3, 6, 7, 8]) { const r = openHood(w, i, `Deneme ${i}`, 10 + i); assert(r.ok, msg(r)); assert(w.muni!.hoods![i].hall); }
const t0 = performance.now(), far = walkPath([-53, -53], [52, 52], walkable, (a, b) => inOpen(w, a, b)), ms = performance.now() - t0; assert.equal(far!.length, 211); console.log(`longest walk ${ms.toFixed(0)} ms, map ${(JSON.stringify(muniMap(w)).length / 1024).toFixed(0)} KB`);
assert.deepEqual(muniMap(worldFromSnapshot(JSON.parse(JSON.stringify(snapshotOf(w))))!), muniMap(w));

const secret = 'a-test-secret-of-its-own', dir = join(tmpdir(), 'mhl-check-' + process.pid);
const auth = siteAuth({ secret, file: join(dir, 'a.json'), creditsFile: join(dir, 'c.json'), credit: () => undefined }).hook;
const ticket = (o: object) => { const b = Buffer.from(JSON.stringify({ sub: 'site:1', exp: Date.now() + 1e5, ...o })).toString('base64url'); return b + '.' + createHmac('sha256', secret).update(b).digest('base64url'); };
assert.equal((await auth.verify(ticket({ office: 'mayor' })))?.office, 'mayor'); assert.equal((await auth.verify(ticket({ office: 'king' })))?.office, undefined); assert.equal((await auth.verify(ticket({})))?.office, undefined);
const forged = ticket({}).split('.'); assert.equal(await auth.verify(Buffer.from(JSON.stringify({ sub: 'site:1', exp: Date.now() + 1e5, office: 'mayor' })).toString('base64url') + '.' + forged[1]), null);
console.log('belediye: tamam');
