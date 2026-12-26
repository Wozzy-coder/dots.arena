import type { ComponentType } from 'react';
import { PAGES, type Digest, type PageId } from '../../../shared/society';
import type { VenueId, VenueKind } from '../../../shared/world/terrain';
import { useT } from '../../store';
import { Icon } from '../../ui/icons';
import { PageHead, useRead, type PageProps } from './kit';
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
/** One of the pages. Its overview gets the usual head; an entry brings its own. */
export function PageView({ page, ...p }: PageProps & { page: PageId }) { const { t } = useT(), V = VIEW[page]; return <div className="society" data-page={page}>{!p.id && <PageHead icon={V.icon} title={t(`page.${page}`)} lead={t(`page.${page}.about`)} />}<V.Page {...p} /></div>; }
/** What belongs to a place: its first page in full, the others behind a button. */
export function PagesHere({ venue, kind, ...p }: PageProps & { venue: VenueId; kind: VenueKind }) {
  const { t } = useT(), [first, ...more] = pagesAt(venue, kind); if (!first) return null; const First = VIEW[first].Page;
  return <>{more.length > 0 && <div className="row">{[first, ...more].map((k) => <button key={k} type="button" className="btn small quiet" onClick={() => p.open(k)}><Icon n={VIEW[k].icon} size={18} />{t(`page.${k}`)}</button>)}</div>}<section className="society" data-page={first}><First {...p} /></section></>;
}
/** Everything there is beside the games, with one line about what is going on. */
export function Society(p: PageProps) {
  const { t, say } = useT(), { v } = useRead<Digest>(p.src, 'digest', undefined, undefined, 15_000);
  return <><PageHead icon="society" title={t('nav.society')} lead={t('society.lead')} /><ul className="soc-hub">{PAGES.map((k) => <li key={k}><button type="button" data-page={k} onClick={() => p.open(k)}><Icon n={VIEW[k].icon} size={26} /><b>{t(`page.${k}`)}</b><small>{v?.[k] ? say(v[k]) : t(`page.${k}.about`)}</small></button></li>)}</ul></>;
}
