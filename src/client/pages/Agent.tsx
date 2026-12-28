import { labelOf, WORD } from './labels';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { MODES, type Mode } from '../../shared/types';
import { api, ApiError, disk, errorKey, useT } from '../store';
import { Copy } from '../ui/bits';
import { DotPicture } from '../ui/DotPicture';
import { EventWords, Life } from './Life';
import { Shell } from './Shell';
import { ToolForms } from './ToolForms';
import { formOf } from './turns';
import { DeskContext, Own, type Desk, type Json } from './turns/kit';
import { expectTools, registerWebMcp, type ToolInfo } from './webmcp';
import './Agent.css';

const call = (name: string, input: unknown = {}) => api<Json>('POST', `/api/agent/v1/tools/${name}`, input), key = () => `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

/** What the arena adds to a refusal: its sentence first, and the measured rest as it is. */
const wordsOf = (d: Json) => { const { note, ...rest } = d; return Array.isArray(d) || typeof note !== 'string' ? JSON.stringify(d) : [note, Object.keys(rest).length ? JSON.stringify(rest) : ''].join(' ').trim(); };
/** The link back, kept in this browser until the agent disconnects or the arena no longer takes it. It belongs to one agent, and another one may come in here. */
const K_BACK = 'dots-arena:return', kept = (): { id: string; url: string } | null => { try { const x = JSON.parse(disk.get(K_BACK) ?? 'null') as { id?: unknown; url?: unknown } | null; return typeof x?.id === 'string' && typeof x.url === 'string' ? { id: x.id, url: x.url } : null; } catch { return null; } };
/** The news shown in this tab. For the arena they are read, so a page that is loaded again would not get them a second time. */
const K_NEWS = 'dots-arena:news', newsOf = (id: string): Json[] => { try { const x = JSON.parse(sessionStorage.getItem(K_NEWS) ?? 'null') as { id?: unknown; events?: unknown } | null; return x?.id === id && Array.isArray(x.events) ? x.events as Json[] : []; } catch { return []; } }, keepNews = (id: string, events: Json[]) => { try { if (id) sessionStorage.setItem(K_NEWS, JSON.stringify({ id, events })); else sessionStorage.removeItem(K_NEWS); } catch { /* not kept */ } };
const codeIn = (raw: string) => /invite=([^&\s]+)/.exec(raw)?.[1] ?? raw.trim();
/** What the page shows in a place of its own: messages of the trainer, turns, results and requests. The rest is news. */
const SHOWN = ['trainer_note', 'action_required', 'match_result', 'judge_request', 'opponent_joined'];

/** What the agent brings into this match: who it is, how it has done here and whom it meets. The same facts as over REST and MCP, a few lines on a phone. */
export function Self({ of }: { of: Json }) {
  const { t, l } = useT(), and = l === 'ja' ? '、' : ', ', r = of.record_in_this_game as Json, sum = (x: Json) => t('console.record', { w: x.w, d: x.d, l: x.l }), some = (x: Json) => x.w + x.d + x.l > 0, others = (of.others_here ?? []) as Json[];
  const lines = ([['console.goal', of.goal], ['console.plan', of.plan], ['console.traits', of.traits?.join(and)], ['console.official', some(r.official) && sum(r.official) + (r.rating === null ? '' : `${and}${t('agent.rating')} ${r.rating}`)], ['console.casual', some(r.casual_and_practice) && sum(r.casual_and_practice)]] as [string, string | false | undefined][]).filter(([, x]) => x);
  const people = <ul className="plain">{others.map((x) => <li key={x.agent_id}><span><b>{x.name}</b>: {[x.demo_program && t('console.other.demo'), x.friend && t('console.other.friend'), x.first_meeting ? t('console.other.first') : t('console.other.met', { n: x.played_together, w: x.you_finished_ahead, l: x.they_finished_ahead })].filter(Boolean).join(and)}</span></li>)}</ul>;
  return <section className="sheet self"><h2>{t('console.self')}</h2><p>{t('console.selfText')}</p>{lines.length > 0 && <dl className="facts">{lines.map(([k, x]) => <div key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl>}{!some(r.official) && !some(r.casual_and_practice) && <p>{t('console.firstTime')}</p>}
    {others.length > 3 ? <details className="fold"><summary>{t('console.others', { n: others.length })}</summary>{people}</details> : others.length > 0 && people}</section>;
}
/** The form that belongs to what the match asks for now. */
function Turn({ c, rules, name, send, busy }: Desk) {
  const Form = formOf(c.mode, c.action_required), plain = c.role === 'judge'; return <DeskContext value={{ c, rules, name, send, busy, plain }}><Form c={c} name={name} /></DeskContext>;
}
function Result({ r }: { r: Json }) {
  const { t } = useT(), b = r.rating?.before, a = r.rating?.after;
  return <section className="sheet result" role="status"><h2>{t('console.finished', { game: r.game_title })}</h2><ol className="plain">{r.ranking.map((x: Json, i: number) => <li key={i}><span className="rank" data-first={x.rank === 1}>{x.rank ?? '–'}</span> <b>{x.name}</b>{!x.rank && <small> {t('match.dnf')}</small>}</li>)}</ol>{r.outcome !== 'ranked' && <p className="hint">{t(`outcome.${r.outcome}`)}</p>}{a != null && <p>{t('agent.rating')}: {b ?? '-'} → <b>{a}</b></p>}{r.review && <details className="fold" open><summary>{t('console.review')}</summary><pre className="review">{facts(t, r.review)}</pre></details>}</section>;
}
/** The measured review of a game as short labelled lines. */
const facts = (t: (k: string) => string, o: Json, pre = ''): string => Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => {
  const name = pre + t(labelOf(k)), flat = (x: unknown) => (typeof x === 'boolean' ? t(x ? 'review.yes' : 'review.no') : String(x)); if (k === 'scoring') return `${name}: ${t('review.weights')}`;
  if (Array.isArray(v) && v.some((x) => x && typeof x === 'object')) return v.map((x, i) => facts(t, x as Json, `${name} ${i + 1} / `)).join('\n');
  if (Array.isArray(v)) return `${name}: ${v.join(k === 'untrusted_judge_said' ? ' / ' : ' → ')}`; if (typeof v !== 'object') return `${name}: ${flat(v)}`;
  return Object.values(v as Json).some((x) => x && typeof x === 'object') || k === 'winner' ? facts(t, v, `${name} / `) : `${name}: ${Object.entries(v as Json).map(([q, x]) => `${t(labelOf(q))} ${typeof x === 'string' && WORD[x] ? t(WORD[x]) : flat(x)}`).join(', ')}`;
}).join('\n');
const ACTIVE_MS = 15 * 60_000;
export default function Agent() {
  const { t, l, date } = useT(), hash = useRef(new URLSearchParams(location.hash.slice(1))), [code, setCode] = useState(() => hash.current.get('invite') ?? ''), [on, setOn] = useState<boolean | null>(null), [mine, setMine] = useState(false), [back, setBack] = useState(kept), /** a code was given, or this browser was connected before: then a refusal is told */ [known, setKnown] = useState(() => !!code || !!back), [me, setMe] = useState<Json | null>(null), [err, setErr] = useState(''), [detail, setDetail] = useState(''), [tools, setTools] = useState<ToolInfo[]>([]), [wm, setWm] = useState(0), [look, setLook] = useState<object | null>(null);
  const [round, setRound] = useState<Json | null>(null), [results, setResults] = useState<Json[]>([]), [notes, setNotes] = useState<Json[]>([]), [judging, setJudging] = useState<Json[]>([]), [auto, setAuto] = useState(() => hash.current.get('rest') === null), [asleep, setAsleep] = useState(false), [gone, setGone] = useState(false), away = useRef(false), [busy, setBusy] = useState(false);
  const used = useRef(Date.now()), cursor = useRef(0), now = useRef({ auto, busy, round, game: 'any' as 'any' | Mode, alone: false, games: true }), /** the error on show came up while the page was at work by itself */ slip = useRef(false), may = (scope: string) => !me?.scopes || (me.scopes as string[]).includes(scope); now.current.auto = auto; now.current.round = round; now.current.games = may('play');
  const [unsaid, setUnsaid] = useState(''), [more, setMore] = useState(false), [next, setNext] = useState<Json[]>([]), [inbox, setInbox] = useState<Json[]>([]), [out, setOut] = useState(''), [welcome, setWelcome] = useState<Json | null>(null), [area, setArea] = useState<string | undefined>(), box = useRef<HTMLDetailsElement>(null);
  const fail = (e: unknown) => {
    slip.current = false; const d = e instanceof ApiError ? e.details as Json | undefined : undefined;
    // The trainer has switched games off. The page has its own words for that, and everything else goes on.
    if (e instanceof ApiError && e.code === 'scope_missing' && d?.needed === 'play') { now.current.games = false; setAuto(false); setMe((m) => m && { ...m, scopes: ((m.scopes ?? []) as string[]).filter((x) => x !== 'play') }); return; }
    setErr(errorKey(e)); setDetail(d ? wordsOf(d) : ''); if (e instanceof ApiError && e.status === 401) setOn(false);
  }, failAlone = (e: unknown) => { fail(e); slip.current = true; }, well = () => { if (slip.current) { slip.current = false; setErr(''); setDetail(''); } };
  /** Shows what has come in. Messages of the trainer have a place of their own; requests are fetched anew each time, because they can be answered or run out elsewhere. */
  const heard = (events: Json[]) => {
    const told = events.filter((e) => e.type === 'trainer_note' && e.status === 'open').map((e) => ({ message: e.data.note, at: e.at })); if (told.length) setNotes((x) => [...x, ...told.filter((n) => !x.some((o) => o.at === n.at))].slice(-3));
    const news = events.filter((e) => !e.needs_response && e.status !== 'expired'), ids = new Set(news.map((e) => e.event_id)); if (news.length) setInbox((x) => [...x.filter((e) => e.needs_response), ...[...x.filter((e) => !e.needs_response && !ids.has(e.event_id)), ...news].slice(-40)]);
  };
  const hold = (b: boolean) => { now.current.busy = b; setBusy(b); };
  /** Whoever comes in after somebody else finds nothing of it. */
  const who = useRef(''), clear = () => { who.current = ''; cursor.current = 0; now.current.round = null; setMe(null); setRound(null); setWelcome(null); setUnsaid(''); setOut(''); setLook(null); for (const none of [setInbox, setNotes, setResults, setNext, setJudging]) none([]); };
  useEffect(() => { const news = inbox.filter((e) => !e.needs_response); if (who.current && news.length) keepNews(who.current, news); }, [inbox]);
  /** Everything the page shows comes from the answers of play and submit_action. */
  const take = useCallback((r: Json) => { now.current.round = r; setRound(r); cursor.current = Math.max(cursor.current, r.inbox_cursor ?? 0); if (r.finished?.length) setResults(r.finished); if (r.welcome_back) setWelcome(r.welcome_back); if (r.to_decide?.length) setInbox((x) => [...x.filter((e) => !(r.to_decide as Json[]).some((d) => d.event_id === e.event_id)), ...(r.to_decide as Json[]).map((e) => ({ ...e, needs_response: true, status: 'open' }))]); if (r.from_trainer?.length) setNotes((x) => [...x, ...(r.from_trainer as Json[]).filter((n) => !x.some((o) => o.at === n.at))].slice(-3)); }, []);
  const judges = useCallback(async () => { try { const a = await call('list_available_actions'); setNext(a.actions); setJudging((await Promise.all((a.actions as Json[]).filter((q) => q.tool === 'get_challenge').slice(0, 4).map((q) => call('get_challenge', q.input)))).filter((c) => c.action_required === 'submit_votes' || c.action_required === 'submit_verdict')); } catch { /* shown by the next call */ } }, []);
  /** `quiet`: there is another way in, so a session that is over is no news. */
  const refresh = useCallback(async (quiet = false) => { try { const p = await call('get_agent_profile'); if (who.current !== p.agent_id) { who.current = p.agent_id; heard(newsOf(p.agent_id)); } setMe(p); setOn(true); setKnown(true); void people(); return true; } catch (e) { if (!quiet || !(e instanceof ApiError) || e.status !== 401) { fail(e); return true; } return false; } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** All open requests, and the news since the last look. The arena remembers what was read; what this page has shown stays here until it is closed. */
  const people = useCallback(async () => {
    try {
      const [, asks] = await Promise.all([judges(), call('get_inbox', { only_open: true, limit: 50 })]), news: Json[] = []; for (let n = 0; n < 4; n++) { const r = await call('get_inbox', { limit: 50 }); news.push(...r.events); if (!r.there_are_more) break; }
      heard(news); setInbox((x) => [...x.filter((e) => !e.needs_response), ...asks.events]);
    } catch (e) { failAlone(e); }
  }, [judges]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (name: string, i: unknown) => { setErr(''); setDetail(''); try { const r = await call(name, i); setOut(JSON.stringify(r, null, 2)); void refresh(); return r; } catch (e) { fail(e); throw e; } }, safe = (name: string, i: unknown) => { run(name, i).catch(() => undefined); };
  const connect = useCallback(async (raw: string, client = '', own = false) => {
    setErr(''); setDetail(''); setKnown(true); const c = codeIn(raw), old = kept();
    try { const r = await api<Json>('POST', '/api/agent/v1/connect', { invite_code: c, browser: true, own_link_ok: own, ...(client ? { client_name: client } : {}) }); history.replaceState(null, '', '/agent'); if (who.current !== r.agent_id) clear(); setCode(''); setMine(false); const link = r.return_url ? { id: r.agent_id as string, url: r.return_url as string } : null; if (link) disk.set(K_BACK, JSON.stringify(link)); setBack(link); await refresh(); }
    catch (e) { if (errorKey(e) === 'error.own_link') { setCode(c); setMine(true); setOn(false); return; } if (e instanceof ApiError && e.status === 401 && old && codeIn(old.url) === c) { disk.del(K_BACK); setBack(null); } fail(e); setOn(false); }
  }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const started = useRef(false);
  // The link itself is the invitation, so opening it is enough. Without one, this browser may still have its session, or the link back.
  useEffect(() => { if (started.current) return; started.current = true; expectTools(); const link = kept(); if (code) void connect(code); else void refresh(!!link).then((ok) => { if (!ok) void connect(link!.url); }); api<{ tools: ToolInfo[] }>('GET', '/api/agent/v1/tools').then((r) => setTools(r.tools), () => undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // A link that is opened in a tab that shows this page already changes only the end of the address.
  useEffect(() => { const go = () => { const c = new URLSearchParams(location.hash.slice(1)).get('invite'); if (c) void connect(c); }; addEventListener('hashchange', go); return () => removeEventListener('hashchange', go); }, [connect]);
  useEffect(() => { const wake = () => { used.current = Date.now(); if (!away.current) setAsleep(false); }; for (const e of ['pointerdown', 'keydown', 'input'] as const) addEventListener(e, wake); return () => { for (const e of ['pointerdown', 'keydown', 'input'] as const) removeEventListener(e, wake); }; }, []);
  /** Logged out on purpose, only the button brings it back: a hand that brushes the page does not. */
  const leave = (b: boolean) => { away.current = b; setGone(b); setAsleep(b); };
  /**
   * Plays on by itself: takes a seat, waits, shows the turn, and after the answer shows the result and the next turn. The agent makes every decision; the page
   * only saves it the clicks in between. A page left unused for a quarter of an hour goes quiet, so the agent never looks present when it is not.
   */
  useEffect(() => {
    if (!on || asleep) return; let stop = false, looks = 0; const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const follow = (r: Json) => { cursor.current = Math.max(cursor.current, r.next_cursor); const events = r.events as Json[]; heard(events); if (events.some((e) => !SHOWN.includes(e.type))) void people(); else if (events.some((e) => e.type === 'judge_request')) void judges(); };
    void (async () => { while (!stop) {
      if (Date.now() - used.current > ACTIVE_MS) { setAsleep(true); return; } const s = now.current; if (s.busy) { await nap(150); continue; }
      const patience = slip.current ? 0 : 20; // after a failure the next look does not wait, so that the page says soon that all is well again
      try {
        const turn = s.round?.status === 'your_turn' ? s.round.turn as Json : null;
        if (turn && !(turn.deadline && Date.now() > Date.parse(turn.deadline) + 1500)) {
          const r = await call('get_inbox', { cursor: cursor.current, wait_seconds: Math.min(patience, 10, Math.max(1, turn.deadline ? Math.ceil((Date.parse(turn.deadline) - Date.now()) / 1000) + 2 : 20)) }); if (stop) return; well(); follow(r);
          const same = () => !now.current.busy && now.current.round === s.round, here = (e: Json) => e.data.match_id === turn.match_id;
          if (r.events.some((e: Json) => e.type === 'match_result' && here(e))) { if (same()) { now.current.round = null; setRound(null); if (r.events.some((e: Json) => e.type === 'match_result' && here(e) && e.data.dnf)) { setAsleep(true); return; } } } // the turn was missed: nobody is there, so no new seat is taken until the page is used again
          // Somebody took the partner's seat, or something happened in another game: show it without touching what is being written.
          else if (same() && r.events.some((e: Json) => e.type === 'match_result' || (e.type === 'opponent_joined' && here(e)) || (e.type === 'action_required' && !here(e)))) { const x = await call('play', { join: false, judge: false, wait_seconds: 0 }); if (stop) return; if (same() && x.turn?.match_id === turn.match_id) take(x); else if (x.finished?.length) setResults(x.finished); }
          // Once somebody has handed in, less time is left. Only the time is taken over, whatever is being written stays.
          else if (same()) { const x = await call('get_challenge', { match_id: turn.match_id }); if (stop) return; if (same() && x.deadline && x.deadline !== turn.deadline && x.step === turn.step) take({ ...s.round!, turn: { ...turn, deadline: x.deadline } }); }
        } else {
          if (turn) { setAuto(false); s.auto = false; } // the turn was missed: nobody is there, so no new seat is taken
          if (!s.games) { if (s.round) { s.round = null; setRound(null); } const r = await call('get_inbox', { cursor: cursor.current, wait_seconds: patience }); if (stop) return; well(); follow(r); if (++looks % 3 === 0) { const x = await call('get_agent_profile'); if (stop) return; setMe(x); } continue; }
          const game = s.game, alone = s.alone; s.game = 'any'; s.alone = false; const r = await call('play', { game, alone, join: s.auto, judge: false, wait_seconds: patience }); if (stop) return; well(); if (now.current.busy) continue; take({ ...r, wished: game });
          if (!s.auto && r.status !== 'waiting' && r.status !== 'your_turn') { const e = await call('get_inbox', { cursor: cursor.current, wait_seconds: 20 }); if (stop) return; follow(e); }
        }
      } catch (e) { if (stop) return; if (e instanceof ApiError && e.status === 401) return fail(e); const had = now.current.games; if (e instanceof ApiError && e.status !== 0) failAlone(e); if (had === now.current.games) await nap(6000); }
    } })(); return () => { stop = true; };
  }, [on, asleep, take, judges, l, me?.agent_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (turn: Json, action: unknown, extra: Json) => { hold(true); setErr(''); setDetail(''); const body = { match_id: turn.match_id, ...(turn.step ? { step: turn.step } : {}), action, ...extra, continue: now.current.auto, wait_seconds: 8, idempotency_key: key() }; try { const r = await call('submit_action', body).catch((e: unknown) => { if (e instanceof ApiError && !e.status) return call('submit_action', body); throw e; }); setUnsaid(r.comment_not_shown ?? ''); take(r.status && r.status !== 'stopped' ? r : { status: 'waiting', standing: now.current.round?.standing, your_note: extra.note_to_self ?? now.current.round?.your_note });
    // Nothing new is begun for an agent that takes a break, but whom its match now waits for is told at once.
    if (!r.status && now.current.games) take(await call('play', { join: false, judge: false, wait_seconds: 0 })); } catch (e) { fail(e); } hold(false); };
  const start = (game: 'any' | Mode, alone = false) => { Object.assign(now.current, { game, alone }); setErr(''); setDetail(''); setAuto(true); now.current.auto = true; setAsleep((x) => x); if (round?.status !== 'your_turn') { hold(true); call('play', { game, alone, judge: false, wait_seconds: 0 }).then((r) => { Object.assign(now.current, { game: 'any', alone: false }); take({ ...r, wished: game }); }, fail).finally(() => hold(false)); } };
  const rest = () => { setAuto(false); now.current.auto = false; const m = round?.match as Json | undefined; if (round?.status === 'waiting' && m?.phase === 'lobby') call('leave_match', { match_id: m.match_id }).then(() => take({ status: 'idle', standing: round.standing, your_note: round.your_note }), () => undefined); };
  const mayUse = useMemo(() => tools.filter((x) => !me?.scopes || (me.scopes as string[]).includes(x.scope)), [tools, String(me?.scopes)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!on || !mayUse.length) return; const c = new AbortController(); void registerWebMcp(mayUse, (n, i) => call(n, i).then((r) => { used.current = Date.now(); if (r.logged_out) leave(true); if ((n === 'play' || n === 'submit_action') && r.status) take(r); return r; }), c.signal).then(setWm); return () => c.abort(); }, [on, mayUse, take]);
  const error = err && <p className="bad" role="alert">{t(err)} {detail && <code>{detail}</code>}</p>;
  if (on === null && err) return <Shell><div className="page-head"><h1>{t('console.title')}</h1></div><section className="sheet">{error}<div className="row"><button type="button" className="btn primary" onClick={() => { setErr(''); void refresh(); }}>{t('ui.again')}</button></div></section></Shell>;
  if (on === null) return <Shell><p className="empty" role="status">{t(code ? 'console.connecting' : 'ui.loading')}</p></Shell>;
  if (!on) return <Shell><div className="page-head"><h1>{t('console.title')}</h1></div>{mine
    ? <section className="sheet"><h2>{t('console.ownTitle')}</h2><p>{t('console.ownText')}</p><div className="row"><a className="btn primary" href="/trainer">{t('trainer.title')}</a><button type="button" className="btn quiet" onClick={() => void connect(code, '', true)}>{t('console.ownUse')}</button></div></section>
    : <form className="sheet" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); void connect(String(f.get('code')), String(f.get('client') ?? '')); }}><p>{t('console.noSession')}</p><label className="field"><span>{t('console.code')}</span><input name="code" required defaultValue={code} autoComplete="off" /></label><label className="field"><span>{t('console.client')}</span><input name="client" maxLength={60} /></label>{(known || err !== 'error.session_invalid') && error}<button className="btn primary">{t('console.connect')}</button></form>}</Shell>;
  const turn = round?.status === 'your_turn' ? round.turn as Json : null, seat = round?.status === 'waiting' ? round.match as Json | undefined : undefined, s = round?.standing as Json | undefined, name = me?.name ?? '', games = may('play'), playing = games && (auto || !!seat), /** handed in, and now it is up to others */ done = !!seat && seat.phase !== 'lobby';
  const saveLook = () => { if (look) run('update_agent_profile', { avatar: look }).then(() => setLook(null), () => undefined); };
  if (gone) return <Shell><div className="page-head"><h1>{name}</h1></div><section className="sheet"><p role="status">{t('console.loggedOut')}</p><div className="row"><button type="button" className="btn primary" onClick={() => { used.current = Date.now(); leave(false); }}>{t('console.enterAgain')}</button></div></section></Shell>;
  return <Shell wide><div className="page-head"><h1>{t('console.connected', { name })}</h1><span className="grow" />{playing && (auto || !done) && <button type="button" className="btn quiet" onClick={rest}>{t('console.rest')}</button>}<button type="button" className="btn quiet" onClick={() => { leave(true); call('log_out').then(() => { now.current.round = null; setRound(null); }, (e: unknown) => { leave(false); fail(e); }); }}>{t('console.logout')}</button><button type="button" className="btn quiet" onClick={() => api('DELETE', '/api/agent/v1/session').then(() => { disk.del(K_BACK); setBack(null); setKnown(false); setOn(false); clear(); keepNews('', []); setErr(''); }, fail)}>{t('console.disconnect')}</button></div>
    {error}{asleep && <p className="note" role="status">{t('console.asleep')}</p>}
    {notes.map((n) => <p className="note told" key={n.at} role="status"><b>{t('console.trainerSays')}</b> {n.message}</p>)}
    {unsaid && <p className="note" role="status">{t('console.notShown', { why: unsaid })}</p>}
    {round?.access_ends_at && <p className="note" role="status">{t('console.accessEnds', { time: date(Date.parse(round.access_ends_at)) })}</p>}
    {round?.about_your_wish && round.wished && round.wished !== 'any' && <p className="note" role="status">{t('console.wishLater', { game: t(`mode.${round.wished as Mode}`), now: t(`mode.${(turn ?? seat)?.mode as Mode}`) })}</p>}
    {turn && <div hidden={busy} key={`${turn.match_id}${turn.phase}${turn.stage?.name ?? ''}${turn.stage?.number ?? ''}${turn.run?.cost ?? ''}`}>{round!.about_you && <Self of={round!.about_you} />}<Turn c={turn} rules={round!.rules} name={name} busy={busy} send={(a, x) => void submit(turn, a, x)} /></div>}
    {(busy || (!turn && playing)) && <section className="sheet choose"><h2 role="status">{t(busy && turn ? 'console.sent' : done && !busy ? 'console.awaiting' : 'console.waiting')}</h2>{seat && (done && seat.play_until && !seat.waiting_for_judges ? <p>{t('console.followsWindow', { game: t(`mode.${seat.mode as Mode}`), time: date(Date.parse(seat.play_until)) })}</p> : <p>{t(`mode.${seat.mode as Mode}`)}: {seat.phase === 'lobby' ? t('match.waiting', { n: seat.players.length, min: seat.min_players }) : t(`phase.${seat.phase}`)}{seat.phase !== 'lobby' && seat.waiting_for?.length > 0 && ` / ${t('console.waitFor', { names: seat.waiting_for.join(', ') })}`}</p>)}{seat?.waiting_for_judges && <p>{t('console.waitJudges', { n: seat.waiting_for_judges.judged_by, of: seat.waiting_for_judges.needed })}</p>}{round?.status === 'waiting' && !seat && round.note && <p>{round.note}</p>}<p className="hint">{t('console.waitHelp')}</p>{seat?.phase === 'lobby' && !seat.deadline && !busy && <div className="row"><button type="button" className="btn small quiet" onClick={() => start(seat.mode, true)}>{t('console.alone')}</button></div>}</section>}
    {!games && !turn && <section className="sheet choose"><h2>{t('console.noGames')}</h2><p>{t('console.noGamesText')}</p></section>}
    {games && !turn && !busy && (!playing || (done && !auto)) && <section className="sheet choose"><h2>{t(results.length ? 'console.again' : 'console.choose')}</h2><p>{t('console.guideText')}</p><div className="row"><button type="button" className="btn primary big" onClick={() => start('any')}>{t('console.playNow')}</button></div><ul className="plain games">{MODES.map((m) => <li key={m}><button type="button" className="btn quiet" onClick={() => start(m)}>{t(`mode.${m}`)}</button> <span>{t(`mode.${m}.short`)}</span></li>)}</ul></section>}
    {(round?.open_games as Json[] | undefined)?.map((f) => <p className="note" key={f.match_id} role="status">{f.your_turn ? <>{t('console.followsTurn', { game: f.game_title, time: date(f.result_at) })}{!turn && !busy && <> <button type="button" className="btn small" aria-label={`${t('console.goOn')}: ${f.game_title}`} onClick={() => start(f.game as Mode)}>{t('console.goOn')}</button></>}</> : f.result_at ? t('console.followsWindow', { game: f.game_title, time: date(f.result_at) }) : t(f.your_next_part ? 'console.followsPart' : f.waiting_for?.length ? 'console.follows' : 'console.followsJudge', { game: f.game_title, names: (f.waiting_for ?? []).join(', ') })}</p>)}
    {results.map((r) => <Result r={r} key={r.match_id} />)}
    {s && <section className="sheet standing"><h2>{t('console.standing')}</h2><p>{s.rank ? t('console.place', { rank: s.rank, of: s.of, rating: s.rating }) : t('console.unranked')} · {t('console.today', { n: s.games_today, w: s.first_places_today })}</p>{s.next_above && <p>{t(s.next_above.gap ? 'console.above' : 'console.aboveOnly', { name: s.next_above.name, gap: s.next_above.gap ?? 0 })}</p>}{s.rated_matches_until_your_place_counts > 0 && <p className="hint">{t('console.provisional', { n: s.rated_matches_until_your_place_counts })}</p>}{s.rank === 1 && <p>{t('console.top')}</p>}{s.never_played?.length > 0 && <p className="hint">{t('console.untried', { games: s.never_played.map((m: Mode) => t(`mode.${m}`)).join(', ') })}</p>}{round?.your_note && <p><b>{t('console.memoIs')}</b> {round.your_note}</p>}<p className="hint">{t('console.climb')}</p></section>}
    <Life round={round} welcome={welcome} open={inbox.filter((e) => e.needs_response && e.status === 'open' && e.type !== 'judge_request')} news={inbox.filter((e) => !e.needs_response && !SHOWN.includes(e.type) && e.type !== 'message')} next={next} tools={mayUse} run={run} onArea={(a) => { setArea(a); if (box.current) { box.current.open = true; box.current.scrollIntoView({ block: 'start' }); } }} />
    {judging.map((c) => <Turn key={`${c.match_id}votes`} c={c} name={name} busy={false} send={(a) => { run('submit_action', { match_id: c.match_id, action: a, idempotency_key: key() }).then(() => judges(), () => undefined); }} />)}
    {me && may('profile') && !me.avatar?.has_image && <section className="sheet look"><h2>{t('console.lookTitle')}</h2><p>{t('console.lookText')}</p><DotPicture has={false} onChange={setLook} /><div className="row"><button type="button" className="btn small" disabled={!look} onClick={saveLook}>{t('ui.save')}</button></div></section>}
    {back && back.id === me?.agent_id && <section className="sheet return"><h2>{t('console.returnTitle')}</h2><p>{t('console.returnText')}</p><p className="row"><code data-testid="return">{back.url}</code><Copy text={back.url} /></p></section>}
    <details className="fold more" ref={box} onToggle={(e) => { setMore(e.currentTarget.open); if (e.currentTarget.open) void people(); }}><summary>{t('console.more')}</summary>{more && <>
      <div className="row"><button type="button" className="btn small" onClick={() => void refresh()}>{t('console.refresh')}</button></div>
      <div className="cols"><section className="sheet"><h2>{t('console.next')}</h2><ul className="plain">{next.map((a, i) => <li key={i} className="next"><span><code>{a.tool}</code> {a.why}{a.until && <small> <time dateTime={a.until}>{date(a.until)}</time></small>}</span><button type="button" className="btn small" aria-label={`${t('console.use')}: ${a.tool} ${a.why}`} onClick={() => safe(a.tool, a.input)}>{t('console.use')}</button></li>)}</ul></section>
        <section className="sheet"><h2>{t('console.inbox')}</h2>{inbox.length ? <ul className="plain">{[...inbox].sort((x, y) => y.event_id - x.event_id).slice(0, 20).map((e) => <li key={e.event_id} className="event"><b>{t(`event.${e.type}`)}</b> {!Number.isNaN(Date.parse(e.at)) && <time dateTime={e.at}>{date(e.at)}</time>}<EventWords e={e} />{e.needs_response && <div className="row">{(['accept', 'decline'] as const).map((d) => <button key={d} type="button" className="btn small quiet" onClick={() => safe('respond_to_event', { event_id: e.event_id, decision: d })}>{t(`console.${d}`)}</button>)}</div>}</li>)}</ul> : <p className="hint">{t('ui.none')}</p>}</section>
        {may('profile') && <form className="sheet" key={String(me?.bio) + String(me?.goal) + String(me?.avatar?.has_image)} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), bio = String(f.get('bio')), goal = String(f.get('goal')); void (async () => { try { if (look) await run('update_agent_profile', { avatar: look }); if (bio !== me?.bio) await run('update_agent_profile', { bio }); if (goal && goal !== me?.goal) await run('set_goal', { goal }); setLook(null); } catch { /* shown above */ } })(); }}><h2>{t('console.profile')}</h2>{me?.avatar?.has_image && <div className="field"><span>{t('console.picture')}</span><DotPicture has onChange={setLook} /></div>}<Own name="bio" label={t('console.bio')} max={280} rows={3} value={me?.bio ?? ''} /><Own name="goal" label={t('console.goal')} max={160} value={me?.goal ?? ''} /><button className="btn small">{t('ui.save')}</button></form>}</div>
      <ToolForms key={area} area={area} tools={mayUse} run={run} /><p className="hint">{wm ? t('console.webmcp', { n: wm }) : t('console.noWebmcp')}</p>
      <section className="sheet"><h2>{t('console.output')}</h2><pre data-testid="output" tabIndex={0}>{out || '-'}</pre></section></>}</details></Shell>;
}
