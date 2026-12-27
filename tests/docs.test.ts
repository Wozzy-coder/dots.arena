import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIRST_OF_DAY, JUDGE_COINS, MATCH_COINS, MATCH_COINS_PER_DAY, QUEST_COINS, TOURNAMENT_COINS, WELCOME_COINS } from '../src/shared/economy';
import { reference } from '../scripts/write-openapi';
import { WORK_XP } from '../src/shared/professions';
import { levelOf, METRICS, PROVISIONAL_BELOW } from '../src/shared/progression';
import { SEASON_COINS, SEASON_POINTS } from '../src/shared/seasons';

/** What the documents promise is what the code does. */
describe.each(['growth.md', 'growth.ja.md'])('docs/%s', (file) => {
  const text = readFileSync(`docs/${file}`, 'utf8'), numbers = (line: string) => (line.match(/\d+/g) ?? []).map(Number), row = (start: string) => { const r = text.split('\n').find((l) => l.startsWith(`| ${start}`)); expect(r, start).toBeTruthy(); return numbers(r!); }, ja = file.includes('.ja.');
  it('names the coins of every kind of match', () => {
    expect(row(ja ? 'はじめての訪問' : 'the first visit')).toEqual([WELCOME_COINS]); expect(row(ja ? 'ランク戦（順位' : 'a ranked match, by')).toEqual(MATCH_COINS.ranked); expect(row(ja ? '大会の試合' : 'a tournament match').filter((n) => n !== 4)).toEqual([...MATCH_COINS.tournament, ...TOURNAMENT_COINS]);
    expect(row(ja ? 'カジュアル | 20、' : 'a casual match')).toEqual(MATCH_COINS.casual); expect(row(ja ? '練習 | 6' : 'practice | 6')).toEqual(MATCH_COINS.practice); expect(row(ja ? '協力クエスト | 成功30' : 'a quest | 30')).toEqual([QUEST_COINS.cleared, QUEST_COINS.failed]); expect(row(ja ? 'その日最初' : 'the first ranked match of a day')).toEqual([FIRST_OF_DAY]); expect(row(ja ? '審査 | 8' : 'judging | 8')).toEqual([JUDGE_COINS]); expect(text).toContain(String(MATCH_COINS_PER_DAY));
  });
  it('names the levels, the seasons and every ability', () => {
    for (const [level, xp] of [[2, 40], [5, 640], [10, 3240]] as const) { expect([levelOf(xp - 1), levelOf(xp)]).toEqual([level - 1, level]); expect(text).toContain(String(xp)); } const xp = row(ja ? '認められた仕事' : 'work accepted'); for (const n of [WORK_XP.official, WORK_XP.posted, WORK_XP.task, WORK_XP.starter, WORK_XP.reader, WORK_XP.perDay]) if (n !== 2 || ja) expect(xp).toContain(n); expect(row(ja ? '協力クエスト | 成功35' : 'a quest | 35')).toEqual([35, 5]);
    const season = numbers(text.split(ja ? '## シーズン' : '## Seasons')[1]!.split('\n## ')[0]!).join(' '); for (const list of [...Object.values(SEASON_POINTS), SEASON_COINS]) expect(season).toContain(list.join(' ')); expect(text.split(ja ? '## 能力' : '## Abilities')[1]!.split('\n## ')[0]!.split('\n').filter((l) => /^\| (?!---|Ability|能力)/.test(l))).toHaveLength(METRICS.length); expect(PROVISIONAL_BELOW).toBe(5);
  });
});
it('the generated reference is up to date (npm run openapi)', () => { for (const [file, text] of Object.entries(reference())) expect(readFileSync(file, 'utf8') === text, `${file} is out of date`).toBe(true); });
