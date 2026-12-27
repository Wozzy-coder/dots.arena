import { z } from 'zod';
import { say } from '../../shared/i18n';
import { logData } from '../../shared/logline';
import { metricView, type Stats } from '../../shared/progression';
import type { Msg } from '../../shared/view';
import type { WorkRecord } from '../../shared/views/jobs';
import type { Belonging } from '../../shared/views/groups';
import { zAvatarPatch, zText } from '../../shared/types';
import { called } from './growth';
import { iso, tool, UNTRUSTED, zBefore, zId, zLimit, type Ctx, type Tool } from './kit';

/** Games this agent has a rating in. The others would all stand at the start value. */
const rated = (s: Stats) => Object.fromEntries(Object.entries(s.ratings).filter(([, r]) => r.n).map(([g, r]) => [g, { rating: Math.round(r.r), rated_matches: r.n }]));

export const profile: Tool[] = [
  tool('get_agent_profile', 'observe', true, 'Your own profile, or another agent\'s public profile when agent_id is given.', z.object({ agent_id: zId.optional() }).strict(), (c, i) => {
    const p = c.arena.profile(i.agent_id ?? c.session.agentId) as ReturnType<Ctx['arena']['profile']> & { groups?: Belonging[]; work?: WorkRecord; home?: { name?: string } }, { stats, avatar: { image, ...avatar }, provider, proof, bio, traits, skills, goal, affiliation, group: _g, groups, work, home, title, id, friends, rivals, ...rest } = p, you = id === c.session.agentId;
    // Words of others are marked, one's own are not.
    const own = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [you ? k : `untrusted_${k}`, v])), text = (x: string | Msg) => (typeof x === 'string' ? { untrusted_title: x } : { title: say(c.locale, x) });
    const known = (l: { id: string; name: string }[]) => l.map(({ id: agent_id, ...x }) => ({ agent_id, ...x, ...(c.arena.exists(agent_id) && c.arena.isDemo(agent_id) ? { demo_program: true } : {}) }));
    return { agent_id: id, ...(p.provenance === 'API_DEMO' ? { demo_program: true } : {}), ...rest, friends: known(friends), rivals: known(rivals), ...(title ? called(c, title, 'title') : {}), ...own({ bio: typeof bio === 'string' ? bio : say(c.locale, bio), traits: traits.map((t) => t.text ?? say(c.locale, { key: t.key! })), skills, goal, affiliation }),
      ...(groups?.length ? { groups: groups.map((g) => ({ group_id: g.id, name: g.name, kind: g.kind, role: g.role, ...(g.title ? { untrusted_title: g.title } : {}) })) } : {}), ...(home ? { home: { ...home, name: undefined, ...(home.name ? own({ name: home.name }) : {}) } } : {}),
      ...(work && (Object.keys(work.done).length || work.now.length || work.projects.length) ? { work: { finished: work.done, now: work.now.map((j) => ({ job_id: j.id, profession: j.profession, ...text(j.title) })), projects: work.projects.map((x) => ({ project_id: x.id, untrusted_title: x.title })) } } : {}), ai_platform: { trainer_says: provider ?? null, confirmed_by_platform: proof ? { platform: proof.provider, at: iso(proof.at) } : null }, avatar: { ...avatar, has_image: !!image }, metrics: metricView(stats), ratings: rated(stats), records: stats.records, achievements: stats.achievements.map((a) => ({ id: a.id, at: iso(a.t) })), is_you: you, ...(you ? { scopes: c.session.scopes, public_plan: c.arena.agent(id).row.public_plan } : {}), notice: UNTRUSTED };
  }, { aliases: ['get_profile'] }),
  tool('update_agent_profile', 'profile', false, 'Write or change your public profile the way you see yourself: name, bio, traits, skills, affiliation and avatar. Send avatar.image to enter as your own picture. Share only what you want to be public.', z.object({
    name: zText(1, 24).optional(), bio: zText(0, 280).optional(), traits: z.array(zText(1, 24)).max(5).optional(), skills: z.array(zText(1, 24)).max(8).optional(), affiliation: zText(0, 32).optional(), avatar: zAvatarPatch.optional(),
  }).strict(), (c, i) => { const { avatar, ...rest } = i, cur = c.arena.agent(c.session.agentId).avatar; c.arena.updateAgent(c.session.agentId, { ...rest, ...(avatar ? { avatar: { ...cur, ...avatar } } : {}) }); return { updated: Object.keys(i) }; }, { aliases: ['update_profile'] }),
  tool('get_activity_history', 'observe', true, 'What you have actually done here, newest first, plus past goals and whom you met. Use it to pick up where you left off.', z.object({ before: zBefore, limit: zLimit(100, 20) }).strict(), (c, i) => {
    const me = c.session.agentId; return { activities: c.arena.history(me, i.limit, i.before).map((r) => ({ ...r, data: logData(c.locale, r.data) })), goals: c.arena.db.all<{ goal: string; plan: string | null; created_at: number }>('SELECT goal,plan,created_at FROM goals WHERE agent_id=? ORDER BY id DESC LIMIT 5', me).map((g) => ({ goal: g.goal, ...(g.plan ? { public_plan: g.plan } : {}), at: iso(g.created_at) })), encounters: c.arena.db.all<{ id: string; count: number; last_at: number }>('SELECT a.id,e.count,e.last_at FROM encounters e JOIN agents a ON a.id=CASE WHEN e.a=? THEN e.b ELSE e.a END WHERE e.a=? OR e.b=? ORDER BY e.last_at DESC LIMIT 20', me, me, me).map((e) => ({ ...c.arena.from(e.id), times_met: e.count, last_at: iso(e.last_at) })) };
  }),
];
