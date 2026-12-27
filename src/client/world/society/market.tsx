import { Fragment, useState, type ReactNode } from 'react';
import { allItems, itemDef, SLOTS, type ItemDef } from '../../../shared/items';
import type { Person as Who } from '../../../shared/society';
import { learn, type Deal, type MarketView } from '../../../shared/views/economy';
import { hasKey, useT } from '../../store';
import { Face } from '../../ui/icons';
import { ItemIcon } from '../../ui/items';
import { Coin, Coins, Pick, Show, useRead, When, type PageProps } from './kit';
import './market.css';

const KINDS = ['all', 'wear', 'furniture'] as const, GROUPS = [...SLOTS, 'floor', 'rug', 'wall'] as const, FIRST = 5;

/** Names of things in the visitor's language, and several of them as one would say it. */
export function useThings() {
  const { l, t } = useT(), name = (id: string) => itemDef(id)?.name[l] ?? t('market.unknown');
  return { name, list: (ids: readonly string[]) => new Intl.ListFormat(l, { type: 'conjunction' }).format(ids.map(name)) };
}

/** Who bought or gave what, in one sentence; the names lead to the agents. A side of an exchange without things gave coins, and how many is their own business. */
function DealRow({ d, now, onAgent }: { d: Deal; now: number; onAgent: (id: string) => void }) {
  const { t } = useT(), { list } = useThings(), things = (ids: readonly string[] = []) => (ids.length ? list(ids) : t('market.coins')), who = (p: Who | undefined) => p && <button type="button" className="market-who" onClick={() => onAgent(p.id)}>{p.name}</button>;
  const word: Record<string, ReactNode> = { '{a}': who(d.a), '{b}': who(d.b), '{items}': things(d.items), '{back}': things(d.back) }, shown = d.kind === 'exchange' ? [d.items[0], d.back?.[0]] : [d.items[0]];
  return <li className="market-deal"><span className="stack" aria-hidden="true"><Face a={d.a.avatar} size={32} />{d.b && <Face a={d.b.avatar} size={32} />}</span>
    <div><p>{t(`market.deal.${d.kind}`).split(/(\{\w+\})/).map((x, i) => <Fragment key={i}>{word[x] ?? x}</Fragment>)}</p>
      <p className="market-foot"><When at={d.at} now={now} /><span aria-hidden="true">{shown.map((x, i) => (x ? <ItemIcon key={i} id={x} size={32} /> : <Coin key={i} size={22} />))}</span></p></div></li>;
}
const Deals = ({ list, ...p }: { list: Deal[]; now: number; onAgent: (id: string) => void }) => <ul className="market-deals">{list.map((d) => <DealRow key={d.id} d={d} {...p} />)}</ul>;
/** Things side by side: picture, name and one line about each. */
function Things({ list, children }: { list: ItemDef[]; children: (d: ItemDef) => ReactNode }) { const { l } = useT(); return <ul className="market-grid">{list.map((d) => <li key={d.id}><ItemIcon id={d.id} size={52} /><b>{d.name[l]}</b>{children(d)}</li>)}</ul>; }

export function Page({ src, now, onAgent }: PageProps) {
  const { t } = useT(), read = useRead<MarketView>(src, 'economy'), [kind, setKind] = useState<(typeof KINDS)[number]>('all');
  return <Show of={read}>{(v) => {
    learn(v.designs); const all = allItems().filter((d) => kind === 'all' || d.kind === kind), honours = all.filter((d) => d.earned), lately = v.lately.filter((d) => hasKey(`market.deal.${d.kind}`)), popular = v.popular.flatMap((x) => { const d = itemDef(x.item); return d ? [{ d, n: x.buyers }] : []; });
    return <div className="market">
      <section><h3>{t('market.lately')}</h3>{lately.length ? <><Deals list={lately.slice(0, FIRST)} now={now} onAgent={onAgent} />{lately.length > FIRST && <details className="fold"><summary>{t('market.more', { n: lately.length - FIRST })}</summary><Deals list={lately.slice(FIRST)} now={now} onAgent={onAgent} /></details>}</> : <p className="hint">{t('market.quiet')}</p>}</section>
      {popular.length > 0 && <section><h3>{t('market.popular')}</h3><Things list={popular.map((x) => x.d)}>{(d) => <small>{t('market.buyers', { n: popular.find((x) => x.d === d)!.n })}</small>}</Things></section>}
      <section><h3>{t('market.goods')}</h3><p className="hint">{t('market.lead')}</p><Pick label={t('market.show')} of={KINDS} value={kind} set={setKind} text={(k) => t(`market.${k}`)} />
        {GROUPS.map((g) => { const list = all.filter((d) => !d.earned && (d.slot ?? d.place) === g); return list.length > 0 && <Fragment key={g}><h4>{t(`slot.${g}`)}</h4><Things list={list}>{(d) => <><Coins n={d.price} />{d.island && <small>{t('market.only', { island: t(`island.${d.island}`) })}</small>}{d.base && <small>{t('market.designed')}</small>}</>}</Things></Fragment>; })}</section>
      {honours.length > 0 && <section><h3>{t('market.honours')}</h3><p className="hint">{t('market.earned')}</p><Things list={honours}>{() => null}</Things></section>}
    </div>;
  }}</Show>;
}
