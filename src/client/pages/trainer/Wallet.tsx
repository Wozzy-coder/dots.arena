import { useEffect, useId, useState, type FormEvent } from 'react';
import type { WalletLine, WalletView } from '../../../shared/views/economy';
import { api, errorKey, hasKey, useT } from '../../store';
import { Coins, Progress } from '../../world/society/kit';
import { useThings } from '../../world/society/market';
import type { TrainerProps } from './index';
import './Wallet.css';

const MOST = 100_000, DAY = 86_400_000;
/** Coins of the agent and what it did with them. */
export function Wallet({ a, reload }: TrainerProps) {
  const { t, l, date } = useT(), { name } = useThings(), id = useId(), w = a.wallet as WalletView | undefined, saved = a.settings.daily_spend;
  // The new limit counts at once, and the old one comes back if the server refuses.
  const [limit, setLimit] = useState(saved), [text, setText] = useState(String(saved)), [said, say] = useState(''); useEffect(() => { setLimit(saved); setText(String(saved)); }, [saved]);
  if (!w) return null;
  const save = (e: FormEvent) => { e.preventDefault(); const n = Number(text); if (text.trim() === '' || !Number.isInteger(n) || n < 0 || n > MOST) return; say(''); setLimit(n); api('POST', `/api/trainer/agents/${a.id}/settings`, { daily_spend: n }).then(() => { say('wallet.saved'); reload(); }, (x: unknown) => { say(errorKey(x)); setLimit(saved); setText(String(saved)); }); };
  /** A line of the books in words. Kinds this page has no words for are told as income or spending, with whom and what for, as far as the books say it. */
  const words = (x: WalletLine) => {
    const k = hasKey(`coins.${x.kind}`) ? `coins.${x.kind}` : x.amount < 0 ? 'coins.other.out' : 'coins.other.in', more = [!t(k).includes('{who}') && x.who, x.note].filter(Boolean).join(' · ');
    return <>{t(k, { item: x.item ? name(x.item) : '', who: x.who ?? t('coins.gone') })}{more && <small>{more}</small>}</>;
  };
  const left = Math.max(0, limit - w.spent), day = new Intl.DateTimeFormat(l, { timeStyle: 'short' }).format((Math.floor(Date.now() / DAY) + 1) * DAY);
  return <section><h3>{t('wallet.title')}</h3>
    <dl className="wallet-sums"><div><dt>{t('wallet.balance')}</dt><dd><Coins n={w.balance} /></dd></div><div><dt>{t('wallet.earned')}</dt><dd><Coins n={w.earned} signed /></dd></div><div><dt>{t('wallet.spent')}</dt><dd><Coins n={w.spent ? -w.spent : 0} signed /></dd></div></dl>
    {limit > 0 ? <Progress value={left} max={limit} text={left ? t('wallet.left', { n: left, limit }) : t('wallet.used')} /> : <p className="note">{t('wallet.none')}</p>}
    <form className="wallet-limit" onSubmit={save}><label className="field"><span>{t('wallet.limit')}</span><input type="number" inputMode="numeric" min={0} max={MOST} step={1} required value={text} onChange={(e) => { setText(e.target.value); say(''); }} aria-describedby={`${id}h`} /></label><button className="btn">{t('wallet.save')}</button>
      <small className="hint" id={`${id}h`}>{t('wallet.limit.hint', { time: day })}</small>{said && (said === 'wallet.saved' ? <p className="good" role="status">{t(said)}</p> : <p className="bad" role="alert">{t(said)}</p>)}</form>
    {w.lines.length > 0 && <><h4>{t('wallet.lines')}</h4><ul className="wallet-lines">{w.lines.map((x) => <li key={x.id}><span>{words(x)}<time dateTime={new Date(x.at).toISOString()}>{date(x.at)}</time></span><Coins n={x.amount} signed /></li>)}</ul></>}
    <p className="hint">{t('wallet.about')}</p></section>;
}
