/** Where the names stand on the screen, and what gives way when it is crowded. Pure: the same wishes, the same memory and the same time give the same places. */
export interface Box { x: number; y: number; w: number; h: number }
export const meet = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
/** One way to write a name: whole, shortened, with or without what its owner says. The boxes lie around the point where the name sits by itself: the middle of its lower edge. */
export interface Form { boxes: Box[]; /** what is lost with it, in pixels of way: a name rather moves that far than to take this form */ cost: number; /** it may also stand below the feet */ below?: boolean; /** it stands nowhere else */ under?: boolean; /** only for a name that is where it belongs */ fixed?: boolean; /** the name is shortened */ short?: boolean; /** what its owner says is left out */ mute?: boolean }
export interface Wish {
  id: string; /** just above the head */ x: number; y: number; /** the height of the feet */ low: number; forms: Form[]; /** how far it may move to find room */ reach: number;
  /** The lowest goes first: whom the visitor follows, who is ahead. Among equals whoever is nearer to the camera. */ rank: number; far: number; /** false = nobody is to see it now */ show: boolean;
}
/** Where a name stands, seen from the head, and since when. */
export interface Spot { on: boolean; since: number; form: number; /** among so many forms, and whether the name was shortened: when its owner begins or stops to speak there are others */ of: number; short: boolean; dx: number; dy: number; moved: number; /** when a better place was looked for */ tried: number }
export interface Ground { /** the free part of the screen */ room: Box; /** what lies over the picture for good: controls, the card */ walls: Box[]; /** names and signs that stand already */ taken: Box[]; /** who must stay in sight */ bodies: { id: string; box: Box }[] }

/** A name that has come or gone stays that way for so long, and one that has moved stays there. */
export const HOLD = 1000;
/** What somebody says does not wait that long for a place. */
const WORD = 250;
/** How often a name that has a place looks for a better one, and how many do so at a time: it takes a while to look. */
const PAUSE = 150, LOOKERS = 2;
/** The gap between two names, and what a better place has to save before a name moves to it. */
const GAP = 3, CALM = 14, FAR = 40, COLUMNS = [0, -0.25, 0.25, -0.55, 0.55, -1.08, 1.08, -1.8, 1.8];
/** What it costs to stand below the feet, where nobody looks first, or beside the body, to cover somebody else, and to stand above the head of somebody else like that one's own name, or nearer to somebody else than to its owner. */
const BELOW = 24, BESIDE = 28, COVER = 160, CROWN = 36, HIGH = 24, ALIEN = 40;
interface Line { ax: number; ay: number; bx: number; by: number }
const side = (l: Line, x: number, y: number) => Math.sign((l.bx - l.ax) * (y - l.ay) - (l.by - l.ay) * (x - l.ax));
const cross = (a: Line, b: Line) => side(a, b.ax, b.ay) * side(a, b.bx, b.by) < 0 && side(b, a.ax, a.ay) * side(b, a.bx, a.by) < 0;
const through = (l: Line, b: Box) => cross(l, { ax: b.x, ay: b.y, bx: b.x + b.w, by: b.y + b.h }) || cross(l, { ax: b.x + b.w, ay: b.y, bx: b.x, by: b.y + b.h });
const gap = (a: Box, b: Box) => Math.hypot(Math.max(0, b.x - a.x - a.w, a.x - b.x - b.w), Math.max(0, b.y - a.y - a.h, a.y - b.y - b.h));
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Gives everybody a place, the most important first. Whoever finds no free one in reach stays without a name for a while. The places are added to `taken`. */
export function placeNames(wishes: Wish[], { room, walls, taken, bodies }: Ground, was: ReadonlyMap<string, Spot>, now: number): Map<string, Spot> {
  let looked = 0; const out = new Map<string, Spot>(), lines: Line[] = [], right = room.x + room.w, foot = room.y + room.h, near = (w: Wish) => w.far * (was.get(w.id)?.on ? 0.75 : 1);
  for (const w of [...wishes].sort((a, b) => a.rank - b.rank || near(a) - near(b))) {
    const p = was.get(w.id), young = !!p && now - p.since < HOLD, edge = p?.on ? 24 : -6;
    const at = (f: Form, dx: number, dy: number) => f.boxes.map((b) => ({ x: w.x + dx + b.x, y: w.y + dy + b.y, w: b.w, h: b.h }));
    const line = (dx: number, dy: number): Line => ({ ax: w.x + dx, ay: w.y + dy, bx: w.x, by: dy > 0 ? w.low : w.y }), others = bodies.filter((b) => b.id !== w.id).map((b) => b.box), crowns = others.map((o) => ({ x: o.x, y: o.y - HIGH, w: o.w, h: o.h + HIGH })), body = bodies.find((b) => b.id === w.id)?.box;
    /** A name that is not above its head reads as the name of whoever is nearest. */
    const alien = (b: Box) => { if (!body || !others.length) return 0; const own = gap(b, body), next = Math.min(...others.map((o) => gap(b, o))); return ALIEN * Math.max(0, Math.min(1, (own + 6 - next) / 12)); };
    const cost = (f: Form, dx: number, dy: number) => { const l = line(dx, dy), bs = at(f, dx, dy), down = dy > w.low - w.y; return f.cost + (down ? BELOW : 0) + (dy > 0 && !down && Math.abs(dx) > f.boxes[0]!.w / 2 ? BESIDE + Math.max(0, Math.abs(dx) - (f.boxes[0]!.w + (body?.w ?? 0)) / 2 - 4) : Math.hypot(dx, down ? dy - (w.low - w.y) : dy)) + others.reduce((s, o, i) => s + (bs.some((b) => meet(b, o)) ? COVER : bs.some((b) => meet(b, crowns[i]!)) ? CROWN : 0), 0) + (down || Math.hypot(dx, dy) > 8 ? alien(bs[0]!) : 0) + lines.filter((o) => through(o, bs[0]!)).length * 40 + (Math.hypot(dx, dy) > 16 ? (others.filter((o) => through(l, o)).length + (down ? 0 : lines.filter((o) => cross(o, l)).length)) * 30 + (down ? 0 : taken.filter((o) => through(l, o)).length * 60) : 0); };
    const fits = (f: Form, dx: number, dy: number, pad = 0) => at(f, dx, dy).every((b) => { const q = { x: b.x - pad, y: b.y, w: b.w + pad * 2, h: b.h }; return b.x >= room.x - 0.5 && b.x + b.w <= right + 0.5 && b.y >= room.y - 0.5 && b.y + b.h <= foot + 0.5 && !walls.some((o) => meet(q, o)) && !taken.some((o) => meet(q, o)); });
    const put = (s: Omit<Spot, 'of' | 'short'>) => { out.set(w.id, { ...s, of: w.forms.length, short: !!w.forms[s.form]?.short }); if (!s.on) return; taken.push(...at(w.forms[s.form]!, s.dx, s.dy)); if (Math.hypot(s.dx, s.dy) > 16) lines.push(line(s.dx, s.dy)); };
    const none = () => put(p && !p.on ? p : { on: false, since: now, form: 0, dx: 0, dy: 0, moved: now, tried: now });
    if (!w.show || !w.forms.length || w.x < room.x - edge || w.x > right + edge || w.low < room.y || w.y > foot + edge) { none(); continue; }
    if (p && !p.on && young) { none(); continue; }
    // Every column is climbed until there is room, over the names and what lies over the picture and, if it can be, over the heads of others as well.
    const solid = [...taken, ...walls], ways = [solid, [...solid, ...others], [...solid, ...crowns]];
    const search = (pad: number) => {
      let best: { form: number; dx: number; dy: number; c: number } | null = null;
      for (const [form, f] of [...w.forms.entries()].sort((a, b) => a[1].cost - b[1].cost)) {
        const left = Math.min(...f.boxes.map((b) => b.x)), end = Math.max(...f.boxes.map((b) => b.x + b.w)), top = Math.min(...f.boxes.map((b) => b.y)), inward = Math.max(0, room.x - w.x - left) - Math.max(0, w.x + end - right);
        if (best && best.c <= f.cost) break; const own = Math.max(0, room.y - w.y - top); if (f.fixed) { const c = cost(f, 0, 0); if (fits(f, 0, 0, pad) && (!best || c < best.c)) best = { form, dx: 0, dy: 0, c }; continue; } if (!f.under && fits(f, inward, own, pad) && !at(f, inward, own).some((b) => crowns.some((o) => meet(b, o)))) { const c = cost(f, inward, own); if (!best || c < best.c) best = { form, dx: inward, dy: own, c }; if (own < 1) continue; }
        // Right beside its player it needs no line.
        if (f.below && w.reach && body) for (const s of [-1, 1]) { const b = f.boxes[0]!, dx = s * ((b.w + body.w) / 2 + 4), dy = (w.low - w.y - b.h) / 2 - b.y; if (!fits(f, dx, dy, pad)) continue; const c = cost(f, dx, dy); if (!best || c < best.c) best = { form, dx, dy, c }; }
        for (const dx of w.reach ? COLUMNS.map((k) => inward + k * f.boxes[0]!.w) : [inward]) for (const over of w.reach ? ways : [taken]) for (const down of f.under ? [true] : f.below && w.reach ? [false, true] : [false]) {
          if (best && best.c <= f.cost + Math.hypot(dx, down ? 5 - top : 0) + (down ? BELOW : 0)) continue;
          let dy = down ? w.low - w.y - top + 5 : own, n = 0;
          for (; n < 24; n++) { const hit = at(f, dx, dy).flatMap((b) => over.filter((o) => meet({ x: b.x - pad, y: b.y, w: b.w + pad * 2, h: b.h }, o)).map((o) => (down ? o.y + o.h + GAP - b.y : b.y + b.h + GAP - o.y))); if (!hit.length) break; dy += (down ? 1 : -1) * Math.max(...hit); }
          const way = Math.hypot(dx - inward, down ? dy - (w.low - w.y - top + 5) : dy); if (n === 24 || way > w.reach + 0.5 || !fits(f, dx, dy, pad)) continue; const c = cost(f, dx, dy); if (!best || c < best.c) best = { form, dx, dy, c };
        }
      }
      return best as { form: number; dx: number; dy: number; c: number } | null;
    };
    const same = p && p.of !== w.forms.length ? Math.max(0, w.forms.findIndex((x) => !!x.short === p.short)) : p?.form ?? 0, f = p?.on ? w.forms[same] : undefined, stays = !!p && !!f && (f.below || (f.fixed ? !p.dx && !p.dy : f.under ? p.dy > w.low - w.y : p.dy <= Math.max(0, room.y - w.y - Math.min(...f.boxes.map((b) => b.y))) + 1)) && fits(f, p.dx, p.dy); const quiet = !!f?.mute && w.forms.some((x) => !x.mute), rests = stays && now - p.moved < HOLD; if (rests && !(quiet && now - p.moved >= WORD)) { put({ ...p, form: same }); continue; }
    if (stays && (now - p.tried < PAUSE || looked >= LOOKERS)) { put({ ...p, form: same }); continue; } looked++;
    // A name that had to move goes back only when there is ample room again.
    let best = p?.on ? search(8) : null; const here = stays && p && f ? cost(f, p.dx, p.dy) : Infinity;
    // Far from its head it is content with less.
    if (!best || (best.c > FAR && here > FAR * 2)) { const tight = search(0); if (tight && tight.c < Math.min(here - FAR, best ? best.c - CALM : Infinity)) best = tight; }
    if (rests && (!best || w.forms[best.form]!.mute)) { put({ ...p, form: same, tried: now }); continue; }
    if (p && f && stays && (!best || best.c > here - CALM)) { put({ ...p, form: same, tried: now }); continue; }
    if (best) { const { form, dx, dy } = best, still = !!p?.on && same === form && Math.hypot(p.dx - dx, p.dy - dy) < 5; put({ on: true, since: p?.on ? p.since : now, form, dx, dy, moved: still ? p.moved : now, tried: now }); continue; }
    if (!p?.on || !young) { none(); continue; }
    // It has only just come, so it stays where it covers least.
    const last = w.forms.length - 1, b = w.forms[last]!, tries = [p.dy, 0, -b.boxes[0]!.h, -2 * b.boxes[0]!.h].map((dy) => ({ dy, c: at(b, p.dx, dy).reduce((s, q) => s + [...walls, ...taken].reduce((t, o) => t + overlap(q, o), 0), 0) })).sort((x, y) => x.c - y.c);
    put({ ...p, form: last, dy: tries[0]!.dy });
  }
  return out;
}
/** The way from a name to the head it belongs to, seen from the middle of its lower edge. Null while it is near enough to need none. */
export function threadOf({ dx, dy }: Pick<Spot, 'dx' | 'dy'>, w: number, h: number, down: number): { x: number; y: number; long: number; turn: number } | null {
  const tx = -dx, ty = dy > down ? down - dy : -dy, beside = Math.abs(tx) > w / 2 && ty > -h - 4 && ty < 10, x = beside ? (Math.sign(tx) * w) / 2 : Math.max(8 - w / 2, Math.min(w / 2 - 8, tx)), y = beside ? -h / 2 : ty >= 0 ? 0 : -h, long = Math.hypot(tx - x, ty - y);
  return (ty < 0 && ty > -h && !beside) || long < 9 || (dy > 0 && dy < down + h && Math.abs(dx) < w / 2 + down * 0.45 + 8) ? null : { x, y, long, turn: Math.atan2(-(tx - x), ty - y) };
}
