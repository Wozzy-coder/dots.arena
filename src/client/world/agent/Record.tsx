import { useT } from '../../store';
import type { SectionProps } from './index';

/** Results, titles and seasons. */
export function Record({ p }: SectionProps) {
  const { t } = useT(), got = p.stats.achievements; if (!got.length) return null;
  return <dl className="kv"><dt>{t('agent.titles')}</dt><dd>{got.map((a) => t(`achievement.${a.id}`)).join(' / ')}</dd></dl>;
}
