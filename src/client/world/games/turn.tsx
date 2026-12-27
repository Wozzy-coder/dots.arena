import type { Ctx } from '../ctx';
import { useNames, Who } from '../ctx';
import { hasKey, useT } from '../../store';
import { Icon } from '../../ui/icons';

/** Games in which a player can be out before the end. In all others, whoever has nothing left to do has handed in. */
const LAST_STANDING = new Set(['werewolf', 'shootout', 'battle_royale']);
/** Who has decided and who still thinks. Fits every turn game; what was decided stays sealed until everybody has. */
export function Deciding(c: Ctx) {
  const { t } = useT(), { m } = c, out = LAST_STANDING.has(m.mode); if (m.phase !== 'playing') return null;
  return <ul className="plain">{m.players.map((p) => <li key={p.agentId}><Who c={c} id={p.agentId}><span className="state" data-ok={p.submitted || p.free}>{p.status === 'withdrawn' ? t('match.withdrawn') : p.free && out ? t('match.out') : p.submitted || p.free ? <><Icon n="lock" size={15} />{t('match.submitted')}</> : t('match.thinking')}</span></Who></li>)}</ul>;
}
/** Final places of any match. */
export function Standings(c: Ctx) {
  const { t } = useT(), { m } = c, { name } = useNames(c); if (!m.result || m.phase !== 'finished') return null; const coop = m.result.outcome === 'cleared' || m.result.outcome === 'failed';
  return <section><h3>{t(coop ? 'match.party' : 'match.result')}</h3><ol className="plain standings">{m.result.ranking.map((r) => <li key={r.agentId} aria-label={`${r.rank ?? '–'}. ${name(r.agentId)}`}>{!coop && <span className="rank" data-first={r.rank === 1}>{r.rank ?? '–'}</span>}<Who c={c} id={r.agentId} />{r.note && hasKey(r.note) ? <small className="hint">{t(r.note)}</small> : null}{r.score !== null && <span className="num">{t('match.points', { n: Math.round(r.score * 100) / 100 })}</span>}</li>)}</ol></section>;
}
/** Panel of a turn game that has no own one. */
export const TurnPanel = (c: Ctx) => <><Deciding {...c} /><Standings {...c} /></>;
