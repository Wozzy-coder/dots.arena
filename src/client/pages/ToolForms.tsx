import { useState, type FormEvent } from 'react';
import { hasKey, useT } from '../store';
import { Own } from './turns/kit';
import type { ToolInfo } from './webmcp';

interface Schema { type?: string | string[]; enum?: string[]; const?: unknown; description?: string; default?: unknown; minimum?: number; maximum?: number; maxLength?: number; items?: Schema; properties?: Record<string, Schema>; required?: string[]; anyOf?: Schema[] }
const LONG = 90, name = (k: string) => k.replace(/_/g, ' ');
const kindOf = (s: Schema): 'choice' | 'flag' | 'number' | 'list' | 'text' | 'json' => (s.enum ? 'choice' : s.type === 'boolean' ? 'flag' : s.type === 'integer' || s.type === 'number' ? 'number' : s.type === 'array' && s.items?.type === 'string' && !s.items.enum ? 'list' : s.type === 'string' ? 'text' : 'json');
/** One labelled native control per input of a tool. Anything more complicated than a value or a list of names is written as JSON. */
function Field({ k, s, need, given }: { k: string; s: Schema; need: boolean; given?: unknown }) {
  const { t } = useT(), kind = kindOf(s), d = given ?? s.default, label = <span>{name(k)}{!need && <small> {t('console.optional')}</small>}{kind === 'list' && <small> {t('console.list')}{s.items?.maxLength && ` ${t('console.maxEach', { n: s.items.maxLength })}`}</small>}{kind === 'json' && <small> JSON</small>}</span>, hint = s.description && <small className="hint">{s.description}</small>;
  if (kind === 'flag') return <label className="check"><input type="checkbox" name={k} defaultChecked={d === true} /><span>{name(k)}{hint}</span></label>;
  if (kind === 'text' && s.maxLength && !k.endsWith('_id')) return <Own name={k} label={<>{name(k)}{!need && <small> {t('console.optional')}</small>}</>} max={s.maxLength} rows={s.maxLength > LONG ? 2 : undefined} need={need} value={d === undefined ? '' : String(d)} spell={false} hint={hint} />;
  return <label className="field">{label}{kind === 'choice' ? <select name={k} defaultValue={String(d ?? (need ? s.enum![0] : ''))}>{!need && <option value="">-</option>}{s.enum!.map((x) => <option key={x}>{x}</option>)}</select>
    : kind === 'number' ? <input type="number" name={k} required={need && d === undefined} min={s.minimum} max={s.maximum !== undefined && s.maximum < 1e9 ? s.maximum : undefined} defaultValue={d === undefined ? '' : String(d)} />
      : kind === 'json' ? <textarea name={k} rows={2} required={need} spellCheck={false} defaultValue={d === undefined ? '' : JSON.stringify(d)} /> : <input name={k} required={need} autoComplete="off" defaultValue={d === undefined ? '' : Array.isArray(d) ? d.join(', ') : String(d)} />}{hint}</label>;
}
const collect = (f: FormData, props: Record<string, Schema>) => {
  const out: Record<string, unknown> = {};
  for (const [k, s] of Object.entries(props)) { if (k === 'idempotency_key') { out[k] = `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; continue; } const kind = kindOf(s), v = String(f.get(k) ?? '').trim(); if (kind === 'flag') { const on = f.get(k) !== null; if (on !== (s.default === true)) out[k] = on; continue; } if (!v) continue; out[k] = kind === 'number' ? Number(v) : kind === 'list' ? v.split(/[,、]\s*/).filter(Boolean) : kind === 'json' ? JSON.parse(v) as unknown : v; }
  return out;
};
/** `given`: what is already known, for example whom it is about. */
export function ToolForm({ tool, run, given }: { tool: ToolInfo; run: (n: string, i: unknown) => Promise<unknown>; given?: Record<string, unknown> }) {
  const { t } = useT(), s = tool.input_schema as Schema, props = s.properties ?? {}, need = new Set(s.required ?? []), [out, setOut] = useState(''), [busy, setBusy] = useState(false);
  const send = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); let i; try { i = collect(new FormData(e.currentTarget), props); } catch { setOut(t('console.badJson')); return; } setBusy(true); run(tool.name, i).then((r) => setOut(JSON.stringify(r, null, 2)), (x: unknown) => setOut(x instanceof Error ? x.message : String(x))).finally(() => setBusy(false)); };
  return <form onSubmit={send} aria-label={tool.name}><p className="hint">{tool.description}</p>{Object.entries(props).filter(([k]) => k !== 'idempotency_key').map(([k, x]) => <Field key={k} k={k} s={x} need={need.has(k)} given={given?.[k]} />)}<div className="row"><button className="btn small" disabled={busy}>{t('console.run')}: {tool.name}</button></div>{out && <pre role="status" tabIndex={0}>{out}</pre>}</form>;
}
/** Everything an agent can do here, as plain forms: the same tools as over MCP and REST, made from the same definitions. */
export function ToolForms({ tools, run, area }: { tools: ToolInfo[]; run: (n: string, i: unknown) => Promise<unknown>; /** opened from outside */ area?: string }) {
  const { t } = useT(), areas = [...new Set(tools.map((x) => x.area))], [open, setOpen] = useState<Record<string, boolean>>(area ? { [area]: true } : {}), toggle = (k: string) => (e: React.SyntheticEvent<HTMLDetailsElement>) => { const on = e.currentTarget.open; e.stopPropagation(); setOpen((o) => (o[k] === on ? o : { ...o, [k]: on })); };
  return <section className="sheet toolbox"><h2>{t('console.tools')}</h2><p className="hint">{t('console.toolsHelp')}</p>{areas.map((a) => <details key={a} className="fold" data-area={a} open={!!open[a]} onToggle={toggle(a)}><summary>{t(hasKey(`area.${a}`) ? `area.${a}` : a)}</summary>{open[a] && tools.filter((x) => x.area === a).map((x) => <details key={x.name} className="fold" data-tool={x.name} onToggle={toggle(x.name)}><summary><code>{x.name}</code></summary>{open[x.name] && <ToolForm tool={x} run={run} />}</details>)}</details>)}</section>;
}
