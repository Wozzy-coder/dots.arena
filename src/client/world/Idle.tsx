import type { SpectatorMatch } from '../../shared/games/match';
import type { WorldSnapshot } from '../../shared/view';
import { venueOf } from '../../shared/world/islands';
import type { Venue } from '../../shared/world/terrain';
import { allDay, pickOnAir } from '../scene/display';
import type { WorldSource } from '../source';
import { useT } from '../store';
import { Icon } from '../ui/icons';
import { useLoad } from './panels';
import { iconFor, titleOf } from './places';
import { useTimes } from './society/kit';
import './Idle.css';

/** At a place where nobody plays: what is played there, when it was last, and the way to a match that is on now. `here` = what the place shows meanwhile, for example a result or a match that waits for players. */
export function Idle({ src, snap, now, venue, here, star, onOpen }: { src: WorldSource; snap: WorldSnapshot; now: number; venue: Venue; here: SpectatorMatch | null; star: string | null; onOpen: (m: SpectatorMatch) => void }) {
  const { t } = useT(), { ago, time } = useTimes(now), past = useLoad(() => src.replays(), [src], 60_000).v ?? [], game = here?.mode ?? venue.modes[0]!, on = pickOnAir(snap.matches, now, star), at = on && venueOf(on.venue);
  const last = Math.max(0, ...snap.matches.filter((m) => m.venue === venue.id && m.phase === 'finished').map((m) => m.finishedAt ?? 0), ...past.filter((r) => r.venue === venue.id && r.at <= now).map((r) => r.at));
  const state = here && allDay(here) && here.phaseEndsAt ? t('idle.day', { time: time(here.phaseEndsAt) }) : here?.phase === 'lobby' && here.players.length ? t('match.waiting', { n: here.players.length, min: here.minPlayers }) : `${t('idle.quiet')}${last ? ` ${t('idle.last', { when: now - last < 60_000 ? t('society.justNow') : ago(last) })}` : ''}`;
  return <section className="idle" data-mode={game} aria-label={titleOf(t, venue)}><span className="tile"><Icon n={iconFor(venue.id)} size={26} /></span>
    <div><h2>{titleOf(t, venue)}</h2><p><b>{t(`mode.${game}`)}</b> {t(`mode.${game}.short`)}</p><p className="idle-state">{state}</p></div>
    {on && at && <button type="button" className="btn small" onClick={() => onOpen(on)}><Icon n="live" size={18} /><span>{t('idle.on', { game: { key: `mode.${on.mode}` }, place: titleOf(t, at) })}</span></button>}</section>;
}
