import { GROUP_KINDS } from '../../../shared/society';
import type { Belonging } from '../../../shared/views/groups';
import { useT } from '../../store';
import { PAGE_OF } from '../society/groups';
import { Emblem } from '../society/kit';
import type { SectionProps } from './index';

/** Its teams, its guild and its kingdom, each with the way to the group. Its role is named when it is more than a member, and so is the word the group has for it. */
export function Groups({ p, open }: SectionProps) {
  const { t } = useT(), all = (p.groups as Belonging[] | undefined) ?? [], kinds = GROUP_KINDS.filter((k) => all.some((g) => g.kind === k)); if (!kinds.length) return null;
  return <dl className="kv groups-mine">{kinds.map((k) => [<dt key={k}>{t(`group.${k}`)}</dt>, <dd key={`${k}d`}>{all.filter((g) => g.kind === k).map((g) => { const notes = [g.title, g.role !== 'member' && t(`groups.role.${g.role}`), g.via && t('groups.card.via')].filter(Boolean);
    return <button type="button" className="who" key={g.id} onClick={() => open(PAGE_OF[k], g.id)}><Emblem e={g.emblem} size={26} /><b>{g.name}</b>{notes.length > 0 && <small>{notes.join(' · ')}</small>}</button>; })}</dd>])}</dl>;
}
