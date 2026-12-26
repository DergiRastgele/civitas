/**
 * dergirastgele.com embed (`?embed`): the page shows only the scene; the site's own interface (Angular, in the parent page) drives
 * the game through window messages and shows its state. Nothing here runs without `?embed`.
 *
 * Parent → game: {type:'mahalle:ticket', ticket, name, rate} first (the sign-in ticket the site's API signed, the member's name,
 * how many city units one RG buys), then {type:'mahalle:cmd', cmd, ...}.
 * Game → parent: {type:'mahalle:ready'} (with '*', nothing in it), then, only to the parent that sent the ticket, {type:'mahalle:state', ...}.
 */
import { TOOLS, type UI } from './ui';
import { TOOL_LADDERS } from './picker';
import type { ToolId } from './input';
import { KIND_NAMES } from '@msimcity/shared';

export const EMBED = typeof location !== 'undefined' && new URLSearchParams(location.search).has('embed');
/** origins allowed to drive the game: this page's own (the site proxies the game under its domain) and VITE_EMBED_ORIGINS */
const ALLOWED = new Set([typeof location !== 'undefined' ? location.origin : '', ...String(import.meta.env.VITE_EMBED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)]);
let parentOrigin = '';
/** city units per RG (the site's rate); amounts the scene still shows (the road tool's cost chip) are written in RG */
let rate = 1000;
/** "$0.50 a day" → "0,001 RG a day" in embed mode (texts the game builds with dollars) */
export const cash = (s: string) => (EMBED ? s.replace(/\$([0-9][0-9.,]*)/g, (_, n: string) => rg(Number(n.replace(/,/g, '')))) : s);
export const rg = (n: number) => { const v = n / rate; return `${v.toLocaleString('tr-TR', v && Math.abs(v) < 1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 })} RG`; };

const post = (m: Record<string, unknown>) => { if (EMBED && parentOrigin) window.parent.postMessage({ type: 'mahalle:state', ...m }, parentOrigin); };

let shown = false;
/** The first full picture is drawn: said once, so the page can take its loading cover off. */
export function embedShown() { if (!shown && parentOrigin) { shown = true; post({ shown: true }); } }

let ticketWait: ((t: { ticket: string; name: string }) => void) | null = null;
let ticket: { ticket: string; name: string } | null = null;
/** the newest ticket; asks the parent for a fresh one when `renew` (the server said the old one expired) */
export function siteTicket(renew = false): Promise<{ ticket: string; name: string }> {
  if (ticket && !renew) return Promise.resolve(ticket);
  if (renew && parentOrigin) window.parent.postMessage({ type: 'mahalle:needTicket' }, parentOrigin);
  return new Promise((r) => { ticketWait = r; });
}
export const siteToken = () => ticket?.ticket ?? '';

interface Host {
  ui: UI;
  setTool(t: ToolId): void;
  send(m: Record<string, unknown>): void;
  key(key: string, shift?: boolean): void;
  closeBuilding(): void;
  closeParcel(): void;
  focus(x: number, y: number): void;
  me(): string | undefined;
  /** Mahalle V2: the members walking about (mahalleAvatars.ts) */
  avatars: { follow(on: boolean): void; walkTo(id: string): void; look(l: unknown): void; home(on: boolean): void; onPeople(fn: (list: { id: string; name: string }[]) => void): void; onVenue(fn: (name: string | null) => void): void; walkTile(x: number, y: number): void;
    say(text: string): void; muni(m: Record<string, unknown>): void; pick(on: boolean): void; mark(rects: number[][]): void; onPick(fn: (x: number, y: number) => void): void; onMuni(fn: (m: Record<string, unknown>) => void): void; onSay(fn: (m: { id: string; name: string; text: string; mid: string }) => void): void };
  /** the game's own panels the site opens on request (lines, traffic, policies, ads): their element and how to open/close them */
  panels: Record<string, { el(): HTMLElement | null; open(on: boolean): void }>;
}

/** Hooks the UI's outputs (money, tool, clock, panels, toasts) to messages, and the parent's commands to the game. */
export function attachEmbed(h: Host) {
  if (!EMBED) return;
  document.body.classList.add('embed');
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !ALLOWED.has(e.origin)) return;
    const m = e.data as { type?: string; cmd?: string; [k: string]: unknown };
    if (m?.type === 'mahalle:ticket' && typeof m.ticket === 'string') {
      parentOrigin = e.origin;
      if (Number(m.rate) > 0) rate = Number(m.rate);
      ticket = { ticket: m.ticket, name: String(m.name ?? '').slice(0, 20) };
      ticketWait?.(ticket); ticketWait = null;
      post({ catalogue: catalogue() });
      return;
    }
    if (m?.type !== 'mahalle:cmd' || e.origin !== parentOrigin) return;
    switch (m.cmd) {
      case 'tool': return h.setTool(String(m.id) as ToolId);
      case 'key': return h.key(String(m.key), m.shift === true);
      case 'tax': return h.send({ t: 'parcel', id: Number(m.id), taxRate: Number(m.rate) });
      case 'rename': return h.send({ t: 'parcel', id: Number(m.id), name: String(m.name ?? '').slice(0, 40) });
      case 'closeBuilding': return h.closeBuilding();
      case 'closeParcel': return h.closeParcel();
      case 'focus': return h.focus(Number(m.x), Number(m.y));
      case 'rate': if (Number(m.rate) > 0) rate = Number(m.rate); return;
      case 'panel': return panel(h, String(m.name), m.on !== false);
      case 'follow': return h.avatars.follow(m.on !== false);
      case 'walkTo': return h.avatars.walkTo(String(m.id));
      case 'muni': return h.avatars.muni({ op: m.op, tool: m.tool, x: m.x, y: m.y, x2: m.x2, y2: m.y2, i: m.i, name: m.name, id: m.id, list: m.list });
      case 'mark': return h.avatars.mark((Array.isArray(m.rects) ? m.rects : []).filter((r): r is number[] => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)).slice(0, 401)); // what is chosen for demolition, in red
      case 'pick': return h.avatars.pick(m.on === true); // the mayor's tools: a tap names a tile instead of walking there
      case 'look': return h.avatars.look(m.look);
      case 'home': return h.avatars.home(m.on === true);
      case 'say': return h.avatars.say(String(m.text ?? '').slice(0, 120));
      case 'walkTile': return h.avatars.walkTile(Math.floor(Number(m.x)), Math.floor(Number(m.y)));
    }
  });
  window.parent.postMessage({ type: 'mahalle:ready' }, '*');
  // a panel closed from inside (its own ×, Esc) tells the parent too
  const watch = new MutationObserver(() => post({ panels: openPanels(h) }));
  setTimeout(() => { for (const p of Object.values(h.panels)) { const el = p.el(); if (el) watch.observe(el, { attributes: true, attributeFilter: ['class'] }); } }, 0);

  // the UI's outputs, unchanged inside (its DOM is hidden by body.embed), copied to the parent
  const ui = h.ui as unknown as Record<string, (...a: unknown[]) => unknown>;
  const tap = (name: string, after: (...a: any[]) => void) => {
    const orig = ui[name].bind(h.ui);
    ui[name] = (...a: unknown[]) => { const r = orig(...a); try { after(...a); } catch { /* the bridge never breaks the game */ } return r; };
  };
  let lastClock = 0;
  tap('setMoney', (n: number) => post({ money: n, me: h.me() }));
  tap('setTool', (t: string) => post({ tool: t }));
  tap('setClock', (day: number, frac: number) => { const now = Date.now(); if (now - lastClock > 1000) { lastClock = now; post({ day, frac }); } });
  tap('setWorldStats', (s: { population: number; jobs: number; employed: number }, players: number) => post({ stats: { population: s.population, jobs: s.jobs, employed: s.employed, players } }));
  tap('toast', (kind: string, msg: string) => post({ toast: { kind, msg } }));
  tap('notice', (text: string) => post({ toast: { kind: 'info', msg: text } }));
  tap('showParcel', (p: Record<string, unknown>, owner: { name?: string } | undefined, mine: boolean) => post({ parcel: { id: p.id, name: p.name, x: p.x, y: p.y, w: p.w, h: p.h, taxRate: p.taxRate, owner: owner?.name ?? null, mine } }));
  tap('showBuilding', (info: { kind: number; x: number; y: number }) => post({ building: { ...JSON.parse(JSON.stringify(info)), kindName: KIND_NAMES[info.kind] ?? '', ownName: h.ui.nameOf(info.x, info.y) } }));
  tap('hideBuilding', () => post({ building: null }));
  tap('setLocks', (tech: readonly string[]) => post({ tech: [...tech] }));
  h.avatars.onPeople((list) => post({ people: list, me: h.me() }));
  h.avatars.onVenue((name) => post({ venue: name }));
  h.avatars.onPick((x, y) => post({ pick: [x, y] }));
  h.avatars.onMuni((m) => post(m));
  h.avatars.onSay((m) => post({ chat: m }));
}

/** opens one of the game's own panels (shown in embed mode only while asked for, in the site's colours), closing the others */
function panel(h: Host, name: string, on: boolean) {
  for (const [n, p] of Object.entries(h.panels)) {
    const el = p.el();
    if (n === name) { if (el) { if (on) el.setAttribute('data-embed-show', ''); else el.removeAttribute('data-embed-show'); } p.open(on); }
    else if (on && el && !el.classList.contains('hidden')) { el.removeAttribute('data-embed-show'); p.open(false); }
  }
  post({ panels: openPanels(h) });
}
const openPanels = (h: Host) => Object.entries(h.panels).filter(([, p]) => { const el = p.el(); return !!el && el.hasAttribute('data-embed-show') && !el.classList.contains('hidden'); }).map(([n]) => n);

/** the tools and size ladders, with their costs in city units, for the parent's tool bar */
function catalogue() {
  const num = (s?: string) => Number(String(s ?? '').replace(/[^0-9.]/g, '')) || 0;
  return {
    tools: TOOLS.map((t) => ({ id: t.id, label: t.label, group: t.group ?? '', color: t.color ?? '', cost: num(t.cost), perTile: !!t.cost?.includes('/tile') })),
    ladders: TOOL_LADDERS.map((l) => ({ id: l.group.id, label: l.group.label, color: l.group.color, tiers: l.tiers.map((k) => ({ id: k.tool!.id, label: k.tool!.label, cost: k.tool!.cost })) })),
  };
}
