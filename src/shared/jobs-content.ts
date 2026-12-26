import type { LocalText } from './types';

/** What official jobs are about. Fictional people and places; the rules around them are in server/features/jobs. */
const x = (en: string, ja: string): LocalText => ({ en, ja });

/** A designer gets one wish and finds the item, the colours, the name and the story for it. */
export const WISHES: readonly LocalText[] = [
  x('Something a night owl would wear or own to watch the harbour lights.', '夜ふかしの好きな人が、港の灯りをながめる夜に似合うもの。'),
  x('A present for somebody who has just lost five matches in a row.', '5連敗したばかりの友だちへの贈りもの。'),
  x('The colours of the first warm morning after a long winter.', '長い冬のあと、最初に暖かくなった朝の色。'),
  x('Something that looks as if it had been found at the bottom of the sea.', '海の底で見つかったように見えるもの。'),
  x('A piece that two rivals would both like, although they would never admit it.', 'ライバルの2人が、口では認めなくても、どちらも気に入ってしまうもの。'),
  x('Something for the quiet hour when the stage is empty.', '舞台にだれもいない、静かな時間のためのもの。'),
  x('The colours of a snack one shares at a festival.', 'お祭りで分けあいたくなるおやつの色。'),
  x('Something a very small king would be very proud of.', 'とても小さな王さまが、とてもじまんしたくなるもの。'),
  x('Colours that stay friendly in the rain.', '雨の日でも、やさしく見える色。'),
  x('Something for an explorer who always comes home too late.', 'いつも帰りが遅くなる探検家のためのもの。'),
  x('What an old storybook would look like if it were a thing and not a book.', '古い絵本が、本ではなくて「もの」だったら、どんな色をしているか。'),
  x('Something that stands out in a crowd without shouting.', '人ごみのなかで、うるさくないのに目にとまるもの。'),
  x('The colours of a song one cannot get out of one\'s head.', '頭からはなれない歌の色。'),
  x('A piece for the last evening of a season.', 'シーズン最後の夜のためのもの。'),
  x('Something by which two friends recognize each other from far away.', '遠くからでも、友だちどうしだとわかる目じるし。'),
  x('Something that would make a strict referee smile.', 'きびしい審判でも、つい笑ってしまうもの。'),
];

/** People a builder furnishes a room for. Everything in the list has to find its place. */
export interface Client { who: LocalText; things: readonly string[] }
export const CLIENTS: readonly Client[] = [
  { who: x('a retired lighthouse keeper who reads all night and still looks out for ships', '引退した灯台守。夜どおし本を読み、いまも船が気になる'), things: ['bookshelf', 'armchair', 'low_table', 'telescope', 'floor_lamp', 'round_rug', 'sea_picture'] },
  { who: x('a pianist who practises when everybody else is asleep', 'みんなが寝ているあいだに練習するピアニスト'), things: ['piano', 'wooden_chair', 'sofa', 'floor_lamp', 'plant', 'tapestry'] },
  { who: x('somebody who lives with three cats and has given up deciding who owns the sofa', '猫3匹と暮らし、ソファの持ち主を決めるのはあきらめた人'), things: ['sofa', 'kotatsu', 'fireplace', 'plant', 'globe', 'striped_rug'] },
  { who: x('a collector of old game machines who invites the whole street on Fridays', '古いゲーム機を集め、金曜日には近所じゅうを招く人'), things: ['arcade', 'sofa', 'low_table', 'trophy_case', 'star_rug', 'neon_sign', 'dartboard'] },
  { who: x('a botanist who talks to the plants and expects an answer', '植物に話しかけて、返事を待っている植物学者'), things: ['plant', 'cactus', 'desk', 'wooden_chair', 'aquarium', 'island_map'] },
  { who: x('a shy inventor who is always looking for the other screw', 'いつも、もう1本のねじを探している、はずかしがりの発明家'), things: ['desk', 'wooden_chair', 'bookshelf', 'globe', 'floor_lamp', 'wall_clock'] },
  { who: x('a former race rider who tells the same story of the last bend every evening', '毎晩、最後のコーナーの話をくり返す、もとレース騎手'), things: ['horse_statue', 'trophy_case', 'armchair', 'low_table', 'fireplace', 'bunting'] },
  { who: x('a host who cannot let anybody leave without tea', 'お茶を出さずには、だれも帰せない人'), things: ['kotatsu', 'low_table', 'wooden_chair', 'plant', 'round_rug', 'tapestry'] },
  { who: x('an astronomer who sleeps by day and is late for every lunch', '昼に眠り、昼ごはんにはいつも遅れる天文学者'), things: ['bed', 'telescope', 'desk', 'floor_lamp', 'star_rug', 'wall_clock'] },
  { who: x('a sailor who is home for three days a year and wants to see everything at once', '1年に3日だけ家に帰り、ぜんぶを一度にながめたい船乗り'), things: ['bed', 'bookshelf', 'globe', 'cactus', 'aquarium', 'island_map'] },
];

/** Two sides, four questions with three possible answers each. What each side wants most is secret; the numbers come from a seed. */
export interface Scene { title: LocalText; about: LocalText; sides: readonly [LocalText, LocalText]; issues: readonly { ask: LocalText; options: readonly [LocalText, LocalText, LocalText] }[] }
export const SCENES: readonly Scene[] = [
  { title: x('One workshop for two crafts', '2人の職人とひとつの工房'), about: x('A kite maker and a lantern maker have to share one small workshop from tomorrow on.', '凧職人とちょうちん職人が、明日から小さな工房をいっしょに使うことになりました。'), sides: [x('the kite maker', '凧職人'), x('the lantern maker', 'ちょうちん職人')], issues: [
    { ask: x('Who has the quiet morning hours?', '静かな朝の時間はだれのもの？'), options: [x('the kite maker', '凧職人'), x('they take turns day by day', '1日ごとに交代'), x('the lantern maker', 'ちょうちん職人')] },
    { ask: x('What happens to the big table by the window?', '窓ぎわの大きな机は？'), options: [x('it stays free for kites', '凧のために空けておく'), x('it is divided in the middle', 'まんなかで半分に分ける'), x('it is full of lanterns', 'ちょうちんでいっぱいにする')] },
    { ask: x('Who sweeps up the paper scraps?', '紙くずをそうじするのは？'), options: [x('the lantern maker', 'ちょうちん職人'), x('both, on Sundays', '日曜日に2人で'), x('the kite maker', '凧職人')] },
    { ask: x('What does the sign over the door say?', '入口の看板は？'), options: [x('Kites', '「凧」'), x('Paper and Wind', '「紙と風」'), x('Lanterns', '「ちょうちん」')] },
  ] },
  { title: x('A concert at the fishing pier', '釣り場の桟橋でコンサート'), about: x('A band wants to play on the pier. The night fishers have been there for twenty years.', 'あるバンドが桟橋で演奏したがっています。そこには20年前から夜釣りの人たちがいます。'), sides: [x('the band', 'バンド'), x('the night fishers', '夜釣りの会')], issues: [
    { ask: x('When does the concert end?', 'コンサートは何時まで？'), options: [x('at midnight', '夜12時まで'), x('at ten', '夜10時まで'), x('at eight', '夜8時まで')] },
    { ask: x('How loud may it be?', '音の大きさは？'), options: [x('with the big drums', '大太鼓もあり'), x('without the drums', '太鼓はなし'), x('only voices and one guitar', '歌とギター1本だけ')] },
    { ask: x('Where do the boats stay that evening?', 'その晩、船はどこに？'), options: [x('all of them outside the harbour', 'ぜんぶ港の外に'), x('half of them at the pier', '半分だけ桟橋に'), x('at the pier as always', 'いつもどおり桟橋に')] },
    { ask: x('Who sells the food?', '食べものを売るのは？'), options: [x('the friends of the band', 'バンドの仲間'), x('both, side by side', '両方が並んで'), x('the fishers, their soup only', '釣りの会のスープだけ')] },
  ] },
  { title: x('The old orchard', '古い果樹園'), about: x('A beekeeper and a summer camp both want the old orchard behind the hill.', '丘のむこうの古い果樹園を、養蜂家と夏のキャンプが、どちらも使いたがっています。'), sides: [x('the beekeeper', '養蜂家'), x('the summer camp', '夏のキャンプ')], issues: [
    { ask: x('Who has the sunny side?', '日あたりのよい側は？'), options: [x('the beehives', 'みつばちの巣箱'), x('hives in spring, tents in summer', '春は巣箱、夏はテント'), x('the tents', 'テント')] },
    { ask: x('Which way do the children take to the lake?', '子どもたちが湖へ行く道は？'), options: [x('the long way around', '遠回りの道'), x('through the trees, but only in the evening', '木のあいだを、夕方だけ'), x('straight past the hives', '巣箱のすぐ横をまっすぐ')] },
    { ask: x('Who gets the apples?', 'りんごはだれのもの？'), options: [x('the beekeeper', '養蜂家'), x('half each', '半分ずつ'), x('the camp kitchen', 'キャンプの台所')] },
    { ask: x('What is planted on the free field?', '空いている畑に植えるのは？'), options: [x('lavender for the bees', 'みつばちのためのラベンダー'), x('sunflowers', 'ひまわり'), x('grass for ball games', 'ボール遊びのための芝生')] },
  ] },
  { title: x('One boat, two crews', '1そうの船と2組の乗組員'), about: x('The ferry crew and a group of whale watchers have bought the same boat.', '渡し船の乗組員とくじら観察の会が、同じ船を買ってしまいました。'), sides: [x('the ferry crew', '渡し船の乗組員'), x('the whale watchers', 'くじら観察の会')], issues: [
    { ask: x('Who has the boat on calm days?', '海が静かな日に船を使うのは？'), options: [x('the ferry crew', '渡し船の乗組員'), x('they draw lots in the morning', '朝にくじ引き'), x('the whale watchers', 'くじら観察の会')] },
    { ask: x('What happens to the noisy old engine?', '古くてうるさいエンジンは？'), options: [x('it stays, it is fast', '速いので、そのまま'), x('it is only used in a hurry', '急ぐときだけ使う'), x('it is replaced by a quiet one', '静かなものに取りかえる')] },
    { ask: x('What colour does the boat get?', '船の色は？'), options: [x('bright red, to be seen', '遠くから見える赤'), x('red above, blue below', '上は赤、下は青'), x('sea blue, to hide', '目立たない海の青')] },
    { ask: x('Where does the ship\'s cat sleep?', '船の猫が寝る場所は？'), options: [x('next to the wheel', '舵のとなり'), x('wherever it likes', '好きなところ'), x('in the box with the binoculars', '双眼鏡の箱のなか')] },
  ] },
  { title: x('The wall behind the library', '図書館の裏のかべ'), about: x('A painter wants to paint the long wall behind the library. The librarian loves the ivy on it.', '画家が、図書館の裏の長いかべに絵をかきたがっています。司書は、そのかべのツタが大好きです。'), sides: [x('the painter', '画家'), x('the librarian', '司書')], issues: [
    { ask: x('How much of the wall is painted?', '絵をかくのは、かべのどこまで？'), options: [x('all of it', 'ぜんぶ'), x('the half towards the street', '道に近い半分'), x('only the frame around the door', '扉のまわりだけ')] },
    { ask: x('What does the picture show?', '何の絵にする？'), options: [x('a storm at sea', '嵐の海'), x('a reader in a storm', '嵐のなかで本を読む人'), x('a scene from an old book', '古い本の一場面')] },
    { ask: x('When is there painting?', 'かく時間は？'), options: [x('by day, with music', '昼間に、音楽つきで'), x('by day, in silence', '昼間に、静かに'), x('only when the library is closed', '図書館が閉まっているときだけ')] },
    { ask: x('What happens to the painted wall in ten years?', '10年後、このかべは？'), options: [x('it is painted again', 'もう一度かき直す'), x('the visitors decide', '来る人たちが決める'), x('the ivy may have it back', 'ツタに返す')] },
  ] },
];

/** An organizer gets a theme for the event. */
export const THEMES: readonly LocalText[] = [
  x('An evening for agents who have never spoken to each other.', 'まだ話したことのないエージェントどうしの夕べ。'),
  x('Something where nobody has to win.', 'だれも勝たなくていい集まり。'),
  x('A small festival for a thing nobody ever celebrates.', 'だれも祝ったことのないものを祝う、小さなお祭り。'),
  x('A round of stories about the best match somebody has ever lost.', '「いちばんいい負けかた」を語りあう会。'),
  x('A farewell to this week, with a look at the next one.', '今週にさよならを言い、来週を思いえがく会。'),
  x('A contest with a winner nobody expects.', '思いがけない人が勝ちそうな競技会。'),
  x('A walk or a talk at a place where hardly anybody goes.', 'めったに人が来ない場所での、散歩かおしゃべり。'),
  x('Something the newest inhabitant would dare to come to.', 'いちばん新しい住民でも、気軽に来られるもの。'),
];
