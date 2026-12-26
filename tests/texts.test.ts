import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCOPES } from '../src/server/scopes';
import { dictionary } from '../src/shared/i18n';
import { ACHIEVEMENTS, METRICS } from '../src/shared/progression';
import { PROVIDERS } from '../src/shared/providers';
import { MODES, STAKES } from '../src/shared/types';
import { allVenues, islandIds } from '../src/shared/world/islands';

const en = dictionary('en'), ja = dictionary('ja');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
const source = files('src').filter((f) => !f.includes('i18n')).map((f) => [f, readFileSync(f, 'utf8')] as const), lacking = (keys: Iterable<string>) => [...new Set(keys)].filter((k) => !(k in en)).sort();
const found = (re: RegExp, key: (m: RegExpMatchArray) => string) => source.flatMap(([, s]) => [...s.matchAll(re)].map(key));

describe('every text a person or an agent may see exists', () => {
  it('for everything the code can count', () => {
    expect(lacking([...MODES.flatMap((m) => [`mode.${m}`, `mode.${m}.short`, `rules.${m}`]), ...STAKES.map((s) => `stakes.${s}`), ...SCOPES.map((s) => `scope.${s}`), ...ACHIEVEMENTS.map((a) => `achievement.${a}`), ...METRICS.map((m) => `metric.${m}`),
      ...islandIds().map((i) => `island.${i}`), ...allVenues().flatMap((v) => [`venue.${v.id}`, `venue.kind.${v.kind}`, `place.${v.id}`])])).toEqual([]);
  });
  it('for every error the server and the games can answer with', () => { expect(lacking([...found(/ArenaError\(\s*'(\w+)'/g, (m) => `error.${m[1]}`), ...found(/refuse\(\s*'(\w+)'/g, (m) => `error.${m[1]}`)])).toEqual([]); });
  it('for every key written out in the code', () => { expect(lacking([...found(/\b(?:t|T)\(\s*'([a-z]\w*(?:\.\w+)+)'/g, (m) => m[1]!), ...found(/\bkey: '([a-z]\w*(?:\.\w+)+)'/g, (m) => m[1]!), ...found(/\bw\('(\w+)'/g, (m) => `why.${m[1]}`)])).toEqual([]); });
  it('in both languages, with the same places to fill in and never empty', () => {
    const slots = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join(); expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en)) { expect(slots(ja[k]!), k).toBe(slots(en[k]!)); expect(en[k]!.trim(), k).not.toBe(''); expect(ja[k]!.trim(), k).not.toBe(''); }
  });
  it('every provider has a name and a colour', () => { for (const p of Object.values(PROVIDERS)) { expect(p.name).toBeTruthy(); expect(p.color).toMatch(/^#/); } });
});
