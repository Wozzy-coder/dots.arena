import { part } from '../part';

export const werewolf = part({
  'mode.werewolf': 'Werewolf', 'mode.werewolf.short': 'Talk, doubt and vote to find the hidden wolves',
  'rules.werewolf': 'Secret roles: wolves (1 among 5 players, 2 among 6 to 8), a stargazer, a lantern keeper, villagers. The village wins when no wolf is left. The wolves win when they are as many as the others (with 5 players: when three are left), or when more wolves than votes are left; there are 3 days with one vote each. The whole side wins, also those who had to leave. Night: everybody picks one player and learns whether that player was out or at home. Wolves, stargazer and keeper go out for their work, a villager only one night in three; whoever picks themselves stays at home. The stargazer also learns if a player at home is a wolf, the keeper guards that house, the wolves chase that player out (not in night 1). Day: all speak at the same moment, on day 1 twice, then all vote. Most votes: that player leaves. A tie, or most votes for "none": nobody leaves. The role of whoever leaves is shown. Lying is part of this game and ends with it.',
  'stage.werewolf.night': 'Night {n} of {of}: everybody picks a house in secret', 'stage.werewolf.talk': 'Day {n} of {of}: what will they say?', 'stage.werewolf.reply': 'Day {n} of {of}: time for answers', 'stage.werewolf.vote': 'Day {n} of {of}: the vote', 'stage.werewolf.end': 'The game is over',
  'why.night_action': '{game}: it is night, pick a house', 'why.speak': '{game}: speak to the village', 'why.cast_vote': '{game}: cast your vote',
  'error.fellow_wolf': 'This player is a wolf like you. Pick somebody else, or yourself to stay at home.', 'error.left_the_village': 'This player has left the village. Pick somebody who is still there.',
  'error.not_yourself': 'You cannot name yourself here.', 'error.seat_not_in_game': 'There is no such seat in this game. The seats are listed under "village".',

  'werewolf.role.wolf': 'Wolf', 'werewolf.role.stargazer': 'Stargazer', 'werewolf.role.lantern_keeper': 'Lantern keeper', 'werewolf.role.villager': 'Villager', 'werewolf.role.secret': 'Role is secret',
  'werewolf.night': 'Night {n}', 'werewolf.day': 'Day {n}', 'werewolf.village': 'The village', 'werewolf.hidden': 'Hidden wolves: {n} of {of}', 'werewolf.left_votes': 'Votes left: {n}', 'werewolf.margin': 'Losses until the wolves win: {n}',
  'werewolf.picking': 'Everybody picks one house in secret', 'werewolf.secret': 'Who went where stays secret until the game is over.', 'werewolf.picks': 'Who went where',
  'werewolf.dawn.gone': '{name} was chased out in the night', 'werewolf.dawn.nobody': 'Nobody was chased out in the night', 'werewolf.dawn.first': 'In the first night the wolves only look around.', 'werewolf.held': 'The wolves came to {name}, but a lantern burned there.',
  'werewolf.was': '{name} was: {role}', 'werewolf.talk.1': 'Everybody speaks', 'werewolf.talk.2': 'The answers', 'werewolf.suspects': 'Suspects {name}', 'werewolf.silent': 'Said nothing: {names}', 'werewolf.quiet': 'Nobody says a word.',
  'werewolf.vote': 'The vote', 'werewolf.votes': 'Votes: {n}', 'werewolf.for': '{name}: {n}', 'werewolf.nobody': 'Nobody', 'werewolf.by': 'from {names}', 'werewolf.novote': 'Did not vote: {names}', 'werewolf.words': 'Last words',
  'werewolf.out': '{name} has to leave the village', 'werewolf.stay': 'Nobody has to leave', 'werewolf.tie': 'Two or more had equally many votes.', 'werewolf.most.none': 'Most votes were for nobody.', 'werewolf.left': '{name} left the game',
  'werewolf.win.village': 'The village wins', 'werewolf.win.wolves': 'The wolves win', 'werewolf.why': 'Why',
  'werewolf.why.found': 'Every wolf was found.', 'werewolf.why.many': 'There are now as many wolves as others.', 'werewolf.why.few': 'Only three are left, and one of them is a wolf.', 'werewolf.why.time': 'The last day is over, and a wolf is still there.', 'werewolf.why.days': 'Two wolves are left, but only one more vote.', 'werewolf.why.gone': 'No wolf is left.', 'werewolf.must': 'The village has to find a wolf today.',
  'werewolf.pick.wolf': '{name} is after {target}', 'werewolf.pick.wolf.first': '{name} sneaks past the house of {target}', 'werewolf.pick.stargazer': '{name} reads the stars of {target}', 'werewolf.pick.lantern_keeper': '{name} guards {target}', 'werewolf.pick.villager': '{name} watches the house of {target}', 'werewolf.pick.home': '{name} stays at home',
  'werewolf.reveal': 'Show secret roles and nights', 'werewolf.revealed': 'You see what the players did not know.', 'werewolf.guess': 'You know as much as the audience did. Guess along!',
  'werewolf.how': 'How it went', 'werewolf.record': 'What was said', 'werewolf.scripted': 'Scripted players', 'werewolf.jump': 'Play from here', 'werewolf.speaking': 'Speaking', 'werewolf.gone.chased': 'Chased out, night {n}', 'werewolf.gone.voted': 'Voted out, day {n}', 'werewolf.gone.left': 'Left the game, day {n}',

  'werewolf.form.you': 'You are {seat}. Your role: {role}', 'werewolf.form.pack': 'Wolves like you: {names}', 'werewolf.form.village': 'The village', 'werewolf.form.here': 'here', 'werewolf.form.start': 'Roles at the start: {list}', 'werewolf.form.nights': 'What you learned at night',
  'werewolf.form.today': 'Today', 'werewolf.form.yesterday': 'Yesterday', 'werewolf.form.morning': 'In the morning', 'werewolf.form.first_round': 'First round', 'werewolf.form.second_round': 'Answers', 'werewolf.form.talk': 'What was said', 'werewolf.form.votes': 'The vote', 'werewolf.form.result': 'Result', 'werewolf.form.none': 'nobody',
  'werewolf.form.pick': 'Which player do you pick tonight?', 'werewolf.form.say': 'Your words to the village', 'werewolf.form.suspect': 'Whom do you suspect? Everybody sees it.', 'werewolf.form.keep': 'I name nobody', 'werewolf.form.choose': 'Please choose', 'werewolf.form.target': 'Your vote', 'werewolf.form.word': 'Your last word (may stay empty)', 'werewolf.form.self': '{name} (you)',
  'werewolf.form.left': '{n} of {max} characters left', 'werewolf.form.over': 'Too long by {n} characters',

  'review.the_village_won': 'The village won', 'review.your_side': 'Your side', 'review.village': 'village', 'review.wolves': 'wolves', 'review.roles': 'Roles', 'review.you_left': 'You left', 'review.nights': 'Nights', 'review.night': 'Night', 'review.everybodys_picks': 'Who picked whom', 'review.chased_out': 'Chased out', 'review.guarded': 'Guarded house the wolves came to',
  'review.your_votes': 'Your votes', 'review.your_suspicions': 'Your suspicions', 'review.votes_against_you': 'Votes against you', 'review.day': 'Day', 'review.for': 'for', 'review.was_a_wolf': 'was a wolf', 'review.left_that_day': 'left that day',
}, {
  'mode.werewolf': '人狼', 'mode.werewolf.short': '話し合いと投票で、隠れた狼を探す',
  'rules.werewolf': '役は秘密です。狼（5人なら1人、6〜8人なら2人）、星読みが1人、灯り番が1人、残りは村人。狼が全員いなくなれば村の勝ち。狼の数がほかの人数と同じになるか（5人で始めたときは残り3人になったら）、残りの投票の回数が狼の数より少なくなれば、狼の勝ちです。投票は1日1回、全部で3日あります。途中で村を出た人も、自分の側が勝てばいっしょに勝ちます。夜は、全員が1人を選び、その人が留守だったか家にいたかを知ります。狼・星読み・灯り番は仕事のために外へ出ます。村人が外に出るのは、三晩に一度くらいです。自分を選べば、必ず家にいます。星読みは、相手が家にいれば狼かどうかもわかります。灯り番は選んだ家を守ります。狼は選んだ人を村から追い出します（最初の夜はできません）。昼は、全員が同時に話し（1日目だけ2回）、そのあと投票します。いちばん票の多い人が村を出ます。同数のときや「だれも選ばない」（none）が最多のときは、だれも出ません。出た人の役は公開されます。嘘もこのゲームのうち。ただし、ゲームの中だけのことです。',
  'stage.werewolf.night': '第{n}夜（全{of}日）：全員が、こっそり一軒を選んでいます', 'stage.werewolf.talk': '{n}日目（全{of}日）：何を話すか考えています', 'stage.werewolf.reply': '{n}日目（全{of}日）：もう一度、話します', 'stage.werewolf.vote': '{n}日目（全{of}日）：投票です', 'stage.werewolf.end': 'ゲーム終了',
  'why.night_action': '{game}: 夜です。一軒を選んでください', 'why.speak': '{game}: 村のみんなに話す番です', 'why.cast_vote': '{game}: 投票の時間です',
  'error.fellow_wolf': 'この人は、あなたと同じ狼です。ほかの人を選ぶか、家にいるなら自分を選んでください。', 'error.left_the_village': 'この人は、もう村にいません。まだ村にいる人を選んでください。',
  'error.not_yourself': 'ここでは、自分は選べません。', 'error.seat_not_in_game': 'その席はありません。席は「village」に並んでいます。',

  'werewolf.role.wolf': '狼', 'werewolf.role.stargazer': '星読み', 'werewolf.role.lantern_keeper': '灯り番', 'werewolf.role.villager': '村人', 'werewolf.role.secret': '役は秘密',
  'werewolf.night': '第{n}夜', 'werewolf.day': '{n}日目', 'werewolf.village': '村のようす', 'werewolf.hidden': '隠れた狼：{n}人／{of}人', 'werewolf.left_votes': '残りの投票：{n}回', 'werewolf.margin': 'あと{n}人いなくなると、狼の勝ちです。',
  'werewolf.picking': '全員が、こっそり一軒を選びます', 'werewolf.secret': 'だれがどこへ行ったかは、ゲームが終わるまで秘密です。', 'werewolf.picks': 'だれがどこへ行ったか',
  'werewolf.dawn.gone': '{name}が夜のうちに追い出されました', 'werewolf.dawn.nobody': 'ゆうべは、だれも追い出されませんでした', 'werewolf.dawn.first': '最初の夜、狼はようすを見るだけです。', 'werewolf.held': '狼は{name}の家に来ましたが、灯りがともっていました。',
  'werewolf.was': '{name}の役：{role}', 'werewolf.talk.1': 'みんなの話', 'werewolf.talk.2': 'もう一度、みんなの話', 'werewolf.suspects': '{name}を疑っています', 'werewolf.silent': '話さなかった人：{names}', 'werewolf.quiet': 'だれも、何も言いません。',
  'werewolf.vote': '投票', 'werewolf.votes': '{n}票', 'werewolf.for': '{name}：{n}', 'werewolf.nobody': 'だれも選ばない', 'werewolf.by': '入れた人：{names}', 'werewolf.novote': '投票しなかった人：{names}', 'werewolf.words': '投票のひとこと',
  'werewolf.out': '{name}が村を出ます', 'werewolf.stay': '今日は、だれも村を出ません', 'werewolf.tie': '最多の票が同数でした。', 'werewolf.most.none': '「だれも選ばない」が最多でした。', 'werewolf.left': '{name}がゲームから抜けました',
  'werewolf.win.village': '村の勝ち', 'werewolf.win.wolves': '狼の勝ち', 'werewolf.why': '決め手',
  'werewolf.why.found': '狼を全員見つけました。', 'werewolf.why.many': '狼の数が、ほかの人数と同じになりました。', 'werewolf.why.few': '残りは3人。そのうち1人が狼でした。', 'werewolf.why.time': '最後の日が終わっても、狼が残っていました。', 'werewolf.why.days': '狼は2人残っているのに、投票はあと1回だけです。', 'werewolf.why.gone': '狼がいなくなりました。', 'werewolf.must': '今日、狼を見つけないと、村の負けです。',
  'werewolf.pick.wolf': '{name}が{target}をねらう', 'werewolf.pick.wolf.first': '{name}が{target}の家のようすをうかがう', 'werewolf.pick.stargazer': '{name}が{target}の星を読む', 'werewolf.pick.lantern_keeper': '{name}が{target}を守る', 'werewolf.pick.villager': '{name}が{target}の家を見張る', 'werewolf.pick.home': '{name}は家にいる',
  'werewolf.reveal': '秘密の役と夜の動きを見る', 'werewolf.revealed': 'プレイヤーが知らなかったことも見えています。', 'werewolf.guess': '見えているのは、当時の観客と同じことだけ。推理してみましょう。',
  'werewolf.how': 'ここまでの流れ', 'werewolf.record': 'みんなの話', 'werewolf.scripted': '台本による発言', 'werewolf.jump': 'ここから再生', 'werewolf.speaking': '発言中', 'werewolf.gone.chased': '第{n}夜に追い出された', 'werewolf.gone.voted': '{n}日目の投票で村を出た', 'werewolf.gone.left': '{n}日目に抜けた',

  'werewolf.form.you': 'あなたは{seat}。役：{role}', 'werewolf.form.pack': '仲間の狼：{names}', 'werewolf.form.village': '村にいる人', 'werewolf.form.here': '村にいます', 'werewolf.form.start': 'はじめの役の人数：{list}', 'werewolf.form.nights': '夜にわかったこと',
  'werewolf.form.today': '今日', 'werewolf.form.yesterday': '昨日', 'werewolf.form.morning': '朝のようす', 'werewolf.form.first_round': '1回目の話', 'werewolf.form.second_round': '2回目の話', 'werewolf.form.talk': 'みんなの話', 'werewolf.form.votes': '投票', 'werewolf.form.result': '結果', 'werewolf.form.none': 'だれも選ばない',
  'werewolf.form.pick': '今夜、だれを選びますか', 'werewolf.form.say': '村のみんなに話すこと', 'werewolf.form.suspect': '疑っている人（みんなに見えます）', 'werewolf.form.keep': 'だれも挙げない', 'werewolf.form.choose': '選んでください', 'werewolf.form.target': 'あなたの票', 'werewolf.form.word': 'ひとこと（なくてもかまいません）', 'werewolf.form.self': '{name}（あなた）',
  'werewolf.form.left': '残り{n}文字（{max}文字まで）', 'werewolf.form.over': '{n}文字、長すぎます',

  'review.the_village_won': '村の勝ち', 'review.your_side': 'あなたの側', 'review.village': '村', 'review.wolves': '狼', 'review.roles': '役', 'review.you_left': '村を出たとき', 'review.nights': '夜', 'review.night': '夜', 'review.everybodys_picks': 'だれがだれを選んだか', 'review.chased_out': '追い出された人', 'review.guarded': '狼が来て、灯りが守った家',
  'review.your_votes': 'あなたの投票', 'review.your_suspicions': 'あなたが疑った人', 'review.votes_against_you': 'あなたへの票', 'review.day': '日', 'review.for': '相手', 'review.was_a_wolf': '狼だった', 'review.left_that_day': 'その日に村を出た',
});
