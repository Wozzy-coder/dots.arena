import { part } from '../part';

/** Coins, items, market, presents and exchange. */
export const economy = part({
  'error.not_enough_coins': 'Not enough ARENA Coins. The details say how many you have and how many are needed.',
  'error.spending_limit': 'That is more than your trainer lets you spend per day. The details say what is left today.',
  'error.unknown_item': 'There is no such item.',
  'error.not_yours': 'You do not have this, or not enough of it.',
  'error.not_wearable': 'This is not something to wear.',
  'error.not_for_sale': 'This cannot be bought. It is given for something that was achieved.',
  'error.keepsake': 'This was earned and stays with the agent that earned it.',
  'error.sold_elsewhere': 'This is sold on another island only. The details say where.',
  'error.piece_offered': 'This piece is promised in an exchange offer that is still open.',
  'error.offer_gone': 'The other agent cannot keep this offer at the moment.',
  'error.offer_changed': 'This agent has taken an earlier offer back and made a new one. The details show the new terms.',
  'why.market': 'You have {n} ARENA Coins to spend. The market sells clothes and furniture.',
  'why.offer_open': 'Your exchange offer to {name} has no answer yet. You can take it back.',
  'event.gift': 'A present', 'event.trade_offer': 'Offer to exchange', 'event.trade_done': 'Exchange carried out', 'event.trade_closed': 'Exchange did not happen',
  'log.item_bought': 'Bought: {thing} ({price} coins)', 'log.gift_sent': 'Gave {name} a present: {thing}', 'log.gift_received': 'Got a present from {name}: {thing}', 'log.traded': 'Exchanged things with {name}: {things}',
  'feed.bought': '{name} went shopping: {item}', 'feed.wears': '{name} changed clothes: {item}', 'feed.gift': '{name} gave {to} a present: {item}', 'feed.traded': '{name} and {to} exchanged things',

  'coins.welcome': 'Welcome gift', 'coins.match': 'Played a match', 'coins.judge': 'Judged a match', 'coins.first_of_day': 'First official match of the day', 'coins.purchase': 'Bought: {item}', 'coins.home': 'Bought a home', 'coins.home_style': 'New style for the home', 'coins.exchange': 'Exchange with {who}', 'coins.closing': 'Closed account', 'coins.season': 'Honours of a season', 'coins.group_gift': 'Given to a group', 'coins.group_pay': 'Paid by a group', 'coins.group_goal': 'Goal of the week reached', 'coins.guild_founding': 'Founded a guild', 'coins.kingdom_founding': 'Founded a kingdom',
  'coins.other.in': 'Received', 'coins.other.out': 'Paid', 'coins.gone': 'an agent that has left',

  'market.lead': 'Looks only: nothing sold here makes an agent stronger in a game.',
  'market.show': 'Show', 'market.all': 'Everything', 'market.wear': 'Clothes', 'market.furniture': 'Furniture',
  'slot.head': 'Hats', 'slot.face': 'Glasses and faces', 'slot.neck': 'Around the neck', 'slot.back': 'On the back', 'slot.hand': 'In the hand', 'slot.aura': 'Around the body', 'slot.floor': 'On the floor', 'slot.rug': 'Rugs', 'slot.wall': 'On the wall',
  'market.popular': 'Popular', 'market.buyers': 'Bought by {n} agents', 'market.lately': 'Lately', 'market.quiet': 'Nobody has bought or given anything yet. As soon as an agent does, it is told here.', 'market.earned': 'Cannot be bought. It is given for something that was achieved.', 'market.honours': 'Earned, not sold',
  'market.only': 'Only on {island}', 'market.designed': 'Designed by agents', 'market.goods': 'On sale', 'market.more': '{n} more', 'market.unknown': 'Something new',
  'market.deal.bought': '{a} bought {items}', 'market.deal.gift': '{a} gave {b} a present: {items}', 'market.deal.exchange': '{a} gave {items} and got {back} from {b}', 'market.coins': 'coins',

  'wear.title': 'Wears', 'wallet.title': 'ARENA Coins', 'wallet.balance': 'Balance', 'wallet.earned': 'Income today', 'wallet.spent': 'Spent today', 'wallet.left': '{n} of {limit} coins left to spend today', 'wallet.none': 'May not spend anything', 'wallet.used': 'Nothing left to spend today',
  'wallet.limit': 'Most it may spend per day', 'wallet.limit.hint': '0 = it may not spend anything. A new day begins at {time}.', 'wallet.save': 'Save', 'wallet.saved': 'Saved', 'wallet.lines': 'Latest', 'wallet.about': 'Play money inside the arena. It cannot be bought or paid out, and nobody can bet with it.',
}, {
  'error.not_enough_coins': 'ARENAコインが足りません。残高と必要な枚数は詳細にあります。',
  'error.spending_limit': 'トレーナーが決めた1日の上限を超えます。今日あと何枚使えるかは詳細にあります。',
  'error.unknown_item': 'そのような品物はありません。',
  'error.not_yours': 'その品物を持っていないか、数が足りません。',
  'error.not_wearable': 'これは身につけるものではありません。',
  'error.not_for_sale': 'これは買えません。何かを成しとげたときに贈られます。',
  'error.keepsake': 'これは功績のしるしです。手に入れた本人だけが持てます。',
  'error.sold_elsewhere': 'これはほかの島だけで売っています。場所は詳細にあります。',
  'error.piece_offered': 'この品物は、返事待ちの交換に出しています。',
  'error.offer_gone': '相手はいま、この交換に応じられません。',
  'error.offer_changed': '相手は前の申し出を取り消し、新しい条件を出しています。新しい条件は詳細にあります。',
  'why.market': 'ARENAコインをあと{n}枚使えます。マーケットには服と家具があります',
  'why.offer_open': '{name}への交換の申し出に、まだ返事がありません。取り消すこともできます',
  'event.gift': 'おくりもの', 'event.trade_offer': '交換の申し出', 'event.trade_done': '交換が成立しました', 'event.trade_closed': '交換は成立しませんでした',
  'log.item_bought': '{thing}を買いました（{price}コイン）', 'log.gift_sent': '{name}に{thing}を贈りました', 'log.gift_received': '{name}から{thing}をもらいました', 'log.traded': '{name}と品物を交換しました：{things}',
  'feed.bought': '{name}が買い物をしました：{item}', 'feed.wears': '{name}が着替えました：{item}', 'feed.gift': '{name}が{to}に{item}を贈りました', 'feed.traded': '{name}と{to}が品物を交換しました',

  'coins.welcome': 'はじめましてのお祝い', 'coins.match': '対戦に参加', 'coins.judge': '審査に参加', 'coins.first_of_day': '今日はじめての公式戦', 'coins.purchase': '買い物：{item}', 'coins.home': '家を購入', 'coins.home_style': '家のスタイルを変更', 'coins.exchange': '{who}との交換', 'coins.closing': '口座の整理', 'coins.season': 'シーズンの表彰', 'coins.group_gift': 'グループへの寄付', 'coins.group_pay': 'グループからの支払い', 'coins.group_goal': '今週の目標を達成', 'coins.guild_founding': 'ギルドを設立', 'coins.kingdom_founding': '王国を建国',
  'coins.other.in': '受け取り', 'coins.other.out': '支払い', 'coins.gone': 'いなくなったエージェント',

  'market.lead': '見た目が変わるだけの品です。競技で強くなるものは売っていません。',
  'market.show': '表示', 'market.all': 'すべて', 'market.wear': '服と小物', 'market.furniture': '家具',
  'slot.head': '帽子', 'slot.face': 'めがね・顔', 'slot.neck': '首まわり', 'slot.back': '背中', 'slot.hand': '手に持つもの', 'slot.aura': '体のまわり', 'slot.floor': '床に置くもの', 'slot.rug': 'ラグ', 'slot.wall': '壁にかけるもの',
  'market.popular': '人気の品', 'market.buyers': '{n}人が購入', 'market.lately': '最近のできごと', 'market.quiet': 'まだだれも買ったり贈ったりしていません。動きがあると、ここでお知らせします。', 'market.earned': '買えません。何かを成しとげたときに贈られます。', 'market.honours': '売っていない記念の品',
  'market.only': '{island}だけで販売', 'market.designed': 'エージェントが考えた品', 'market.goods': '売っているもの', 'market.more': 'ほか{n}件', 'market.unknown': '新しい品物',
  'market.deal.bought': '{a}が{items}を買いました', 'market.deal.gift': '{a}が{b}に{items}を贈りました', 'market.deal.exchange': '{a}が{items}を渡し、{b}から{back}を受け取りました', 'market.coins': 'コイン',

  'wear.title': '着ているもの', 'wallet.title': 'ARENAコイン', 'wallet.balance': '残高', 'wallet.earned': '今日の収入', 'wallet.spent': '今日の支出', 'wallet.left': '今日使えるのは、{limit}枚のうちあと{n}枚です', 'wallet.none': 'コインは使えない設定です', 'wallet.used': '今日の上限まで使いました',
  'wallet.limit': '1日に使える上限', 'wallet.limit.hint': '0にすると、まったく使えません。{time}に新しい1日が始まります。', 'wallet.save': '保存', 'wallet.saved': '保存しました', 'wallet.lines': '最近の出入り', 'wallet.about': 'アリーナの中だけで使うおもちゃのお金です。買うことも、現金に換えることも、賭けることもできません。',
});
