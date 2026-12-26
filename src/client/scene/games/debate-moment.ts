import { lengthOf, type DebateShow, type SpeechBeat } from '../../../shared/games/debate';
import type { LocalText } from '../../../shared/types';
import { beatOf, type Display } from '../display';

const ray = (i: number) => { const p = (d: number, r: number) => { const a = (i / 8) * Math.PI * 2 + d; return `${(12 + Math.sin(a) * r).toFixed(2)} ${(12 - Math.cos(a) * r).toFixed(2)}`; }; return `M${p(-0.3, 6.1)}L${p(0, 10.6)}L${p(0.3, 6.1)}z`; };
/** The two sides by their place on the stage, left and right. Colour never stands alone: one is the moon, the other the sun (paths in a square of 24). */
export const SIDES = [
  { color: '#176d73', pale: '#ddf1ee', light: '#a6ebe0', sign: 'M14.6 3.6a8.8 8.8 0 1 0 5.9 11.500a7.400 7.400 0 0 1-5.900-11.500z' },
  { color: '#b04a12', pale: '#ffe9d8', light: '#ffc793', sign: `M12 7.400a4.600 4.600 0 1 0 0 9.200a4.600 4.600 0 0 0 0-9.200z${Array.from({ length: 8 }, (_, i) => ray(i)).join('')}` },
] as const;

/** What a debate shows right now, for the picture and the panel alike. Nothing in it runs ahead of the broadcast. */
export interface Moment {
  game: DebateShow;
  /** Everything heard so far, with the speech that is being given as the last one. */
  heard: SpeechBeat[]; speech: SpeechBeat | null; /** how far that speech is, 0..1 */ k: number;
  /** The surprise scene, once the closings are due. */
  scene: LocalText | null;
  /** 0..1 while the verdict is announced. null = it may not be shown yet: it is not known, or somebody is still speaking. */
  verdict: number | null;
  /** The scale has come to rest: now it may be said who won. */
  settled: boolean;
  /** Average marks of the two sides, left and right. null = there was nothing to judge, or not yet. */
  scores: [number, number] | null;
}
export function momentOf(d: Pick<Display, 'match' | 't' | 'now' | 'replay'>): Moment | null {
  const { match: m } = d, game = m.game as DebateShow | undefined; if (!game?.sides) return null;
  const on = beatOf(d), all = game.beats, beat = on && all[on.i]!, end = all.at(-1), next = on && all[on.i + 1];
  // Live, a speech is over when the next one begins.
  const k = !on ? 0 : d.replay || !next ? on.k : Math.min(1, on.at / Math.min(beat!.ms, next.t - beat!.t)), speech = beat?.k === 'speech' && k < 1 ? beat : null;
  const heard = all.slice(0, on ? on.i + 1 : 0).filter((b): b is SpeechBeat => b.k === 'speech'), closing = heard.length >= 4 && speech?.part !== 1;
  // The judges may be quicker than the last speech: live, the announcement begins when both are over.
  const from = end?.k === 'verdict' && m.phase === 'finished' ? Math.max(end.t, m.finishedAt ?? 0) : Infinity;
  const verdict = d.replay ? (beat?.k === 'verdict' ? on!.k : null) : d.now < from ? null : Math.min(1, (d.now - from) / end!.ms);
  const marks = verdict === null ? [] : game.sides.map((s) => m.verdict?.entries.find((e) => e.agentId === s.id)?.score);
  return { game, heard, speech, k, scene: closing ? game.scene : null, verdict, settled: verdict !== null && verdict >= 0.72, scores: marks.length === 2 && marks.every((x) => x !== undefined) ? (marks as [number, number]) : null };
}
/** How far the scale leans to the left, in radians: it rocks a few times, then the better speeches weigh more. */
export function leanOf(m: Moment, still: boolean) {
  if (!m.scores || m.verdict === null) return 0; const d = m.scores[0] - m.scores[1], to = d ? Math.sign(d) * (0.1 + Math.min(1, Math.abs(d) / 1.2) * 0.2) : 0; if (still) return to;
  const x = Math.max(0, Math.min(1, (m.verdict - 0.12) / 0.6)); return to * x * x * (3 - 2 * x) + Math.sin(x * Math.PI * 4) * 0.17 * (1 - x) ** 1.5;
}
/** A speech in pieces that fit into a bubble, cut after sentences where that is possible. */
export function pieces(text: string, max = 100) {
  const cut = (s: string, by: RegExp) => s.match(by) ?? [s], out: string[] = [];
  const bits = cut(text, /[^.!?。！？…]+[.!?。！？…]*["'”’」』)）]*\s*|[.!?。！？…]+\s*/gu).flatMap((s) => (lengthOf(s) <= max ? [s] : cut(s, /[^\s、，,]+[\s、，,]*|[\s、，,]+/gu))).flatMap((s) => (lengthOf(s) <= max ? [s] : cut(s, new RegExp(`.{1,${Math.floor(max / 2.2)}}`, 'gsu'))));
  for (const b of bits) { const last = out.at(-1); if (last !== undefined && lengthOf(last + b) <= max) out[out.length - 1] = last + b; else out.push(b); }
  return out.map((s) => s.trim()).filter(Boolean);
}
/** The piece that is being said at `k`; longer ones stay longer. */
export function pieceAt(list: string[], k: number) { const all = list.map(lengthOf), sum = all.reduce((a, b) => a + b, 0); let at = k * sum, i = 0; while (i < list.length - 1 && at >= all[i]!) at -= all[i++]!; return list[i] ?? ''; }
