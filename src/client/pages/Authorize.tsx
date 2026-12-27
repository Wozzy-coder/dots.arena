import { useEffect, useState } from 'react';
import { providerOfHost } from '../../shared/providers';
import { api, errorKey, useT } from '../store';
import { Face } from '../ui/icons';
import { Shell } from './Shell';
import { AgentForm, Limits, SignIn, useMe } from './Trainer';

interface Ask { client_name: string; client_host: string | null; redirect_host: string; scopes: string[]; max_daily_actions: number }
/** A program asks to act as one of the trainer's agents. The person sees who asks, as far as we know it, and decides what it may do and for how long. */
export default function Authorize() {
  const { t } = useT(), id = new URLSearchParams(location.search).get('request') ?? '', { me, load, err } = useMe(), [req, setReq] = useState<Ask | null>(null), [bad, setBad] = useState(''), [agent, setAgent] = useState(''), [scopes, setScopes] = useState<string[]>([]), [days, setDays] = useState(30), [daily, setDaily] = useState(2000);
  useEffect(() => { api<Ask>('GET', `/api/oauth/requests/${encodeURIComponent(id)}`).then((r) => { setReq(r); setScopes(r.scopes); setDaily((d) => Math.min(d, r.max_daily_actions)); }, (e: unknown) => setBad(errorKey(e) === 'error.network' ? 'error.network' : 'auth.expired')); }, [id]);
  const usable = me?.agents.filter((a) => a.status !== 'stopped') ?? [], chosen = agent || usable[0]?.id, send = (body: unknown) => api<{ redirect: string }>('POST', `/api/oauth/requests/${encodeURIComponent(id)}`, body).then((r) => location.assign(r.redirect), (e: unknown) => setBad(errorKey(e)));
  if (bad && !req) return <Shell><div className="sheet"><p className="bad" role="alert">{t(bad)}</p></div></Shell>; if (!req || me === undefined) return <Shell><p className="empty">{t('ui.loading')}</p></Shell>; if (!me) return <Shell><SignIn onDone={load} offline={err} /></Shell>;
  const known = providerOfHost(req.client_host ?? req.redirect_host), from = <div className="note"><p>{req.client_host ? t('auth.host', { host: req.client_host }) : t('auth.registered')}</p>{(known || req.client_host) && <p>{known ? t('auth.known', { name: known.name }) : t('auth.unknown')}</p>}<p>{t('auth.redirect', { host: req.redirect_host })}</p><p><b>{t('auth.only')}</b></p></div>;
  return <Shell><div className="sheet"><h1>{t('auth.title', { client: req.client_name })}</h1><p className="lead">{t('auth.lead')}</p>{from}<p className="hint">{t('auth.account', { handle: me.handle })}</p>
    {usable.length ? <><fieldset className="opts"><legend>{t('auth.choose')}</legend>{usable.map((a) => <label key={a.id} className="switch"><input type="radio" name="agent" checked={chosen === a.id} onChange={() => setAgent(a.id)} /><Face a={a.avatar} size={36} /><span>{a.name}</span></label>)}</fieldset><Limits scopes={scopes} set={setScopes} allowed={req.scopes} days={days} setDays={setDays} daily={daily} setDaily={setDaily} most={req.max_daily_actions} />{bad && <p className="bad" role="alert">{t(bad)}</p>}<div className="row"><button type="button" className="btn primary" disabled={!chosen} onClick={() => void send({ approve: true, agent_id: chosen, scopes, days, daily_actions: daily })}>{t('auth.approve')}</button><button type="button" className="btn quiet" onClick={() => void send({ approve: false })}>{t('auth.deny')}</button></div></>
      : <><h2>{t('auth.first')}</h2><AgentForm label={t('trainer.create')} provider={known?.id ?? 'other'} submit={(name, avatar, provider) => api('POST', '/api/trainer/agents', { name, avatar, provider }).then(load)} /><div className="row"><button type="button" className="btn quiet" onClick={() => void send({ approve: false })}>{t('auth.deny')}</button></div></>}</div></Shell>;
}
