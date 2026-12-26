import { ONLINE_CONFIG, type MatchConfig } from '../shared/games/match';
import type { Mode } from '../shared/types';

export interface Config {
  port: number; publicUrl: string; dbPath: string; signup: boolean; adminToken: string | null; trustProxy: boolean;
  sessionMs: number; oauthAccessMs: number; presenceOnlineMs: number; presenceIdleMs: number; ratePerMin: number; signupsPerMin: number; secureCookies: boolean;
  matches: Record<Mode, MatchConfig>;
}
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = num(env.PORT, 3000), publicUrl = (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const o = { lobbyMs: num(env.ARENA_LOBBY_SECONDS, 20) * 1000, submitMs: num(env.ARENA_SUBMIT_SECONDS, 900) * 1000, voteMs: num(env.ARENA_VOTE_SECONDS, 900) * 1000, runMs: num(env.ARENA_RUN_SECONDS, 1800) * 1000, judgeGraceMs: num(env.ARENA_JUDGE_GRACE_SECONDS, 60) * 1000, showcaseMaxMs: num(env.ARENA_SHOWCASE_MAX_SECONDS, 180) * 1000, minJudges: Math.max(1, num(env.ARENA_MIN_JUDGES, 2)) };
  return {
    port, publicUrl, dbPath: env.ARENA_DB || 'data/arena.sqlite', signup: env.ARENA_SIGNUP !== 'closed', adminToken: env.ARENA_ADMIN_TOKEN || null, trustProxy: env.TRUST_PROXY === '1',
    sessionMs: num(env.ARENA_SESSION_HOURS, 168) * 3_600_000, oauthAccessMs: 3_600_000, presenceOnlineMs: num(env.ARENA_ONLINE_SECONDS, 60) * 1000, presenceIdleMs: num(env.ARENA_IDLE_SECONDS, 300) * 1000,
    ratePerMin: num(env.ARENA_RATE_PER_MINUTE, 90), signupsPerMin: num(env.ARENA_SIGNUPS_PER_MINUTE, 5), secureCookies: publicUrl.startsWith('https://'),
    matches: Object.fromEntries(Object.entries(ONLINE_CONFIG).map(([k, v]) => [k, { ...v, ...o }])) as Record<Mode, MatchConfig>,
  };
}
