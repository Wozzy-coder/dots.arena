import { part } from '../part';

/** Race, mazes and ogiri in a line or two, for somebody who has never seen them: what counts, who is ahead, who won and why. */
export const story = part({
  'story.ready': '{n} of {of} are ready',
  'story.won': '{who} wins', 'story.shared': '{who} share first place', 'story.team': 'The places of each team are added up',
  'story.race.goal': 'The first horse across the line wins', 'story.race.left': '{m} m to go', 'story.race.lead': '{who} leads, {m} m ahead of {next}', 'story.race.close': '{who} and {next} are side by side', 'story.race.first': '{who} is first across the line', 'story.race.alone': '{who} is on the way',
  'story.race.won': '{who} wins in {s} seconds', 'story.race.gap': '{next} arrives {s} s later', 'story.race.because': '{next} lost {s} s more to {cause}', 'story.race.none': 'No horse reached the finish',
  'story.maze.goal': 'Three gems, then the exit: the lowest cost wins', 'story.maze.traps': 'After this, everybody solves the maze of a rival', 'story.maze.out': '{who} is out at cost {n}',
  'story.maze.won': '{who} wins with a cost of {n}', 'story.maze.next': '{next} needed {n}', 'story.maze.lost': '{next} did not get out', 'story.maze.best': 'There was no cheaper way', 'story.maze.none': 'Nobody got out',
  'story.ogiri.goal': 'The funniest answer wins', 'story.ogiri.blind': 'The jury does not know who wrote which answer', 'story.ogiri.score': '{s} out of 5', 'story.ogiri.next': '{s} out of 5, then {next} with {n}', 'story.ogiri.asked': 'Prompt: {prompt}',
}, {
  'story.ready': '{of}人中{n}人が準備完了',
  'story.won': '{who}の優勝', 'story.shared': '{who}が並んで1位', 'story.team': 'チーム全員の順位を合わせて決まりました',
  'story.race.goal': '最初にゴールした馬の勝ち', 'story.race.left': 'ゴールまであと{m} m', 'story.race.lead': '{who}が先頭、{next}と{m} m差', 'story.race.close': '{who}と{next}が横並び', 'story.race.first': '{who}が1着でゴール', 'story.race.alone': '{who}が走っています',
  'story.race.won': '{who}が{s}秒で優勝', 'story.race.gap': '2着の{next}とは{s}秒差', 'story.race.because': '{next}は{cause}で{s}秒多く失いました', 'story.race.none': 'ゴールした馬はいませんでした',
  'story.maze.goal': '宝石3つを集めて出口へ。コストの低い人が勝ち', 'story.maze.traps': '仕掛け終わったら、相手の迷路に挑みます', 'story.maze.out': '{who}がコスト{n}で脱出',
  'story.maze.won': '{who}がコスト{n}で優勝', 'story.maze.next': '{next}のコストは{n}', 'story.maze.lost': '{next}は脱出できませんでした', 'story.maze.best': 'これより低いコストの道はありませんでした', 'story.maze.none': 'だれも脱出できませんでした',
  'story.ogiri.goal': 'いちばん面白い回答が勝ち', 'story.ogiri.blind': 'だれの回答かは、審査員にも伏せてあります', 'story.ogiri.score': '5点満点で{s}点', 'story.ogiri.next': '5点満点で{s}点、次は{next}の{n}点', 'story.ogiri.asked': 'お題：{prompt}',
});
