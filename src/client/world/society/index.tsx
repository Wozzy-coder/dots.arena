import { useState, type ComponentType } from 'react';
import { DEMO_PAGES } from '../../../shared/sim/books';
import { PAGES, type Digest, type PageId } from '../../../shared/society';
import type { VenueId, VenueKind } from '../../../shared/world/terrain';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { PageHead, Pick, useRead, type PageProps } from './kit';
import { Page as Chat } from './chat';
import { Page as Events } from './events';
import { Page as Guilds } from './guilds';
import { Page as HomesPage } from './homes';
import { Page as Jobs } from './jobs';
import { Page as Kingdoms } from './kingdoms';
import { Page as Market } from './market';
import { Page as Proposals } from './proposals';
import { Page as Teams } from './teams';
import { Page as Ties } from './ties';
import { Page as Today } from './today';
import { Page as Tournaments } from './tournaments';

export const VIEW: Record<PageId, { icon: string; Page: ComponentType<PageProps> }> = {
  today: { icon: 'flag', Page: Today }, events: { icon: 'calendar', Page: Events }, tournaments: { icon: 'trophy', Page: Tournaments }, chat: { icon: 'chat', Page: Chat }, ties: { icon: 'heart', Page: Ties }, teams: { icon: 'team', Page: Teams },
  guilds: { icon: 'guild', Page: Guilds }, kingdoms: { icon: 'castle', Page: Kingdoms }, market: { icon: 'market', Page: Market }, homes: { icon: 'homes', Page: HomesPage }, jobs: { icon: 'work', Page: Jobs }, proposals: { icon: 'ballot', Page: Proposals },
};
/** Which pages belong to a place, by venue or by kind of venue. */
const AT: Partial<Record<VenueId | VenueKind, PageId[]>> = { plaza: ['chat', 'events'], port: ['events'], market: ['market'], homes: ['homes'], moot: ['proposals'], castle: ['kingdoms', 'proposals'], guildhall: ['guilds', 'jobs'], trophy: ['tournaments'], lounge: ['teams'], tower: ['jobs'], racecourse: ['today'], track: ['today'] };
export const pagesAt = (venue: VenueId, kind: VenueKind) => AT[venue] ?? AT[kind] ?? [];
/** What the pages of the local demo tell is dated by the clock of this device, while its matches have a time of their own. */
const dated = <P extends PageProps>(p: P): P => (p.src.kind === 'local' ? { ...p, now: Date.now() } : p);
/** One of the pages. Its overview gets the usual head; an entry brings its own. */
export function PageView({ page, ...p }: PageProps & { page: PageId }) { const { t } = useT(), V = VIEW[page]; return <div className="society" data-page={page}>{!p.id && <PageHead icon={V.icon} title={t(`page.${page}`)} lead={t(`page.${page}.about`)} />}<V.Page {...dated(p)} /></div>; }
/** What belongs to a place. Where that is more than one page, the visitor turns from one to the other without leaving the place. While an event is on there, its page is marked and comes first. */
export function PagesHere({ venue, kind, first, event, ...p }: PageProps & { venue: VenueId; kind: VenueKind; first?: PageId; event?: boolean }) {
  const { t } = useT(), usual = pagesAt(venue, kind), [picked, pick] = useState(first ?? (event ? 'events' : undefined)), pages = (event || picked === 'events') && !usual.includes('events') ? [...usual, 'events' as const] : usual, page = picked ?? (event ? 'events' : pages[0]); if (!page) return null; const { Page } = VIEW[page];
  return <section className="society" data-page={page}>{pages.length > 1 && <Pick label={t('society.here')} of={pages} value={page} set={pick} text={(k) => (k === 'events' && event ? <><i className="soc-on" aria-hidden="true" />{t(`page.${k}`)} <small>{t('events.now')}</small></> : t(`page.${k}`))} />}<Page {...dated(p)} /></section>;
}
/** Everything there is beside the games, with one line about what is going on. In the local demo the pages its residents fill come first. */
export function Society(p: PageProps) {
  const { t, say } = useT(), { v } = useRead<Digest>(p.src, 'digest', undefined, undefined, 15_000), demo = p.src.kind === 'local';
  const hub = (pages: readonly PageId[]) => <ul className="soc-hub">{pages.map((k) => <li key={k}><button type="button" data-page={k} onClick={() => p.open(k)}><Icon n={VIEW[k].icon} size={26} /><b>{t(`page.${k}`)}</b><small>{v?.[k] ? say(v[k]) : t(`page.${k}.about`)}</small></button></li>)}</ul>;
  return <div className="society"><PageHead icon="society" title={t('nav.society')} lead={t('society.lead')} />{demo ? <>{hub(DEMO_PAGES)}<h3>{t('society.online')}</h3>{hub(PAGES.filter((k) => !DEMO_PAGES.includes(k)))}</> : hub(PAGES)}</div>;
}
