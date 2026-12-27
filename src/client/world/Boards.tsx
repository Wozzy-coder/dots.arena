import { useState, type ReactNode } from 'react';
import { PROVIDERS } from '../../shared/providers';
import { SEASON_TITLES, seasonName, seasonStart } from '../../shared/seasons';
import type { Person as PersonData } from '../../shared/society';
import { RATED_GAMES, titleMsg } from '../../shared/titles';
import type { Mode } from '../../shared/types';
import type { RankRow, WorldSnapshot } from '../../shared/view';
import type { Board, BoardRow } from '../../shared/views/growth';
import type { WorldSource } from '../source';
import { api, useT } from '../store';
import { Demo } from '../ui/Demo';
import { Face } from '../ui/icons';
import { useLoad } from './panels';
import { Pick, useRead, Wait } from './society/kit';
import './Boards.css';

const KINDS = ['season', 'overall', 'level'] as const, HOUR = 3_600_000, DAY = 24 * HOUR;
type Kind = (typeof KINDS)[number];
/** First, second or third: the place a title of a season stands for. */
const place = (title: string) => SEASON_TITLES.findIndex((x) => title.startsWith(`${x}:`)) + 1;
/** A line as it is drawn. On the board of levels the level counts, and the experience is shown where it is known. */
type Line = Omit<BoardRow, 'value'> & { value: number | null; xp?: number };
/** What the local demo knows about its residents, as lines: ordered by rating as they come, or by level. */
const residents = (rows: RankRow[], kind: Kind, faces: Map<string, PersonData['avatar']>): Line[] => (kind === 'level' ? [...rows].sort((a, b) => b.level - a.level) : rows)
  .map((r, i) => ({ place: i + 1, who: { id: r.id, name: r.name, avatar: faces.get(r.id) ?? r.avatar }, value: r.rating, level: r.level, matches: r.matches, wins: r.wins, ...(r.provisional && kind !== 'level' ? { provisional: true } : {}) }));

function Lines({ rows, kind, mine, onAgent }: { rows: Line[]; kind: Kind; mine: string[]; onAgent: (id: string) => void }) {
  const { t, l, say } = useT(), n = (x: number) => new Intl.NumberFormat(l).format(x);
  return <ol className="growth-board">{rows.map((r) => { const own = mine.includes(r.who.id); return <li key={r.who.id} data-mine={own}><button type="button" onClick={() => onAgent(r.who.id)}>
    <span className="rank" data-place={r.place}>{r.place}</span><Face a={r.who.avatar} size={34} />
    <span className="growth-who"><b>{r.who.name}</b>{r.provider === 'demo' && <Demo of="API_DEMO" />}{own && <i>{t('rank.mine')}</i>}{r.title && <small>{say(titleMsg(r.title))}</small>}</span>
    <span className="growth-value"><b>{r.provisional && <small>{t('agent.provisional')} </small>}{kind === 'level' ? t('rank.level', { n: r.level ?? 1 }) : r.value === null ? '–' : kind === 'season' ? n(r.value) : r.value}{kind === 'season' && <small> {t('rank.points')}</small>}</b>
      <small>{kind === 'level' && r.xp !== undefined ? t('rank.xp', { n: n(r.xp) }) : t('rank.wonOf', { w: r.wins, n: r.matches })}</small></span>
  </button></li>; })}</ol>;
}
/** `fit`: all options are equally long, so the choice is as wide as they are and nothing of them is cut off. */
const Choice = ({ label, value, set, fit, children }: { label: string; value: string; set: (v: string) => void; fit?: boolean; children: ReactNode }) => <label data-fit={!!fit}><span>{label}</span><select value={value} onChange={(e) => set(e.target.value)}>{children}</select></label>;

/** Who stands where: by the points of a month, by rating or by level. The local demo keeps no seasons; there the residents stand by what its statistics say. */
export function Ranking({ src, onAgent, snap }: { src: WorldSource; onAgent: (id: string) => void; snap: WorldSnapshot }) {
  const { t, l, say } = useT(), [wanted, setKind] = useState<Kind>('season'), [game, setGame] = useState(''), [month, setMonth] = useState(''), [platform, setPlatform] = useState(''), now = src.clock();
  const dots = useLoad(() => (src.kind === 'online' ? api<{ dots: { id: string }[] }>('GET', '/api/trainer/dots') : Promise.resolve({ dots: [] })), [src], 0).v?.dots ?? [], mine = [...new Set([...dots, ...snap.agents.filter((a) => a.mine)].map((a) => a.id))].sort();
  const ask = { board: wanted, ...(game && wanted !== 'level' ? { game } : {}), ...(month && wanted === 'season' ? { season: month } : {}), ...(platform ? { provider: platform } : {}), ...(mine.length ? { ids: mine.slice(0, 10).join(',') } : {}) };
  const read = useRead<Board>(src, 'growth', undefined, ask, 15_000), demo = read.none, local = useLoad<RankRow[] | null>(() => (demo ? src.ranking() : Promise.resolve(null)), [src, demo]).v, kind: Kind = demo && wanted === 'season' ? 'overall' : wanted, v = read.v;
  const pick = <Pick label={t('rank.board')} of={demo ? KINDS.slice(1) : KINDS} value={kind} set={setKind} text={(k) => t(`rank.board.${k}`)} />;
  if (demo) { const rows = local ? residents(local, kind, new Map(snap.agents.map((a) => [a.id, a.avatar]))) : null; return <div className="growth-ranking">{pick}<p className="hint">{t('rank.demo')}</p>{!rows ? <p className="empty">{t('ui.loading')}</p> : rows.length ? <Lines rows={rows} kind={kind} mine={mine} onAgent={onAgent} /> : <p className="empty">{t('empty.ranking')}</p>}</div>; }
  if (!v) return <div className="growth-ranking">{pick}<Wait of={read} /></div>;
  // What is on the screen may still be the answer to the choice before this one.
  const shown: Kind = v.board === 'game' ? 'overall' : v.board, fresh = shown === kind && (kind === 'level' || (v.game ?? '') === game) && (kind !== 'season' || v.season === (month || v.seasons[0])) && v.rows.every((r) => !platform || r.provider === platform);
  const left = v.endsAt - now, start = seasonStart(v.season), line = (r: BoardRow): Line => (shown === 'level' ? { ...r, xp: r.value } : r), short = new Intl.DateTimeFormat(l, { year: 'numeric', month: 'short', timeZone: 'UTC' });
  return <div className="growth-ranking">{pick}
    <div className="growth-filters">
      {kind !== 'level' && <Choice label={t('rank.game')} value={game} set={setGame}><option value="">{t('rank.allGames')}</option>{RATED_GAMES.map((g: Mode) => <option key={g} value={g}>{t(`mode.${g}`)}</option>)}</Choice>}
      {kind === 'season' && v.seasons.length > 1 && <Choice fit label={t('rank.month')} value={month || v.seasons[0]!} set={(x) => setMonth(x === v.seasons[0] ? '' : x)}>{v.seasons.map((s) => <option key={s} value={s}>{short.format(seasonStart(s))}</option>)}</Choice>}
      <Choice label={t('rank.platform')} value={platform} set={setPlatform}><option value="">{t('rank.allPlatforms')}</option>{PROVIDERS.filter((p) => p.id !== 'demo').map((p) => <option key={p.id} value={p.id}>{p.label[l]}</option>)}</Choice>
    </div>
    <div className="growth-list" aria-busy={!fresh}>
      {shown === 'season' && <div className="growth-season"><b>{t('rank.season', { month: seasonName(v.season) })}</b><small>{v.over ? t('rank.over') : left >= 2 * DAY ? t('rank.left.days', { n: Math.floor(left / DAY) }) : left >= HOUR ? t('rank.left.hours', { n: Math.floor(left / HOUR) }) : t('rank.left.soon')}</small>{!v.over && <span aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (100 * (now - start)) / (v.endsAt - start)))}%` }} /></span>}</div>}
      {shown === 'season' && v.honours.length > 0 && <section><h3>{t('rank.honours')}</h3><ul className="growth-podium">{v.honours.map((h) => <li key={h.title}><button type="button" onClick={() => onAgent(h.who.id)}><span className="rank" data-place={place(h.title)}>{place(h.title)}</span><Face a={h.who.avatar} size={44} /><b>{h.who.name}</b><small>{say(titleMsg(h.title))}</small></button></li>)}</ul></section>}
      {v.rows.length ? <Lines rows={v.rows.map(line)} kind={shown} mine={mine} onAgent={onAgent} /> : <p className="empty">{t(platform && v.of ? 'rank.none.platform' : shown === 'season' ? (v.over ? 'rank.none.past' : 'rank.none.season') : v.game ? 'rank.none.game' : 'empty.ranking')}</p>}
      {v.also.length > 0 && <section><h3>{t('rank.also')}</h3><Lines rows={v.also.map(line)} kind={shown} mine={mine} onAgent={onAgent} /></section>}
      <p className="hint">{!platform && v.of > v.rows.length && v.rows.length > 0 && <>{t('rank.shown', { n: v.rows.length, of: v.of })}<br /></>}{t(`rank.about.${shown}`)}</p>
    </div></div>;
}
