import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { AuthHook, AuthIdentity } from './net';

/**
 * Sign-in with Hanko (https://hanko.io, docs/accounts.md). Node only: net.ts sees just the AuthHook interface, so the
 * local-mode worker never loads this file.
 *
 * The browser signs in with Hanko's <hanko-auth> element and sends the session token (a JWT) in its hello. This checks the
 * token against the Hanko API's public keys (`/.well-known/jwks.json`, fetched once and cached by jose) and, when
 * HANKO_AUDIENCE is set, its `aud`. The token's `sub` is the Hanko user id; accounts.json binds it to one mayor (a player id).
 */
export interface HankoOptions {
  /** the Hanko API URL: the tenant's URL on Hanko Cloud (https://<id>.hanko.io) or a self-hosted hanko's public API */
  apiUrl: string;
  /** checked against the token's `aud` when set (Hanko's audience is the app's domain by default) */
  audience?: string;
  /** where the account bindings live (ACCOUNTS_FILE; by default accounts.json beside the world file) */
  file: string;
  /** AUTH_CLAIM_EXISTING=1: the first account to ask for a name a player already has (from before sign-in) takes that player */
  claimExisting?: boolean;
}

/** One sign-in's binding: the Hanko user (`sub`) is this player, under this name. */
interface Account { player: string; name: string; created: string; email?: string }
interface AccountsFile { version: 1; accounts: Record<string, Account> }

export function hankoAuth(o: HankoOptions): AuthHook {
  const apiUrl = o.apiUrl.replace(/\/+$/, '');
  const jwks = createRemoteJWKSet(new URL(`${apiUrl}/.well-known/jwks.json`));
  return {
    ...accountStore(o.file),
    claimExisting: !!o.claimExisting,
    async verify(token: string): Promise<AuthIdentity | null> {
      try {
        const { payload } = await jwtVerify(token, jwks, o.audience ? { audience: o.audience } : {});
        if (typeof payload.sub !== 'string' || !payload.sub) return null;
        const email = (payload as { email?: { address?: unknown } }).email?.address;
        return { sub: payload.sub, ...(typeof email === 'string' ? { email } : {}) };
      } catch (e) {
        // an expired or forged token is the player's problem (they sign in again); anything else (the JWKS unreachable) is ours
        const code = (e as { code?: string }).code ?? '';
        if (!code.startsWith('ERR_JWT') && !code.startsWith('ERR_JWS')) console.warn('hanko: token check failed:', (e as Error).message);
        return null;
      }
    },
  };
}

/**
 * Dev and UAT sign-in without a Hanko tenant (docs/accounts.md, "Dev sign-in"): DEV_AUTH_USERS="ana:pass,ben:pass" lists the
 * test logins. The page posts a user and password to POST /api/auth/dev; a match gets a token (HMAC-signed, 12 hours) that the
 * hello carries exactly as it would carry Hanko's, so everything after the token (accounts, the name step, expiry) is the same
 * code. The account id is `dev:<user>`, never a Hanko id. The key is DEV_AUTH_SECRET, or a random one per start (tokens then die
 * with a restart and the page asks again). Plain-text passwords in the environment: testing only, never a public server.
 */
export interface DevAuthOptions { users: string; secret?: string; file: string; claimExisting?: boolean }
const DEV_TOKEN_MS = 12 * 3600_000;

export function devAuth(o: DevAuthOptions): { hook: AuthHook; handle(req: IncomingMessage, res: ServerResponse): boolean } {
  const users = new Map<string, string>();
  for (const pair of o.users.split(',')) {
    const i = pair.indexOf(':');
    if (i > 0) users.set(pair.slice(0, i).trim().toLowerCase(), pair.slice(i + 1));
  }
  if (!users.size) throw new Error('DEV_AUTH_USERS has no user:password pairs');
  const key = o.secret ? Buffer.from(o.secret) : randomBytes(32);
  const sign = (body: string) => createHmac('sha256', key).update(body).digest('base64url');
  const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const hook: AuthHook = {
    ...accountStore(o.file),
    claimExisting: !!o.claimExisting,
    async verify(token: string) {
      const [body, mac] = token.split('.');
      if (!body || !mac || !same(mac, sign(body))) return null;
      try {
        const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as { sub?: unknown; exp?: unknown };
        if (typeof p.sub !== 'string' || typeof p.exp !== 'number' || p.exp < Date.now()) return null;
        return users.has(p.sub.slice(4)) ? { sub: p.sub } : null; // a user taken off the list is signed out
      } catch { return null; }
    },
  };
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    if (req.url?.split('?')[0] !== '/api/auth/dev') return false;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return true; }
    if (req.method !== 'POST') { res.writeHead(405, cors); res.end(); return true; }
    let raw = '';
    req.on('data', (d: Buffer) => { raw += d; if (raw.length > 4096) req.destroy(); });
    req.on('end', () => {
      let user = '', password = '';
      try { const j = JSON.parse(raw) as { user?: unknown; password?: unknown }; user = String(j.user ?? '').trim().toLowerCase(); password = String(j.password ?? ''); } catch { /* refused below */ }
      const want = users.get(user);
      if (want === undefined || !same(password, want)) {
        res.writeHead(401, { ...cors, 'content-type': 'application/json' });
        return res.end('{"error":"Unknown user or wrong password"}');
      }
      const exp = Date.now() + DEV_TOKEN_MS;
      const body = Buffer.from(JSON.stringify({ sub: `dev:${user}`, exp })).toString('base64url');
      res.writeHead(200, { ...cors, 'content-type': 'application/json' });
      res.end(JSON.stringify({ token: `${body}.${sign(body)}`, exp }));
    });
    return true;
  };
  return { hook, handle };
}

/** The account bindings (accounts.json), shared by every provider: a provider's user id -> the player it is. */
function accountStore(file: string): Pick<AuthHook, 'accountOf' | 'holderOf' | 'bind'> {
  const store = loadAccounts(file);
  /** player id -> account id, the reverse of the file */
  const holders = new Map<string, string>();
  for (const [sub, a] of Object.entries(store.accounts)) holders.set(a.player, sub);
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    writeFileSync(tmp, JSON.stringify(store, null, 1));
    renameSync(tmp, file);
  };
  return {
    accountOf(sub) { const a = store.accounts[sub]; return a ? { player: a.player, name: a.name } : undefined; },
    holderOf: (player) => holders.get(player),
    bind(who, player, name) {
      store.accounts[who.sub] = { player, name, created: new Date().toISOString(), ...(who.email ? { email: who.email } : {}) };
      holders.set(player, who.sub);
      save();
    },
  };
}

function loadAccounts(file: string): AccountsFile {
  if (!existsSync(file)) return { version: 1, accounts: {} };
  const j = JSON.parse(readFileSync(file, 'utf8')) as Partial<AccountsFile>; // a file that does not parse stops the server: never start over someone's accounts
  return { version: 1, accounts: j.accounts ?? {} };
}

/**
 * dergirastgele.com sign-in. The site's API signs a short ticket for a signed-in member, `base64url({sub, name, exp, office?}).hmac` (office 'mayor' runs the municipality, belediye.ts),
 * with SITE_AUTH_SECRET (HMAC-SHA256); the page hands it to the embedded game, whose hello carries it like any other token.
 * The account id is `site:<member id>`. The same secret guards the site's budget top-ups: POST /api/site/credit
 * {sub, amount, refId} with `x-site-key`, applied once per refId (credits.json beside the accounts), refused when the member
 * has not joined yet so the site can give the points back.
 */
export interface SiteAuthOptions {
  secret: string; file: string; creditsFile: string; credit(player: string, amount: number): number | undefined;
  /** Mahalle V2: the site's other calls under /api/site/ (same key): `player` is the member's mayor id, or undefined when they never joined */
  route?(path: string, body: Record<string, unknown>, player: string | undefined): { code: number; body: unknown };
}

export function siteAuth(o: SiteAuthOptions): { hook: AuthHook; handle(req: IncomingMessage, res: ServerResponse): boolean } {
  const key = Buffer.from(o.secret);
  const sign = (body: string) => createHmac('sha256', key).update(body).digest('base64url');
  const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const accounts = accountStore(o.file);
  const hook: AuthHook = {
    ...accounts,
    claimExisting: false,
    async verify(token: string) {
      const [body, mac] = token.split('.');
      if (!body || !mac || !same(mac, sign(body))) return null;
      try {
        const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as { sub?: unknown; exp?: unknown; office?: unknown };
        if (typeof p.sub !== 'string' || !p.sub.startsWith('site:') || typeof p.exp !== 'number' || p.exp < Date.now()) return null;
        return { sub: p.sub, ...(p.office === 'mayor' ? { office: 'mayor' as const } : {}) };
      } catch { return null; }
    },
  };
  let done: string[] = [];
  try { done = (JSON.parse(readFileSync(o.creditsFile, 'utf8')) as { done?: string[] }).done ?? []; } catch { /* none yet */ }
  const seen = new Set(done);
  const saveDone = () => {
    mkdirSync(dirname(o.creditsFile), { recursive: true });
    if (done.length > 20000) { done = done.slice(-10000); seen.clear(); for (const d of done) seen.add(d); }
    writeFileSync(o.creditsFile + '.tmp', JSON.stringify({ done }));
    renameSync(o.creditsFile + '.tmp', o.creditsFile);
  };
  const reply = (res: ServerResponse, code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const path = req.url?.split('?')[0] ?? '';
    if (path !== '/api/site/credit' && path.startsWith('/api/site/') && o.route) {
      const given = String(req.headers['x-site-key'] ?? '');
      if (!given || !same(given, o.secret)) { reply(res, 403, { error: 'forbidden' }); return true; }
      let raw = '';
      req.on('data', (d: Buffer) => { raw += d; if (raw.length > 4096) req.destroy(); });
      req.on('end', () => {
        let j: Record<string, unknown> = {};
        try { j = raw ? JSON.parse(raw) : {}; } catch { return reply(res, 400, { error: 'bad request' }); }
        const sub = String(j.sub ?? '');
        const r = o.route!(path, j, sub.startsWith('site:') ? accounts.accountOf(sub)?.player : undefined);
        reply(res, r.code, r.body);
      });
      return true;
    }
    if (path !== '/api/site/credit') return false;
    const given = String(req.headers['x-site-key'] ?? '');
    if (req.method !== 'POST' || !given || !same(given, o.secret)) { reply(res, 403, { error: 'forbidden' }); return true; }
    let raw = '';
    req.on('data', (d: Buffer) => { raw += d; if (raw.length > 2048) req.destroy(); });
    req.on('end', () => {
      let sub = '', refId = '', amount = NaN;
      try { const j = JSON.parse(raw) as { sub?: unknown; refId?: unknown; amount?: unknown }; sub = String(j.sub ?? ''); refId = String(j.refId ?? ''); amount = Number(j.amount); } catch { /* refused below */ }
      if (!sub.startsWith('site:') || !refId || !Number.isFinite(amount) || amount <= 0 || amount > 1e9) return reply(res, 400, { error: 'bad request' });
      if (seen.has(refId)) return reply(res, 200, { ok: true, repeated: true });
      const acc = accounts.accountOf(sub);
      if (!acc) return reply(res, 404, { error: 'not joined' });
      const money = o.credit(acc.player, Math.floor(amount));
      if (money === undefined) return reply(res, 404, { error: 'no such mayor' });
      seen.add(refId); done.push(refId); saveDone();
      reply(res, 200, { ok: true, money });
    });
    return true;
  };
  return { hook, handle };
}
