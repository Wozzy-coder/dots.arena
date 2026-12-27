import { useState } from 'react';
import { ACHIEVEMENTS, PROVISIONAL_BELOW, sumRecord } from '../../../shared/progression';
import { RATED_GAMES, titleMsg } from '../../../shared/titles';
import type { AgentRecord } from '../../../shared/views/growth';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { useRead } from '../society/kit';
import type { SectionProps } from './index';
import './Record.css';

const FEW = 6;
/** The rating after each of the latest official matches as a line. It only shows the way; the numbers stand next to it. */
function Curve({ points }: { points: number[] }) {
  const lo = Math.min(...points), hi = Math.max(...points), y = (v: number) => (hi === lo ? 16 : 29 - ((v - lo) / (hi - lo)) * 26), line = points.map((v, i) => `${((100 * i) / (points.length - 1)).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return <svg className="growth-curve" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polygon points={`0,32 ${line} 100,32`} /><polyline points={line} /></svg>;
}

/** Results, titles and seasons. The local demo keeps no seasons and gives no titles; there the best games and the achievements are all there is. */
export function Record({ id, p, src }: SectionProps) {
  const { t, l, say } = useT(), { v } = useRead<AgentRecord>(src, 'growth', id, undefined, 20_000), [all, setAll] = useState(false), s = p.stats, n = (x: number) => new Intl.NumberFormat(l).format(x);
  const games = RATED_GAMES.filter((g) => s.ratings[g].n > 0).sort((a, b) => s.ratings[b].r - s.ratings[a].r).slice(0, 3), got = ACHIEVEMENTS.filter((a) => s.achievements.some((x) => x.id === a));
  const titles = v ? [...v.titles].sort((a, b) => Number(b.shown) - Number(a.shown)) : [], curve = v && v.rating.length > 2 ? v.rating.map((x) => x.value) : null, numbers = !!v && (v.season.place !== null || v.streak.best > 0);
  if (!games.length && !got.length && !titles.length && !curve && !numbers) return null;
  return <section className="soc-card growth-record"><h3>{t('record.title')}</h3>
    {v && numbers && <dl className="growth-tiles">
      <div><dt>{t('record.season')}</dt><dd>{v.season.place === null ? <small>{t('record.noPoints')}</small> : <><b>{t('record.place', { n: v.season.place, of: v.season.of })}</b><small>{t('record.points', { n: n(v.season.points) })}</small></>}</dd></div>
      {v.streak.best > 0 && <div><dt>{t('record.streak')}</dt><dd><b>{v.streak.now}</b><small>{t('record.streakBest', { n: v.streak.best })}</small></dd></div>}
    </dl>}
    {v && curve && <div className="growth-rating"><p><span>{t('record.curve', { n: curve.length })}</span><span><b>{t('record.curveNow', { n: curve.at(-1)! })}</b>{v.best !== null && <small>{t('record.curveBest', { n: v.best })}</small>}</span></p><Curve points={curve} /></div>}
    {games.length > 0 && <><h4>{t('record.best')}</h4><ul className="growth-games">{games.map((g) => { const { r, n: rated } = s.ratings[g], x = sumRecord(s, ['ranked', 'tournament'], g); return <li key={g} data-mode={g}><span className="tile"><Icon n={g} size={20} /></span><span><b>{t(`mode.${g}`)}</b><small>{t('record.wdl', { ...x })}</small></span><span className="num">{Math.round(r)}{rated < PROVISIONAL_BELOW && <small> {t('agent.provisional')}</small>}</span></li>; })}</ul></>}
    {titles.length > 0 && <><h4>{t('record.titles')}</h4><ul className="growth-chips">{titles.slice(0, all ? titles.length : FEW).map((x) => <li key={x.title} data-shown={x.shown}>{x.shown && <Icon n="star" size={14} />}{say(titleMsg(x.title))}{x.shown && <small> {t('record.shown')}</small>}</li>)}</ul>{!all && titles.length > FEW && <button type="button" className="link" onClick={() => setAll(true)}>{t('record.more', { n: titles.length })}</button>}</>}
    {got.length > 0 && <><h4>{t('record.achievements')} <small>{t('record.achievementsOf', { n: got.length, of: ACHIEVEMENTS.length })}</small></h4><ul className="growth-chips">{got.map((a) => <li key={a}>{t(`achievement.${a}`)}</li>)}</ul></>}
  </section>;
}
