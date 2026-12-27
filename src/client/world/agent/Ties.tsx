import type { AgentTies } from '../../../shared/views/social';
import { useT } from '../../store';
import { Rows, useRead } from '../society/kit';
import { Often, PartnerNote, TieRow } from '../society/ties';
import type { SectionProps } from './index';

const FEW = 5;
/** Whom this agent is close to: friends, rivals and closer ties, the closest first, each with a way to the story of the two. Where no such records can be read, the names from the profile stay. */
export function Ties({ id, p, src, onAgent, open }: SectionProps) {
  const { t } = useT(), read = useRead<AgentTies>(src, 'social', id, undefined, 20_000), v = read.v?.of.id === id ? read.v : undefined, kinds = (['friends', 'rivals'] as const).filter((k) => p[k].length), more = v ? (v.total ?? v.ties.length) - FEW : 0;
  if (!v) return (read.none || read.err) && kinds.length ? <dl className="kv">{kinds.map((k) => [<dt key={k}>{t(`agent.${k}`)}</dt>, <dd key={`${k}d`}>{p[k].map((f) => <button type="button" className="link" key={f.id} onClick={() => onAgent(f.id)}>{f.name}</button>)}</dd>])}</dl> : null;
  if (!v.ties.length && !v.often.length && !v.followers) return null;
  return <section className="ties"><h3>{t('page.ties')}{v.followers > 0 && <small> {t('ties.followers', { n: v.followers })}</small>}</h3>
    {v.ties.length > 0 && <><Rows>{v.ties.slice(0, FEW).map((x) => <TieRow key={x.id} tie={x} me={id} open={open} />)}</Rows><PartnerNote bonds={v.ties.slice(0, FEW).flatMap((x) => x.bonds)} />
      <button type="button" className="link" onClick={() => open('ties', id)}>{t('ties.whole')}{more > 0 && ` (${t('ties.more', { n: more })})`}</button></>}
    <Often of={v} p={{ open }} />
  </section>;
}
