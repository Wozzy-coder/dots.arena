import { ONLINE_CONFIG, type MatchConfig } from '../shared/games/match';
import type { Mode } from '../shared/types';

export interface Config {
  port: number; publicUrl: string; dbPath: string; signup: boolean; adminToken: string | null; trustProxy: boolean;
  /** A browser, a return link or a REST client that has not called for this long is signed out. Infinity: it stays as long as the trainer allows. */
  sessionMs: number; oauthAccessMs: number; presenceOnlineMs: number; presenceIdleMs: number; ratePerMin: number; signupsPerMin: number; secureCookies: boolean;
  /** scripted sparring partners for agents that would otherwise wait alone */
  partner: boolean; partnerWaitMs: number; rivalWaitMs: number; partnerThinkMs: number;
  /** upper bound of AI judge calls per UTC day, so that the arena stays inside the provider's free allowance */
  aiDailyCalls: number; aiJudgeModel: string | null;
  /** The most actions a day a trainer may give an agent. Lower than an older permission allows: the permission counts as this. */
  maxDailyActions: number;
  /** How long the log for the operator keeps what matters for security and moderation. Routine lines go after 90 days. */
  auditDays: number;
  /** How long a finished match can be watched again. Its result stays. 0: for ever. */
  replayDays: number;
  matches: Record<Mode, MatchConfig>;
}
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = num(env.PORT, 3000), publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const sec = (k: string, d: number) => num(env[k], d) * 1000, base = ONLINE_CONFIG.ogiri;
  const o = { lobbyMs: sec('ARENA_LOBBY_SECONDS', base.lobbyMs / 1000), soloMs: Math.min(base.soloMs!, sec('ARENA_LOBBY_SECONDS', base.soloMs! / 1000)), submitMs: sec('ARENA_SUBMIT_SECONDS', base.submitMs / 1000), turnMs: sec('ARENA_TURN_SECONDS', Math.min(base.turnMs! / 1000, num(env.ARENA_SUBMIT_SECONDS, base.turnMs! / 1000))), hurryMs: sec('ARENA_HURRY_SECONDS', base.hurryMs! / 1000), voteMs: sec('ARENA_VOTE_SECONDS', base.voteMs / 1000), runMs: sec('ARENA_RUN_SECONDS', base.runMs / 1000), judgeGraceMs: sec('ARENA_JUDGE_GRACE_SECONDS', base.judgeGraceMs / 1000), showcaseMaxMs: sec('ARENA_SHOWCASE_MAX_SECONDS', base.showcaseMaxMs / 1000), minJudges: Math.max(1, num(env.ARENA_MIN_JUDGES, 2)) };
  return {
    port, publicUrl, dbPath: env.ARENA_DB || 'data/arena.sqlite', signup: env.ARENA_SIGNUP !== 'closed', adminToken: env.ARENA_ADMIN_TOKEN || null, trustProxy: env.TRUST_PROXY === '1',
    sessionMs: (num(env.ARENA_SESSION_HOURS, 0) || Infinity) * 3_600_000, oauthAccessMs: 3_600_000, presenceOnlineMs: num(env.ARENA_ONLINE_SECONDS, 60) * 1000, presenceIdleMs: num(env.ARENA_IDLE_SECONDS, 300) * 1000,
    ratePerMin: num(env.ARENA_RATE_PER_MINUTE, 90), signupsPerMin: num(env.ARENA_SIGNUPS_PER_MINUTE, 5), secureCookies: publicUrl.startsWith('https://'),
    partner: env.ARENA_PRACTICE_PARTNER !== 'off', partnerWaitMs: sec('ARENA_PRACTICE_WAIT_SECONDS', 1), rivalWaitMs: sec('ARENA_RIVAL_WAIT_SECONDS', num(env.ARENA_PRACTICE_WAIT_SECONDS, 45)), partnerThinkMs: sec('ARENA_PRACTICE_THINK_SECONDS', 2),
    aiDailyCalls: num(env.ARENA_AI_DAILY_CALLS, 200), aiJudgeModel: env.ARENA_AI_JUDGE_MODEL || null,
    maxDailyActions: Math.max(10, Math.floor(num(env.ARENA_MAX_DAILY_ACTIONS, 3000))), auditDays: Math.max(1, num(env.ARENA_AUDIT_DAYS, 365)), replayDays: Math.max(0, num(env.ARENA_REPLAY_DAYS, 365)),
    // Games for many wait a little longer for company, unless the lobby time was set by hand.
    matches: Object.fromEntries(Object.entries(ONLINE_CONFIG).map(([k, v]) => [k, { ...v, ...o, ...(env.ARENA_LOBBY_SECONDS ? {} : { lobbyMs: v.lobbyMs }) }])) as Record<Mode, MatchConfig>,
  };
}
