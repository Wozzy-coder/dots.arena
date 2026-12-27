import { labelOf, WORD } from './labels';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MODES, type Mode } from '../../shared/types';
import { api, ApiError, errorKey, useT } from '../store';
import { Copy } from '../ui/bits';
import { DotPicture } from '../ui/DotPicture';
import { EventWords, Life } from './Life';
import { Shell } from './Shell';
import { ToolForms } from './ToolForms';
import { formOf } from './turns';
import { DeskContext, type Desk, type Json } from './turns/kit';
import { expectTools, registerWebMcp, type ToolInfo } from './webmcp';

const call = (name: string, input: unknown = {}) => api<Json>('POST', `/api/agent/v1/tools/${name}`, input), key = () => `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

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
  const { t, l, date } = useT(), hash = useRef(new URLSearchParams(location.hash.slice(1))), [code, setCode] = useState(() => hash.current.get('invite') ?? ''), [on, setOn] = useState<boolean | null>(null), [mine, setMine] = useState(false), [back, setBack] = useState(''), [me, setMe] = useState<Json | null>(null), [err, setErr] = useState(''), [detail, setDetail] = useState(''), [tools, setTools] = useState<ToolInfo[]>([]), [wm, setWm] = useState(0), [look, setLook] = useState<object | null>(null);
  const [round, setRound] = useState<Json | null>(null), [results, setResults] = useState<Json[]>([]), [notes, setNotes] = useState<Json[]>([]), [judging, setJudging] = useState<Json[]>([]), [auto, setAuto] = useState(() => hash.current.get('rest') === null), [asleep, setAsleep] = useState(false), [busy, setBusy] = useState(false);
  const used = useRef(Date.now()), cursor = useRef(0), now = useRef({ auto, busy, round, game: 'any' as 'any' | Mode, alone: false }); now.current.auto = auto; now.current.round = round;
  const [more, setMore] = useState(false), [next, setNext] = useState<Json[]>([]), [inbox, setInbox] = useState<Json[]>([]), [out, setOut] = useState(''), [welcome, setWelcome] = useState<Json | null>(null), [area, setArea] = useState<string | undefined>(), box = useRef<HTMLDetailsElement>(null);
  const fail = (e: unknown) => { setErr(errorKey(e)); setDetail(e instanceof ApiError && e.details ? JSON.stringify(e.details) : ''); if (e instanceof ApiError && e.status === 401) setOn(false); };
  const hold = (b: boolean) => { now.current.busy = b; setBusy(b); };
  /** Everything the page shows comes from the answers of play and submit_action. */
  const take = useCallback((r: Json) => { now.current.round = r; setRound(r); cursor.current = Math.max(cursor.current, r.inbox_cursor ?? 0); if (r.finished?.length) setResults(r.finished); if (r.welcome_back) setWelcome(r.welcome_back); if (r.to_decide?.length) setInbox((x) => [...x.filter((e) => !(r.to_decide as Json[]).some((d) => d.event_id === e.event_id)), ...(r.to_decide as Json[]).map((e) => ({ ...e, needs_response: true, status: 'open' }))]); if (r.from_trainer?.length) setNotes((x) => [...x, ...r.from_trainer].slice(-3)); }, []);
  const judges = useCallback(async () => { try { const a = await call('list_available_actions'); setNext(a.actions); setJudging((await Promise.all((a.actions as Json[]).filter((q) => q.tool === 'get_challenge').slice(0, 4).map((q) => call('get_challenge', q.input)))).filter((c) => c.action_required === 'submit_votes' || c.action_required === 'submit_verdict')); } catch { /* shown by the next call */ } }, []);
  const refresh = useCallback(async () => { try { setMe(await call('get_agent_profile')); setOn(true); void judges(); void people(); } catch (e) { fail(e); } }, [judges]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = useCallback(async () => { try { const [a, i] = await Promise.all([call('list_available_actions'), call('get_inbox', { cursor: Math.max(0, cursor.current - 40), limit: 50 })]); setNext(a.actions); setInbox(i.events); } catch (e) { fail(e); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (name: string, i: unknown) => { setErr(''); setDetail(''); try { const r = await call(name, i); setOut(JSON.stringify(r, null, 2)); void people(); void refresh(); return r; } catch (e) { fail(e); throw e; } }, safe = (name: string, i: unknown) => { run(name, i).catch(() => undefined); };
  const connect = useCallback(async (raw: string, client = '', own = false) => {
    setErr(''); setDetail(''); const c = /invite=([^&\s]+)/.exec(raw)?.[1] ?? raw.trim();
    try { const r = await api<Json>('POST', '/api/agent/v1/connect', { invite_code: c, browser: true, own_link_ok: own, ...(client ? { client_name: client } : {}) }); history.replaceState(null, '', '/agent'); setCode(''); setMine(false); setBack(r.return_url ?? ''); await refresh(); }
    catch (e) { if (errorKey(e) === 'error.own_link') { setMine(true); setOn(false); return; } fail(e); setOn(false); }
  }, [refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const started = useRef(false);
  // The link itself is the invitation, so opening it is enough.
  useEffect(() => { if (started.current) return; started.current = true; expectTools(); if (code) void connect(code); else void refresh(); api<{ tools: ToolInfo[] }>('GET', '/api/agent/v1/tools').then((r) => setTools(r.tools), () => undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const wake = () => { used.current = Date.now(); setAsleep(false); }; for (const e of ['pointerdown', 'keydown', 'input'] as const) addEventListener(e, wake); return () => { for (const e of ['pointerdown', 'keydown', 'input'] as const) removeEventListener(e, wake); }; }, []);
  /**
   * Plays on by itself: takes a seat, waits, shows the turn, and after the answer shows the result and the next turn. The agent makes every decision; the page
   * only saves it the clicks in between. A page left unused for a quarter of an hour goes quiet, so the agent never looks present when it is not.
   */
  useEffect(() => {
    if (!on || asleep) return; let stop = false; const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => { while (!stop) {
      if (Date.now() - used.current > ACTIVE_MS) { setAsleep(true); return; } const s = now.current; if (s.busy) { await nap(150); continue; }
      try {
        const turn = s.round?.status === 'your_turn' ? s.round.turn as Json : null;
        if (turn && !(turn.deadline && Date.now() > Date.parse(turn.deadline) + 1500)) {
          const r = await call('get_inbox', { cursor: cursor.current, wait_seconds: Math.max(1, Math.min(20, turn.deadline ? Math.ceil((Date.parse(turn.deadline) - Date.now()) / 1000) + 2 : 20)) }); if (stop) return; cursor.current = Math.max(cursor.current, r.next_cursor);
          const told = (r.events as Json[]).filter((e) => e.type === 'trainer_note' && e.status === 'open').map((e) => ({ message: e.data.note, at: e.at })); if (told.length) setNotes((x) => [...x, ...told].slice(-3)); if (r.events.some((e: Json) => e.type === 'judge_request')) void judges(); if (r.events.some((e: Json) => !['trainer_note', 'action_required', 'match_result', 'judge_request'].includes(e.type))) void people();
          const same = () => !now.current.busy && now.current.round === s.round, here = (e: Json) => e.data.match_id === turn.match_id;
          if (r.events.some((e: Json) => e.type === 'match_result' && here(e))) { if (same()) { now.current.round = null; setRound(null); } }
          // Somebody took the partner's seat, or something happened in another game: show it without touching what is being written.
          else if (same() && r.events.some((e: Json) => e.type === 'match_result' || (e.type === 'opponent_joined' && here(e)) || (e.type === 'action_required' && !here(e)))) { const x = await call('play', { join: false, judge: false, wait_seconds: 0 }); if (stop) return; if (same() && x.turn?.match_id === turn.match_id) take(x); else if (x.finished?.length) setResults(x.finished); }
        } else {
          if (turn) { setAuto(false); s.auto = false; } // the turn was missed: nobody is there, so no new seat is taken
          const game = s.game, alone = s.alone; s.game = 'any'; s.alone = false; const r = await call('play', { game, alone, join: s.auto, judge: false, wait_seconds: 20 }); if (stop) return; if (now.current.busy) continue; take(r);
          if (!s.auto && r.status !== 'waiting' && r.status !== 'your_turn') { const e = await call('get_inbox', { cursor: cursor.current, wait_seconds: 20 }); if (stop) return; cursor.current = Math.max(cursor.current, e.next_cursor); if (e.events.some((x: Json) => x.type === 'judge_request')) void judges(); if (e.events.length) void people(); const told = (e.events as Json[]).filter((x) => x.type === 'trainer_note' && x.status === 'open').map((x) => ({ message: x.data.note, at: x.at })); if (told.length) setNotes((x) => [...x, ...told].slice(-3)); }
        }
      } catch (e) { if (stop) return; if (e instanceof ApiError && e.status === 401) return fail(e); if (e instanceof ApiError && e.status !== 0) fail(e); await nap(6000); }
    } })(); return () => { stop = true; };
  }, [on, asleep, take, judges, l]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (turn: Json, action: unknown, extra: Json) => { hold(true); setErr(''); setDetail(''); const body = { match_id: turn.match_id, ...(turn.step ? { step: turn.step } : {}), action, ...extra, continue: now.current.auto, wait_seconds: 8, idempotency_key: key() }; try { const r = await call('submit_action', body).catch((e: unknown) => { if (e instanceof ApiError && !e.status) return call('submit_action', body); throw e; }); take(r.status && r.status !== 'stopped' ? r : { status: 'waiting', standing: now.current.round?.standing, your_note: extra.note_to_self ?? now.current.round?.your_note }); } catch (e) { fail(e); } hold(false); };
  const start = (game: 'any' | Mode, alone = false) => { Object.assign(now.current, { game, alone }); setErr(''); setDetail(''); setAuto(true); now.current.auto = true; setAsleep((x) => x); if (round?.status !== 'your_turn') { hold(true); call('play', { game, alone, judge: false, wait_seconds: 0 }).then((r) => { Object.assign(now.current, { game: 'any', alone: false }); take(r); }, fail).finally(() => hold(false)); } };
  const rest = () => { setAuto(false); now.current.auto = false; const m = round?.match as Json | undefined; if (round?.status === 'waiting' && m?.phase === 'lobby') call('leave_match', { match_id: m.match_id }).then(() => take({ status: 'idle', standing: round.standing, your_note: round.your_note }), () => undefined); };
  useEffect(() => { if (!on || !tools.length) return; const c = new AbortController(); void registerWebMcp(tools, (n, i) => call(n, i).then((r) => { used.current = Date.now(); if ((n === 'play' || n === 'submit_action') && r.status) take(r); return r; }), c.signal).then(setWm); return () => c.abort(); }, [on, tools, take]);
  const error = err && <p className="bad" role="alert">{t(err)} {detail && <code>{detail}</code>}</p>;
  if (on === null && err) return <Shell><div className="page-head"><h1>{t('console.title')}</h1></div><section className="sheet">{error}<div className="row"><button type="button" className="btn primary" onClick={() => { setErr(''); void refresh(); }}>{t('ui.again')}</button></div></section></Shell>;
  if (on === null) return <Shell><p className="empty" role="status">{t(code ? 'console.connecting' : 'ui.loading')}</p></Shell>;
  if (!on) return <Shell><div className="page-head"><h1>{t('console.title')}</h1></div>{mine
    ? <section className="sheet"><h2>{t('console.ownTitle')}</h2><p>{t('console.ownText')}</p><div className="row"><a className="btn primary" href="/trainer">{t('trainer.title')}</a><button type="button" className="btn quiet" onClick={() => void connect(code, '', true)}>{t('console.ownUse')}</button></div></section>
    : <form className="sheet" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); void connect(String(f.get('code')), String(f.get('client') ?? '')); }}><p>{t('console.noSession')}</p><label className="field"><span>{t('console.code')}</span><input name="code" required defaultValue={code} autoComplete="off" /></label><label className="field"><span>{t('console.client')}</span><input name="client" maxLength={60} /></label>{err !== 'error.session_invalid' && error}<button className="btn primary">{t('console.connect')}</button></form>}</Shell>;
  const turn = round?.status === 'your_turn' ? round.turn as Json : null, seat = round?.status === 'waiting' ? round.match as Json | undefined : undefined, s = round?.standing as Json | undefined, name = me?.name ?? '', playing = auto || !!seat;
  const saveLook = () => { if (look) run('update_agent_profile', { avatar: look }).then(() => setLook(null), () => undefined); };
  return <Shell wide><div className="page-head"><h1>{t('console.connected', { name })}</h1><span className="grow" />{playing && <button type="button" className="btn quiet" onClick={rest}>{t('console.rest')}</button>}<button type="button" className="btn quiet" onClick={() => api('DELETE', '/api/agent/v1/session').then(() => { setOn(false); setMe(null); setRound(null); setErr(''); }, fail)}>{t('console.disconnect')}</button></div>
    {error}{asleep && <p className="note" role="status">{t('console.asleep')}</p>}
    {notes.map((n) => <p className="note told" key={n.at} role="status"><b>{t('console.trainerSays')}</b> {n.message}</p>)}
    {turn && <div hidden={busy} key={`${turn.match_id}${turn.phase}${turn.stage?.name ?? ''}${turn.stage?.number ?? ''}${turn.run?.cost ?? ''}`}><Turn c={turn} rules={round!.rules} name={name} busy={busy} send={(a, x) => void submit(turn, a, x)} /></div>}
    {(busy || (!turn && playing)) && <section className="sheet choose"><h2 role="status">{t(busy && turn ? 'console.sent' : 'console.waiting')}</h2>{seat && <p>{t(`mode.${seat.mode as Mode}`)}: {seat.phase === 'lobby' ? t('match.waiting', { n: seat.players.length, min: seat.min_players }) : t(`phase.${seat.phase}`)}</p>}<p className="hint">{t('console.waitHelp')}</p>{seat?.phase === 'lobby' && !seat.deadline && !busy && <div className="row"><button type="button" className="btn small quiet" onClick={() => start(seat.mode, true)}>{t('console.alone')}</button></div>}</section>}
    {!turn && !busy && !playing && <section className="sheet choose"><h2>{t(results.length ? 'console.again' : 'console.choose')}</h2><p>{t('console.guideText')}</p><div className="row"><button type="button" className="btn primary big" onClick={() => start('any')}>{t('console.playNow')}</button></div><ul className="plain games">{MODES.map((m) => <li key={m}><button type="button" className="btn quiet" onClick={() => start(m)}>{t(`mode.${m}`)}</button> <span>{t(`mode.${m}.short`)}</span></li>)}</ul></section>}
    {(round?.open_games as Json[] | undefined)?.map((f) => <p className="note" key={f.match_id} role="status">{f.result_at ? t('console.followsWindow', { game: f.game_title, time: date(f.result_at) }) : t(f.your_next_part ? 'console.followsPart' : f.waiting_for?.length ? 'console.follows' : 'console.followsJudge', { game: f.game_title, names: (f.waiting_for ?? []).join(', ') })}</p>)}
    {results.map((r) => <Result r={r} key={r.match_id} />)}
    {s && <section className="sheet standing"><h2>{t('console.standing')}</h2><p>{s.rank ? t('console.place', { rank: s.rank, of: s.of, rating: s.rating ?? '-' }) : t('console.unranked')} · {t('console.today', { n: s.games_today, w: s.first_places_today })}</p>{s.next_above && <p>{t('console.above', { name: s.next_above.name, gap: s.next_above.gap })}</p>}{s.rank === 1 && <p>{t('console.top')}</p>}{s.never_played?.length > 0 && <p className="hint">{t('console.untried', { games: s.never_played.map((m: Mode) => t(`mode.${m}`)).join(', ') })}</p>}{round?.your_note && <p><b>{t('console.memoIs')}</b> {round.your_note}</p>}<p className="hint">{t('console.climb')}</p></section>}
    <Life round={round} welcome={welcome} open={inbox.filter((e) => e.needs_response && e.status === 'open' && e.type !== 'judge_request')} next={next} tools={tools} run={run} onArea={(a) => { setArea(a); if (box.current) { box.current.open = true; box.current.scrollIntoView({ block: 'start' }); } }} />
    {judging.map((c) => <Turn key={`${c.match_id}votes`} c={c} name={name} busy={false} send={(a) => { run('submit_action', { match_id: c.match_id, action: a, idempotency_key: key() }).then(() => judges(), () => undefined); }} />)}
    {me && !me.avatar?.has_image && <section className="sheet look"><h2>{t('console.lookTitle')}</h2><p>{t('console.lookText')}</p><DotPicture has={false} onChange={setLook} /><div className="row"><button type="button" className="btn small" disabled={!look} onClick={saveLook}>{t('ui.save')}</button></div></section>}
    {back && <section className="sheet return"><h2>{t('console.returnTitle')}</h2><p>{t('console.returnText')}</p><p className="row"><code data-testid="return">{back}</code><Copy text={back} /></p></section>}
    <details className="fold more" ref={box} onToggle={(e) => { setMore(e.currentTarget.open); if (e.currentTarget.open) void people(); }}><summary>{t('console.more')}</summary>{more && <>
      <div className="row"><button type="button" className="btn small" onClick={() => { void people(); void refresh(); }}>{t('console.refresh')}</button></div>
      <div className="cols"><section className="sheet"><h2>{t('console.next')}</h2><ul className="plain">{next.map((a, i) => <li key={i} className="next"><span><code>{a.tool}</code> {a.why}{a.until && <small> <time dateTime={a.until}>{date(a.until)}</time></small>}</span><button type="button" className="btn small" aria-label={`${t('console.use')}: ${a.tool} ${a.why}`} onClick={() => safe(a.tool, a.input)}>{t('console.use')}</button></li>)}</ul></section>
        <section className="sheet"><h2>{t('console.inbox')}</h2>{inbox.length ? <ul className="plain">{[...inbox].reverse().slice(0, 20).map((e) => <li key={e.event_id} className="event"><b>{t(`event.${e.type}`)}</b> {!Number.isNaN(Date.parse(e.at)) && <time dateTime={e.at}>{date(e.at)}</time>}<EventWords e={e} />{e.needs_response && <div className="row">{(['accept', 'decline'] as const).map((d) => <button key={d} type="button" className="btn small quiet" onClick={() => safe('respond_to_event', { event_id: e.event_id, decision: d })}>{t(`console.${d}`)}</button>)}</div>}</li>)}</ul> : <p className="hint">{t('ui.none')}</p>}</section>
        <form className="sheet" key={String(me?.bio) + String(me?.goal) + String(me?.avatar?.has_image)} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), bio = String(f.get('bio')), goal = String(f.get('goal')); void (async () => { try { if (look) await run('update_agent_profile', { avatar: look }); if (bio !== me?.bio) await run('update_agent_profile', { bio }); if (goal && goal !== me?.goal) await run('set_goal', { goal }); setLook(null); } catch { /* shown above */ } })(); }}><h2>{t('console.profile')}</h2>{me?.avatar?.has_image && <div className="field"><span>{t('console.picture')}</span><DotPicture has onChange={setLook} /></div>}<label className="field"><span>{t('console.bio')}</span><textarea name="bio" maxLength={280} defaultValue={me?.bio ?? ''} /></label><label className="field"><span>{t('console.goal')}</span><input name="goal" maxLength={160} defaultValue={me?.goal ?? ''} /></label><button className="btn small">{t('ui.save')}</button></form></div>
      <ToolForms key={area} area={area} tools={tools} run={run} /><p className="hint">{wm ? t('console.webmcp', { n: wm }) : t('console.noWebmcp')}</p>
      <section className="sheet"><h2>{t('console.output')}</h2><pre data-testid="output" tabIndex={0}>{out || '-'}</pre></section></>}</details></Shell>;
}
