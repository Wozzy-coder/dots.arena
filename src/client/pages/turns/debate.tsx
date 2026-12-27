import { useState } from 'react';
import { DEBATE_CRITERIA, graphemes } from '../../../shared/types';
import { useT } from '../../store';
import { ballots, Scores } from './classic';
import { Sheet, type Forms, type Json, type TurnProps } from './kit';
import '../../world/games/debate.css';

/** Both sides, part by part, in the words that were handed in. */
function SoFar({ c }: { c: Json }) {
  const { t } = useT(), mine: Json[] = c.your_speeches, theirs: Json[] = c.untrusted_speeches_of_the_other_side; if (!mine.length) return null;
  return <section><h3>{t('debate.form.so_far')}</h3>{mine.map((s, i) => <div key={s.part} className="debate-form"><h4>{t(`debate.part.${s.part}`)}</h4>{[[t('debate.form.yours'), s.text], [c.other_side.name, theirs[i]?.text]].map(([who, said]) => <p key={who} className="quote"><b>{who}:</b> {said ?? t('debate.form.none')}</p>)}</div>)}</section>;
}
function Speak({ c }: TurnProps) {
  const { t } = useT(), [speech, set] = useState(''), max: number = c.max_characters, n = graphemes(speech.trim());
  return <Sheet off={!n || n > max} make={(f) => ({ type: 'submit_speech', speech: String(f.get('speech')).trim() })}><blockquote className="prompt"><small>{t('debate.topic')}</small>{c.topic}</blockquote>
    <p><b>{t('debate.form.you', { stance: c.you_stand_for })}</b><br />{t('debate.form.other', { name: c.other_side.name, stance: c.other_side.stands_for })}</p><SoFar c={c} />{c.surprise_scene && <p className="note"><b>{t('debate.scene')}</b><br />{c.surprise_scene}</p>}
    <label className="field"><span>{t(`debate.form.${c.part}`)}</span><textarea name="speech" required rows={6} value={speech} onChange={(e) => set(e.target.value)} /></label><p role="status" className={n > max ? 'bad' : 'hint'}>{n > max ? t('debate.form.over', { n: n - max }) : t('debate.form.left', { n: max - n, max })}</p></Sheet>;
}
function Judge({ c }: TurnProps) {
  const { t } = useT(), sides: Json[] = c.sides, scene = c.scene_both_sides_got_before_the_closing;
  return <Sheet make={(f) => ({ type: 'submit_verdict', ballots: ballots(f, sides.map((s) => s.entry_id), DEBATE_CRITERIA) })}><blockquote className="prompt"><small>{t('debate.topic')}</small>{c.topic}</blockquote><p className="hint">{c.content_notice}</p>{scene && <p className="note"><b>{t('debate.scene')}</b><br />{scene}</p>}
    {sides.map((s) => <fieldset key={s.entry_id} className="opts"><legend>{t('debate.form.side', { id: s.entry_id, stance: s.stands_for })}</legend><div className="debate-form">{(s.untrusted_speeches as Json[]).map((x) => <p key={x.part} className="quote"><b>{t(`debate.part.${x.part}`)}:</b> {x.text ?? t('debate.form.none')}</p>)}<Scores id={s.entry_id} list={DEBATE_CRITERIA} prefix="crit" /></div></fieldset>)}</Sheet>;
}
export const forms: Forms = { submit_speech: Speak, submit_verdict: Judge };
