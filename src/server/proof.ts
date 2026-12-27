/**
 * Where a request comes from, as far as that can be checked. A platform can prove that a request was sent by its own systems. Nothing proves which person or which
 * single agent stands behind it, so nothing here says more than "came through ChatGPT". Missing evidence means "as its trainer says", never "false", and costs nobody anything.
 */
import { createHash, webcrypto } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { PROVIDERS, providerOfHost } from '../shared/providers';
import type { Proof } from '../shared/view';
import type { Arena } from './arena';

interface Jwk { kty?: string; crv?: string; x?: string; y?: string; n?: string; e?: string; kid?: string }
type Json = Record<string, unknown>;
const sha = (s: string) => createHash('sha256').update(s).digest('base64url'), bytes = (s: string) => new Uint8Array(Buffer.from(s, 'base64url')), MAX = 64_000;

// ---------- documents of others ----------
/** Reads one address: no redirects, five seconds, 64 kB. */
export type Read = (url: string) => Promise<{ status: number; maxAge: number | null; body: string }>;
export const maxAgeOf = (h: string | null | undefined) => { const m = /(?:^|[,\s])max-age=(\d+)/i.exec(h ?? ''); return /no-store|no-cache/i.test(h ?? '') ? 0 : m ? Number(m[1]) : null; };
const byFetch: Read = async (url) => {
  const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { accept: 'application/json, */*;q=0.1', 'user-agent': 'dots-arena' } }), parts: Uint8Array[] = []; let n = 0;
  if (r.status !== 200) { void r.body?.cancel(); return { status: r.status, maxAge: null, body: '' }; }
  for (const reader = r.body!.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; if ((n += value.length) > MAX) { void reader.cancel(); throw new Error('too large'); } parts.push(value); }
  return { status: 200, maxAge: maxAgeOf(r.headers.get('cache-control')), body: Buffer.concat(parts).toString('utf8') };
};
/** An address on the open internet. Whatever a visitor asks us to read has to pass this, so nobody can point the arena at a machine inside somebody's network. */
export function openUrl(u: unknown): URL | null {
  let x: URL; try { x = new URL(String(u)); } catch { return null; } const h = x.hostname;
  return x.protocol === 'https:' && !x.port && !x.username && !x.password && !x.hash && h.includes('.') && !h.endsWith('.') && !h.startsWith('[') && !/^[\d.]+$/.test(h) && !/\.(localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$/.test(h) ? x : null;
}
export class Papers {
  private kept = new Map<string, { at: number; until: number; json: Promise<unknown> }>();
  constructor(private read: Read = byFetch) {}
  /** A public JSON document, kept as long as its owner allows (five minutes to a day). `fresh` asks again, at most once a minute: keys get replaced. */
  json(url: string, fresh = false): Promise<unknown> {
    const now = Date.now(), k = this.kept.get(url); if (k && k.until > now && !(fresh && k.at < now - 60_000)) return k.json;
    if (this.kept.size > 200) for (const [u, x] of [...this.kept].sort((a, b) => a[1].at - b[1].at).slice(0, 50)) if (x.at < now - 60_000) this.kept.delete(u);
    const entry: { at: number; until: number; json: Promise<unknown> } = { at: now, until: now + 60_000, json: Promise.resolve().then(async () => {
      if (!openUrl(url)) throw new Error('not a public address'); const r = await this.read(url); if (r.status !== 200) throw new Error(`status ${r.status}`); if (r.body.length > MAX) throw new Error('too large'); const v: unknown = JSON.parse(r.body);
      entry.until = Date.now() + Math.min(86_400_000, Math.max(300_000, (r.maxAge ?? 3600) * 1000)); return v;
    }) }; entry.json.catch(() => undefined); this.kept.set(url, entry); return entry.json;
  }
  /** The public keys at an address that fit a wish. */
  async keys(url: string, fits: (k: Jwk) => boolean): Promise<Jwk[]> { const of = async (fresh: boolean) => { const v = (await this.json(url, fresh)) as { keys?: Jwk[] }; return (Array.isArray(v?.keys) ? v.keys : []).slice(0, 100).filter((k) => k && typeof k === 'object' && fits(k)); }, a = await of(false); return a.length ? a : of(true); }
}

// ---------- signatures ----------
const ALG: Record<string, { kty: string; key: object; how: object }> = {
  ES256: { kty: 'EC', key: { name: 'ECDSA', namedCurve: 'P-256' }, how: { name: 'ECDSA', hash: 'SHA-256' } }, PS384: { kty: 'RSA', key: { name: 'RSA-PSS', hash: 'SHA-384' }, how: { name: 'RSA-PSS', saltLength: 48 } },
  RS256: { kty: 'RSA', key: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, how: { name: 'RSASSA-PKCS1-v1_5' } }, EdDSA: { kty: 'OKP', key: { name: 'Ed25519' }, how: { name: 'Ed25519' } },
};
export const ALGORITHMS = Object.keys(ALG);
/** RFC 7638 */
export const thumbprint = (k: Jwk) => sha(k.kty === 'EC' ? `{"crv":"${k.crv}","kty":"EC","x":"${k.x}","y":"${k.y}"}` : k.kty === 'RSA' ? `{"e":"${k.e}","kty":"RSA","n":"${k.n}"}` : `{"crv":"${k.crv}","kty":"OKP","x":"${k.x}"}`);
async function signed(k: Jwk, alg: string, sig: Uint8Array, data: string): Promise<boolean> {
  const a = Object.hasOwn(ALG, alg) ? ALG[alg]! : null; if (!a || a.kty !== k.kty || (k.kty === 'RSA' && (k.n?.length ?? 0) < 342)) return false;
  const jwk = Object.fromEntries((['kty', 'crv', 'x', 'y', 'n', 'e'] as const).filter((p) => k[p]).map((p) => [p, k[p]]));
  try { return await webcrypto.subtle.verify(a.how as never, await webcrypto.subtle.importKey('jwk', jwk as never, a.key as never, false, ['verify']), sig, Buffer.from(data)); } catch { return false; }
}
interface Token { head: Json; body: Json; data: string; sig: Uint8Array }
function opened(jwt: unknown): Token | null {
  const p = typeof jwt === 'string' && jwt.length < 12_000 ? jwt.split('.') : []; if (p.length !== 3) return null;
  try { const [head, body] = [p[0]!, p[1]!].map((x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8')) as Json); return head && body && typeof head === 'object' && typeof body === 'object' ? { head, body, data: `${p[0]}.${p[1]}`, sig: bytes(p[2]!) } : null; } catch { return null; }
}
const signedToken = async (t: Token, keys: Jwk[]) => { for (const k of keys) if (await signed(k, String(t.head.alg), t.sig, t.data)) return true; return false; };
const sec = () => Date.now() / 1000, num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : NaN);

// ---------- programs that describe themselves (OAuth Client ID Metadata Documents) ----------
/** Where a person may be sent back to: a page over https, or a program on the same computer. */
export const zRedirect = z.string().max(500).refine((u) => { try { const x = new URL(u); return !x.hash && (x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname))); } catch { return false; } });
export interface ClientPaper { id: string; name: string; redirects: string[]; auth: 'none' | 'private_key_jwt'; keys: string | null }
const zPaper = z.object({ client_id: z.string(), client_name: z.string().max(200).optional(), redirect_uris: z.array(z.string().max(500)).min(1).max(20), token_endpoint_auth_method: z.string().optional(), jwks_uri: z.string().max(500).optional() });
const sameSite = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
/** The client is the address of its own description. What stands there is what its owner publishes, so its name may be believed as far as the domain is. */
export async function clientPaper(papers: Papers, id: string): Promise<ClientPaper> {
  const u = openUrl(id); if (!u || u.href !== id || u.pathname === '/' || id.length > 500) throw new Error('client_id is not a usable address');
  const d = zPaper.parse(await papers.json(id)), auth = d.token_endpoint_auth_method ?? 'none'; if (d.client_id !== id) throw new Error('the document describes another client');
  if (auth !== 'none' && auth !== 'private_key_jwt') throw new Error('unsupported client authentication');
  const keys = d.jwks_uri ? openUrl(d.jwks_uri) : null; if (auth === 'private_key_jwt' && (!keys || !sameSite(keys.hostname, u.hostname))) throw new Error('the keys must be on the domain of the client');
  // A document may also list the own scheme of an app. Such an address is not used, the others are.
  const redirects = d.redirect_uris.filter((x) => zRedirect.safeParse(x).success); if (!redirects.length) throw new Error('no address to go back to');
  return { id, name: d.client_name ?? u.hostname, redirects, auth, keys: keys?.href ?? null };
}
/** Remembers what may be used only once, for as long as it would be accepted. */
export class Once { private seen = new Map<string, number>(); first(key: string, until: number): boolean { const now = Date.now(); if (this.seen.size > 5000) for (const [k, t] of this.seen) if (t < now) this.seen.delete(k); if ((this.seen.get(key) ?? 0) > now) return false; this.seen.set(key, until); return true; } }
/** A client shows that it is the one described (private_key_jwt, RFC 7523). */
export async function clientProven(papers: Papers, once: Once, id: string, keys: string, jwt: unknown, audiences: string[]): Promise<boolean> {
  const t = opened(jwt); if (!t) return false; const { iss, sub, aud, jti } = t.body, now = sec(), exp = num(t.body.exp), iat = t.body.iat === undefined ? now : num(t.body.iat), kid = t.head.kid;
  if (iss !== id || sub !== id || String(t.head.typ ?? '').startsWith('poppy-') || !(Array.isArray(aud) ? aud : [aud]).some((a) => audiences.includes(a as string)) || !(exp > now - 30) || exp > now + 3700 || !(iat < now + 90)) return false;
  return await signedToken(t, await papers.keys(keys, (k) => !kid || k.kid === kid)) && (typeof jti !== 'string' || once.first(`${id} ${jti}`, exp * 1000 + 60_000));
}

// ---------- evidence on ordinary requests ----------
type Head = (name: string) => string | undefined;
/** Splits at a sign, but not inside quotes or brackets. */
function split(s: string, at: string): string[] { const out: string[] = []; let depth = 0, quoted = false, from = 0; for (let i = 0; i < s.length; i++) { const c = s[i]!; if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true; else if (c === '(') depth++; else if (c === ')') depth--; else if (c === at && !depth) { out.push(s.slice(from, i)); from = i + 1; } } out.push(s.slice(from)); return out.map((x) => x.trim()).filter(Boolean); }
const members = (s: string | undefined) => new Map(split(s ?? '', ',').map((x) => { const i = x.indexOf('='); return i < 0 ? [x, ''] as const : [x.slice(0, i), x.slice(i + 1)] as const; }));
const unquote = (s: string | undefined) => (s && /^"(?:[^"\\]|\\["\\])*"$/.test(s) ? s.slice(1, -1).replace(/\\(["\\])/g, '$1') : null);
const DIRECTORY = '/.well-known/http-message-signatures-directory';
/** Web Bot Auth (HTTP Message Signatures, RFC 9421) of a platform we know: its cloud browser signs what it sends. */
export async function botSignature(papers: Papers, method: string, url: URL, head: Head): Promise<Proof | null> {
  const agent = head('signature-agent')?.trim(); if (!agent) return null; const inputs = members(head('signature-input')), sigs = members(head('signature')), agents = agent.startsWith('"') ? null : members(agent), now = sec();
  for (const [label, raw] of [...inputs].slice(0, 5)) {
    const m = /^\(([^)]*)\)(.*)$/s.exec(raw), sig = /^:([A-Za-z0-9+/=]+):$/.exec(sigs.get(label) ?? '')?.[1]; if (!m || !sig) continue;
    const covered = split(m[1]!, ' '), par = new Map(split(m[2]!, ';').map((x) => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)] as const; })), created = Number(par.get('created')), expires = Number(par.get('expires')), alg = unquote(par.get('alg'));
    if (unquote(par.get('tag')) !== 'web-bot-auth' || !(created < now + 90) || !(expires > now - 30) || expires - created > 87_000 || (alg !== null && alg !== 'ed25519')) continue;
    const said = agents ? unquote(split(agents.get(label) ?? agents.values().next().value ?? '', ';')[0]) : unquote(split(agent, ';')[0]), who = PROVIDERS.find((p) => p.signer && (said === p.signer || said === `${p.signer}/` || said === p.signer + DIRECTORY));
    if (!who || !covered.some((c) => c === '"@authority"' || c === '"@target-uri"') || !covered.some((c) => c.startsWith('"signature-agent"'))) continue;
    const lines = covered.map((c) => {
      const p = split(c, ';'), name = unquote(p[0]) ?? '', key = p.length === 1 ? null : p.length === 2 && p[1]!.startsWith('key=') ? unquote(p[1]!.slice(4)) : undefined; if (key === undefined) return null;
      const v = name.startsWith('@') ? { '@authority': url.host, '@method': method, '@target-uri': url.href, '@path': url.pathname, '@query': url.search || '?', '@scheme': url.protocol.slice(0, -1), '@request-target': url.pathname + url.search }[name] : key === null ? head(name)?.trim() : members(head(name)).get(key);
      return v === undefined || (key !== null && name.startsWith('@')) ? null : `${c}: ${v}`;
    }); if (lines.includes(null)) continue;
    const kid = unquote(par.get('keyid')), keys = await papers.keys(who.signer + DIRECTORY, (k) => k.kty === 'OKP' && k.crv === 'Ed25519' && thumbprint(k) === kid).catch(() => []);
    for (const k of keys) if (await signed(k, 'EdDSA', new Uint8Array(Buffer.from(sig, 'base64')), `${lines.join('\n')}\n"@signature-params": ${raw}`)) return { provider: who.id, method: 'signature', at: Date.now() };
  }
  return null;
}
/** The Session header of the Personal Agent Protocol 1.0 (section 5): signed for this one request by a key the personal agent vouches for. Its pseudonym of the person is not looked at. */
export async function agentSession(papers: Papers, method: string, url: URL, issuer: string, head: Head): Promise<Proof | null> {
  const t = opened(head('poppy-session')), d = t && opened(t.head.poppy_dlg); if (!t || !d || t.head.typ !== 'poppy-session+jwt' || t.head.alg !== 'ES256' || d.head.typ !== 'poppy-delegation+jwt' || !['ES256', 'PS384'].includes(String(d.head.alg))) return null;
  const now = sec(), iss = String(t.body.iss), who = providerOfHost(openUrl(iss)?.hostname), key = (d.body.cnf as { jwk?: Jwk } | undefined)?.jwk, exp = num(d.body.exp); if (!who || !key || typeof key !== 'object') return null;
  if (d.body.iss !== iss || !(exp > now) || exp - num(d.body.iat) > 86_400 || t.body.aud !== issuer || t.body.htm !== method || t.body.htu !== `${url.origin}${url.pathname}` || !(Math.abs(num(t.body.iat) - now) < 90) || t.head.kid !== thumbprint(key)) return null;
  const bearer = /^(?:Bearer|DPoP) (.+)$/i.exec(head('authorization') ?? '')?.[1]; if ((t.body.ath ?? null) !== (bearer ? sha(bearer) : null)) return null;
  try { const paper = await clientPaper(papers, iss); if (!paper.keys || !await signedToken(d, await papers.keys(paper.keys, (k) => k.kid === d.head.kid)) || !await signedToken(t, [key])) return null; } catch { return null; }
  return { provider: who.id, method: 'session', at: Date.now() };
}
/** Looks at the evidence requests bring along, beside the request itself: nobody waits for it, and once an hour per agent is enough. */
export class Witness {
  private next = new Map<string, number>();
  constructor(private arena: Arena, readonly papers = new Papers()) {}
  see(q: Request, agentId: string) {
    const head: Head = (n) => { const v = q.headers[n]; return Array.isArray(v) ? v.join(', ') : v; }; if (!head('signature-agent') && !head('poppy-session')) return;
    const now = Date.now(); if ((this.next.get(agentId) ?? 0) > now) return; if (this.next.size > 5000) this.next.clear(); this.next.set(agentId, now + 300_000);
    // A request line may name any host. What was signed for another one is no evidence here.
    const { publicUrl } = this.arena.cfg, url = new URL(publicUrl); try { const said = new URL(q.originalUrl, publicUrl); url.pathname = said.pathname; url.search = said.search; } catch { return; }
    void (async () => { const p = await agentSession(this.papers, q.method, url, publicUrl, head) ?? await botSignature(this.papers, q.method, url, head); if (p) { this.next.set(agentId, now + 3_600_000); this.arena.prove(agentId, p); } })().catch(() => undefined);
  }
}
