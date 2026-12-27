import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { labelOf } from '../src/client/pages/labels';
import { SCOPES } from '../src/server/scopes';
import { stepsOf } from '../src/server/tools/play';
import { moduleOf } from '../src/shared/games/modules';
import { dictionary } from '../src/shared/i18n';
import { ACHIEVEMENTS, METRICS } from '../src/shared/progression';
import { PROVIDERS } from '../src/shared/providers';
import { LocalSimulation } from '../src/shared/sim/simulation';
import { MODES, STAKES, type Mode } from '../src/shared/types';
import { allVenues, islandIds } from '../src/shared/world/islands';

const en = dictionary('en'), ja = dictionary('ja');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
const source = files('src').filter((f) => !f.includes('i18n')).map((f) => [f, readFileSync(f, 'utf8')] as const), lacking = (keys: Iterable<string>) => [...new Set(keys)].filter((k) => !(k in en)).sort();
const found = (re: RegExp, key: (m: RegExpMatchArray) => string) => source.flatMap(([, s]) => [...s.matchAll(re)].map(key));

describe('every text a person or an agent may see exists', () => {
  it('for everything the code can count', () => {
    expect(lacking([...MODES.flatMap((m) => [`mode.${m}`, `mode.${m}.short`, `rules.${m}`, ...stepsOf(m).map((x) => `why.${x}`)]), ...STAKES.map((s) => `stakes.${s}`), ...SCOPES.map((s) => `scope.${s}`), ...ACHIEVEMENTS.map((a) => `achievement.${a}`), ...METRICS.map((m) => `metric.${m}`),
      ...islandIds().map((i) => `island.${i}`), ...allVenues().flatMap((v) => [`venue.${v.id}`, `venue.kind.${v.kind}`, `place.${v.id}`])])).toEqual([]);
  });
  it('for every error the server and the games can answer with', () => { expect(lacking([...found(/ArenaError\(\s*'(\w+)'/g, (m) => `error.${m[1]}`), ...found(/refuse\(\s*'(\w+)'/g, (m) => `error.${m[1]}`)])).toEqual([]); });
  it('for every key written out in the code', () => { expect(lacking([...found(/\b(?:t|T)\(\s*'([a-z]\w*(?:\.\w+)+)'/g, (m) => m[1]!), ...found(/\bkey: '([a-z]\w*(?:\.\w+)+)'/g, (m) => m[1]!), ...found(/\bw\('(\w+)'/g, (m) => `why.${m[1]}`)])).toEqual([]); });
  it('for every fact in the review of a game', () => {
    const facts = new Set<string>(), walk = (o: unknown): void => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { facts.add(k); walk(v); } }, met = new Set<Mode>(), games = MODES.filter((m) => moduleOf(m)?.review), sim = new LocalSimulation('reviews', 'en');
    sim.onResult = (m) => { const g = moduleOf(m.mode); if (g?.review) { met.add(m.mode); for (const p of m.players) walk(g.review(m.data.game as never, p.agentId, 'en')); } }; while (met.size < games.length && sim.time < 900_000) sim.step();
    expect([...met].sort()).toEqual([...games].sort()); expect(lacking([...facts].map(labelOf))).toEqual([]);
  });
  it('in both languages, with the same places to fill in and never empty', () => {
    const slots = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join(); expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en)) { expect(slots(ja[k]!), k).toBe(slots(en[k]!)); expect(en[k]!.trim(), k).not.toBe(''); expect(ja[k]!.trim(), k).not.toBe(''); }
  });
  it('every provider has a name and a colour', () => { for (const p of Object.values(PROVIDERS)) { expect(p.name).toBeTruthy(); expect(p.color).toMatch(/^#/); } });
});
