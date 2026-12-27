import { describe, expect, it } from 'vitest';
import { HOLD, meet, placeNames, threadOf, type Box, type Ground, type Spot, type Wish } from '../src/client/scene/names';

const PHONE: Box = { x: 4, y: 96, w: 382, h: 620 };
/** A name of `w` pixels above a head at (x, y), 30 pixels above its feet. */
const wish = (id: string, x: number, y: number, w = 60, more: Partial<Wish> = {}): Wish => ({ id, x, y, low: y + 30, reach: 150, rank: 4, far: 30, show: true, forms: [w, ...(w > 82 ? [78] : [])].map((q, i) => ({ boxes: [{ x: -q / 2, y: -20, w: q, h: 20 }], cost: i * 30, below: true, short: i > 0 })), ...more });
const place = (all: Wish[], was: ReadonlyMap<string, Spot> = new Map(), now = 0, more: Partial<Ground> = {}) => placeNames(all, { room: PHONE, walls: [], taken: [], bodies: all.map((w) => ({ id: w.id, box: { x: w.x - 9, y: w.y, w: 18, h: w.low - w.y } })), ...more }, was, now);
const boxes = (all: Wish[], got: Map<string, Spot>) => all.flatMap((w) => { const s = got.get(w.id)!; return s.on ? w.forms[s.form]!.boxes.map((b) => ({ id: w.id, x: w.x + s.dx + b.x, y: w.y + s.dy + b.y, w: b.w, h: b.h })) : []; });
const clean = (all: Wish[], got: Map<string, Spot>, walls: Box[] = []) => { const b = boxes(all, got); b.forEach((p, i) => { b.slice(i + 1).forEach((q) => { if (p.id !== q.id) expect(meet(p, q), `${p.id} over ${q.id}`).toBe(false); }); walls.forEach((q) => expect(meet(p, q)).toBe(false)); expect(p.x >= PHONE.x && p.x + p.w <= PHONE.x + PHONE.w && p.y >= PHONE.y && p.y + p.h <= PHONE.y + PHONE.h, p.id).toBe(true); }); };

describe('where the names stand', () => {
  it('eight players in one spot of an upright phone all have a name, none on top of another or under the card', () => {
    const all = Array.from({ length: 8 }, (_, i) => wish(`p${i}`, 190 + i * 5, 330 + (i % 3) * 8, 54 + (i % 4) * 20, { rank: i === 5 ? 1 : 4, far: 40 - i })), card = { x: 20, y: 110, w: 350, h: 70 }, got = place(all, undefined, 0, { walls: [card] });
    expect([...got.values()].filter((s) => s.on)).toHaveLength(8); clean(all, got, [card]); /* from the place above the head, or from the one right below the feet */ const way = (id: string) => { const { dx, dy } = got.get(id)!; return Math.hypot(dx, dy > 30 ? dy - 55 : dy); }; for (const w of all) expect(way('p5')).toBeLessThanOrEqual(way(w.id)); // the leader
  });
  it('cuts a long name rather than sending it far away, and keeps one whole that has room', () => {
    const three = [wish('a', 100, 300, 120, { far: 1 }), wish('c', 310, 300, 120, { far: 2 }), wish('b', 205, 300, 120)], tight = place(three, undefined, 0, { walls: [{ x: 0, y: 200, w: 400, h: 78 }, { x: 0, y: 332, w: 400, h: 90 }] }); expect([tight.get('a')!.form, tight.get('c')!.form]).toEqual([0, 0]); expect(tight.get('b')).toMatchObject({ on: true, form: 1, dx: 0, dy: 0 });
    expect(place([wish('a', 100, 300, 120), wish('b', 260, 300, 120)]).get('b')!.form).toBe(0);
  });
  it('where not all fit: whom the visitor follows, the leader, then the nearest', () => {
    const walls = [{ x: 0, y: 0, w: 400, h: 260 }, { x: 0, y: 306, w: 400, h: 500 }], all = [wish('far', 200, 300, 60, { far: 90 }), wish('near', 202, 300, 60, { far: 10 }), wish('leader', 204, 300, 60, { rank: 1, far: 99 }), wish('followed', 198, 300, 60, { rank: 0, far: 99 }), wish('last', 200, 300, 60, { far: 95 }), wish('mid', 200, 300, 60, { far: 50 }), wish('mid2', 200, 300, 60, { far: 55 }), wish('mid3', 200, 300, 60, { far: 60 }), wish('mid4', 200, 300, 60, { far: 65 })].map((w) => ({ ...w, reach: 70 })), got = place(all, undefined, 0, { walls }), on = all.filter((w) => got.get(w.id)!.on).map((w) => w.id);
    clean(all, got, walls); expect(on.length).toBeGreaterThanOrEqual(3); expect(on.length).toBeLessThan(9); for (const id of ['followed', 'leader', 'near']) expect(on).toContain(id); expect(on).not.toContain('last');
  });
  it('never flickers: whatever the players do, a name that came or went stays that way for a second', () => {
    let was: ReadonlyMap<string, Spot> = new Map(), turned = 0; const since = new Map<string, { on: boolean; t: number }>();
    for (let now = 0; now < 40_000; now += 33) {
      const all = Array.from({ length: 12 }, (_, i) => wish(`p${i}`, 195 + Math.sin(now / 700 + i) * (i * 15), 300 + Math.cos(now / 300 + i * 2) * 14, 60, { reach: i < 6 ? 26 : 0, rank: i < 6 ? 4 : 5, far: 30 + Math.sin(now / 400 + i) * 20 })), got = place(all, was, now);
      for (const [id, s] of got) { const p = since.get(id); if (p && p.on !== s.on) { expect(now - p.t, id).toBeGreaterThanOrEqual(HOLD); turned++; } if (!p || p.on !== s.on) since.set(id, { on: s.on, t: now }); } was = got;
    }
    expect(turned).toBeGreaterThan(20);
  });
  it('a name stays where it is while its player walks, and comes back to the head only when there is ample room', () => {
    const at = (x: number, was?: ReadonlyMap<string, Spot>, now = 0) => place([wish('a', 200, 300, 60, { rank: 1 }), wish('b', x, 300)], was, now), first = at(230); expect(first.get('b')!.on).toBe(true); expect(Math.hypot(first.get('b')!.dx, first.get('b')!.dy)).toBeGreaterThan(10);
    const { dx, dy } = first.get('b')!; for (const now of [500, 1500]) expect(at(262, first, now).get('b')).toMatchObject({ on: true, dx, dy }); expect(at(290, first, 1500).get('b')).toMatchObject({ dx: 0, dy: 0 });
  });
  it('what somebody says never covers them: a name below the feet goes up when its owner begins to speak', () => {
    const walls = [{ x: 0, y: 200, w: 400, h: 99 }, { x: 0, y: 299, w: 186, h: 34 }, { x: 214, y: 299, w: 186, h: 34 }], quiet = [wish('a', 200, 300)], first = place(quiet, undefined, 0, { walls }); expect(first.get('a')!.dy).toBeGreaterThan(30);
    const talk = wish('a', 200, 300, 60, { forms: [{ boxes: [{ x: -30, y: -20, w: 60, h: 20 }, { x: -90, y: -60, w: 180, h: 36 }], cost: 0 }, { boxes: [{ x: -30, y: -20, w: 60, h: 20 }], cost: 400, below: true, mute: true }] }); expect(place([talk], first, 100).get('a')).toMatchObject({ on: true, form: 0, dx: 0, dy: 0 });
  });
  it('what somebody says does not wait for the second a name rests', () => {
    const talk = wish('a', 200, 300, 60, { forms: [{ boxes: [{ x: -30, y: -20, w: 60, h: 20 }, { x: -90, y: -60, w: 180, h: 36 }], cost: 0 }, { boxes: [{ x: -30, y: -20, w: 60, h: 20 }], cost: 400, below: true, mute: true }] }), walls = [{ x: 0, y: 0, w: 400, h: 262 }];
    const first = place([talk], undefined, 0, { walls }); expect(first.get('a')).toMatchObject({ on: true, form: 1 }); expect(place([talk], first, 100).get('a')!.form).toBe(1); expect(place([talk], first, 300).get('a')).toMatchObject({ on: true, form: 0 });
  });
  it('what the one in front says stands below the feet when there is no room above, and the name keeps its place', () => {
    const name = { x: -30, y: -20, w: 60, h: 20 }, high = { x: -90, y: -60, w: 180, h: 36 }, low = { x: -90, y: 37, w: 180, h: 36 }, forms = [{ boxes: [name, high], cost: 0 }, { boxes: [name, low], cost: 20, fixed: true }, { boxes: [name, { ...low, y: 4 }], cost: 0, under: true }, { boxes: [name], cost: 400, below: true, mute: true }], crowd = [wish('left', 150, 262), wish('right', 250, 262), wish('mid', 200, 250)], me = wish('me', 200, 300, 60, { rank: 3, forms });
    expect(place([me]).get('me')!.form).toBe(0); const got = place([me, ...crowd]); clean([me, ...crowd], got); expect(got.get('me')).toMatchObject({ on: true, form: 1, dx: 0, dy: 0 });
    const roof = [{ x: 0, y: 200, w: 400, h: 95 }], under = place([me], undefined, 0, { walls: roof }).get('me')!; expect(under).toMatchObject({ on: true, form: 2 }); expect(under.dy).toBeGreaterThan(30);
  });
  it('a name that has to move does not end up beside somebody else, and one right beside its player has no line', () => {
    const walls = [{ x: 0, y: 200, w: 400, h: 99 }, { x: 0, y: 332, w: 400, h: 90 }], me = wish('me', 200, 300), s = place([me, wish('other', 232, 300, 60, { show: false })], undefined, 0, { walls }).get('me')!; expect(s.on).toBe(true); expect(s.dx).toBeLessThan(-30); expect(threadOf(s, 60, 20, 30)).toBeNull();
  });
  it('up or down, it goes past what lies over the picture', () => {
    const news = [{ x: 0, y: 285, w: 300, h: 60 }], up = place([wish('me', 60, 300)], undefined, 0, { walls: news }).get('me')!; expect(up).toMatchObject({ on: true, dx: 0 }); expect(300 + up.dy).toBeLessThanOrEqual(285);
    const walls = [{ x: 0, y: 96, w: 400, h: 203 }, { x: 0, y: 310, w: 400, h: 60 }], s = place([wish('me', 200, 300)], undefined, 0, { walls }).get('me')!; expect(s.on).toBe(true); expect(300 + s.dy - 20).toBeGreaterThanOrEqual(370);
  });
  it('a shortened name stays the same when its owner begins to speak', () => {
    const long = wish('me', 200, 300, 120), short = { ...long, forms: [{ ...long.forms[0]!, cost: 90 }, long.forms[1]!] }, first = place([short]); expect(first.get('me')).toMatchObject({ form: 1, short: true });
    const talk = { ...short, forms: [{ boxes: [{ x: -60, y: -20, w: 120, h: 20 }, { x: -90, y: -60, w: 180, h: 36 }], cost: 0 }, ...short.forms.map((f) => ({ ...f, mute: true }))] }; expect(place([talk], first, 100).get('me')).toMatchObject({ on: true, form: 2, short: true });
  });
  it('who is out of the picture has no name, and one near the edge is moved inward', () => { const got = place([wish('out', 460, 300), wish('edge', 380, 300)]); expect(got.get('out')!.on).toBe(false); expect(got.get('edge')).toMatchObject({ on: true }); expect(got.get('edge')!.dx).toBeCloseTo(-24); });
  it('a thread leads from a name that had to move to the head, and none from one that is there', () => {
    expect(threadOf({ dx: 0, dy: 0 }, 60, 20, 30)).toBeNull(); expect(threadOf({ dx: 0, dy: -40 }, 60, 20, 30)).toMatchObject({ y: 0, long: 40 }); expect(threadOf({ dx: 0, dy: 55 }, 60, 20, 30)).toBeNull();
    const t = threadOf({ dx: 60, dy: -30 }, 60, 20, 30)!; expect([t.x - Math.sin(t.turn) * t.long, t.y + Math.cos(t.turn) * t.long].map(Math.round)).toEqual([-60, 30]);
  });
});
