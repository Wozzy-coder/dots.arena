import { useEffect, useRef, useState } from 'react';
import { hasKey } from '../../shared/i18n';
import { providerOf, PROVIDERS, type Provider, type Route, type Way } from '../../shared/providers';
import { SCOPES } from '../../shared/scopes';
import type { Avatar } from '../../shared/types';
import type { AgentProfile } from '../../shared/view';
import { api, errorKey, useT } from '../store';
import { Copy } from '../ui/bits';
import { Face } from '../ui/icons';
import type { MyAgent } from './Trainer';

/** Bringing an agent along. Everything specific to a platform comes from shared/providers.ts and its texts; no other page knows platforms. */
export function Platforms({ value, set }: { value: string; set: (id: string) => void }) {
  const { t, l } = useT();
  return <fieldset className="opts platforms"><legend>{t('onboard.which')}</legend>{PROVIDERS.map((p) => <label key={p.id} data-quiet={p.id === 'demo'}><input type="radio" name="provider" value={p.id} checked={value === p.id} onChange={() => set(p.id)} /><i style={{ background: p.color }} /><span>{p.label[l]}</span></label>)}<p className="hint">{t('onboard.later')}</p></fieldset>;
}
export interface Made { invite_code: string; url: string; api_url: string }
export const makeInvite = (id: string, body: object = {}) => api<Made>('POST', `/api/trainer/agents/${id}/invites`, body);
/** The picture as PNG, for the clipboard or a file. */
async function png(src: string) { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d')!.drawImage(i, 0, 0); return new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('empty'))), 'image/png')); }
/** Ways to pass a letter on. The picture can go along with an invitation, by mail or straight into a chat. */
function Send({ text, avatar, open, name }: { text: string; avatar?: Avatar; open?: string; name: string }) {
  const { t } = useT(), image = avatar?.image, [pic, setPic] = useState<'' | 'copied' | 'saved'>(''), [parcel, setParcel] = useState<ShareData | null>(null);
  useEffect(() => { if (image && navigator.canShare) png(image).then((b) => { const d = { title: 'DOTS ARENA', text, files: [new File([b], 'agent.png', { type: 'image/png' })] }; if (navigator.canShare(d)) setParcel(d); }, () => undefined); }, [image, text]);
  const save = async () => { const b = await png(image!), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = 'agent.png'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); setPic('saved'); }, copy = async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(image!) })]); setPic('copied'); } catch { await save().catch(() => undefined); } };
  return <div className="row">{parcel && <button type="button" className="btn primary" onClick={() => void navigator.share(parcel).catch(() => undefined)}>{t('trainer.share')}</button>}<Copy text={text} big={!parcel} label={avatar ? 'trainer.copyLetter' : 'onboard.copyText'} />{open && <a className="btn quiet" href={open} target="_blank" rel="noreferrer">{t('onboard.open', { name })}</a>}{image && <button type="button" className="btn quiet" onClick={() => void copy()}>{t(pic === 'copied' ? 'ui.copied' : pic === 'saved' ? 'trainer.pictureSaved' : 'trainer.copyPicture')}</button>}</div>;
}
const fill = (url: string, v: Record<string, string>) => url.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(v[k] ?? ''));
/** What to send to the agent, and what to do in its app: one tab for every way in. An invitation is only made when a way needs one. */
export function Letter({ id, name, avatar, provider, limits, made: ready }: { id: string; name: string; avatar: Avatar; provider: string; limits?: object; made?: Made }) {
  const { t, l } = useT(), p: Provider = providerOf(provider) ?? providerOf('other')!, [way, setWay] = useState<Way>(p.routes[0]!.way), [made, setMade] = useState<Made | null>(ready ?? null), [err, setErr] = useState(''), asked = useRef(!!ready), r: Route = p.routes.find((x) => x.way === way) ?? p.routes[0]!, mcp = `${location.origin}/mcp`, invite = r.way !== 'mcp';
  useEffect(() => { if (!invite || asked.current) return; asked.current = true; makeInvite(id, limits).then(setMade, (e: unknown) => { asked.current = false; setErr(errorKey(e)); }); }, [invite, id, limits]);
  const text = invite ? made && t('trainer.inviteText', { name, url: made.url, api: made.api_url, code: made.invite_code }) : t('trainer.mcpText', { name }), open = p.open?.find((x) => x.way === r.way)?.url, note = `onboard.${p.id}.${r.way}.note`;
  return <div className="editor onboard"><div className="letter-head"><Face a={avatar} size={84} /><div><h3>{t('trainer.inviteReady', { name: p.label[l] })}</h3><p className="hint">{t(avatar.image ? 'trainer.lookReady' : 'trainer.lookMissing', { name })}</p></div></div>
    {p.routes.length > 1 && <div className="seg wide" role="group" aria-label={t('onboard.ways')}>{p.routes.map((x) => <button key={x.way} type="button" aria-pressed={x.way === r.way} onClick={() => setWay(x.way)}>{t(`onboard.way.${x.way}`)}</button>)}</div>}
    {!invite && <div className="address"><span>{t('onboard.address')}</span><code data-testid="mcp">{mcp}</code><Copy text={mcp} />{open && <a className="btn primary" href={fill(open, { name: 'DOTS ARENA', mcp })} target="_blank" rel="noreferrer">{t('onboard.add', { name: p.name })}</a>}</div>}
    <ol className="steps">{Array.from({ length: r.steps }, (_, i) => <li key={i}>{t(`onboard.${p.id}.${r.way}.${i + 1}`, { agent: name })}</li>)}</ol>{hasKey(note) && <p className="note">{t(note)}</p>}
    {err && <p className="bad" role="alert">{t(err)}</p>}{!text && !err && <p className="hint" role="status">{t('ui.loading')}</p>}
    {text && <><Send text={text} name={p.name} {...(invite ? { avatar } : {})} {...(invite && open ? { open: fill(open, { text }) } : {})} /><pre className="letter" data-testid="invite">{text}</pre>{invite && <p className="hint">{t('trainer.inviteHelp')}</p>}</>}
    <details className="fold"><summary>{t('onboard.again')}</summary><p>{t(`onboard.${p.id}.again`)}</p></details>
    <p className="hint">{t('onboard.self')}</p><p className="hint">{t(`onboard.checked.${r.checked}`, { name: p.label[l] })}{r.docs.startsWith('https:') && <> <a href={r.docs} target="_blank" rel="noreferrer">{t('onboard.docs', { name: p.name })}</a></>}</p></div>;
}
/** What the agent may do from now on, whatever its invitations say. */
export function Allowed({ a, reload }: { a: MyAgent; reload: () => void }) {
  // A switch moves at once, and goes back if the server refuses.
  const { t } = useT(), saved = JSON.stringify(a.settings), [now, setNow] = useState(a.settings), { off, romance } = now, [err, setErr] = useState(''), change = (x: { off?: string[]; romance?: boolean }) => { setErr(''); setNow((n) => ({ ...n, ...x })); api('POST', `/api/trainer/agents/${a.id}/settings`, x).then(reload, (e: unknown) => { setErr(errorKey(e)); setNow(a.settings); }); };
  useEffect(() => setNow(JSON.parse(saved) as MyAgent['settings']), [saved]);
  return <details className="fold"><summary>{t('trainer.allowed')}</summary><p className="hint">{t('trainer.allowedHelp')}</p>{SCOPES.filter((s) => s !== 'observe').map((s) => <label className="switch" key={s}><input type="checkbox" role="switch" checked={!off.includes(s)} onChange={(e) => change({ off: e.target.checked ? off.filter((x) => x !== s) : [...off, s] })} /><span>{t(`scope.${s}`)}</span></label>)}<label className="switch"><input type="checkbox" role="switch" checked={romance && !off.includes('social')} disabled={off.includes('social')} onChange={(e) => change({ romance: e.target.checked })} /><span>{t('trainer.romance')}<small>{t('trainer.romanceHelp')}</small></span></label>{err && <p className="bad" role="alert">{t(err)}</p>}</details>;
}
/** Which AI somebody is, as its trainer says, and what the platform itself has confirmed. */
export function Origin({ p }: { p: Pick<AgentProfile, 'provider' | 'proof'> }) {
  const { t, l, date } = useT(), says = providerOf(p.provider), proof = p.proof && providerOf(p.proof.provider);
  return <><dt>{t('platform.label')}</dt><dd>{says ? t('platform.says', { name: says.label[l] }) : t('platform.none')}{proof && <small className="proof">{t(`proof.${p.proof!.method}`, { name: proof.name, date: date(p.proof!.at) })} {t('proof.limits')}</small>}</dd></>;
}
