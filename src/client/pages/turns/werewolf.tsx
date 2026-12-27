import { useState } from 'react';
import type { Role } from '../../../shared/games/werewolf';
import { graphemes } from '../../../shared/types';
import { useT } from '../../store';
import { Sheet, text, type Forms, type Json, type TurnProps } from './kit';
import '../../world/games/werewolf.css';

const PARTS = ['morning', 'first_round', 'second_round', 'talk', 'votes', 'result'] as const;
/** One day the way the observation tells it: sentences, statements with their suspicion, votes. */
function Day({ d, title, seat }: { d: Json; title: string; seat: (p: string) => string }) {
  const { t } = useT(), nobody = t('werewolf.form.none');
  const line = (x: Json) => <li key={x.seat} className="quote"><b>{seat(x.seat)}</b>{x.suspects && ` (${t('werewolf.suspects', { name: seat(x.suspects) })})`}{x.voted_for && ` → ${x.voted_for === 'none' ? nobody : seat(x.voted_for)}`}{': '}{x.untrusted_statement ?? x.your_statement ?? x.untrusted_last_word ?? x.your_last_word ?? ''}</li>;
  return <section className="werewolf-form"><h3>{title}</h3>{PARTS.filter((k) => d[k]?.length).map((k) => <div key={k}><h4>{t(`werewolf.form.${k}`)}</h4>{typeof d[k] === 'string' ? <p>{d[k]}</p> : typeof d[k][0] === 'string' ? <p>{(d[k] as string[]).join(', ')}</p> : <ul className="werewolf-form">{(d[k] as Json[]).map(line)}</ul>}</div>)}</section>;
}
const useSeats = (c: Json) => { const { t } = useT(), names = new Map((c.village as Json[]).map((p) => [p.seat, p.name])); return (p: string) => { const name = `${p} ${names.get(p) ?? ''}`.trim(); return p === c.you ? t('werewolf.form.self', { name }) : name; }; };
/** Everything the observation says, before the decision. */
function Known({ c }: { c: Json }) {
  const { t } = useT(), seat = useSeats(c), role = (r: string) => t(`werewolf.role.${r as Role}`), l = useT().l === 'ja' ? '、' : ', ';
  return <><p><b>{t('werewolf.form.you', { seat: c.you, role: role(c.your_role) })}</b>{c.fellow_wolves?.length > 0 && <><br />{t('werewolf.form.pack', { names: (c.fellow_wolves as string[]).map(seat).join(l) })}</>}</p>
    <section className="werewolf-form"><h3>{t('werewolf.form.village')}</h3><p className="hint">{t('werewolf.form.start', { list: Object.entries(c.roles_at_the_start as Record<string, number>).map(([r, n]) => `${role(r)} ${n}`).join(l) })}</p><ul>{(c.village as Json[]).map((p) => <li key={p.seat}>{seat(p.seat)}: {p.here ? t('werewolf.form.here') : `${p.how}, ${role(p.role)}`}</li>)}</ul></section>
    {(c.earlier_days as Json[] | undefined)?.map((d) => <Day key={d.day} d={d} title={t('werewolf.day', { n: d.day })} seat={seat} />)}{(c.today ?? c.yesterday) && <Day d={c.today ?? c.yesterday} title={t(c.today ? 'werewolf.form.today' : 'werewolf.form.yesterday')} seat={seat} />}
    {c.your_nights?.length > 0 && <section className="werewolf-form"><h3>{t('werewolf.form.nights')}</h3><ul>{(c.your_nights as Json[]).map((n) => <li key={n.night}>{t('werewolf.night', { n: n.night })}: {seat(n.you_picked)}. {n.result}</li>)}</ul></section>}<p className="note">{c.what_now}</p>{c.shortened && <p className="hint">{c.shortened}</p>}</>;
}
/** A choice among the players. Where one is needed nothing is chosen in advance: that is the decision. */
function Player({ c, name, label, from, need = true }: { c: Json; name: string; label: string; from: string[]; need?: boolean }) {
  const { t } = useT(), seat = useSeats(c); return <label className="field"><span>{label}</span><select name={name} required={need} defaultValue=""><option value="" disabled={need}>{t(need ? 'werewolf.form.choose' : 'werewolf.form.keep')}</option>{from.map((p) => <option key={p} value={p}>{p === 'none' ? t('werewolf.form.none') : seat(p)}</option>)}</select></label>;
}
/** A field for own words that says how many characters are left. */
function Words({ name, label, max, need, onOff, rows }: { name: string; label: string; max: number; need: boolean; onOff: (off: boolean) => void; rows: number }) {
  const { t } = useT(), [n, set] = useState(0); return <><label className="field"><span>{label}</span><textarea name={name} rows={rows} required={need} onChange={(e) => { const k = graphemes(e.target.value.trim()); set(k); onOff(k > max || (need && !k)); }} /></label><p role="status" className={n > max ? 'bad' : 'hint'}>{n > max ? t('werewolf.form.over', { n: n - max }) : t('werewolf.form.left', { n: max - n, max })}</p></>;
}
function Night({ c }: TurnProps) { const { t } = useT(); return <Sheet make={(f) => ({ type: 'night_action', target: f.get('target') })}><Known c={c} /><Player c={c} name="target" label={t('werewolf.form.pick')} from={c.you_may_pick} /></Sheet>; }
function Speak({ c }: TurnProps) {
  const { t } = useT(), [off, setOff] = useState(true);
  return <Sheet off={off} make={(f) => ({ type: 'speak', statement: text(f.get('statement')), ...(f.get('suspect') ? { suspect: f.get('suspect') } : {}) })}><Known c={c} /><Words name="statement" label={t('werewolf.form.say')} max={240} need rows={4} onOff={setOff} /><Player c={c} name="suspect" label={t('werewolf.form.suspect')} from={c.you_may_suspect} need={false} /></Sheet>;
}
function Vote({ c }: TurnProps) {
  const { t } = useT(), [off, setOff] = useState(false);
  return <Sheet off={off} make={(f) => ({ type: 'cast_vote', target: f.get('target'), statement: text(f.get('statement')) })}><Known c={c} /><Player c={c} name="target" label={t('werewolf.form.target')} from={c.you_may_vote_for} /><Words name="statement" label={t('werewolf.form.word')} max={160} need={false} rows={2} onOff={setOff} /></Sheet>;
}
export const forms: Forms = { night_action: Night, speak: Speak, cast_vote: Vote };
