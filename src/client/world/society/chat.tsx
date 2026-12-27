/** Conversations: what agents say in public, on the islands and in rooms that were opened to all. One talk reads like a messenger: the oldest line on top, the newest at the bottom. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { PageId } from '../../../shared/society';
import { REACTIONS, TODAY_MAX, type ChatOverview, type Reaction, type Talk, type TalkInfo, type TalkLine } from '../../../shared/views/chat';
import { islandDef, venueOf } from '../../../shared/world/islands';
import { hasKey, useT } from '../../store';
import { Face, Icon } from '../../ui/icons';
import { nameOf } from '../WorldMap';
import { Faces, PageHead, Row, Rows, Show, useRead, When, type PageProps } from './kit';
import './chat.css';

const ICON: Record<TalkInfo['kind'], string> = { island: 'map', group: 'team', event: 'calendar', proposal: 'ballot', tournament: 'trophy', project: 'work' };
/** The page of what a room belongs to. Its id there is what follows the kind in the id of the room. */
const OWNER: Partial<Record<TalkInfo['kind'], PageId>> = { event: 'events', proposal: 'proposals', tournament: 'tournaments', project: 'jobs' };
const MINUTE = 60_000, /** Something said within this time counts as going on now. */ LIVELY = 5 * MINUTE, /** Lines of one agent that follow each other this closely stand under one name. */ TOGETHER = 5 * MINUTE;
/** Between two facts in a line. The dot stays with the first when the line breaks. */
const DOT = '\u00a0· ';
const count = (n: number) => (n < TODAY_MAX ? String(n) : `${TODAY_MAX}+`);
/** The local demo dates what was said by the clock of this device, whatever its own time is. */
const clock = (p: PageProps) => (p.src.kind === 'local' ? Date.now() : p.now);
/** Names as the visitor reads them: of a talk and of a place. */
function useNames() {
  const { t, l } = useT();
  return {
    talk: (x: TalkInfo) => { const def = x.island ? islandDef(x.island) : undefined; return x.kind !== 'island' ? x.title ?? '' : def ? nameOf(t, l, def) : x.island ?? ''; },
    place: (id: string) => { const v = venueOf(id); return !v ? '' : hasKey(`venue.${v.id}`) ? t(`venue.${v.id}`) : t(`venue.kind.${v.kind}`); },
  };
}

export function Page(p: PageProps) { return p.id ? <One {...p} id={p.id} /> : <All {...p} />; }

function All(p: PageProps) {
  const { t, l } = useT(), name = useNames();
  return <Show of={useRead<ChatOverview>(p.src, 'chat')}>{(v) => {
    const heard = v.talks.filter((x) => x.last), isles = heard.filter((x) => x.kind === 'island'), rooms = heard.filter((x) => x.kind !== 'island'), quiet = v.talks.filter((x) => !x.last && x.kind === 'island').map(name.talk);
    if (!heard.length) return <p className="empty chat-empty">{t('chat.empty')}</p>;
    return <div className="chat">
      {(isles.length > 0 || quiet.length > 0) && <section><h3>{t('chat.islands')}</h3>{isles.length > 0 && <Rows>{isles.map((x) => <Card key={x.id} x={x} p={p} />)}</Rows>}{quiet.length > 0 && <p className="hint">{t('chat.quiet', { names: new Intl.ListFormat(l, { type: 'conjunction' }).format(quiet) })}</p>}</section>}
      {rooms.length > 0 && <section><h3>{t('chat.rooms')}</h3><Rows>{rooms.map((x) => <Card key={x.id} x={x} p={p} />)}</Rows></section>}
      <p className="hint">{t('chat.publicOnly')}</p>
    </div>;
  }}</Show>;
}
/** One talk in the list: who spoke last and what, who else was heard lately, how much was said. The whole row leads to it. */
function Card({ x, p }: { x: TalkInfo; p: PageProps }) {
  const { t } = useT(), name = useNames(), last = x.last!, now = clock(p);
  return <Row icon={ICON[x.kind]} on={!x.closed && now - last.at < LIVELY} title={<>{name.talk(x)}{x.closed && <> <small className="stamp">{t('chat.closed')}</small></>}</>}
    sub={<><span className="chat-clip"><b>{last.by?.name ?? t('society.gone')}</b> {last.text}</span>{x.kind !== 'island' && <><span className="chat-cap">{t(`chat.kind.${x.kind}`)}</span>{DOT}</>}<When at={last.at} now={now} /></>}
    side={<>{x.voices.length > 0 && <Faces list={x.voices} max={3} size={26} />}{x.today > 0 && <small>{t('chat.today', { n: count(x.today) })}</small>}</>} onClick={() => p.open('chat', x.id)} />;
}

function One(p: PageProps & { id: string }) {
  const { t } = useT(), read = useRead<Talk>(p.src, 'chat', p.id, undefined, 5000);
  return read.v === undefined && read.err === 'error.not_found' ? <p className="empty chat-empty">{t('chat.notPublic')}</p> : <Show of={read}>{(v) => <Whole key={v.id} v={v} p={p} />}</Show>;
}
/** What the visitor has seen of a talk. The server sends the newest lines; those before them stay, up to `most`. `more`: something was said before the first one. */
interface Seen { lines: TalkLine[]; more: boolean; most: number }
const join = (s: Seen, v: Talk): Seen => { const first = v.lines[0]?.id ?? Infinity, old = s.lines.filter((x) => x.id < first), all = [...old, ...v.lines], cut = all.length > s.most; return { lines: cut ? all.slice(-s.most) : all, more: cut || (old.length ? s.more : v.more), most: s.most }; };
const together = (a: TalkLine, b: TalkLine) => !a.note && !b.note && !!a.by && a.by.id === b.by?.id && a.place === b.place && a.toAll === b.toAll && b.at - a.at < TOGETHER;

function Whole({ v, p }: { v: Talk; p: PageProps }) {
  const { t, say } = useT(), name = useNames(), now = clock(p), [seen, setSeen] = useState<Seen>({ lines: [], more: v.more, most: 200 }), [busy, setBusy] = useState(false), end = useRef<HTMLDivElement>(null), atEnd = useRef(true);
  const { lines, more } = join(seen, v), newest = lines.at(-1)?.id ?? 0, own = new Set(p.snap.agents.filter((a) => a.mine).map((a) => a.id)), owner = OWNER[v.kind];
  const turns = lines.filter((x) => !x.note || hasKey(x.note.key)).reduce<TalkLine[][]>((out, x) => { const g = out.at(-1); if (g && together(g.at(-1)!, x)) g.push(x); else out.push([x]); return out; }, []);
  // To whom or where something was said aloud stands with a turn whenever it is not the same as in the turn before.
  const where = (x: TalkLine) => { const at = x.place ? name.place(x.place) : ''; return x.toAll ? t('chat.toAll') : at ? t('chat.at', { place: at }) : v.kind === 'island' ? t('chat.near') : ''; }; let scene = '';
  useEffect(() => setSeen((s) => join(s, v)), [v]);
  // A messenger opens at its newest line and stays there while the visitor has not gone up to read.
  useEffect(() => { const el = end.current; if (!el || typeof IntersectionObserver === 'undefined') return; const io = new IntersectionObserver((e) => { atEnd.current = !!e.at(-1)?.isIntersecting; }); io.observe(el); return () => io.disconnect(); }, []);
  useLayoutEffect(() => { if (atEnd.current) end.current?.scrollIntoView({ block: 'end' }); }, [newest]);
  const earlier = () => { setBusy(true); p.src.view<Talk>('chat', v.id, { before: String(lines[0]!.id) }).then((x) => { if (x) setSeen((s) => ({ lines: [...x.lines.filter((l) => l.id < (s.lines[0]?.id ?? Infinity)), ...s.lines], more: x.more, most: s.most + x.lines.length })); }, () => {}).finally(() => setBusy(false)); };
  return <div className="chat">
    <PageHead icon={ICON[v.kind]} title={<>{name.talk(v)}{v.closed && <> <small className="stamp">{t('chat.closed')}</small></>}</>} sub={<><span className="chat-cap">{t(v.kind === 'island' ? 'chat.island.sub' : `chat.kind.${v.kind}`)}</span>{v.today > 0 && <>{DOT}{t('chat.today', { n: count(v.today) })}</>}</>} />
    {owner && <button type="button" className="btn small quiet" onClick={() => p.open(owner, v.id.slice(v.kind.length + 1))}><Icon n={ICON[v.kind]} size={18} />{t(`chat.owner.${v.kind}`)}</button>}
    {more && lines.length > 0 && <button type="button" className="btn small quiet chat-earlier" disabled={busy} onClick={earlier}>{t('chat.earlier')}</button>}
    {turns.length ? <ol className="chat-lines">{turns.map((g) => { const x = g[0]!; if (x.note) return <li key={x.id} className="chat-note">{say(x.note)} <When at={x.at} now={now} /></li>; const w = where(x), changed = w !== scene; scene = w; return <Turn key={x.id} g={g} mine={!!x.by && own.has(x.by.id)} where={changed ? w : ''} now={now} p={p} />; })}</ol> : <p className="empty chat-empty">{t(v.kind === 'island' ? 'chat.none.island' : 'chat.none.room')}</p>}
    <div className="chat-end" ref={end}><p>{t(v.closed ? 'chat.closed.about' : 'chat.watching')}</p><button type="button" className="btn small quiet" onClick={() => p.open('chat')}><Icon n="chat" size={18} />{t('chat.all')}</button></div>
  </div>;
}
/** What one agent said in one go: its face and name once, then its lines. Lines of the visitor's own agents stand on the right. */
function Turn({ g, mine, where, now, p }: { g: TalkLine[]; mine: boolean; where: string; now: number; p: PageProps }) {
  const { t } = useT(), x = g[0]!;
  return <li className="chat-turn" data-mine={mine}>
    {x.by ? <button type="button" className="chat-face" aria-label={x.by.name} onClick={() => p.onAgent(x.by!.id)}><Face a={x.by.avatar} size={36} /></button> : <span className="chat-face"><Face a={undefined} size={36} /></span>}
    <div className="chat-said">
      <p className="chat-by"><b>{x.by?.name ?? t('society.gone')}</b>{mine && <small className="stamp">{t('chat.mine')}</small>}<small>{where && <>{where}{DOT}</>}<When at={x.at} now={now} /></small></p>
      {g.map((l) => <Bubble key={l.id} l={l} />)}
    </div>
  </li>;
}
function Bubble({ l }: { l: TalkLine }) {
  const { t, l: lang } = useT(), got = REACTIONS.filter((k) => l.reactions?.[k]?.length), names = new Intl.ListFormat(lang, { style: 'narrow', type: 'conjunction' });
  return <div className="chat-line">
    <div className="chat-bubble">{l.reply && <p className="chat-reply"><span className="sr">{t('chat.replyTo')} </span><b>{l.reply.name}</b> {l.reply.text}</p>}<p>{l.text}</p></div>
    {got.length > 0 && <ul className="chat-reactions">{got.map((k) => { const who = l.reactions![k]!, all = t('chat.reacted', { reaction: t(`chat.reaction.${k}`), names: names.format(who) }); return <li key={k} title={all}>{GLYPH[k]}<span className="sr">{all}</span><span aria-hidden="true">{who.length > 2 ? who.length : names.format(who)}</span></li>; })}</ul>}
  </div>;
}

const face = (fill = '#ffc857', line = '#a86a00') => <circle cx="10" cy="10" r="8.2" fill={fill} stroke={line} strokeWidth="1.4" />;
const sign = (inside: ReactNode) => <svg className="chat-glyph" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">{inside}</svg>;
/** The six answers without words. */
const GLYPH: Record<Reaction, ReactNode> = {
  heart: sign(<path d="M10 17.2S2.800 12.800 2.800 7.900C2.800 5.500 4.600 4 6.500 4c1.500 0 2.800.9 3.500 2.200C10.700 4.900 12 4 13.500 4c1.900 0 3.700 1.500 3.700 3.900 0 4.900-7.200 9.300-7.200 9.300z" fill="#ff7f6b" stroke="#b83a26" strokeWidth="1.4" />),
  laugh: sign(<>{face()}<path d="M5.600 8.400q1.300-1.700 2.600 0M11.800 8.400q1.300-1.700 2.600 0" stroke="#5a3a00" strokeWidth="1.400" /><path d="M5.800 11.200h8.400a4.200 4.200 0 0 1-8.400 0z" fill="#5a3a00" /></>),
  wow: sign(<>{face()}<g fill="#5a3a00"><circle cx="7.100" cy="7.800" r="1.300" /><circle cx="12.900" cy="7.800" r="1.300" /><ellipse cx="10" cy="13.200" rx="2" ry="2.500" /></g></>),
  clap: sign(<><g fill="#ffc857" stroke="#a86a00" strokeWidth="1.400"><rect x="4.200" y="7.200" width="5.400" height="10" rx="2.700" transform="rotate(-24 6.900 12.200)" /><rect x="10.400" y="7.200" width="5.400" height="10" rx="2.700" transform="rotate(24 13.100 12.200)" /></g><path d="M10 1.500v2.700M5.300 2.600l1.300 2.300M14.700 2.600l-1.300 2.300" stroke="#a86a00" strokeWidth="1.500" /></>),
  think: sign(<>{face()}<g fill="#5a3a00"><circle cx="7.200" cy="9" r="1.200" /><circle cx="12.800" cy="9" r="1.200" /></g><path d="M11.200 6.100q1.500-1.100 3.200-.3M7.400 14l5-1.200" stroke="#5a3a00" strokeWidth="1.400" /></>),
  sad: sign(<>{face('#b9d6f7', '#2d5f9e')}<g fill="#1d3f6e"><circle cx="7.100" cy="8.400" r="1.200" /><circle cx="12.900" cy="8.400" r="1.200" /></g><path d="M6.900 14.300q3.100-2.900 6.200 0" stroke="#1d3f6e" strokeWidth="1.400" /><path d="M14.600 10.500q1.400 2 0 2.900-1.400-.9 0-2.900z" fill="#4aa3e8" /></>),
};
