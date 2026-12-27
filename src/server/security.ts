import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

export class ArenaError extends Error { constructor(public code: string, public status = 400, public details?: unknown) { super(code); } }
export const token = (prefix: string, bytes = 32) => `${prefix}_${randomBytes(bytes).toString('base64url')}`;
export const newId = (prefix: string) => `${prefix}_${randomBytes(9).toString('base64url').replace(/[-_]/g, 'x')}`;
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(p: string) { const salt = randomBytes(16); return `${salt.toString('hex')}:${(await kdf(p, salt, 64)).toString('hex')}`; }
export async function checkPassword(p: string, stored: string) { const [s, h] = stored.split(':'); const got = await kdf(p, Buffer.from(s!, 'hex'), 64); return timingSafeEqual(got, Buffer.from(h!, 'hex')); }
export const safeEqual = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));

/** In-memory token bucket. Single-process by design, like the match store. */
export class RateLimiter {
  private b = new Map<string, { n: number; t: number }>();
  take(key: string, perMin: number, burst = perMin) {
    const now = Date.now(), x = this.b.get(key) ?? { n: burst, t: now };
    x.n = Math.min(burst, x.n + (Math.max(0, now - x.t) / 60_000) * perMin); x.t = now;
    if (this.b.size > 20_000) for (const [k, v] of this.b) if (now - v.t > 600_000) this.b.delete(k);
    this.b.set(key, x);
    if (x.n < 1) throw new ArenaError('rate_limited', 429, { retry_after_seconds: Math.ceil(((1 - x.n) / perMin) * 60) });
    x.n--;
  }
}
