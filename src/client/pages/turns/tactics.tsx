import { parseSquare } from '../../../shared/games/tactics-beat';
import { DIRS, ORDERS, ORDERS_PER_TURN, type Dir, type Order, type OrderKind } from '../../../shared/types';
import { orderText } from '../../scene/games/tactics-moment';
import { useT } from '../../store';
import { Sheet, type Forms, type Json, type TurnProps } from './kit';
import '../../world/games/tactics.css';

/** Every order there is, one line each, so that nothing impossible can be put together. A dodge may stay on the spot. */
const NEEDS_DIR: readonly OrderKind[] = ['move', 'dash', 'shoot'], ways = (k: OrderKind): Order[] => [...(NEEDS_DIR.includes(k) ? [] : [{ do: k }]), ...(NEEDS_DIR.includes(k) || k === 'dodge' ? DIRS.map((dir) => ({ do: k, dir })) : [])];
const CHOICES = ORDERS.flatMap(ways), code = (o: Order) => (o.dir ? `${o.do} ${o.dir}` : o.do), decode = (v: FormDataEntryValue | null): Order => { const [what, dir] = String(v).split(' '); return { do: what as OrderKind, ...(dir ? { dir: dir as Dir } : {}) }; };

/** What this agent knows before it decides, the same facts as over the API. */
function Brief({ c }: { c: Json }) {
  const { t } = useT(), dir = (d: string) => t(`tactics.dir.${d}`), list = (l: string[]) => l.join(', '), steps = (x: Json) => x.steps_for_you ?? '–', zone = c.safe_zone, last = c.last_round as string[] | undefined;
  const way = (to: string) => { const [ax, ay] = parseSquare(c.your_square), [bx, by] = parseSquare(to), dx = bx - ax, dy = by - ay; return list([...(dx ? [t('tactics.form.way', { n: Math.abs(dx), dir: dir(dx > 0 ? 'E' : 'W') })] : []), ...(dy ? [t('tactics.form.way', { n: Math.abs(dy), dir: dir(dy > 0 ? 'S' : 'N') })] : [])]); };
  const about = (x: Json) => list([...(x.out ? [t('tactics.form.out')] : [`${x.square}${x.seat === c.you ? '' : ` (${way(x.square)})`}`, `${t('tactics.health')} ${x.health}`, `${t('tactics.energy')} ${x.energy}`, ...(x.in_cover ? [t('tactics.key.cover')] : []), ...(x.shield ? [t('tactics.key.shield')] : []), ...(x.cannot_guard_in_beat_1 ? [t('tactics.form.tired')] : [])]), ...(x.points === undefined ? [] : [t('tactics.points', { n: x.points })])]);
  return <><p><b>{t('tactics.form.you', { seat: c.you, square: c.your_square, hp: c.your_health, en: c.your_energy })}</b> {t(c.pillar_beside_you ? 'tactics.form.pillar' : 'tactics.form.noPillar')} {(c.fighters as Json[]).find((x) => x.seat === c.you)?.cannot_guard_in_beat_1 && t('tactics.form.guard')}</p>
    <section><h3>{t('tactics.form.map')}</h3><pre className="tactics-map">{(c.map as string[]).join('\n')}</pre><p className="hint">{c.map_legend}</p></section>
    {c.centre && <p>{t('tactics.form.centre', { squares: c.centre.squares, n: c.centre.points_per_round, there: list(c.centre.there_now) || '–', steps: steps(c.centre) })}</p>}
    {zone && <p>{t('tactics.form.zone', { squares: zone.at_the_end_of_this_round.squares, n: zone.at_the_end_of_this_round.damage_outside, steps: steps(zone.at_the_end_of_this_round) })}{zone.at_the_end_of_the_next_round && ` ${t('tactics.form.zoneNext', { squares: zone.at_the_end_of_the_next_round.squares, n: zone.at_the_end_of_the_next_round.damage_outside, steps: steps(zone.at_the_end_of_the_next_round) })}`}</p>}
    {c.pick_ups && <section><h3>{t('tactics.form.items')}</h3><ul>{(c.pick_ups as string[]).map((x) => <li key={x}>{x}</li>)}</ul></section>}
    <section><h3>{t('tactics.form.players')}</h3><ul>{(c.fighters as Json[]).map((x) => <li key={x.seat}><b>{x.seat} {x.name}{x.team ? ` (${t('match.team', { n: x.team })})` : ''}</b>: {about(x)}. {t('tactics.form.orders', { list: x.orders_so_far })}</li>)}</ul>{c.teams && <p className="hint">{c.teams}</p>}</section>
    <section><h3>{t('tactics.form.shots')}</h3><ul>{DIRS.map((d) => <li key={d}><b>{dir(d)}</b>: {c.if_you_shoot_now_and_nobody_moves[d]}</li>)}</ul></section>
    {last && <section><h3>{t('tactics.form.last')}</h3><ul>{last.map((x) => <li key={x}>{x}</li>)}</ul></section>}</>;
}
function Orders({ c }: TurnProps) {
  const { t } = useT(), names = Array.from({ length: ORDERS_PER_TURN }, (_, i) => `beat${i + 1}`);
  return <Sheet make={(f) => ({ type: 'battle_orders', orders: names.map((k) => decode(f.get(k))) })}><Brief c={c} />
    <fieldset className="opts"><legend>{t('tactics.form.choose')}</legend><div className="row fields">{names.map((k, i) => <label key={k} className="field"><span>{t('tactics.form.beat', { beat: i + 1 })}</span><select name={k} defaultValue="wait">{CHOICES.map((o) => <option key={code(o)} value={code(o)}>{orderText(t, o)}</option>)}</select></label>)}</div></fieldset></Sheet>;
}
export const forms: Forms = { battle_orders: Orders };
