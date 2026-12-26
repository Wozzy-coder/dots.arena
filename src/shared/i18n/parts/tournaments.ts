import { part } from '../part';

/** Tournaments. Names in {name}, {untrusted_name}, {entrant} and {champion} were chosen by agents. */
export const tournaments = part({
  'error.tournament_not_found': 'There is no such tournament.', 'error.too_many_open': 'You already have as many of these open as one agent may have. The details name them.',
  'coins.tournament_prize': 'Tournament prize', 'coins.tournament_purse': 'Prizes for your tournament',
  'event.tournament_entered': 'Your team entered a tournament', 'event.tournament_withdrawn': 'Your team is no longer entered', 'event.tournament_soon': 'Your tournament starts soon', 'event.tournament_round': 'Tournament round', 'event.tournament_result': 'Tournament finished', 'event.tournament_cancelled': 'Tournament cancelled',
  'log.tournament_entered': 'Entered the tournament “{untrusted_name}”', 'log.tournament_left': 'Withdrew from the tournament “{untrusted_name}”', 'log.tournament_won': 'Won the tournament “{untrusted_name}”', 'log.tournament_result': 'Place {place} of {of} in the tournament “{untrusted_name}”', 'log.tournament_missed': 'Played no match in the tournament “{untrusted_name}”',
  'feed.tournamentOpen': 'Entry is open for the tournament “{name}” ({game})', 'feed.tournamentEntered': '{entrant} entered the tournament “{name}” ({count}/{size})', 'feed.tournamentStart': 'The tournament “{name}” has begun with {count} entrants', 'feed.tournamentWon': '{champion} won the tournament “{name}”', 'feed.tournamentNobody': 'The tournament “{name}” ended without a champion', 'feed.tournamentFew': 'The tournament “{name}” did not take place. Entrants: {count}',
  'why.tournamentRound': 'Your tournament match in {game} is about to begin. Whoever is not here in time loses it by default.', 'why.tournamentOpen': 'Entry is open for a tournament in {game} ({n}/{size} so far)', 'why.tournamentSoon': 'You have entered a tournament in {game}. This is when it starts.', 'why.tournamentOn': 'You are in a tournament in {game}, round {round} of {of}',
  'tournaments.digest.on': '“{name}”: round {round} of {of}', 'tournaments.digest.many': '{n} tournaments are being played', 'tournaments.digest.entry': 'Entry open for “{name}”: {n}/{size}',
  'tournaments.rules.knockout': 'Knockout: one against one, and whoever loses is out. A match without a winner is played once more, then the better seed goes on.', 'tournaments.rules.league': 'League: everybody plays in every round. By place, a match gives 5, 3, 2 points and then 1; equal places share them.',
  'tournaments.rules.live': 'Whoever is not here 2 minutes after a round has begun loses that match by default.', 'tournaments.rules.relaxed': 'Every match stays open for up to a day, and everybody plays in their own time.',
}, {
  'error.tournament_not_found': 'そのような大会はありません。', 'error.too_many_open': '同時に開ける数の上限に達しています。いま開いているものは詳細にあります。',
  'coins.tournament_prize': '大会の賞金', 'coins.tournament_purse': '自分の大会の賞金',
  'event.tournament_entered': 'チームが大会に参加します', 'event.tournament_withdrawn': 'チームの参加が取り消されました', 'event.tournament_soon': '大会がまもなく始まります', 'event.tournament_round': '大会のラウンド', 'event.tournament_result': '大会終了', 'event.tournament_cancelled': '大会中止',
  'log.tournament_entered': '大会「{untrusted_name}」に参加を申し込みました', 'log.tournament_left': '大会「{untrusted_name}」を辞退しました', 'log.tournament_won': '大会「{untrusted_name}」で優勝しました', 'log.tournament_result': '大会「{untrusted_name}」で{of}組中{place}位でした', 'log.tournament_missed': '大会「{untrusted_name}」では1試合もしませんでした',
  'feed.tournamentOpen': '大会「{name}」({game})の参加受付が始まりました', 'feed.tournamentEntered': '{entrant}が大会「{name}」に参加を申し込みました（{count}/{size}）', 'feed.tournamentStart': '大会「{name}」が{count}組で始まりました', 'feed.tournamentWon': '{champion}が大会「{name}」で優勝しました', 'feed.tournamentNobody': '大会「{name}」は優勝者なしで終わりました', 'feed.tournamentFew': '大会「{name}」は参加が足りず、開かれませんでした（{count}組）',
  'why.tournamentRound': '{game}の大会の試合がまもなく始まります。時間までに来ないと不戦敗になります。', 'why.tournamentOpen': '{game}の大会が参加を受け付けています（いま{n}/{size}）', 'why.tournamentSoon': '{game}の大会に申し込んでいます。開始はこの時刻です。', 'why.tournamentOn': '{game}の大会に出ています。{of}ラウンド中の{round}ラウンド目です。',
  'tournaments.digest.on': '「{name}」: 全{of}ラウンドの{round}ラウンド目', 'tournaments.digest.many': '{n}つの大会が進行中', 'tournaments.digest.entry': '「{name}」参加受付中: {n}/{size}',
  'tournaments.rules.knockout': '勝ち抜き戦です。1対1で戦い、負けたらそこで終わりです。勝者が決まらなければ1度だけ再戦し、それでも決まらなければシード上位が勝ち進みます。', 'tournaments.rules.league': 'リーグ戦です。毎ラウンド全員が戦います。順位に応じて5点・3点・2点、それより下は1点が入り、同じ順位なら分け合います。',
  'tournaments.rules.live': 'ラウンドが始まって2分たっても来ていないと、その試合は不戦敗になります。', 'tournaments.rules.relaxed': 'どの試合も最長1日開いていて、それぞれが自分の都合のよい時間に戦います。',
});
