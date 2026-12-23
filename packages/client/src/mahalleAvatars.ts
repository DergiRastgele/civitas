/**
 * dergirastgele Mahalle V2 (#1205–#1208): members walking about the neighbourhood. The server (server/src/mahalle.ts) keeps
 * each member's path; this draws them with the pedestrians' figure in the colours of their site character, writes their
 * name over their head, and keeps the camera on the member's own figure while following is on.
 */
import { Group, Vector3, type Camera } from 'three';
import { Crowd, G, type Look } from './render/people';

export interface AvLook { skin: number; hair: number; top: number; legs: number; shoes: number; style: string[] }
interface Av { id: string; name: string; look: AvLook | null; path: [number, number][]; t0: number; at: [number, number]; yaw: number; gait: number }
const SPEED = 2.4; // tiles a second, as the server
const DEFAULT: AvLook = { skin: 0xeec1a0, hair: 0x2b1d14, top: 0x7a8a6a, legs: 0x2f4a73, shoes: 0xf0f0f0, style: ['hairCap'] };

function lookOf(l: AvLook | null): Look {
  const v = l ?? DEFAULT;
  let f = 0;
  for (const s of v.style) if (s in G) f |= 1 << G[s as keyof typeof G];
  return { a: [v.skin, v.hair, v.top, v.legs], b: [v.top, v.shoes, v.top, f], height: 1.12, girth: 1.05, stoop: 0, pace: 0.014, phone: false, turn: 0, dress: 'l', student: false };
}

function along(a: Av, now: number): { at: [number, number]; moving: boolean; dir: [number, number] } {
  let left = Math.max(0, (now - a.t0) / 1000) * SPEED;
  for (let i = 1; i < a.path.length; i++) {
    const [x0, y0] = a.path[i - 1], [x1, y1] = a.path[i], d = Math.hypot(x1 - x0, y1 - y0);
    if (left <= d) { const f = d ? left / d : 1; return { at: [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f], moving: true, dir: [x1 - x0, y1 - y0] }; }
    left -= d;
  }
  return { at: a.path[a.path.length - 1], moving: false, dir: [0, 0] };
}

export class AvatarsView {
  group = new Group();
  private crowd = new Crowd(true, 96, undefined, true);
  private avs = new Map<string, Av>();
  private labels = new Map<string, HTMLDivElement>();
  private layer: HTMLDivElement;
  private v = new Vector3();
  me = '';
  follow = true;
  /** the member list changed (who is here): for the site's "Mahallede kimler var" */
  onPeople: (list: { id: string; name: string }[]) => void = () => {};

  constructor(private groundY: (x: number, z: number) => number) {
    this.group.add(this.crowd.mesh);
    this.layer = document.createElement('div');
    this.layer.id = 'avNames';
    this.layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;overflow:hidden;font:600 12px/1.2 system-ui,sans-serif';
    document.body.appendChild(this.layer);
  }

  /** {t:'av'}: one or more members (all: the whole list on arrival) */
  update(m: { all?: boolean; you?: string; a: { id: string; name: string; look: AvLook | null; path: [number, number][]; age: number }[] }) {
    if (m.you) this.me = m.you;
    if (m.all) { for (const id of [...this.avs.keys()]) this.gone(id); }
    const now = performance.now();
    for (const d of m.a) {
      const old = this.avs.get(d.id);
      this.avs.set(d.id, { id: d.id, name: d.name, look: d.look, path: d.path, t0: now - d.age, at: old?.at ?? d.path[0], yaw: old?.yaw ?? 0, gait: old?.gait ?? 0 });
      if (!this.labels.has(d.id)) {
        const el = document.createElement('div');
        el.style.cssText = 'position:absolute;transform:translate(-50%,-100%);padding:2px 6px;border-radius:6px;background:rgba(21,18,14,.72);color:#eee7da;white-space:nowrap';
        this.layer.appendChild(el); this.labels.set(d.id, el);
      }
      this.labels.get(d.id)!.textContent = d.name;
    }
    this.people();
  }
  gone(id: string) {
    this.avs.delete(id);
    this.labels.get(id)?.remove(); this.labels.delete(id);
    this.people();
  }
  private people() { this.onPeople([...this.avs.values()].map((a) => ({ id: a.id, name: a.name }))); }

  /** where a member stands now (tile coordinates), e.g. to walk over to them */
  where(id: string): [number, number] | null { return this.avs.get(id)?.at ?? null; }

  frame(now: number, dt: number, camera: Camera, w: number, h: number, target: Vector3) {
    this.crowd.begin();
    for (const a of this.avs.values()) {
      const p = along(a, now);
      a.at = p.at;
      if (p.moving) a.yaw = Math.atan2(-p.dir[1], p.dir[0]);
      a.gait += ((p.moving ? 0.6 : 0) - a.gait) * Math.min(1, dt / 120);
      const x = p.at[0] + 0.5, z = p.at[1] + 0.5, y = this.groundY(x, z);
      if (!this.crowd.full) this.crowd.put(x, y, z, a.yaw, lookOf(a.look), (now * 0.014) % (200 * Math.PI), a.gait, 0);
      // the name over the head
      const el = this.labels.get(a.id)!;
      this.v.set(x, y + 0.62, z).project(camera);
      const on = this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1;
      el.style.display = on ? '' : 'none';
      if (on) { el.style.left = `${(this.v.x + 1) * 0.5 * w}px`; el.style.top = `${(1 - this.v.y) * 0.5 * h}px`; }
      el.style.outline = a.id === this.me ? '1px solid #c9a24a' : '';
      if (a.id === this.me && this.follow) { target.x += (x - target.x) * Math.min(1, dt / 250); target.z += (z - target.z) * Math.min(1, dt / 250); }
    }
    this.crowd.end();
  }
}
