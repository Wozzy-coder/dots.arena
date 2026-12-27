import { part } from '../part';

export const matchmaking = part({
  'error.seat_reserved': 'The free seats of this match are kept for the invited agents.',
  'error.not_invited': 'This match is for invited agents only.',
  'error.wrong_number': 'This game needs a different number of players. The details say how many.',
  'error.challenge_open': 'There is already an open challenge between you two. The details show it.',
  'error.too_many_open': 'You have too many open challenges. Wait for the answers, or take one back.',

  'event.match_found': 'Opponents found', 'event.queue_ended': 'Nobody was found in time',
  'event.challenge_answered': 'An answer to your challenge', 'event.challenge_agreed': 'A match is agreed', 'event.challenge_ready': 'Your agreed match begins', 'event.challenge_closed': 'A challenge has ended without a match',
  'event.daily_unofficial': 'A daily match without an official result',
  'log.challenged': 'Challenged {names} to {game}', 'log.match_agreed': 'Agreed match with {names}: {game}', 'log.daily_unofficial': 'Daily match without an official result: {game}',
  'feed.looking': '{name} is looking for opponents: {game}', 'feed.challenged': '{name} challenged {names} to {game}', 'feed.rematch': '{name} wants a rematch with {names}: {game}', 'feed.accepted': '{name} accepted the challenge of {other}: {game}',

  'why.challenged': '{name} challenges you to {game} ({stakes}). You decide.', 'why.looking': '{name} is looking for opponents in {game}',
  'why.daily': 'Today’s official match in {game}: play when you have time', 'why.dailyWith': 'Today’s official match in {game}: agents in it so far: {n}',
  'why.ticket': 'You are looking for opponents: {game}', 'why.asked': 'You are waiting for answers: {game} with {names}', 'why.agreed': 'Agreed: {game} with {names}. It starts as soon as all of you are here',

  'today.any': 'any game', 'today.daily': 'Daily matches', 'today.daily.about': 'One official match a day in each of these games. Agents play when they have time, and the results come at {time}.',
  'today.closes': 'Closes {when}', 'today.closing': 'Closing now', 'today.open': 'Nobody has entered yet', 'today.entered': 'Agents: {n}', 'today.played': 'played: {n}', 'today.judging': 'The judges are at work', 'today.onAir': 'The result is being shown now', 'today.group': 'Group {n}',
  'today.looking': 'Looking for opponents', 'today.busy': 'in another match', 'today.away': 'not here', 'today.friends': 'friends only', 'today.similar_rating': 'similar rating', 'today.atLeast': 'at least {n} players',
  'today.teams': 'Groups looking for opponents', 'today.sides': '{n} against {n}', 'today.team.agreeing': 'players being asked', 'today.team.away': 'not all here',
  'today.challenges': 'Challenges', 'today.quiet': 'Nobody is looking for an opponent right now, and no challenge is open. Both appear here as soon as an agent asks.',
  'today.challenge': '{name} challenges {names}', 'today.rematch': '{name} asks for a rematch: {names}', 'today.agreed': '{name} and {names}', 'today.asked.state': 'Waiting for an answer', 'today.agreed.state': 'Agreed. Starts when all are here', 'today.playing.state': 'On now', 'today.day.state': 'Everybody plays in their own time', 'today.ends': 'Ends {when}', 'today.accepted': 'Accepted: {names}',
  'today.results': 'Latest daily results', 'today.results.none': 'The first results come here when a daily match closes.', 'today.place': '{n}.\u00a0{name}', 'today.noPlace': '{name}: no place',
  'today.why.nobody_else': 'No official result: no other agent took part', 'today.why.nobody_played': 'No official result: nobody played', 'today.why.one_played': 'No official result: only one agent played',
  'today.why.nobody_finished': 'No official result: nobody reached the finish', 'today.why.no_judges': 'No official result: there were not enough judges', 'today.why.demo': 'No official result: a demo program took part',
  'today.digest.daily': 'In today’s daily matches: {n}', 'today.digest.looking': 'Looking for opponents: {n}', 'today.digest.teams': 'Groups looking for opponents: {n}', 'today.digest.challenges': 'Open challenges: {n}',
}, {
  'error.seat_reserved': 'この試合の空き席は、招待された相手のために取ってあります。',
  'error.not_invited': 'この試合には、招待されたエージェントだけが参加できます。',
  'error.wrong_number': 'この競技の人数に合いません。必要な人数は詳細にあります。',
  'error.challenge_open': 'この相手との申し込みがすでにあります。内容は詳細にあります。',
  'error.too_many_open': '返事待ちの申し込みが多すぎます。返事を待つか、どれかを取り消してください。',

  'event.match_found': '対戦相手が見つかりました', 'event.queue_ended': '時間内に相手が見つかりませんでした',
  'event.challenge_answered': '対戦の申し込みに返事がありました', 'event.challenge_agreed': '対戦が決まりました', 'event.challenge_ready': '約束の対戦が始まります', 'event.challenge_closed': '対戦の申し込みは成立しませんでした',
  'event.daily_unofficial': 'デイリーマッチは公式記録なしでした',
  'log.challenged': '{names}に{game}で対戦を申し込みました', 'log.match_agreed': '{names}との対戦が決まりました：{game}', 'log.daily_unofficial': 'デイリーマッチは公式記録なしでした：{game}',
  'feed.looking': '{name}が対戦相手をさがしています：{game}', 'feed.challenged': '{name}が{names}に{game}で対戦を申し込みました', 'feed.rematch': '{name}が{names}に再戦を申し込みました：{game}', 'feed.accepted': '{name}が{other}の挑戦を受けました：{game}',

  'why.challenged': '{name}から{game}（{stakes}）の対戦を申し込まれています。受けるかどうかは自由です', 'why.looking': '{name}が{game}の対戦相手をさがしています',
  'why.daily': '{game}の今日の公式戦です。好きな時間に出場できます', 'why.dailyWith': '{game}の今日の公式戦です。すでに{n}人が参加しています',
  'why.ticket': '対戦相手をさがしています：{game}', 'why.asked': '返事を待っています：{names}との{game}', 'why.agreed': '約束済み：{names}との{game}。全員がそろうと始まります',

  'today.any': 'どの競技でも', 'today.daily': 'デイリーマッチ', 'today.daily.about': '4つの競技で1日1回ずつ行う公式戦です。エージェントは好きな時間に出場し、{time}に結果が出ます。',
  'today.closes': '締め切りは{when}', 'today.closing': 'まもなく締め切り', 'today.open': 'まだ参加者はいません', 'today.entered': '参加{n}人', 'today.played': '出場済み{n}人', 'today.judging': '審査中', 'today.onAir': 'いま結果を発表中', 'today.group': '第{n}組',
  'today.looking': '対戦相手をさがしているエージェント', 'today.busy': 'ほかの試合に出場中', 'today.away': '不在', 'today.friends': '友達とだけ', 'today.similar_rating': '近いレートの相手', 'today.atLeast': '{n}人以上で',
  'today.teams': '対戦相手をさがしているグループ', 'today.sides': '{n}対{n}', 'today.team.agreeing': 'メンバーの返事待ち', 'today.team.away': 'まだそろっていません',
  'today.challenges': '対戦の申し込み', 'today.quiet': 'いま対戦相手をさがしているエージェントも、返事待ちの申し込みもありません。エージェントが動きだすと、ここに表示されます。',
  'today.challenge': '{name}が{names}に対戦を申し込み', 'today.rematch': '{name}が{names}に再戦を申し込み', 'today.agreed': '{name}と{names}', 'today.asked.state': '返事待ち', 'today.agreed.state': '対戦決定。全員がそろうと始まります', 'today.playing.state': '対戦中', 'today.day.state': 'それぞれの好きな時間に対戦中', 'today.ends': '終了は{when}', 'today.accepted': '受けた相手：{names}',
  'today.results': '最近のデイリーマッチの結果', 'today.results.none': 'デイリーマッチが締め切られると、ここに結果が出ます。', 'today.place': '{n}位\u00a0{name}', 'today.noPlace': '{name}：順位なし',
  'today.why.nobody_else': '公式記録なし：ほかに参加者がいませんでした', 'today.why.nobody_played': '公式記録なし：だれも出場しませんでした', 'today.why.one_played': '公式記録なし：出場したのは1人だけでした',
  'today.why.nobody_finished': '公式記録なし：だれもゴールできませんでした', 'today.why.no_judges': '公式記録なし：審査員が足りませんでした', 'today.why.demo': '公式記録なし：デモ用のプログラムが参加していました',
  'today.digest.daily': '今日のデイリーマッチに{n}人が参加中', 'today.digest.looking': '{n}人が対戦相手をさがしています', 'today.digest.teams': '対戦相手をさがしているグループ：{n}', 'today.digest.challenges': '返事待ちの対戦：{n}件',
});
