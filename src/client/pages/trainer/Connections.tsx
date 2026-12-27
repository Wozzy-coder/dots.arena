import { hasKey, useT } from '../../store';
import { Allowed } from '../onboard';
import type { MyAgent } from '../Trainer';

const way = (source: string) => (source === 'oauth' ? 'MCP' : 'Web / REST');
/** The ways in to an agent: who is connected, which invitation still waits, and why nobody is connected any more. */
export function Connections({ a, reload, onEnd, onInvite, now = Date.now() }: { a: MyAgent; reload: () => void; onEnd: (grant: string) => void; onInvite: () => void; now?: number }) {
  const { t, date } = useT(), { grants, ended } = a, late = (g: MyAgent['grants'][number]) => !g.connected && !!g.inviteExpiresAt && g.inviteExpiresAt <= now, why = `trainer.ended.${ended?.why ?? ''}`;
  const again = a.status !== 'stopped' && <button type="button" className="btn" onClick={onInvite}>{t('trainer.inviteAgain')}</button>;
  return <section><h3>{t('trainer.connections')}</h3>
    {ended && <div className="note" data-testid="ended"><p><b>{t('trainer.ended')}</b> <span>{way(ended.source)}{ended.clientName && ` · ${ended.clientName}`}</span></p><p>{t(hasKey(why) ? why : 'trainer.ended.unknown', { date: date(ended.at) })} {t('trainer.ended.next')}</p>{!grants.length && again && <p className="row" style={{ marginTop: 8 }}>{again}</p>}</div>}
    {grants.length > 0 && <ul className="plain grants">{grants.map((g) => <li key={g.id}><div><b>{t(g.connected ? 'trainer.connected' : late(g) ? 'trainer.inviteExpired' : 'trainer.unused')}</b> {g.clientName && <span>{g.clientName}</span>}
      <p className="hint">{late(g) ? t('trainer.inviteWas', { date: date(g.inviteExpiresAt!) }) : <>{way(g.source)} · {!g.connected && g.inviteExpiresAt ? t('trainer.inviteUntil', { date: date(g.inviteExpiresAt) }) : t('trainer.until', { date: date(g.expiresAt) })} · {g.scopes.map((s) => t(`scope.${s}`)).join(' / ')}</>}</p></div>
      {late(g) ? again : <button type="button" className="btn small quiet" onClick={() => onEnd(g.id)}>{t('trainer.revoke')}</button>}</li>)}</ul>}
    {!grants.length && !ended && <p className="hint">{t('ui.none')}</p>}<Allowed a={a} reload={reload} /></section>;
}
