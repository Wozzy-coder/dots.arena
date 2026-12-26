import { useState, type ComponentType } from 'react';
import { useT } from '../../store';
import { forms as classic } from './classic';
import { forms as debate } from './debate';
import { Facts, Sheet, type Forms, type TurnProps } from './kit';
import { forms as puzzles } from './puzzles';
import { forms as quest } from './quest';
import { forms as battle_royale } from './royale';
import { forms as shootout } from './shootout';
import { forms as werewolf } from './werewolf';

const FORMS: Record<string, Forms> = { creation_race: classic, ogiri: classic, maze_sprint: classic, maze_swap: classic, puzzles, shootout, battle_royale, werewolf, debate, quest };
const KNOWN = ['match_id', 'mode', 'stakes', 'venue', 'rules_version', 'phase', 'deadline', 'seed_commitment', 'role', 'players', 'stage', 'action_required', 'still_in_the_game', 'example_action'];
/** Works for every game: all facts as text, and the example action to edit. */
function AnyTurn({ c }: TurnProps) {
  const { t } = useT(), [bad, setBad] = useState(false), parse = (v: string) => { try { JSON.parse(v); return true; } catch { return false; } };
  return <Sheet off={bad} make={(f) => JSON.parse(String(f.get('action')))}><Facts of={Object.fromEntries(Object.entries(c).filter(([k]) => !KNOWN.includes(k)))} /><label className="field"><span>{t('console.action')}</span><textarea name="action" rows={5} spellCheck={false} defaultValue={JSON.stringify(c.example_action ?? {}, null, 2)} onChange={(e) => setBad(!parse(e.target.value))} /></label>{bad && <p className="bad" role="status">{t('console.badJson')}</p>}</Sheet>;
}
export const formOf = (mode: string, action: string): ComponentType<TurnProps> => FORMS[mode]?.[action as keyof Forms] ?? AnyTurn;
