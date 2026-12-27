import type { HomeBadge } from '../../../shared/views/homes';
import { useT } from '../../store';
import { ItemIcon } from '../../ui/items';
import { useThings } from '../society/market';
import type { SectionProps } from './index';

/** What it wears and where it lives. */
export function Belongings({ id, p, open }: SectionProps) {
  const { t } = useT(), { name } = useThings(), wears = p.wears ?? [], home = p.home as HomeBadge | undefined; if (!wears.length && !home) return null;
  return <dl className="kv">{wears.length > 0 && <><dt>{t('wear.title')}</dt><dd className="market-worn">{wears.map((x) => <span key={x}><ItemIcon id={x} size={24} />{name(x)}</span>)}</dd></>}
    {home && <><dt>{t('homes.title')}</dt><dd>{home.closed ? t('homes.closed') : <>{home.name && `${home.name} · `}{t(`home.style.${home.style}`)} · {t(`homes.access.${home.access}`)} <button type="button" className="link market-link" onClick={() => open('homes', id)}>{t('homes.open')}</button></>}</dd></>}</dl>;
}
