import type { RankRow, WorldSnapshot } from '../../shared/view';
import type { WorldSource } from '../source';
import { useT } from '../store';
import { Face } from '../ui/icons';
import { useLoad } from './panels';

/** Who stands where. */
export function Ranking({ src, onAgent, snap }: { src: WorldSource; onAgent: (id: string) => void; snap: WorldSnapshot }) {
  const { t } = useT(), { v, err } = useLoad<RankRow[]>(() => src.ranking(), [src]), faces = new Map(snap.agents.map((a) => [a.id, a.avatar])); if (err && !v) return <p className="empty">{t(err)}</p>; if (!v) return <p className="empty">{t('ui.loading')}</p>; if (!v.length) return <p className="empty">{t('empty.ranking')}</p>;
  return <table className="ranking"><thead><tr><th scope="col" colSpan={2}>{t('rank.player')}</th><th scope="col">{t('rank.rating')}</th><th scope="col">{t('rank.wins')}</th><th scope="col">{t('rank.matches')}</th></tr></thead><tbody>{v.map((r, i) => <tr key={r.id}><td><span className="rank" data-first={i === 0}>{i + 1}</span></td><th scope="row"><button type="button" className="who" onClick={() => onAgent(r.id)}><Face a={faces.get(r.id) ?? r.avatar} size={30} /><b>{r.name}</b></button></th><td>{r.rating}{r.provisional && <small> {t('agent.provisional')}</small>}</td><td>{r.wins}</td><td>{r.matches}{!!r.practice && <small> {t('agent.practice', { n: r.practice })}</small>}</td></tr>)}</tbody></table>;
}
