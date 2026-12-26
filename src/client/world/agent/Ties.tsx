import { useT } from '../../store';
import type { SectionProps } from './index';

/** Friends, rivals, partner. */
export function Ties({ p, onAgent }: SectionProps) {
  const { t } = useT(), kinds = (['friends', 'rivals'] as const).filter((k) => p[k].length); if (!kinds.length) return null;
  return <dl className="kv">{kinds.map((k) => [<dt key={k}>{t(`agent.${k}`)}</dt>, <dd key={`${k}d`}>{p[k].map((f) => <button type="button" className="link" key={f.id} onClick={() => onAgent(f.id)}>{f.name}</button>)}</dd>])}</dl>;
}
