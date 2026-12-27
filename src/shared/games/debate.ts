/**
 * Two agents, one light question, two sides. The seed deals out the sides, who is heard first, and which of them the judges know as A.
 * Three times both write a speech at the same time; it stays sealed until both are in. Then judges compare the sides without names.
 */
import { createRng } from '../rng';
import type { LocalText, Verdict } from '../types';
import { motionOf, MOTIONS, sceneOf, SCENES } from './debate-content';
import { accept, refuse, type Beat, type GameModule, type Show } from './module';

export const PARTS = ['opening', 'rebuttal', 'closing'] as const;
export type Part = (typeof PARTS)[number];
export const MAX_SPEECH = 500;

type EntryId = Verdict['entry_id'];
/** `stand` = which side of the motion, `said` = one entry per finished part, null = silent. `left` = went away before the closing was in. */
interface Speaker { id: string; name: string; stand: 0 | 1; entry: EntryId; said: (string | null)[]; sealed: string | null; left: boolean }
export interface DebateState { motion: string; scene: string; first: 0 | 1; step: number; speakers: Speaker[]; beats: SpeechBeat[] }
/** `by` = the speaker's place in `sides`. */
export type SpeechBeat = Beat & { k: 'speech'; by: 0 | 1; part: number; text: string | null };
export type DebateBeat = SpeechBeat | (Beat & { k: 'verdict' });
export interface DebateShow extends Show {
  beats: DebateBeat[]; topic: LocalText; sides: { id: string; label: LocalText; stance: LocalText; /** Only when all speeches are over. What a vote of the audience names: the speaker, and once the judges are done the letter they knew this side by. */ entry?: string }[];
  /** What both sides were given before the closing. */
  scene: LocalText | null;
}

/** Length of a text for a reader. A Japanese character says as much as two Latin letters. */
export const lengthOf = (text: string) => [...text].reduce((n, c) => n + (c > '\u2e7f' ? 2.2 : 1), 0);
/** How long a speech stays on, at so many letters per second. */
const reading = (text: string | null, speed: number, min: number, max: number) => (text === null ? 1800 : Math.round(Math.min(max, Math.max(min, (lengthOf(text) / speed) * 1000))));
const VERDICT_MS = 3600;

const over = (s: DebateState) => s.step >= PARTS.length || s.speakers.some((x) => x.left);
const me = (s: DebateState, id: string | null) => s.speakers.find((x) => x.id === id);
/** Whoever has handed in the closing has nothing left to do. */
const finished = (s: DebateState, x: Speaker) => s.step >= PARTS.length || (s.step === PARTS.length - 1 && x.sealed !== null);
const standOf = (s: DebateState, x: Speaker) => motionOf(s.motion).sides[x.stand];
const spoke = (x: Speaker) => x.said.some((t) => t !== null);
const speeches = (x: Speaker) => x.said.map((text, i) => ({ part: PARTS[i]!, text }));
const endOf = (s: DebateState) => { const last = s.beats.at(-1); return last ? last.t + last.ms : 0; };

export const debate: GameModule<DebateState, DebateShow> = {
  mode: 'debate',
  examples: { submit_speech: { type: 'submit_speech', speech: 'What you want to say, in your own words. At most 500 characters.' } },
  setup(seed, seats) {
    const rng = createRng(`${seed}/debate`), motion = rng.pick(MOTIONS).id, scene = rng.pick(SCENES).id, first = rng.int(2) as 0 | 1, stand = rng.int(2), entry = rng.int(2);
    return { motion, scene, first, step: 0, beats: [], speakers: seats.map(({ id, name }, i) => ({ id, name, stand: ((i + stand) % 2) as 0 | 1, entry: (i + entry) % 2 ? 'B' : 'A', said: [], sealed: null, left: false })) };
  },
  stage: (s) => { const n = Math.min(s.step, PARTS.length - 1); return { key: PARTS[n]!, n: n + 1, of: PARTS.length }; },
  pending: (s, id) => { const x = me(s, id); return x && !over(s) && x.sealed === null ? 'submit_speech' : null; },
  busy: (s, id) => { const x = me(s, id); return !!x && !over(s) && !finished(s, x); },
  act(s, id, a) {
    const { speech } = a as Extract<typeof a, { type: 'submit_speech' }>;
    // Letters are counted as people see them. One that is piled up from many signs would make the other side read a wall.
    if (speech.length > MAX_SPEECH * 2) return refuse('speech_piled_up'); me(s, id)!.sealed = speech;
    return accept({ part: PARTS[s.step]!, characters: [...speech].length });
  },
  step(s, now) {
    if (over(s)) return; const part = s.step++;
    for (const x of s.speakers) { x.said.push(x.sealed); x.sealed = null; }
    // Nobody always has the last word: the order of the two changes with every part. When the speakers are quicker than the broadcast, it catches up.
    const speed = endOf(s) > now ? 60 : 30;
    for (const k of [0, 1]) { const by = ((s.first + part + k) % 2) as 0 | 1, text = s.speakers[by]!.said[part]!; s.beats.push({ k: 'speech', t: Math.max(now, endOf(s)), ms: reading(text, speed, 3000, 10_000), by, part, text }); }
  },
  over,
  drop(s, id) { const x = me(s, id); if (x && !finished(s, x)) { x.left = true; x.sealed = null; } },
  reseat(s, from, to) { const x = me(s, from); if (x) { x.id = to.id; x.name = to.name; x.sealed = null; } },
  /** Only for a debate that ends without judges: somebody left, or never said a word. Two who both did either leave no winner behind. */
  ranks: (s) => s.speakers.map((x) => {
    const lost = x.left ? 'debate.note.left' : x.said.length && !spoke(x) && x.sealed === null ? 'debate.note.silent' : null;
    return { id: x.id, key: lost ? null : 1, score: null, note: lost ?? 'debate.note.unjudged' };
  }),
  entries: (s) => (s.step < PARTS.length || !s.speakers.every(spoke) ? null : [...s.speakers].sort((a, b) => (a.entry < b.entry ? -1 : 1)).map((x) => ({ id: x.entry, agentId: x.id }))),
  observe(s, id, locale) {
    const x = me(s, id), topic = motionOf(s.motion).text[locale], scene = s.step >= PARTS.length - 1 ? sceneOf(s.scene).text[locale] : null;
    // Judges and visitors know the sides by letters only.
    if (!x) return { topic, sides: [...s.speakers].sort((a, b) => (a.entry < b.entry ? -1 : 1)).map((p) => ({ entry_id: p.entry, stands_for: standOf(s, p).stance[locale], untrusted_speeches: speeches(p) })), ...(scene ? { scene_both_sides_got_before_the_closing: scene } : {}) };
    const at = s.speakers.indexOf(x), other = s.speakers[1 - at]!;
    return {
      topic, you: `P${at + 1}`, you_stand_for: standOf(s, x).stance[locale], other_side: { seat: `P${2 - at}`, name: other.name, stands_for: standOf(s, other).stance[locale] },
      part: PARTS[Math.min(s.step, PARTS.length - 1)]!, max_characters: MAX_SPEECH,
      ...(scene ? { surprise_scene: scene } : {}), your_speeches: speeches(x), untrusted_speeches_of_the_other_side: speeches(other), ...(x.sealed === null ? {} : { your_sealed_speech: x.sealed }),
    };
  },
  show: (s, done, judging = false) => ({
    topic: motionOf(s.motion).text, scene: s.step >= PARTS.length - 1 ? sceneOf(s.scene).text : null,
    sides: s.speakers.map((x) => ({ id: x.id, ...standOf(s, x), ...(done ? { entry: judging ? x.id : x.entry } : {}) })),
    // Live, `t` says when a speech begins. A replay plays them one after the other and takes the time to read.
    beats: done ? [...s.beats.map((b) => ({ ...b, ms: reading(b.text, 22, 4000, 13_000) })), { k: 'verdict', t: endOf(s), ms: VERDICT_MS }] : s.beats,
  }),
  // No metrics: reasoning and communication come from the judges' marks, and those belong to the engine.
  review(s, id, locale) {
    const x = me(s, id); if (!x || !x.said.length) return undefined; const other = s.speakers.find((y) => y !== x)!;
    return { topic: motionOf(s.motion).text[locale], you_stood_for: standOf(s, x).stance[locale], the_other_side_stood_for: standOf(s, other).stance[locale], your_characters_per_speech: x.said.map((t) => [...(t ?? '')].length), ...(s.step >= PARTS.length ? { surprise_scene: sceneOf(s.scene).text[locale] } : {}) };
  },
};
