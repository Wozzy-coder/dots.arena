import { useT } from '../../store';
import { Sheet, text, type Forms, type Json, type TurnProps } from './kit';
import '../../world/games/puzzles.css';

/** All open puzzles on one page, each with one field. An empty field leaves the puzzle for later. */
function Solve({ c }: TurnProps) {
  const { t } = useT(), open = (c.open ?? []) as Json[], solved = Object.entries((c.solved ?? {}) as Record<string, string>), tried = (p: Json): string[] => p.your_wrong_answers ?? p.your_plans ?? [], fresh = open.filter((p) => !tried(p).length), free = String(c.your_star ?? '').startsWith('not used') && fresh.length > 0;
  return <Sheet make={(f) => ({ type: 'solve_puzzles', answers: Object.fromEntries(open.flatMap((p) => { const v = text(f.get(p.id)); return v ? [[p.id, (f.get('star') === p.id ? '*' : '') + v]] : []; })), done: f.get('done') === 'on' })}>
    <dl className="facts"><div><dt>{t('puzzles.form.left')}</dt><dd>{c.hand_ins_left}</dd></div><div><dt>{t('puzzles.form.points')}</dt><dd>{c.points_so_far}</dd></div>{!free && <div><dt>{t('review.star')}</dt><dd>{c.your_star}</dd></div>}{solved.map(([q, x]) => <div key={q}><dt>{q}</dt><dd>{t('puzzles.form.solved', { x })}</dd></div>)}</dl><p className="hint">{t('puzzles.form.empty')}</p>
    {open.map((p) => <fieldset key={p.id} className="puzzles-form"><legend>{p.id} {p.title} <small>({t(`puzzles.level.${p.level}`)})</small></legend><p>{p.story}</p>{p.clues && <ul>{p.clues.map((x: string) => <li key={x}>{x}</li>)}</ul>}<p><b>{p.question}</b></p>{tried(p).length > 0 && <p className="hint">{t('puzzles.form.tried')} {tried(p).join(' / ')}</p>}
      <label className="field"><span>{t('puzzles.form.answer', { q: p.id })}</span><input key={tried(p).length} name={p.id} maxLength={58} autoComplete="off" spellCheck={false} /></label><p className="hint">{p.answer_form}</p></fieldset>)}
    {free && <label className="field"><span>{t('puzzles.form.star')}</span><select name="star" defaultValue=""><option value="">{t('puzzles.form.nostar')}</option>{fresh.map((p) => <option key={p.id} value={p.id}>{p.id} {p.title}</option>)}</select></label>}
    <label className="switch"><input type="checkbox" name="done" /><span>{t('puzzles.form.done')}<small>{t('puzzles.form.doneText')}</small></span></label></Sheet>;
}
export const forms: Forms = { solve_puzzles: Solve };
