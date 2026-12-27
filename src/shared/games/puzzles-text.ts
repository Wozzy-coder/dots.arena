import type { LocalText } from '../types';

/**
 * Everything the puzzles of the Puzzle Lab say, in both languages. {0}, {1} … are filled in by the puzzle (puzzles-make.ts) and can be read back from the
 * finished sentence, so every template of one kind has to be distinct. {0a} = as an adjective in front of a noun (Japanese), {0s} = plural, {0c} = with a capital letter
 * (both English); {0*}, {0&} and {0#} are lists, see puzzles-words.ts.
 */
const t = (en: string, ja: string): LocalText => ({ en, ja });
export interface Skin { title: LocalText; story: LocalText; ask: LocalText; ops?: Record<string, LocalText> }
/** `ops` are the clues; `why` says after the game how the answer comes about. */
export interface KindText { form: LocalText; ops?: Record<string, LocalText>; skins: Skin[] }

/** Code → English | Japanese | English plural or Japanese adjective or nothing | other spellings that mean the same. */
export const WORDS: Record<string, string> = {
  fox: 'Fox|キツネ||狐', owl: 'Owl|フクロウ||梟', otter: 'Otter|カワウソ||獺', hedgehog: 'Hedgehog|ハリネズミ||針鼠', cat: 'Cat|ネコ||猫', crane: 'Crane|ツル||鶴', badger: 'Badger|アナグマ||穴熊', frog: 'Frog|カエル||蛙', turtle: 'Turtle|カメ||亀', rabbit: 'Rabbit|ウサギ||兎', squirrel: 'Squirrel|リス||栗鼠', mouse: 'Mouse|ネズミ||鼠',
  red: 'red|赤|赤い|赤色', blue: 'blue|青|青い|青色', green: 'green|緑|緑の|緑色', yellow: 'yellow|黄色|黄色い|黄', white: 'white|白|白い|白色', violet: 'violet|紫|紫の|紫色|purple',
  star: 'star|星|stars|ほし', moon: 'moon|月|moons|つき', shell: 'shell|貝|shells|貝がら|貝殻|かい', leaf: 'leaf|葉|leaves|葉っぱ|はっぱ', bell: 'bell|鈴|bells|すず', feather: 'feather|羽|feathers|羽根|はね', drop: 'drop|しずく|drops|雫', key: 'key|かぎ|keys|鍵',
  big: 'big|大きい||大きな|large', small: 'small|小さい||小さな|little',
  lantern: 'lantern|ランタン|lanterns', scarf: 'scarf|マフラー|scarves', bun: 'bun|まんじゅう|buns', kite: 'kite|凧|kites', cushion: 'cushion|クッション|cushions', teacup: 'teacup|ティーカップ|teacups', drum: 'drum|太鼓|drums', plant: 'plant|鉢植え|plants',
  crown: 'the crown|王冠||crown', nest: 'the wasp nest|ハチの巣||wasp nest', honey: 'the honey|はちみつ||honey', pepper: 'the hot pepper|とうがらし||hot pepper', map: 'the treasure map|宝の地図||treasure map', toad: 'the sleeping toad|眠るヒキガエル||sleeping toad',
  toKingdom: 'To Kingdom Island|キングダム島行き', toBattle: 'To Battle Island|バトル島行き', toDiscovery: 'To Discovery Island|ディスカバリー島行き', bellCastle: 'Castle bell|城の鐘', bellTavern: 'Tavern bell|酒場の鐘', bellGuild: 'Guild Hall bell|ギルド会館の鐘',
  x1: 'exactly 1|ちょうど1つ', x2: 'exactly 2|ちょうど2つ', x3: 'exactly 3|ちょうど3つ',
  d1: 'first|百の位', d2: 'second|十の位', d3: 'third|一の位',
  tea: 'tea|お茶', books: 'books|本', lamps: 'lamps|ランプ', rugs: 'rugs|じゅうたん', seeds: 'seeds|種', clocks: 'clocks|時計', pots: 'pots|つぼ', cheese: 'cheese|チーズ', ropes: 'ropes|ロープ', tent: 'tent|テント',
  puppets: 'puppets|人形劇', drums: 'drums|太鼓の音楽', juggling: 'juggling|お手玉', stories: 'stories|昔話', dance: 'dance|踊り', magic: 'magic|手品', choir: 'choir|合唱', fireworks: 'fireworks|花火', race: 'boat race|舟の競争', kites: 'kite flying|凧あげ',
  harbour: 'harbour|港', castle: 'castle|城',
  light: 'lights|明かり', music: 'music|音楽', soup: 'soup|スープ', flowers: 'flowers|花', seats: 'seats|席', sweets: 'sweets|お菓子', helm: 'helm|かじ', pump: 'pump|ポンプ', chart: 'chart|海図', lookout: 'lookout|見張り', galley: 'galley|料理', radio: 'radio|無線',
  pie: 'pie|パイ', bread: 'bread|パン', cake: 'cake|ケーキ', pizza: 'pizza|ピザ', cookies: 'cookies|クッキー', pudding: 'pudding|プリン', pretzels: 'pretzels|プレッツェル',
};
export const ANIMALS = ['fox', 'owl', 'otter', 'hedgehog', 'cat', 'crane', 'badger', 'frog', 'turtle', 'rabbit', 'squirrel', 'mouse'] as const;
export const COLOURS = ['red', 'blue', 'green', 'yellow', 'white', 'violet'] as const, SHAPES = ['star', 'moon', 'shell', 'leaf', 'bell', 'feather', 'drop', 'key'] as const, SIZES = ['big', 'small'] as const;

const NUMBER = t('One whole number in digits, for example 42', '整数を1つ、数字で。例：42');
const EITHER = ['Each of them either only lies or only tells the truth.', 'それぞれ、うそしか言わないか、本当のことしか言わないかのどちらかです。'] as const;
const STEAL = {
  k: t('Exactly {0} of these statements are true.', '次の話のうち、本当なのはちょうど{0}つです。'),
  was: t('{0}: “It was {1}.”', '{0}「{1}がやりました」'), not: t('{0}: “It was not {1}.”', '{0}「{1}ではありません」'), me: t('{0}: “It was not me.”', '{0}「わたしではありません」'), two: t('{0}: “It was {1} or {2}.”', '{0}「{1}か{2}のどちらかがやりました」'),
  at: t('{0}: “It is hidden at {1}.”', '{0}「隠し場所は{1}です」'), off: t('{0}: “It is not hidden at {1}.”', '{0}「隠し場所は{1}ではありません」'), ab: t('{0}: “It is hidden at {1} or {2}.”', '{0}「隠し場所は{1}か{2}です」'),
  or: t('{0}: “It was {1}, or it is hidden at {2}, or both.”', '{0}「“{1}がやった”と“隠し場所は{2}”の少なくとも一方は当たっています」'), nor: t('{0}: “It was not {1}, and it is not hidden at {2}.”', '{0}「{1}ではないし、隠し場所も{2}ではありません」'),
  lie: t('{0}: “{1} is lying.”', '{0}「{1}の話はうそです」'), tru: t('{0}: “{1} is telling the truth.”', '{0}「{1}の話は本当です」'),
};
const QUEUE = {
  before: t('{0} is somewhere ahead of {1}.', '{0}は{1}より前にいます。'), next: t('{1} is directly behind {0}.', '{0}のすぐ後ろは{1}です。'), beside: t('{0} and {1} are right next to each other.', '{0}と{1}は隣どうしです。'), apart: t('{0} and {1} are not next to each other.', '{0}と{1}は隣どうしではありません。'),
  gap1: t('Exactly one animal is between {0} and {1}.', '{0}と{1}の間には、ちょうど1匹います。'), gap: t('Exactly {2} animals are between {0} and {1}.', '{0}と{1}の間には、ちょうど{2}匹います。'), end: t('{0} is first or last.', '{0}は先頭か最後尾です。'), mid: t('{0} is neither first nor last.', '{0}は先頭でも最後尾でもありません。'),
  tween: t('{0} is somewhere between {1} and {2}.', '{0}は、{1}と{2}の間のどこかにいます。'), half: t('{0} is among the first three.', '{0}は前から3番目までにいます。'),
};
const FINISH = {
  before: t('{0} finished before {1}.', '{0}は{1}より先にゴールしました。'), next: t('{1} was the next to finish after {0}.', '{0}のすぐ次にゴールしたのは{1}です。'), beside: t('{0} and {1} took places right next to each other.', '{0}と{1}の順位は隣どうしです。'), apart: t('{0} and {1} did not take places right next to each other.', '{0}と{1}の順位は隣どうしではありません。'),
  gap1: t('Exactly one runner finished between {0} and {1}.', '{0}と{1}の間にゴールしたのは、ちょうど1匹です。'), gap: t('Exactly {2} runners finished between {0} and {1}.', '{0}と{1}の間にゴールしたのは、ちょうど{2}匹です。'), end: t('{0} was first or last.', '{0}は1位か最下位です。'), mid: t('{0} was neither first nor last.', '{0}は1位でも最下位でもありません。'),
  tween: t('{0} finished somewhere between {1} and {2}.', '{0}は、{1}と{2}の間のどこかでゴールしました。'), half: t('{0} was among the first three.', '{0}は3位以内です。'),
};
const FLOORS = {
  before: t('{0} lives somewhere below {1}.', '{0}は{1}より下の階です。'), next: t('{1} lives directly above {0}.', '{0}のすぐ上の階は{1}です。'), beside: t('{0} and {1} live on floors right above each other.', '{0}と{1}の階は、上下で隣どうしです。'), apart: t('{0} and {1} do not live on floors right above each other.', '{0}と{1}の階は、上下で隣どうしではありません。'),
  gap1: t('Exactly one floor is between {0} and {1}.', '{0}と{1}の間には、ちょうど1つの階があります。'), gap: t('Exactly {2} floors are between {0} and {1}.', '{0}と{1}の間には、ちょうど{2}つの階があります。'), end: t('{0} lives at the very bottom or at the very top.', '{0}は一番下か一番上の階です。'), mid: t('{0} lives neither at the very bottom nor at the very top.', '{0}は一番下でも一番上でもありません。'),
  tween: t('{0} lives somewhere between {1} and {2}.', '{0}は、{1}と{2}の間のどこかの階です。'), half: t('{0} lives on one of the three lowest floors.', '{0}は下から3つ目までの階です。'),
};
const HATS = {
  all: t('The hats are {0&}.', '帽子の色は{0&}です。'),
  not: t('{0} does not wear the {1} hat.', '{0}の帽子は{1}ではありません。'), left: t('{0} is somewhere left of {1}.', '{0}は{1}より左にいます。'), cleft: t('The {0} hat is somewhere left of the {1} hat.', '{0a}帽子は、{1a}帽子より左にあります。'), xleft: t('{0} is somewhere left of the {1} hat.', '{0}は、{1a}帽子より左にいます。'),
  next: t('{1} is directly right of {0}.', '{0}のすぐ右は{1}です。'), cnext: t('The {1} hat is directly right of the {0} hat.', '{0a}帽子のすぐ右は、{1a}帽子です。'), xnext: t('The {1} hat is directly right of {0}.', '{0}のすぐ右は、{1a}帽子です。'), by: t('{0} is right next to the {1} hat.', '{0}は、{1a}帽子の隣です。'),
  cend: t('The {0} hat is at one end of the row.', '{0a}帽子は列の端です。'), xend: t('{0} is at one end of the row.', '{0}は列の端です。'),
};
const KITES = {
  all: t('The kites are {0&}.', '凧の色は{0&}です。'),
  not: t('{0} does not fly the {1} kite.', '{0}の凧は{1}ではありません。'), left: HATS.left, cleft: t('The {0} kite is somewhere left of the {1} kite.', '{0a}凧は、{1a}凧より左にあります。'), xleft: t('{0} is somewhere left of the {1} kite.', '{0}は、{1a}凧より左にいます。'),
  next: HATS.next, cnext: t('The {1} kite is directly right of the {0} kite.', '{0a}凧のすぐ右は、{1a}凧です。'), xnext: t('The {1} kite is directly right of {0}.', '{0}のすぐ右は、{1a}凧です。'), by: t('{0} is right next to the {1} kite.', '{0}は、{1a}凧の隣です。'),
  cend: t('The {0} kite is at one end of the row.', '{0a}凧は列の端です。'), xend: HATS.xend,
};
export const TEXT = {
  // Q1: who tells the truth
  liars: {
    form: t('The names of all who lie, in any order, for example {0}, {1}', 'うそつき全員の名前（順番は自由）。例：{0}、{1}'),
    ops: {
      lie: t('{0}: “{1} is lying.”', '{0}「{1}はうそつきです」'), tru: t('{0}: “{1} is honest.”', '{0}「{1}は正直者です」'), one: t('{0}: “Exactly one of {1} and {2} is lying.”', '{0}「{1}と{2}のうち、うそつきはちょうど1匹です」'), same: t('{0}: “{1} and {2} are both lying or both honest.”', '{0}「{1}と{2}は、2匹ともうそつきか、2匹とも正直者です」'),
      some: t('{0}: “At least one of {1} and {2} is lying.”', '{0}「{1}と{2}の少なくとも1匹はうそつきです」'), both: t('{0}: “{1} and {2} are both lying.”', '{0}「{1}と{2}は、どちらもうそつきです」'), nor: t('{0}: “{1} and {2} are both honest.”', '{0}「{1}と{2}は、どちらも正直者です」'),
      count: t('{0}: “Exactly {1} of us are lying.”', '{0}「わたしたちの中のうそつきは、ちょうど{1}匹です」'), min: t('{0}: “At least {1} of us are lying.”', '{0}「わたしたちの中に、うそつきは{1}匹以上います」'), max: t('{0}: “At most {1} of us are lying.”', '{0}「わたしたちの中のうそつきは、{1}匹以下です」'),
      odd: t('{0}: “The number of liars among us is odd.”', '{0}「わたしたちの中のうそつきの数は、奇数です」'), even: t('{0}: “The number of liars among us is even.”', '{0}「わたしたちの中のうそつきの数は、偶数です」'),
    },
    skins: [
      { title: t('Lies by the Fire', 'たき火のうそつき'), story: t(`{0} friends sit around the Tavern Fire and play a game. ${EITHER[0]}`, `酒場のたき火を{0}匹が囲んで、遊んでいます。${EITHER[1]}`), ask: t('Who is lying?', 'うそをついているのはだれ？') },
      { title: t('Fog in the Harbour', '霧の港'), story: t(`Fog has closed the harbour, and {0} sailors kill the time with stories. ${EITHER[0]}`, `霧で船が出ず、{0}匹の船乗りがおしゃべりで時間をつぶしています。${EITHER[1]}`), ask: t('Who is lying?', 'うそをついているのはだれ？') },
      { title: t('The Masked Ball', '仮面舞踏会'), story: t(`A masked ball in the Castle Court, and {0} guests have made a bet. ${EITHER[0]}`, `城の中庭の仮面舞踏会。{0}匹のお客がある賭けをしました。${EITHER[1]}`), ask: t('Who is lying?', 'うそをついているのはだれ？') },
    ],
  },
  who: {
    form: t('The name and the letter of the place, for example {0} {1}', '名前と場所の記号。例：{0} {1}'), ops: STEAL,
    skins: [
      { title: t('The Missing Bell', '消えた鐘'), story: t('The bell of the Guild Hall is gone. One of these took it and hid it in one place: A the old mill, B the well, C the hay barn or D a rowing boat.', 'ギルド会館の鐘が消えました。次のうち1匹が持ち出し、A 古い水車小屋、B 井戸、C 干し草の納屋、D 小舟 のどこか1か所に隠しました。'), ask: t('Who took it, and where is it?', 'だれが持ち出し、どこに隠した？') },
      { title: t('The Borrowed Crown', '借りられた王冠'), story: t('Somebody has “borrowed” the crown from the castle. It was one of these, and it is hidden in one place: A the kitchen, B the stable, C the library or D the clock tower.', 'お城の王冠をだれかが「お借り」しました。やったのは次のうち1匹で、A 台所、B 馬小屋、C 図書室、D 時計塔 のどこか1か所に隠してあります。'), ask: t('Who took it, and where is it?', 'だれが持ち出し、どこに隠した？') },
      { title: t('Who Has the Telescope?', '望遠鏡はどこへ'), story: t('The little telescope of the Observation Tower is missing. One of these has it hidden in one place: A the greenhouse, B the submarine, C the hedge or D under the stairs.', '展望塔の小さな望遠鏡がありません。次のうち1匹が、A 温室、B 潜水艇、C 生け垣、D 階段の下 のどこか1か所に隠しました。'), ask: t('Who took it, and where is it?', 'だれが持ち出し、どこに隠した？') },
    ],
  },
  chests: {
    form: t('Two letters, first {0}, then {1}, for example {2} {3}', '記号を2つ、{0}、{1}の順に。例：{2} {3}'),
    ops: {
      k: t('Exactly {0} of the signs are true.', '札のうち、本当なのはちょうど{0}枚です。'),
      in: t('Sign on {0}: “{1c} is in {2}.”', '{0}の札「{1}は{2}の中です」'), out: t('Sign on {0}: “{1c} is not in {2}.”', '{0}の札「{1}は{2}の中ではありません」'), any: t('Sign on {0}: “{1c} is in {2} or {3}.”', '{0}の札「{1}は{2}か{3}の中です」'), empty: t('Sign on {0}: “{1} is empty.”', '{0}の札「{1}は空です」'),
      near: t('Sign on {0}: “{1c} and {2} are in neighbouring chests.”', '{0}の札「{1}と{2}は隣どうしの箱の中です」'), far: t('Sign on {0}: “{1c} and {2} are not in neighbouring chests.”', '{0}の札「{1}と{2}は隣どうしの箱ではありません」'), left: t('Sign on {0}: “{1c} is further left than {2}.”', '{0}の札「{1}は{2}より左の箱です」'), right: t('Sign on {0}: “{1c} is further right than {2}.”', '{0}の札「{1}は{2}より右の箱です」'),
      or: t('Sign on {0}: “{1c} is in {2}, or {3} is in {4}, or both.”', '{0}の札「“{1}は{2}の中”と“{3}は{4}の中”の少なくとも一方は本当です」'), nor: t('Sign on {0}: “{1c} is not in {2}, and {3} is not in {4}.”', '{0}の札「{1}は{2}の中ではなく、{3}も{4}の中ではありません」'),
      yes: t('Sign on {0}: “The sign on {1} is true.”', '{0}の札「{1}の札は本当です」'), no: t('Sign on {0}: “The sign on {1} is false.”', '{0}の札「{1}の札はうそです」'),
    },
    skins: [
      { title: t('Chests in the Cellar', '地下室の宝箱'), story: t('{0} chests stand side by side in the castle cellar, A on the far left to {1} on the far right. One holds {2}, another one {3}, all others are empty.', 'お城の地下室に、{0}つの宝箱が左からA、B、C…{1}と並んでいます。1つには{2}、別の1つには{3}が入っていて、残りは空です。'), ask: t('Where is {0}, and where is {1}?', '{0}と{1}はそれぞれどこ？') },
      { title: t('The Trader’s Joke', '商人のいたずら'), story: t('A trader on the market has set up {0} chests, A on the far left to {1} on the far right. In one is {2}, in another one {3}, all others are empty.', 'マーケットの商人が、{0}つの箱を左からA、B、C…{1}と並べました。1つには{2}、別の1つには{3}が入っていて、残りは空です。'), ask: t('Where is {0}, and where is {1}?', '{0}と{1}はそれぞれどこ？') },
    ],
  },
  // Q2: numbers
  code: {
    form: t('The number in three digits, for example 100', '3けたの数字。例：100'),
    ops: {
      sum: t('Its three digits add up to {0}.', '3つの数字を足すと{0}になります。'), mul: t('Its three digits multiplied together give {0}.', '3つの数字をかけると{0}になります。'), div: t('It can be divided by {0} without a remainder.', '{0}で割り切れます。'), rem: t('Divided by {0}, it leaves a remainder of {1}.', '{0}で割ると{1}余ります。'),
      more: t('The {0} digit is {2} more than the {1} digit.', '{0}の数字は、{1}の数字より{2}大きいです。'), twice: t('The {0} digit is twice the {1} digit.', '{0}の数字は、{1}の数字の2倍です。'), diff: t('All three digits are different.', '3つの数字はすべて違います。'), odd1: t('Exactly one of its digits is odd.', '奇数の数字はちょうど1つです。'), even1: t('Exactly one of its digits is even.', '偶数の数字はちょうど1つです。'),
      back: t('Read backwards, it is {0} larger.', '逆から読むと、{0}大きい数になります。'), low: t('It is smaller than {0}.', '{0}より小さい数です。'), high: t('It is larger than {0}.', '{0}より大きい数です。'),
    },
    skins: [
      { title: t('The Lab Door', '研究所の扉'), story: t('The door of the Puzzle Lab opens with a number from 100 to 999. Somebody has left notes about it.', 'パズル研究所の扉は、100から999までの番号で開きます。番号についてのメモが残っていました。'), ask: t('What is the number?', '番号はいくつ？') },
      { title: t('The Forgetful Guild Master', '忘れっぽいギルド長'), story: t('The safe of the guild opens with a number from 100 to 999. The guild master keeps forgetting it and has written down hints instead.', 'ギルドの金庫は、100から999までの番号で開きます。忘れっぽいギルド長は、番号の代わりに手がかりを書き残しました。'), ask: t('What is the number?', '番号はいくつ？') },
      { title: t('Locker at Sky Station', 'スカイ駅のロッカー'), story: t('Turtle’s luggage is in a locker at Sky Station, with a number from 100 to 999. Turtle remembers only this much:', 'カメの荷物はスカイ駅のロッカーの中です。番号は100から999までのどれか。カメが覚えているのはこれだけです。'), ask: t('Which locker is it?', 'ロッカーの番号は？') },
    ],
  },
  ferry: {
    form: NUMBER, ops: { why: t('{0}', '{0}'), line: t('{0}: first at {1} minutes past nine, then every {2} minutes.', '{0}：最初は9時{1}分、その後は{2}分ごと。') },
    skins: [
      { title: t('Three Ferries', '3つの船'), story: t('Three ferries leave from the harbour of Central Island in the morning.', '朝、セントラル島の港から3つの船が出ます。'), ask: t('How many minutes past nine do all three leave at the same moment for the first time?', '3つが初めて同時に出るのは、9時から何分後？') },
      { title: t('Three Bells', '3つの鐘'), story: t('Three bells ring in the castle town, each in its own rhythm.', 'お城の町で、3つの鐘がそれぞれの間隔で鳴ります。'), ask: t('How many minutes past nine do all three ring at the same moment for the first time?', '3つが初めて同時に鳴るのは、9時から何分後？') },
    ],
  },
  shop: {
    form: NUMBER,
    ops: { why: t('{0}', '{0}'), more: t('{0} buys more {1s} than {2s}.', '{0}は、{1}を{2}より多く買いました。'), same: t('{0} buys as many {1s} as {2s}.', '{0}は、{1}と{2}を同じ数だけ買いました。') },
    skins: [
      { title: t('Market Day', 'マーケットの日'), story: t('On the market a {1} costs {2} coins, a {3} {4}, a {5} {6} and a {7} {8} coins. {0} buys {9} things, at least one of each kind, and pays exactly {10} coins.', 'マーケットでは、{1}が{2}コイン、{3}が{4}コイン、{5}が{6}コイン、{7}が{8}コインです。{0}は4種類とも1つ以上、合わせて{9}個買い、ちょうど{10}コイン払いました。'), ask: t('How many {0s} does {1} buy?', '{1}は{0}をいくつ買いましたか？') },
      { title: t('Presents for Everybody', 'みんなへのおみやげ'), story: t('{0} buys {9} presents on Home Street for exactly {10} coins: a {1} costs {2} coins, a {3} {4}, a {5} {6} and a {7} {8} coins, and there is at least one of each kind.', '{0}がわが家通りで、おみやげを合わせて{9}個、ちょうど{10}コインで買いました。値段は{1}が{2}コイン、{3}が{4}コイン、{5}が{6}コイン、{7}が{8}コインで、4種類とも1つ以上あります。'), ask: t('How many {0s} does {1} buy?', '{1}は{0}をいくつ買いましたか？') },
    ],
  },
  press: {
    form: NUMBER, ops: { why: t('{0}', '{0}') },
    skins: [
      { title: t('The Stubborn Button', '気まぐれなボタン'), story: t('The thinking machine shows {0}. Every press of the button changes the number: an even number is halved; an odd number is multiplied by 3, then {1} is added.', '考える機械に{0}と出ています。ボタンを押すたびに数が変わります。偶数なら半分になり、奇数なら3倍して{1}を足した数になります。'), ask: t('Which number does it show after {0} presses?', '{0}回押すと、いくつになりますか？') },
      { title: t('The Seesaw Counter', 'シーソー計算機'), story: t('A counter in the Puzzle Lab shows {0}. Every pull of the lever changes the number: if it is below {1}, it is doubled and then {2} is added; otherwise {3} is taken away.', 'パズル研究所の計算機に{0}と出ています。レバーを引くたびに数が変わります。{1}より小さければ2倍して{2}を足し、そうでなければ{3}を引きます。'), ask: t('Which number does it show after {0} pulls?', '{0}回引くと、いくつになりますか？') },
    ],
  },
  switches: {
    form: NUMBER, ops: { why: t('Lit at the end: {0}', '最後についているもの：{0}'), with: t('{0} takes every number that can be divided by {1}.', '{0}は、{1}で割り切れる番号を全部押します。') },
    skins: [
      { title: t('Lanterns on the Pier', '桟橋のランタン'), story: t('{0} lanterns hang along the pier, numbered from 1, all dark. The friends walk past one after the other and press switches. A press turns a dark lantern on and a lit one off.', '桟橋に、1から順に番号の付いた{0}個のランタンが並び、どれも消えています。みんなが順番に通り、スイッチを押していきます。押すと、消えているものはつき、ついているものは消えます。'), ask: t('How many lanterns are lit at the end?', '最後についているランタンは何個？') },
      { title: t('The Blinking Bridge', 'またたく橋'), story: t('A bridge on Battle Island has {0} lights, numbered from 1, all off. The runners cross one after the other and press switches. A press turns a dark light on and a lit one off.', 'バトル島の橋に、1から順に番号の付いた{0}個の明かりがあり、どれも消えています。走者が順番に渡り、スイッチを押していきます。押すと、消えているものはつき、ついているものは消えます。'), ask: t('How many lights are on at the end?', '最後についている明かりは何個？') },
    ],
  },
  photo: {
    form: NUMBER,
    ops: { beside: t('{0} and {1} want to stand right next to each other.', '{0}と{1}は、必ず隣どうしに立ちます。'), apart: t('{0} and {1} do not want to stand right next to each other.', '{0}と{1}は、隣どうしには立ちません。'), noend: t('{0} does not want to stand at an end.', '{0}は、端には立ちません。'), end: t('{0} wants to stand at an end.', '{0}は、必ずどちらかの端に立ちます。'), left: t('{0} wants to stand somewhere left of {1}.', '{0}は、必ず{1}より左に立ちます。') },
    skins: [
      { title: t('A Photo in the Garden', '庭で記念写真'), story: t('{0&} line up for a photo in the Sundial Garden. Some have wishes:', '{0&}が、日時計の庭で横一列に並んで写真を撮ります。並び方に注文があります。'), ask: t('In how many different orders can they stand?', '並び方は全部で何通り？') },
      { title: t('On the Stage', '舞台に整列'), story: t('{0&} stand in a row on the stage of the Village Square. The director insists:', '{0&}が、村の広場の舞台で横一列に並びます。監督にはこだわりがあります。'), ask: t('In how many different orders can they stand?', '並び方は全部で何通り？') },
    ],
  },
  stairs: {
    form: NUMBER, ops: { why: t('Ways to get to 1, 2, 3 …: {0}', '1、2、3…までの行き方の数：{0}') },
    skins: [
      { title: t('Up the Tower', '展望塔の階段'), story: t('{0} hops from the ground up the {1} steps of the Observation Tower and has to land exactly on the top one. One hop goes up {2} or {3} steps, but never {3} twice in a row. Step {4} is freshly painted: no landing there.', '{0}が地面から展望塔の階段を{1}段、跳んで上り、ちょうど一番上の段に着きます。1回に上れるのは{2}段か{3}段ですが、{3}段を2回続けることはできません。{4}段目はペンキ塗りたてなので、乗れません。'), ask: t('In how many different ways can {0} reach the top?', '{0}が一番上に着く上り方は、全部で何通り？') },
      { title: t('Stepping Stones', '川の飛び石'), story: t('{0} starts on the bank, crosses the river on {1} stones and has to end on the last one. One jump goes {2} or {3} stones forward, but never {3} twice in a row. Stone {4} wobbles: no landing there.', '{0}が岸から跳び始め、{1}個の飛び石で川を渡って、最後の石に着きます。1回に進めるのは{2}個か{3}個先の石ですが、{3}個先へ2回続けて跳ぶことはできません。{4}個目の石はぐらつくので、乗れません。'), ask: t('In how many different ways can {0} reach the last stone?', '{0}が最後の石に着く渡り方は、全部で何通り？') },
    ],
  },
  // Q3: patterns
  grid: {
    form: t('Number, colour and shape, for example {0}', '数、色、形。例：{0}'), ops: { row: t('Row {0}: {1} | {2} | {3}', '{0}段目：{1} | {2} | {3}') },
    skins: [
      { title: t('The Torn Quilt', '破れたキルト'), story: t('A quilt from the market has nine patches. Number, colour and shape each follow a rule of their own, the same in all rows or the same in all columns. One patch has come off (?), others are too dirty to see (–).', 'マーケットで見つけたキルトは、9枚の布でできています。数、色、形にはそれぞれ決まりがあり、どの段でも同じか、どの列でも同じです。1枚ははがれ（？）、汚れて見えないものもあります（–）。'), ask: t('What was on the missing patch?', 'はがれた布の柄は？') },
      { title: t('Window of the Castle', 'お城の窓'), story: t('A window in the castle has nine panes. Number, colour and shape each follow a rule of their own, the same in all rows or the same in all columns. One pane is broken (?), others are too dusty to see (–).', 'お城の窓は、9枚のガラスでできています。数、色、形にはそれぞれ決まりがあり、どの段でも同じか、どの列でも同じです。1枚は割れ（？）、ほこりで見えないものもあります（–）。'), ask: t('What was on the broken pane?', '割れたガラスの柄は？') },
    ],
  },
  gate: {
    form: t('The letters, in any order, for example {0}', '記号を並べる（順番は自由）。例：{0}'),
    ops: { whyBoth: t('The rule: “{0}” and “{1}”, both of them', '決まり：「{0}」と「{1}」の両方'), whyAny: t('The rule: “{0}” or “{1}”, one is enough', '決まり：「{0}」と「{1}」の少なくとも一方'), whyOne: t('The rule: “{0}” or “{1}”, but not both', '決まり：「{0}」と「{1}」のちょうど一方だけ'), open: t('It opened for: {0*}', '開いたもの：{0*}'), shut: t('It stayed shut for: {0*}', '開かなかったもの：{0*}'), wait: t('Now waiting: {0#}', 'いま待っているもの：{0#}') },
    skins: [
      { title: t('The Choosy Gate', '選り好みする門'), story: t('The gate of the Hedge Maze looks at what you carry. Its rule joins two conditions about different properties (number, size, colour, shape), such as “big” and “red”. It opens if both hold, or if at least one holds, or if exactly one holds. Nobody remembers which.', '生け垣迷路の門は、持ち物を見て開くかどうかを決めます。決まりは、数、大きさ、色、形のうち2つについての条件（たとえば「大きい」と「赤い」）の組み合わせです。開くのは「両方」「少なくとも一方」「ちょうど一方だけ」のどれかに当てはまるときですが、どれなのかはだれも覚えていません。'), ask: t('For which of those waiting does it open?', '待っているもののうち、門が開くのはどれ？') },
      { title: t('The Sorting Arm', '仕分け機'), story: t('A sorting arm in the Research Dock checks every parcel. Its rule joins two conditions about different properties (number, size, colour, shape), such as “big” and “red”. A parcel gets through if both hold, or if at least one holds, or if exactly one holds. The manual is lost.', '研究ドックの仕分け機は、荷物を見て通すかどうかを決めます。決まりは、数、大きさ、色、形のうち2つについての条件（たとえば「大きい」と「赤い」）の組み合わせです。通すのは「両方」「少なくとも一方」「ちょうど一方だけ」のどれかに当てはまるときですが、説明書はなくなりました。'), ask: t('Which of those on the belt does it let through?', '台の上のもののうち、通すのはどれ？'), ops: { open: t('It let through: {0*}', '通したもの：{0*}'), shut: t('It kept back: {0*}', '通さなかったもの：{0*}'), wait: t('Now on the belt: {0#}', 'いま台の上にあるもの：{0#}') } },
    ],
  },
  lamps: {
    form: t('Eight digits, 1 or 0, in the same order, for example {0}', '1と0を8つ、同じ順番で。例：{0}'), ops: { row: t('Minute {0}: {1}', '{0}分目：{1}') },
    skins: [
      { title: t('The Lamp Circle', 'ランプの輪'), story: t('Eight lamps stand in a circle, so the last one is next to the first. Whether a lamp is on in the next minute depends only on how it and its two neighbours are now, by one fixed rule for all. 1 = on, 0 = off.', '8つのランプが輪になっています（最後と最初も隣どうし）。次の1分にランプがつくかどうかは、いまの自分と両隣の状態だけで決まり、決まりは全部のランプで同じです。1＝ついている、0＝消えている。'), ask: t('What do the lamps show in minute {0}?', '{0}分目のランプは？') },
      { title: t('Fireflies on the Hedge', '生け垣のホタル'), story: t('Eight fireflies sit on a round hedge, so the last one is next to the first. Whether one glows in the next minute depends only on how it and its two neighbours are now, by one fixed rule for all. 1 = glows, 0 = dark.', '丸い生け垣に、8匹のホタルが輪になって止まっています（最後と最初も隣どうし）。次の1分に光るかどうかは、いまの自分と両隣の状態だけで決まり、決まりは全員同じです。1＝光る、0＝光らない。'), ask: t('What do the fireflies show in minute {0}?', '{0}分目のホタルは？') },
    ],
  },
  mill: {
    form: NUMBER,
    ops: { why: t('Its steps, one after the other: {0*}', '手順の順番：{0*}'), list: t('Possible steps: A add {0}; B subtract {1}; C double; D triple; E add the sum of its digits; F write the digits backwards (120 becomes 21).', 'できる手順：A {0}を足す、B {1}を引く、C 2倍する、D 3倍する、E 各けたの数字の合計を足す、F 数字を逆から読む（120は21になる）'), became: t('{0} became {1}.', '{0}は{1}になりました。') },
    skins: [
      { title: t('The Number Mill', '数の水車'), story: t('Whatever number you put into the old mill, it always does the same {0} different steps, one after the other.', '古い水車に数を入れると、いつも同じ{0}つの別々の手順を、同じ順番で行います。'), ask: t('What does {0} become?', '{0}はいくつになりますか？') },
      { title: t('The Wizard’s Kettle', '魔法のやかん'), story: t('A kettle in the Tavern changes numbers: always the same {0} different steps, one after the other.', '酒場にある不思議なやかんは、入れた数を変えます。いつも同じ{0}つの別々の手順を、同じ順番で行います。'), ask: t('What does {0} become?', '{0}はいくつになりますか？') },
    ],
  },
  belt: {
    form: NUMBER,
    ops: { why: t('Size repeats every {0}, colour every {1}, shape every {2}.', '大きさは{0}個、色は{1}個、形は{2}個ごとにくり返します。'), list: t('Parcels 1 to {0}: {1*}', '1個目から{0}個目まで：{1*}') },
    skins: [
      { title: t('The Endless Belt', '終わらないベルト'), story: t('Parcels ride along the belt of the Research Dock. Size, colour and shape each repeat in a fixed cycle of their own, none longer than {0} parcels.', '研究ドックのベルトを、荷物が次々に流れてきます。大きさ、色、形は、それぞれ別の決まった順でくり返します。くり返しは、どれも{0}個以内です。'), ask: t('What is the number of the first {0}?', '最初の「{0}」は何個目？') },
      { title: t('The Festival String', 'お祭りの飾りひも'), story: t('A very long string of paper shapes hangs across the Village Square. Size, colour and shape each repeat in a fixed cycle of their own, none longer than {0} pieces.', '村の広場に、紙の飾りをつないだ長いひもがかかっています。大きさ、色、形は、それぞれ別の決まった順でくり返します。くり返しは、どれも{0}個以内です。'), ask: t('What is the number of the first {0}?', '最初の「{0}」は何個目？'), ops: { list: t('Pieces 1 to {0}: {1*}', '1個目から{0}個目まで：{1*}') } },
    ],
  },
  // Q4: plans
  route: {
    form: t('The letters in the order of the visits, for example {0}', '回る順に記号を並べる。例：{0}'),
    ops: { why: t('{0} coins in {1} minutes', '{1}分で{0}コイン'), from: t('Minutes from the harbour: {0#}', '港からの分数：{0#}'), way: t('Minutes between {0} and: {1#}', '{0}との間の分数：{1#}'), pay: t('Pay in coins: {0#}', '報酬のコイン：{0#}') },
    skins: [
      { title: t('Parcels before Dark', '日暮れまでの配達'), story: t('Crane delivers parcels from the harbour and has {0} minutes until dark. Every stop pays once, on arrival. Crane need not come back.', 'ツルが港から荷物を届けます。日暮れまであと{0}分。着いた場所ごとに1回、報酬がもらえます。港に戻る必要はありません。'), ask: t('Which stops, in which order, bring the most coins?', 'どこをどの順に回ると、コインが最も多くもらえますか？') },
      { title: t('Mushrooms before the Rain', '雨の前のきのこ狩り'), story: t('Rabbit gathers mushrooms and has {0} minutes until the rain comes. Every place can be picked once. Rabbit need not come back.', 'ウサギがきのこ狩りに出かけます。雨が降るまであと{0}分。同じ場所で採れるのは1回だけです。戻る時間は考えません。'), ask: t('Which places, in which order, bring the most mushrooms?', 'どこをどの順に回ると、きのこが最も多く採れますか？'), ops: { from: t('Minutes from the camp: {0#}', '冒険キャンプからの分数：{0#}'), pay: t('Mushrooms: {0#}', 'きのこの数：{0#}'), why: t('{0} mushrooms in {1} minutes', '{1}分できのこ{0}本') } },
    ],
  },
  cargo: {
    form: t('The letters, in any order, for example {0}', '記号を並べる（順番は自由）。例：{0}'),
    ops: { why: t('{0} coins with {1} kg', '{1}kgで{0}コイン'), item: t('{0} {1}: {2} kg, {3} coins', '{0} {1}：{2}kg、{3}コイン'), pair: t('{0} and {1} together bring {2} extra coins.', '{0}と{1}を両方積むと、さらに{2}コインもらえます。'), clash: t('{0} and {1} must not travel together.', '{0}と{1}は一緒に積めません。') },
    skins: [
      { title: t('The Little Boat', '小さな船'), story: t('Otter’s boat to Kingdom Island carries at most {0} kg.', 'カワウソの船がキングダム島へ向かいます。積めるのは合わせて{0}kgまでです。'), ask: t('Which goods should it take to earn the most coins?', 'どれを積むと、コインが最も多くなりますか？') },
      { title: t('The Balloon Trader', '気球の商人'), story: t('Badger trades by balloon. It lifts at most {0} kg of goods.', 'アナグマは気球に乗った商人です。気球に積めるのは、合わせて{0}kgまでです。'), ask: t('Which goods should go on board to earn the most coins?', 'どれを積むと、コインが最も多くなりますか？') },
    ],
  },
  shows: {
    form: t('The letters, in any order, for example {0}', '記号を並べる（順番は自由）。例：{0}'),
    ops: { why: t('{0} points of fun', '楽しさは合計{0}'), show: t('{0} {1} at the {2}: {3}:00 to {4}:00, fun {5}', '{0} {1}（{2}）：{3}時から{4}時、楽しさ{5}') },
    skins: [
      { title: t('A Day at the Festival', 'お祭りの1日'), story: t('Mouse wants as much fun as possible at the festival. Shows are watched from start to end, never two at once. At the same place, one may begin the moment another ends; the way from the harbour to the castle or back takes an hour. After {0} shows Mouse is too tired for more.', 'ネズミはお祭りをめいっぱい楽しみたいと思っています。演目は最初から最後まで見て、同時に2つは見られません。同じ会場なら、終わった時刻に始まるものを続けて見られます。港と城の間は、移動に1時間かかります。{0}つ見ると、くたくたになって終わりです。'), ask: t('Which shows give the most fun?', 'どれを見ると、楽しさの合計が最も大きくなりますか？') },
    ],
  },
  jobs: {
    form: t('The letters of the jobs, in this order: {1*}. For example {0}', '仕事の記号を、{1*}の順に。例：{0}'),
    ops: { why: t('{0} in total', '合計{0}'), row: t('{0}: {1#}', '{0}：{1#}') },
    skins: [
      { title: t('Helpers for the Feast', '宴の手伝い'), story: t('{0} helpers prepare a feast in the Castle Court. Everybody does exactly one of the jobs, and no job is done twice: {1#}. The table shows how well each would do it.', '城の中庭の宴を、{0}匹が手伝います。1匹が1つずつ、別々の仕事をします。仕事：{1#}。表の数字は、それぞれの仕事の得意さです。'), ask: t('Who should do what, so that the numbers add up to the most?', 'どう分担すると、数字の合計が最も大きくなりますか？') },
      { title: t('Crew of the Submarine', '潜水艇の乗組員'), story: t('{0} volunteers crew the little submarine of the Research Dock. Everybody does exactly one of the jobs, and no job is done twice: {1#}. The table shows how well each would do it.', '研究ドックの小さな潜水艇に、{0}匹が乗り込みます。1匹が1つずつ、別々の仕事をします。仕事：{1#}。表の数字は、それぞれの仕事の得意さです。'), ask: t('Who should do what, so that the numbers add up to the most?', 'どう分担すると、数字の合計が最も大きくなりますか？') },
    ],
  },
  oven: {
    form: t('The letters in the order of baking, for example {0}', '焼く順に記号を並べる。例：{0}'),
    ops: { why: t('{0} coins', '合計{0}コイン'), order: t('{0} {1}: bakes {2} minutes, wanted within {3} minutes, {4} coins', '{0} {1}：焼き時間{2}分、{3}分後までに必要、{4}コイン') },
    skins: [
      { title: t('One Oven', 'オーブンは1つ'), story: t('Hedgehog’s bakery has one oven that takes one order at a time. The first goes in now, the next as soon as it is done. An order is paid only if it is ready in time.', 'ハリネズミのパン屋には、オーブンが1つしかなく、一度に焼けるのは1つの注文だけです。最初の注文をいま入れ、焼けたらすぐ次を入れます。時間までに焼けた注文だけ、お金がもらえます。'), ask: t('Which orders, in which order, bring the most coins?', 'どれをどの順に焼くと、コインが最も多くもらえますか？') },
    ],
  },
  // Q5: orders
  line: {
    form: t('All names in order, for example {0}, {1}, {2} …', '全員の名前を順番に。例：{0}、{1}、{2}…'),
    skins: [
      { title: t('The Queue at the Ferry', '船を待つ列'), story: t('{0&} queue for the ferry, one behind the other.', '{0&}が、船を待って一列に並んでいます。'), ask: t('In which order do they stand, from first to last?', '先頭から順に、どう並んでいますか？'), ops: QUEUE },
      { title: t('One Lap of the Test Track', 'テストトラック1周'), story: t('{0&} ran one lap of the Test Track. No two finished at the same time.', '{0&}が、テストトラックを1周走りました。同着はありません。'), ask: t('In which order did they finish, from first to last?', '1位から順に、どんな順位でしたか？'), ops: FINISH },
      { title: t('Neighbours in the Tower', '塔のご近所さん'), story: t('{0&} live in a narrow tower, one on each floor. No floor is empty.', '{0&}が、細長い塔に、1つの階に1匹ずつ住んでいます。空いている階はありません。'), ask: t('Who lives where, from the bottom to the top?', '一番下の階から順に、だれが住んでいますか？'), ops: FLOORS },
    ],
  },
  ring: {
    form: t('All names in order, starting with {0}, for example {0}, {1}, {2} …', '{0}から始めて、全員の名前を順番に。例：{0}、{1}、{2}…'),
    ops: {
      beside: t('{0} and {1} are right next to each other.', '{0}と{1}は隣どうしです。'), apart: t('{0} and {1} are not next to each other.', '{0}と{1}は隣どうしではありません。'),
      gap1: t('The shorter way around, exactly one is between {0} and {1}.', '近いほうの回り方で、{0}と{1}の間にはちょうど1匹います。'), gap2: t('The shorter way around, exactly two are between {0} and {1}.', '近いほうの回り方で、{0}と{1}の間にはちょうど2匹います。'),
      cw: t('Clockwise, {1} comes directly after {0}.', '時計回りで、{0}のすぐ次は{1}です。'), cw2: t('Clockwise, {1} is the second one after {0}.', '時計回りで、{0}の2つ次は{1}です。'), cw3: t('Clockwise, {1} is the third one after {0}.', '時計回りで、{0}の3つ次は{1}です。'),
    },
    skins: [
      { title: t('The Round Table', '丸いテーブル'), story: t('{0&} sit around a round table in the tavern, evenly spaced.', '{0&}が、酒場の丸いテーブルに、同じ間隔で座っています。'), ask: t('Who sits where, clockwise, starting with {0}?', '{0}から時計回りに、どの順で座っていますか？') },
      { title: t('The Circle on the Hill', '丘の上の輪'), story: t('{0&} stand in a circle on the Moot Hill, evenly spaced.', '{0&}が、弁論の丘で輪になって、同じ間隔で立っています。'), ask: t('Who stands where, clockwise, starting with {0}?', '{0}から時計回りに、どの順で立っていますか？') },
    ],
  },
  hats: {
    form: t('All colours in order, for example {0}, {1}, {2} …', '全部の色を順番に。例：{0}、{1}、{2}…'),
    skins: [
      { title: t('Hats on the Pier', '桟橋の帽子'), story: t('{0&} stand side by side on the pier, each with a hat of another colour.', '{0&}が、桟橋に横一列で並んでいます。帽子の色は、全員ちがいます。'), ask: t('Which colours are the hats, from left to right?', '帽子の色は、左から順に何色ですか？'), ops: HATS },
      { title: t('Kites over the Beach', '浜辺の凧'), story: t('{0&} fly kites side by side on the beach, each in another colour.', '{0&}が、浜辺に横一列で並んで凧をあげています。凧の色は、全部ちがいます。'), ask: t('Which colours are the kites, from left to right?', '凧の色は、左から順に何色ですか？'), ops: KITES },
    ],
  },
} satisfies Record<string, KindText>;
export type KindId = keyof typeof TEXT;
