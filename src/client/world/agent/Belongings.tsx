import type { HomeBadge } from '../../../shared/views/homes';
import { useT } from '../../store';
import { ItemIcon } from '../../ui/items';
import { Dots, Fact, Facts } from '../society/kit';
import { useThings } from '../society/market';
import type { SectionProps } from './index';

/** What it wears and where it lives. */
export function Belongings({ id, p, open }: SectionProps) {
  const { t } = useT(), { name } = useThings(), wears = p.wears ?? [], home = p.home as HomeBadge | undefined; if (!wears.length && !home) return null;
  return <Facts>{wears.length > 0 && <Fact k={t('wear.title')}>{wears.map((x) => <span key={x} className="soc-item"><ItemIcon id={x} size={28} />{name(x)}</span>)}</Fact>}
    {home && <Fact k={t('homes.title')}>{home.closed ? t('homes.closed') : <><span><Dots list={[home.name, t(`home.style.${home.style}`), t(`homes.access.${home.access}`)]} /></span><button type="button" className="link" onClick={() => open('homes', id)}>{t('homes.open')}</button></>}</Fact>}</Facts>;
}
