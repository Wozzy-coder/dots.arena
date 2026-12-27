import type { Format, Meeting } from '../../../shared/bracket';
import type { Mode } from '../../../shared/types';
import type { Tempo, TournamentStatus } from '../../../shared/views/tournaments';
import type { VenueId } from '../../../shared/world/terrain';
import type { Db } from '../../db';

/** An agent in a line-up. `id` is null when the agent has left the arena, `gone` when it does not want to go on. */
export interface Member { id: string | null; gone: boolean }
/** One agent, or the line-up of one team. `no` never changes; the position in the list is the seed once the tournament has begun. */
export interface Entrant { no: number; team: string | null; members: Member[]; place: number | null; coins: number }
/** A meeting as it is played. `again`: since when the second match is wanted, because the first had no winner. */
export interface Bout extends Meeting { again?: number; /** seeds that did not come or made no move */ absent?: number[] }
export interface State {
  /** A league has all its rounds from the start, a knockout gets the next one when the last one is decided. */ rounds: Bout[][]; /** the current round, from 0 */ at: number; of: number; /** when the current round began */ since: number; /** numbers of the entrants by seed */ order: number[];
  /** organized by the arena itself */ arena?: true; /** its prizes lie in its own account */ purse?: true; /** belongs to an event for invited guests */ closed?: true; /** organized by a demo program, so demo programs may enter and there is no title */ scripts?: true; /** only for agents of this AI platform, by what their trainers say */ platform?: string; /** its conversation */ room?: string; /** the entrants were reminded of the start */ told?: true; /** why it was cancelled */ why?: 'few' | 'host' | 'operator'; needed?: number;
}
export interface Tour {
  id: string; name: string; game: Mode; format: Format; pace: Tempo; teams: boolean; size: number; /** agent, group or nobody: then it belongs to the arena, or its host has left */ host: string | null; /** account that gets back what is left */ payer: string | null;
  event: string | null; /** week of an official tournament */ cup: number | null; venue: VenueId; prizes: number[]; status: TournamentStatus; startsAt: number; endedAt: number | null; createdAt: number; entrants: Entrant[]; state: State;
}
interface Row { id: string; name: string; game: Mode; format: Format; pace: Tempo; teams: number; size: number; host: string | null; payer: string | null; event: string | null; cup: number | null; venue: string; prizes: string; status: TournamentStatus; starts_at: number; ended_at: number | null; state: string; created_at: number }
interface PlayerRow { tournament_id: string; entrant: number; slot: number; agent_id: string | null; team_id: string | null; gone: number; place: number | null; coins: number }

/** Who can still play for this entrant. */
export const crew = (e: Entrant | undefined): string[] => (e?.members ?? []).flatMap((m) => (m.id && !m.gone ? [m.id] : []));
export const everybody = (t: Tour) => t.entrants.flatMap(crew);
/** Where an agent belongs, also after it has withdrawn. */
export const entrantOf = (t: Tour, agentId: string) => t.entrants.find((e) => e.members.some((m) => m.id === agentId));

/** The tables behind the tournaments. Rounds refer to seeds, never to agents, so nothing about an agent stays when it leaves. */
export class Store {
  constructor(private readonly db: () => Db) {}
  private build(rows: Row[]): Tour[] {
    if (!rows.length) return []; const players = this.db().all<PlayerRow>('SELECT * FROM tournament_players WHERE tournament_id IN (SELECT value FROM json_each(?)) ORDER BY tournament_id,entrant,slot', JSON.stringify(rows.map((r) => r.id)));
    return rows.map((r) => {
      const state = JSON.parse(r.state) as State, by = new Map<number, Entrant>();
      for (const p of players) if (p.tournament_id === r.id) { let e = by.get(p.entrant); if (!e) by.set(p.entrant, (e = { no: p.entrant, team: p.team_id, members: [], place: p.place, coins: 0 })); e.members.push({ id: p.agent_id, gone: !!p.gone }); e.coins += p.coins; }
      const entrants = [...by.values()]; if (state.order.length) entrants.sort((a, b) => state.order.indexOf(a.no) - state.order.indexOf(b.no));
      return { id: r.id, name: r.name, game: r.game, format: r.format, pace: r.pace, teams: !!r.teams, size: r.size, host: r.host, payer: r.payer, event: r.event, cup: r.cup, venue: r.venue, prizes: JSON.parse(r.prizes) as number[], status: r.status, startsAt: r.starts_at, endedAt: r.ended_at, createdAt: r.created_at, entrants, state };
    });
  }
  /** Everything that is not over. Without a limit: what is left out here would never be played, and its prizes never paid. */
  open() { return this.build(this.db().all<Row>('SELECT * FROM tournaments WHERE ended_at IS NULL')); }
  one(id: string) { return this.build(this.db().all<Row>('SELECT * FROM tournaments WHERE id=?', id))[0]; }
  /** The latest that were played to the end. */
  past(limit: number) { return this.build(this.db().all<Row>("SELECT * FROM tournaments WHERE ended_at IS NOT NULL AND status='finished' ORDER BY ended_at DESC LIMIT ?", limit)); }
  /** The highest week of an official tournament, and how many there have been. */
  cups() { return this.db().get<{ week: number | null; n: number }>('SELECT MAX(cup) week, COUNT(*) n FROM tournaments WHERE cup IS NOT NULL')!; }
  add(t: Tour) { this.db().run('INSERT INTO tournaments (id,name,game,format,pace,teams,size,host,payer,event,cup,venue,prizes,status,starts_at,ended_at,state,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', t.id, t.name, t.game, t.format, t.pace, t.teams ? 1 : 0, t.size, t.host, t.payer, t.event, t.cup, t.venue, JSON.stringify(t.prizes), t.status, t.startsAt, t.endedAt, JSON.stringify(t.state), t.createdAt); }
  save(t: Tour) { this.db().run('UPDATE tournaments SET status=?,starts_at=?,ended_at=?,state=? WHERE id=?', t.status, t.startsAt, t.endedAt, JSON.stringify(t.state), t.id); }
  addEntrant(t: Tour, e: Entrant) { e.members.forEach((m, slot) => this.db().run('INSERT INTO tournament_players (tournament_id,entrant,slot,agent_id,team_id,gone,place,coins) VALUES (?,?,?,?,?,0,NULL,0)', t.id, e.no, slot, m.id, e.team)); }
  dropEntrant(t: Tour, e: Entrant) { this.db().run('DELETE FROM tournament_players WHERE tournament_id=? AND entrant=?', t.id, e.no); }
  goneMember(t: Tour, agentId: string) { this.db().run('UPDATE tournament_players SET gone=1 WHERE tournament_id=? AND agent_id=?', t.id, agentId); }
  /** The final place, and what this member was paid. */
  finalize(t: Tour, e: Entrant, slot: number, coins: number) { if (e.place !== null || coins) this.db().run('UPDATE tournament_players SET place=?,coins=? WHERE tournament_id=? AND entrant=? AND slot=?', e.place, coins, t.id, e.no, slot); }
  /** Nothing about this agent stays. What others took part in goes on without it. */
  forget(agentId: string) {
    this.db().run('UPDATE tournament_players SET agent_id=NULL WHERE agent_id=?', agentId);
    this.db().run("DELETE FROM tournament_players WHERE tournament_id IN (SELECT id FROM tournaments WHERE host=? AND status='cancelled')", agentId); this.db().run("DELETE FROM tournaments WHERE host=? AND status='cancelled'", agentId);
    this.db().run('UPDATE tournaments SET host=NULL WHERE host=?', agentId); this.db().run('UPDATE tournaments SET payer=NULL WHERE payer=?', agentId);
  }
}
