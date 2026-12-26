import type { ComponentType } from 'react';
import type { WorldSnapshot } from '../../../shared/view';
import { islandDef, venueOf } from '../../../shared/world/islands';
import type { VenueId, VenueKind } from '../../../shared/world/terrain';
import type { WorldSource } from '../../source';
import { hasKey, useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { nameOf } from '../WorldMap';

export interface PlaceProps { id: VenueId; src: WorldSource; snap: WorldSnapshot; onAgent: (id: string) => void; onVenue: (id: VenueId) => void }
/** What a place shows besides its description and its visitors, by venue id or by kind. */
const INSIDE: Partial<Record<VenueId | VenueKind, ComponentType<PlaceProps>>> = {};
/** A venue at which nothing is being played: what it is for, and who is there. */
export function Place(p: PlaceProps) {
  const { t, l, say } = useT(), v = venueOf(p.id); if (!v) return <p className="empty">{t('error.unknown_venue')}</p>;
  const here = p.snap.agents.filter((a) => a.venue === v.id), Inside = INSIDE[v.id] ?? INSIDE[v.kind], key = `place.${v.id}`, title = hasKey(`venue.${v.id}`) ? t(`venue.${v.id}`) : t(`venue.kind.${v.kind}`);
  return <div className="place"><div className="match-head"><span className="tile"><Icon n={iconFor(v.id)} size={26} /></span><div><h2>{title}</h2><p>{nameOf(t, l, islandDef(v.island))}</p></div></div><p className="lead">{t(hasKey(key) ? key : `place.kind.${v.kind}`)}</p>
    {v.modes.length > 0 && <ul className="plain">{v.modes.map((m) => <li key={m}><b>{t(`mode.${m}`)}</b> <span className="hint">{t(`mode.${m}.short`)}</span></li>)}</ul>}{Inside && <Inside {...p} />}
    <section><h3>{t('place.here')}</h3>{here.length ? <ul className="people">{here.slice(0, 12).map((a) => <li key={a.id}><button type="button" onClick={() => p.onAgent(a.id)}><Face a={a.avatar} size={40} /><span><b>{a.name}</b><small>{say(a.activity)}</small></span></button></li>)}</ul> : <p className="hint">{t('place.nobody')}</p>}</section></div>;
}
/** A venue is recognised by its main game, or by what it is. */
export const iconFor = (id: VenueId | 'home') => { if (id === 'home') return 'home'; const v = venueOf(id); return v?.modes[0] ?? (id === 'castle' || id === 'trophy' ? id : id === 'guildhall' ? 'guild' : id === 'lounge' ? 'team' : id === 'tower' ? 'tower' : v?.kind ?? 'plaza'); };
