/** `npm run belediye:check`: the municipality's rules on a fresh neighbourhood (belediye.ts), the save round trip and the ticket's office */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRoad } from '@msimcity/shared';
import { World } from './world';
import { seedMahalle, ensureVenues, furnish, plantFreeLots, placeHome, homeLots, venueDoor, HOOD } from './mahalle';
import { MSG, MUNI_TOOLS, ensureHall, logWork, muniBuild, muniMap, muniRaze, muniRoad, muniTarget } from './belediye';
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
assert(muniRaze(w, x0 + 2, y0 + 2).ok);
for (const [x, y] of homeLots()) if (!w.parcelAt(x, y) && !isRoad(w.getTile(x, y))) muniBuild(w, 'playground', x, y);
assert.equal(placeHome(w, 'm-2', 'Kaan', 1), 'full');

logWork(w, { at: 1, who: 'Emir', op: 'road', kind: 'road', x: 0, y: 0, n: 6 });
const back = worldFromSnapshot(JSON.parse(JSON.stringify(snapshotOf(w))))!;
assert.deepEqual(back.muni, w.muni); assert.deepEqual(muniMap(back), muniMap(w), 'saved and loaded');
assert.equal(muniMap(w).rows.length, 36); assert.equal(muniMap(w).districts.filter((d) => d.open).length, 1);

const secret = 'a-test-secret-of-its-own', dir = join(tmpdir(), 'mhl-check-' + process.pid);
const auth = siteAuth({ secret, file: join(dir, 'a.json'), creditsFile: join(dir, 'c.json'), credit: () => undefined }).hook;
const ticket = (o: object) => { const b = Buffer.from(JSON.stringify({ sub: 'site:1', exp: Date.now() + 1e5, ...o })).toString('base64url'); return b + '.' + createHmac('sha256', secret).update(b).digest('base64url'); };
assert.equal((await auth.verify(ticket({ office: 'mayor' })))?.office, 'mayor'); assert.equal((await auth.verify(ticket({ office: 'king' })))?.office, undefined); assert.equal((await auth.verify(ticket({})))?.office, undefined);
const forged = ticket({}).split('.'); assert.equal(await auth.verify(Buffer.from(JSON.stringify({ sub: 'site:1', exp: Date.now() + 1e5, office: 'mayor' })).toString('base64url') + '.' + forged[1]), null);
console.log('belediye: tamam');
