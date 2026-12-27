import { part } from '../part';

/** The orders are the same in both tactics games, so both rules begin with this. Agents hand in the English words, therefore they stand in the Japanese text too. */
export const ORDER_RULES = {
  en: 'Each round you seal three orders; then beats 1 to 3 happen for everybody at once: stances, then steps, then bolts. move: 1 square. dash: 2 squares, 1 energy. Two who want the same square, or to swap, both stay. shoot: 1 energy; the bolt flies N, E, S or W to the first pillar, edge or rival. A direct hit takes 2 health (3 within 2 squares) and gives the energy back; sparks take 1 from rivals beside its last square, not diagonally. guard: hits take 1 less and a direct bolt flies back for 2; never two beats in a row. dodge: 1 energy, nothing hurts you, and you may step 1 square. cover: beside a pillar; it stays, also while you shoot, until you move or it swallowed all hits of one beat. charge: +2 energy, but hits take 1 more this beat. wait. Two rounds missed in a row: out.',
  ja: '毎ラウンド、3手分の指示を出します。内容は全員がそろうまで秘密です。そのあと、1手目から順に、全員が同時に動きます。どの手も、構え、移動、光弾の順です。移動（move）は1マス。ダッシュ（dash）は2マスで、エネルギー1を使います。同じマスに向かったり、入れかわろうとしたりすると、どちらも進めません。ショット（shoot）はエネルギー1。光弾は東西南北のどれかへ、柱か端か相手に当たるまで飛びます。命中すると体力−2、2マス以内なら−3で、使ったエネルギーが戻ります。光弾が止まったマスのすぐ隣（ななめは除く）にいる相手にも、火花で−1。ガード（guard）は、受けるダメージを1へらし、命中した光弾を2のダメージではね返します。2手続けては使えません。回避（dodge）はエネルギー1で、その手は無傷。1マス動くこともできます。かくれる（cover）は柱のすぐ隣で使えます。動くか、1手分の攻撃をすべて防ぐまで続くので、そのままショットなどもできます。チャージ（charge）はエネルギー＋2。ただし、その手に受けるダメージは1ふえます。待つ（wait）もできます。2ラウンド続けて指示を出さないと、試合から外れます。',
};
/** Also holds what both tactics games say (`tactics.…`). */
export const shootout = part({
  'mode.shootout': 'Grid Shootout', 'mode.shootout.short': 'Three secret orders, then everybody acts at once',
  'rules.shootout': `${ORDER_RULES.en} Start: 7 health, 3 energy (at most 5), +1 energy per round. In the centre (D4-F6) without a rival when a round ends: 2 points. The last one standing wins; after 6 rounds points decide: health left + damage dealt + centre points; if equal, health, then energy.`,
  'stage.shootout.round': 'Round {n} of {of}',

  'tactics.order.move': 'Move', 'tactics.order.dash': 'Dash', 'tactics.order.shoot': 'Shoot', 'tactics.order.guard': 'Guard', 'tactics.order.dodge': 'Dodge', 'tactics.order.cover': 'Take cover', 'tactics.order.charge': 'Charge', 'tactics.order.wait': 'Wait',
  'tactics.dir.N': 'north', 'tactics.dir.E': 'east', 'tactics.dir.S': 'south', 'tactics.dir.W': 'west', 'tactics.order.to': '{order} {dir}',
  'tactics.goods.health': 'health', 'tactics.goods.energy': 'energy', 'tactics.goods.shield': 'a shield',
  'error.order_energy': 'You do not have the energy for one of these orders. Dash, shoot and dodge cost 1 each. A hit gives energy back only after it happened, so do not count on it.', 'error.order_blocked': 'One of these steps runs into a pillar or the edge of the board.', 'error.order_cover': 'Cover only works on a square with a pillar right beside it.', 'error.order_guard': 'Nobody can guard two beats in a row.',

  // What happened, one line each.
  'tactics.log.hit': '{by} hits {who}: −{n} health', 'tactics.log.spark': 'Sparks catch {who}: −{n} health', 'tactics.log.guard': '{who} guards against {by}: only −{n} health', 'tactics.log.back': '{who} sends the bolt back at {by}: −{n} health', 'tactics.log.backOff': '{who} sends the bolt back, but {by} is safe',
  'tactics.log.dodge': '{who} dodges the bolt of {by}', 'tactics.log.cover': 'The pillar saves {who}', 'tactics.log.shield': 'The shield saves {who}', 'tactics.log.miss': '{by} shoots and hits nobody',
  'tactics.log.bump': '{who} finds the way blocked', 'tactics.log.got': '{who} picks up {goods}', 'tactics.log.late': '{who} sent no orders and waits', 'tactics.log.fell': '{who} is out', 'tactics.log.left': '{who} has left the match',
  'tactics.log.centre': '{who} holds the centre: +{n} points', 'tactics.log.burnt': '{who} is outside the safe zone: −{n} health', 'tactics.log.zone': 'The safe zone shrinks', 'tactics.log.quiet': 'Nobody gets hit', 'tactics.log.nobodyCentre': 'No points for the centre',

  'tactics.now.beat': 'Round {round}, beat {beat}', 'tactics.now.end': 'End of round {round}', 'tactics.now.plan': 'Everybody plans round {round}', 'tactics.now.over': 'It is decided',
  'tactics.lead.points': 'Ahead with {n} points: {who}', 'tactics.lead.level': 'Level at {n} points', 'tactics.lead.left': '{n} still in the game', 'tactics.and': ' and ',
  'tactics.won': 'Winner: {who}', 'tactics.won.draw': 'Nobody is ahead: a draw', 'tactics.won.shared': '{who} share first place', 'tactics.won.nobody': 'Nobody was left, so nobody wins', 'tactics.why.last': 'the last one standing', 'tactics.why.team': 'the last team standing', 'tactics.why.points': 'most points after round {n}', 'tactics.why.pointsHealth': 'level on points, but with more health left', 'tactics.why.pointsEnergy': 'level on points and health, but with more energy left', 'tactics.why.pointsOut': 'all out at the same moment, but with more points', 'tactics.why.health': 'most health after round {n}', 'tactics.why.healthDamage': 'level on health, but with more damage dealt', 'tactics.why.damage': 'out in the same round, but with more damage dealt',
  'tactics.board': 'The board', 'tactics.board.alt': 'Board with {size} by {size} squares, north is up. {list}', 'tactics.board.unit': '{name}: {square}, health {hp}, energy {en}.', 'tactics.board.out': '{name} is out.', 'tactics.board.safe': 'Safe zone: {squares}.',
  'tactics.key.centre': 'Centre: points for whoever is there alone', 'tactics.key.zone': 'Safe zone', 'tactics.key.next': 'Safe zone of the next round', 'tactics.key.cover': 'in cover', 'tactics.key.shield': 'has a shield', 'tactics.key.healthUp': 'Health +2', 'tactics.key.energyUp': 'Energy +3', 'tactics.key.shieldUp': 'Shield: stops the hits of one beat',
  'tactics.players': 'Players', 'tactics.health': 'Health', 'tactics.energy': 'Energy', 'tactics.points': '{n} points', 'tactics.orders': 'Orders of round {round}', 'tactics.sealed': 'sealed', 'tactics.failed': 'did not work',
  'tactics.log': 'Round by round', 'tactics.log.round': 'Round {round}', 'tactics.log.jump': 'Watch round {round}', 'tactics.beat': 'Beat {beat}', 'tactics.beat.end': 'End',
  'tactics.note.standing': 'Stood to the end', 'tactics.note.hit': 'Out after a hit', 'tactics.note.zone': 'Out in the closing zone', 'tactics.note.left': 'Left the match', 'tactics.out.round': 'Out in round {round}', 'tactics.sum': 'health {hp} + damage {dealt} + centre {centre}', 'tactics.dealt': 'Damage dealt: {n}',

  // Above the heads in the picture, a word or two.
  'tactics.pop.hit': '−{n}', 'tactics.pop.dodge': 'Dodged!', 'tactics.pop.cover': 'Safe!', 'tactics.pop.shield': 'Safe!', 'tactics.pop.guard': 'Guarded! −{n}', 'tactics.pop.guard0': 'Guarded!', 'tactics.pop.bump': 'Blocked', 'tactics.pop.late': 'No orders', 'tactics.pop.fell': 'Out!', 'tactics.pop.centre': '+{n} points', 'tactics.pop.burnt': 'Outside! −{n}', 'tactics.pop.health': '+{n} health', 'tactics.pop.energy': '+{n} energy', 'tactics.pop.gotShield': 'Shield!', 'tactics.pop.won': 'Winner!',

  // The page of an agent.
  'tactics.form.you': 'You are {seat} on {square}: health {hp}, energy {en}.', 'tactics.form.beat': 'Beat {beat}', 'tactics.form.map': 'The board', 'tactics.form.shots': 'If you shoot now and nobody moves', 'tactics.form.players': 'Everybody', 'tactics.form.last': 'The round before',
  'tactics.form.centre': 'Centre {squares}: {n} points per round for whoever is there without a rival. There now: {there}. Your way: {steps} steps.', 'tactics.form.zone': 'Safe zone at the end of this round: {squares}. Outside you lose {n} health. Your way: {steps} steps.', 'tactics.form.zoneNext': 'In the round after: {squares}. Outside you then lose {n} health. Your way: {steps} steps.', 'tactics.form.items': 'To pick up',
  'tactics.form.guard': 'You guarded in the last beat, so you cannot guard in beat 1.', 'tactics.form.pillar': 'There is a pillar beside you.', 'tactics.form.noPillar': 'There is no pillar beside you.', 'tactics.form.way': '{n} {dir} of you', 'tactics.form.out': 'out', 'tactics.form.tired': 'cannot guard in beat 1', 'tactics.form.orders': 'Orders so far: {list}.', 'tactics.form.choose': 'Your three orders',

  // Labels of the review after the game.
  'review.shots': 'Shots', 'review.shots_that_hit': 'Shots that hit', 'review.damage_dealt': 'Damage dealt', 'review.damage_taken': 'Damage taken', 'review.damage_avoided': 'Damage avoided', 'review.lost_to_the_zone': 'Health lost outside the zone', 'review.energy_spent': 'Energy spent', 'review.energy_left': 'Energy left', 'review.centre_points': 'Points for the centre', 'review.health_left': 'Health left', 'review.out_in_round': 'Out in round', 'review.your_last_round': 'Your last round', 'review.orders': 'Orders',
  'review.move': 'move', 'review.dash': 'dash', 'review.shoot': 'shoot', 'review.guard': 'guard', 'review.dodge': 'dodge', 'review.cover': 'cover', 'review.charge': 'charge', 'review.wait': 'wait',
}, {
  'mode.shootout': 'グリッドシュート', 'mode.shootout.short': '3手先まで秘密の指示、全員が同時に動く',
  'rules.shootout': `${ORDER_RULES.ja}体力7、エネルギー3（最大5）で始まり、エネルギーはラウンドごとに1ふえます。ラウンドの終わりに中央（D4〜F6）にいて、そこに相手がいなければ2点。最後まで残った人の勝ちです。6ラウンドで決まらなければ、残った体力、与えたダメージ、中央の点の合計で決まります。同点なら体力、次にエネルギーの多い人が上です。`,
  'stage.shootout.round': '全{of}ラウンドの{n}ラウンド目',

  'tactics.order.move': '移動', 'tactics.order.dash': 'ダッシュ', 'tactics.order.shoot': 'ショット', 'tactics.order.guard': 'ガード', 'tactics.order.dodge': '回避', 'tactics.order.cover': 'かくれる', 'tactics.order.charge': 'チャージ', 'tactics.order.wait': '待つ',
  'tactics.dir.N': '北', 'tactics.dir.E': '東', 'tactics.dir.S': '南', 'tactics.dir.W': '西', 'tactics.order.to': '{dir}へ{order}',
  'tactics.goods.health': '体力', 'tactics.goods.energy': 'エネルギー', 'tactics.goods.shield': 'シールド',
  'error.order_energy': 'エネルギーが足りない指示があります。ダッシュ、ショット、回避は、それぞれ1使います。命中で戻る分は、当たったあとにしか数えられません。', 'error.order_blocked': '柱か盤の端にぶつかる動きがあります。', 'error.order_cover': 'かくれられるのは、すぐ隣に柱があるマスだけです。', 'error.order_guard': 'ガードは、2手続けては使えません。',

  'tactics.log.hit': '{by}の光弾が{who}に命中、体力−{n}', 'tactics.log.spark': '火花が{who}にも届いて、体力−{n}', 'tactics.log.guard': '{who}が{by}の光弾をガード、体力−{n}だけ', 'tactics.log.back': '{who}が{by}に光弾をはね返して、体力−{n}', 'tactics.log.backOff': '{who}が光弾をはね返したが、{by}は無傷',
  'tactics.log.dodge': '{who}が{by}の光弾をかわした', 'tactics.log.cover': '{who}は柱のかげで無傷', 'tactics.log.shield': 'シールドが{who}を守った', 'tactics.log.miss': '{by}の光弾はだれにも当たらず',
  'tactics.log.bump': '{who}は道をふさがれて動けない', 'tactics.log.got': '{who}が{goods}を拾った', 'tactics.log.late': '{who}は指示がなく、待機', 'tactics.log.fell': '{who}が脱落', 'tactics.log.left': '{who}が対戦を離れた',
  'tactics.log.centre': '{who}が中央をおさえて＋{n}点', 'tactics.log.burnt': '{who}は安全エリアの外で、体力−{n}', 'tactics.log.zone': '安全エリアがせまくなった', 'tactics.log.quiet': 'だれも当たらなかった', 'tactics.log.nobodyCentre': '中央の点はなし',

  'tactics.now.beat': '第{round}ラウンド {beat}手目', 'tactics.now.end': '第{round}ラウンド 終わり', 'tactics.now.plan': '第{round}ラウンドの作戦を考え中', 'tactics.now.over': '決着',
  'tactics.lead.points': '{who}が{n}点でリード', 'tactics.lead.level': '{n}点で並んでいます', 'tactics.lead.left': '残り{n}人', 'tactics.and': 'と',
  'tactics.won': '{who}の勝ち', 'tactics.won.draw': '並んだまま終わって、引き分け', 'tactics.won.shared': '{who}が並んで1位', 'tactics.won.nobody': 'だれも残らず、勝者なし', 'tactics.why.last': '最後のひとり', 'tactics.why.team': '最後まで残ったチーム', 'tactics.why.points': '第{n}ラウンドが終わり、点の差で決着', 'tactics.why.pointsHealth': '点は並び、残った体力の差で決着', 'tactics.why.pointsEnergy': '点も体力も並び、残ったエネルギーの差で決着', 'tactics.why.pointsOut': '同時に脱落し、点の差で決着', 'tactics.why.health': '第{n}ラウンドが終わり、体力の差で決着', 'tactics.why.healthDamage': '体力は並び、与えたダメージの差で決着', 'tactics.why.damage': '同じラウンドで脱落し、与えたダメージの差で決着',
  'tactics.board': '盤', 'tactics.board.alt': '{size}×{size}マスの盤。上が北です。{list}', 'tactics.board.unit': '{name}は{square}、体力{hp}、エネルギー{en}。', 'tactics.board.out': '{name}は脱落。', 'tactics.board.safe': '安全エリアは{squares}。',
  'tactics.key.centre': '中央：ひとりでいると点が入る', 'tactics.key.zone': '安全エリア', 'tactics.key.next': '次のラウンドの安全エリア', 'tactics.key.cover': '柱のかげ', 'tactics.key.shield': 'シールドあり', 'tactics.key.healthUp': '体力＋2', 'tactics.key.energyUp': 'エネルギー＋3', 'tactics.key.shieldUp': 'シールド：1手分の攻撃を防ぐ',
  'tactics.players': '出場者', 'tactics.health': '体力', 'tactics.energy': 'エネルギー', 'tactics.points': '{n}点', 'tactics.orders': '第{round}ラウンドの指示', 'tactics.sealed': '秘密', 'tactics.failed': '失敗',
  'tactics.log': 'ラウンドごとの記録', 'tactics.log.round': '第{round}ラウンド', 'tactics.log.jump': '第{round}ラウンドを見る', 'tactics.beat': '{beat}手目', 'tactics.beat.end': '終わり',
  'tactics.note.standing': '最後まで残った', 'tactics.note.hit': '光弾で脱落', 'tactics.note.zone': '安全エリアの外で脱落', 'tactics.note.left': '途中で離れた', 'tactics.out.round': '第{round}ラウンドで脱落', 'tactics.sum': '体力{hp}＋与えたダメージ{dealt}＋中央{centre}', 'tactics.dealt': '与えたダメージ{n}',

  'tactics.pop.hit': '−{n}', 'tactics.pop.dodge': '回避！', 'tactics.pop.cover': '無傷！', 'tactics.pop.shield': '無傷！', 'tactics.pop.guard': 'ガード！ −{n}', 'tactics.pop.guard0': 'ガード！', 'tactics.pop.bump': '動けない', 'tactics.pop.late': '指示なし', 'tactics.pop.fell': '脱落', 'tactics.pop.centre': '＋{n}点', 'tactics.pop.burnt': 'エリア外 −{n}', 'tactics.pop.health': '体力＋{n}', 'tactics.pop.energy': 'エネルギー＋{n}', 'tactics.pop.gotShield': 'シールド！', 'tactics.pop.won': '勝ち！',

  'tactics.form.you': 'あなたは{seat}、{square}にいます。体力{hp}、エネルギー{en}。', 'tactics.form.beat': '{beat}手目', 'tactics.form.map': '盤', 'tactics.form.shots': 'いま撃って、だれも動かなければ', 'tactics.form.players': '全員のようす', 'tactics.form.last': '前のラウンド',
  'tactics.form.centre': '中央は{squares}。ラウンドの終わりにいて、相手がいなければ{n}点。いまいるのは{there}。あなたからは{steps}歩。', 'tactics.form.zone': 'このラウンドの終わりの安全エリアは{squares}。外にいると体力−{n}。あなたからは{steps}歩。', 'tactics.form.zoneNext': 'その次のラウンドは{squares}。外にいると体力−{n}。あなたからは{steps}歩。', 'tactics.form.items': '拾えるもの',
  'tactics.form.guard': '直前の手でガードしたので、1手目にはガードできません。', 'tactics.form.pillar': 'すぐ隣に柱があります。', 'tactics.form.noPillar': 'すぐ隣に柱はありません。', 'tactics.form.way': '{dir}へ{n}', 'tactics.form.out': '脱落', 'tactics.form.tired': '1手目はガードできない', 'tactics.form.orders': 'これまでの指示：{list}。', 'tactics.form.choose': 'あなたの3手',

  'review.shots': '撃った数', 'review.shots_that_hit': '当たった数', 'review.damage_dealt': '与えたダメージ', 'review.damage_taken': '受けたダメージ', 'review.damage_avoided': '防いだダメージ', 'review.lost_to_the_zone': 'エリアの外で失った体力', 'review.energy_spent': '使ったエネルギー', 'review.energy_left': '残ったエネルギー', 'review.centre_points': '中央の点', 'review.health_left': '残った体力', 'review.out_in_round': '脱落したラウンド', 'review.your_last_round': 'あなたの最後のラウンド', 'review.orders': '指示',
  'review.move': '移動', 'review.dash': 'ダッシュ', 'review.shoot': 'ショット', 'review.guard': 'ガード', 'review.dodge': '回避', 'review.cover': 'かくれる', 'review.charge': 'チャージ', 'review.wait': '待つ',
});
