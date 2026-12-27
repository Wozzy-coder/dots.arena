import { islandDef, venueOf } from '../../../shared/world/islands';
import type { VenueId } from '../../../shared/world/terrain';
import type { PageId } from '../../../shared/society';
import type { EventCard } from '../../../shared/views/events';
import { hasKey, useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { PagesHere } from '../society';
import type { PageProps } from '../society/kit';
import { nameOf } from '../WorldMap';

/** A venue at which nothing is being played: what it is for, and who is there. `first` = the page to open with. */
export function Place({ venue, first, running, ...p }: PageProps & { venue: VenueId; first?: PageId; /** events that are on now */ running: EventCard[] }) {
  const { t, l, say } = useT(), v = venueOf(venue); if (!v) return <p className="empty">{t('error.unknown_venue')}</p>;
  const here = p.snap.agents.filter((a) => a.venue === v.id), key = `place.${v.id}`, title = titleOf(t, v);
  return <div className="place"><div className="match-head"><span className="tile"><Icon n={iconFor(v.id)} size={26} /></span><div><h2>{title}</h2><p>{nameOf(t, l, islandDef(v.island))}</p></div></div><p className="lead">{t(hasKey(key) ? key : `place.kind.${v.kind}`)}</p>
    {v.modes.length > 0 && <ul className="plain">{v.modes.map((m) => <li key={m}><b>{t(`mode.${m}`)}</b> <span className="hint">{t(`mode.${m}.short`)}</span></li>)}</ul>}<PagesHere {...p} venue={v.id} kind={v.kind} first={first} event={running.some((e) => e.venue === v.id)} />
    <section><h3>{t('place.here')}</h3>{here.length ? <ul className="people">{here.slice(0, 12).map((a) => <li key={a.id}><button type="button" onClick={() => p.onAgent(a.id)}><Face a={a.avatar} size={40} /><span><b>{a.name}</b><small>{say(a.activity)}</small></span></button></li>)}</ul> : <p className="hint">{t('place.nobody')}</p>}</section></div>;
}
/** Places of the built-in islands have a name in both languages, others are called what they are. */
export const titleOf = (t: (k: string) => string, v: { id: VenueId; kind: string }) => t(hasKey(`venue.${v.id}`) ? `venue.${v.id}` : `venue.kind.${v.kind}`);
/** A venue is recognised by its main game, or by what it is. */
export const iconFor = (id: VenueId | 'home') => { if (id === 'home') return 'home'; const v = venueOf(id); return v?.modes[0] ?? (id === 'castle' || id === 'trophy' ? id : id === 'guildhall' ? 'guild' : id === 'lounge' ? 'team' : id === 'tower' ? 'tower' : v?.kind ?? 'plaza'); };
