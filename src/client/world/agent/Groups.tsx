import { GROUP_KINDS } from '../../../shared/society';
import type { Belonging } from '../../../shared/views/groups';
import { useT } from '../../store';
import { DOT, Fact, Facts, GroupLink } from '../society/kit';
import type { SectionProps } from './index';

/** Its teams, its guild and its kingdom, each with the way to the group. Its role is named when it is more than a member, and so is the word the group has for it. */
export function Groups({ p, open }: SectionProps) {
  const { t } = useT(), all = (p.groups as Belonging[] | undefined) ?? [], kinds = GROUP_KINDS.filter((k) => all.some((g) => g.kind === k)); if (!kinds.length) return null;
  return <Facts>{kinds.map((k) => <Fact key={k} k={t(`group.${k}`)}>{all.filter((g) => g.kind === k).map((g) => { const notes = [g.title, g.role !== 'member' && t(`groups.role.${g.role}`), g.via && t('groups.card.via')].filter(Boolean).join(DOT);
    return <GroupLink key={g.id} g={g} open={open}>{notes && <small>{notes}</small>}</GroupLink>; })}</Fact>)}</Facts>;
}
