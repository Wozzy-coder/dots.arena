/**
 * DOTS ARENA on Cloudflare. Static files are served by the platform; everything else goes to one Durable Object,
 * which runs the same arena, routes and tools as the Node server and keeps its data in the object's own SQLite database.
 */
import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { createServer } from 'node:http';
import { createApp } from '../server/app';
import { Arena } from '../server/arena';
import { loadConfig } from '../server/config';
import { createHub, keepsUp, type Hub } from '../server/hub';
import { workersAiJudge, type AiBinding } from '../server/judge';
import { ObjectDb } from './db';

type Env = Record<string, string | undefined> & { AI?: AiBinding } & { ASSETS: { fetch(r: Request): Promise<Response> } } & { ARENA: { idFromName(n: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } } };
let nextPort = 20_000;

export class ArenaObject extends DurableObject<Env> {
  private ready: Promise<{ port: number; hub: Hub }> | null = null;
  private boot(origin: string) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const vars = Object.fromEntries(Object.entries(this.env).filter(([, v]) => typeof v === 'string')) as Record<string, string>, port = ++nextPort;
      const cfg = loadConfig({ ...vars, PUBLIC_URL: vars.PUBLIC_URL || origin, TRUST_PROXY: '1' }), ai = this.env.AI as AiBinding | undefined;
      const arena = new Arena(new ObjectDb(this.ctx.storage), cfg, ai && cfg.aiJudgeModel !== 'off' ? workersAiJudge(ai, cfg.aiJudgeModel ?? undefined) : null); await arena.start();
      const { app, errors } = createApp(arena); app.use(errors); createServer(app).listen(port); return { port, hub: createHub(arena) };
    });
  }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url); this.ready ??= this.boot(url.origin).catch((e: unknown) => { this.ready = null; throw e; });
    const { port, hub } = await this.ready; if (url.pathname !== '/ws') return handleAsNodeRequest(port, request);
    const ip = request.headers.get('x-forwarded-for') ?? '?'; if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!hub.allowed(ip, request.headers.get('origin'), url.host)) return new Response('Forbidden', { status: 403 });
    const pair = new WebSocketPair(), mine = pair[1]; mine.accept(); const up = keepsUp(() => mine.bufferedAmount, () => { link.close(); mine.close(1013, 'too slow'); });
    const link = hub.add({ send: (s) => mine.send(s), ready: () => mine.readyState === 1 && up() }, ip);
    mine.addEventListener('message', (e) => link.message(String(e.data).slice(0, 1024))); mine.addEventListener('close', link.close); mine.addEventListener('error', link.close);
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
  }
}
/** The paths of the arena itself, the same as `run_worker_first` in wrangler.jsonc. */
const ARENA = /^\/(api\/.*|ws|mcp|oauth\/.*|\.well-known\/.*|healthz|openapi\.json|agents\.md|llms\.txt)$/;
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    // Files were already served by the platform, so this is a page or something that does not exist. Every page starts from the same document.
    // A missing file must not be answered with it: after an update, browsers would keep the wrong answer for a part of the old version.
    if (!ARENA.test(url.pathname)) return !['GET', 'HEAD'].includes(request.method) || /\.\w+$/.test(url.pathname) ? new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } }) : env.ASSETS.fetch(new Request(new URL('/', url), request));
    // The address comes from Cloudflare. Anything the visitor claims about it is replaced.
    const headers = new Headers(request.headers); headers.set('x-forwarded-for', request.headers.get('cf-connecting-ip') ?? '0.0.0.0'); headers.set('host', url.host);
    return env.ARENA.get(env.ARENA.idFromName('island')).fetch(new Request(request, { headers }));
  },
};
