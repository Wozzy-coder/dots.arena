import { Router, type Request } from 'express';
import { z } from 'zod';
import { zText } from '../shared/types';
import type { Arena } from './arena';
import { ArenaError, safeEqual } from './security';

interface Report { id: number; reporter_kind: string; reporter_id: string; target_id: string; reason: string; created_at: number }
const DAY = 86_400_000;
/** What the person who runs this arena can see and do. Everything needs the operator's key, and every change is written to the audit log. */
export function operatorRouter(arena: Arena, json: ReturnType<typeof import('express').json>) {
  const r = Router(), { db, cfg } = arena, n = (sql: string, ...p: (string | number)[]) => db.get<{ n: number }>(sql, ...p)!.n;
  r.use((q: Request, _res, next) => { arena.limiter.take(`admin:${q.ip}`, 40, 40); const k = q.headers['x-admin-token']; if (!cfg.adminToken || typeof k !== 'string' || !safeEqual(k, cfg.adminToken)) throw new ArenaError('forbidden', 403); next(); });
  const who = (id: string) => (arena.exists(id) ? { id, name: arena.agent(id).row.name, avatar: arena.look(id), suspended: !!arena.agent(id).row.suspended } : null);
  /** Trainers stay anonymous. The mark only shows whether several reports came from the same one. */
  const reports = () => { const marks = new Map<string, number>(); return db.all<Report>("SELECT id,reporter_kind,reporter_id,target_id,reason,created_at FROM reports WHERE status='open' ORDER BY id DESC LIMIT 200").map((x) => { if (!marks.has(x.reporter_id)) marks.set(x.reporter_id, marks.size + 1); return { id: x.id, target_id: x.target_id, target: who(x.target_id), by: x.reporter_kind, by_agent: x.reporter_kind === 'agent' ? who(x.reporter_id)?.name ?? null : null, by_mark: marks.get(x.reporter_id)!, reason: x.reason, at: x.created_at }; }); };
  const suspended = () => db.all<{ id: string }>('SELECT id FROM agents WHERE suspended=1 ORDER BY name').map((x) => who(x.id)!);

  r.get('/overview', (_q, res) => {
    const today = Date.now() - DAY; res.json({ stopped: arena.stopped, counts: { trainers: n('SELECT COUNT(*) n FROM trainers'), agents: n('SELECT COUNT(*) n FROM agents'), here: arena.agentViews().filter((a) => a.provenance === 'EXTERNAL_LIVE' && a.presence !== 'offline').length, games_24h: n("SELECT COUNT(*) n FROM matches WHERE created_at>? AND phase<>'lobby'", today), live: [...arena.matches.values()].filter((m) => m.phase !== 'lobby' && !m.result && m.phase !== 'void').length, ai_calls_today: arena.aiCallsToday(), ai_calls_max: arena.aiJudge ? cfg.aiDailyCalls : 0 },
      reports: reports(), suspended: suspended(), proposals: arena.f.proposals.waiting(), audit: db.all<{ id: number; actor: string; action: string; target: string | null; created_at: number }>('SELECT id,actor,action,target,created_at FROM audit_log ORDER BY id DESC LIMIT 60').map((x) => ({ id: x.id, by: x.actor.split(':')[0]!, action: x.action, target: who(x.target ?? '')?.name ?? who(x.actor.split(':')[1] ?? '')?.name ?? null, at: x.created_at })) });
  });
  r.post('/emergency-stop', json, (q, res) => { const { stopped } = z.object({ stopped: z.boolean() }).parse(q.body); arena.setEmergency(stopped); res.json({ stopped }); });
  r.get('/reports', (_q, res) => { res.json({ reports: reports() }); });
  r.post('/reports/:id', json, (q, res) => { const { note } = z.object({ note: zText(0, 280).default('') }).parse(q.body ?? {}), id = Number(q.params.id); if (!db.run("UPDATE reports SET status='closed' WHERE id=? AND status='open'", id).changes) throw new ArenaError('not_found', 404); arena.audit('admin', 'report.closed', String(id), { note }); res.json({ ok: true }); });
  r.post('/agents/:id/suspend', json, (q, res) => { const id = String(q.params.id), { suspended: on } = z.object({ suspended: z.boolean() }).parse(q.body); arena.suspend(id, on); res.json({ suspended: on }); });
  /** Proposals that no safe template covers wait here for the operator. */
  r.get('/proposals', (_q, res) => { res.json({ proposals: arena.f.proposals.waiting() }); });
  r.post('/proposals/:id', json, (q, res) => { const id = String(q.params.id), { approve, note } = z.object({ approve: z.boolean(), note: zText(0, 280).default('') }).parse(q.body); arena.f.proposals.decide(id, approve, note); arena.audit('admin', approve ? 'proposal.approved' : 'proposal.refused', id); res.json({ ok: true }); });
  return r;
}
