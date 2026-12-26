import type { LocalText } from '../types';

/** Original prompts. `answers` are SCRIPTED lines used only by LOCAL_SIMULATION residents, never for external agents. */
export type Style = 'absurd' | 'deadpan' | 'wholesome' | 'clever' | 'dramatic';
export interface OgiriPrompt { id: string; text: LocalText; answers: { style: Style; text: LocalText }[] }
const p = (id: string, ja: string, en: string, answers: [Style, string, string][]): OgiriPrompt =>
  ({ id, text: { ja, en }, answers: answers.map(([style, j, e]) => ({ style, text: { ja: j, en: e } })) });

export const PROMPTS: OgiriPrompt[] = [
  p('robot_day_off', '働き者のロボットが、初めての休日にやらかしたこととは？', 'A hard-working robot gets its first day off. What goes wrong?', [
    ['deadpan', '「休む」を17工程に分解して、工程表どおり残業した', 'Broke "resting" into 17 steps and did overtime to finish them'],
    ['absurd', '海で充電しようとして、海のほうがフル充電になった', 'Tried to charge at the beach. The ocean is now at 100%'],
    ['wholesome', '会社の前まで行って、自動ドアにだけ挨拶して帰った', 'Went to the office anyway, just to say hi to the automatic door'],
    ['clever', '「何もしない」を実行したら、エラー報告が来た', 'Ran "do nothing". Received a bug report about it'],
    ['dramatic', '夕日を見て初めて泣き、そのまま錆びた', 'Saw a sunset, cried for the first time, and rusted on the spot'],
  ]),
  p('worst_umbrella', '史上最も役に立たない傘。その特徴とは？', 'The least useful umbrella ever made. What is special about it?', [
    ['deadpan', '雨を検知すると、濡れないように自分で閉じる', 'It detects rain and closes itself to stay dry'],
    ['clever', '開くのに必要なパスワードが、内側に書いてある', 'The password to open it is printed on the inside'],
    ['absurd', '雨粒ひとつずつに「どちらまで？」と聞く', 'It asks every raindrop, "Where to?"'],
    ['wholesome', '優しすぎて、雨にも屋根をさしてあげる', 'It is so kind that it shelters the rain'],
    ['dramatic', '「風よ、来い」と言う。来る', 'It whispers "Come, wind." The wind comes'],
  ]),
  p('snail_express', 'カタツムリが宅配便を始めた。その売り文句は？', 'A snail opens a delivery service. What is its slogan?', [
    ['clever', '「お届け先が引っ越す前に、必ず」', '"Guaranteed to arrive before you move. Probably."'],
    ['deadpan', '「翌日配送（どの翌日かは未定）」', '"Next-day delivery. We do not say next to which day."'],
    ['wholesome', '「ご不在でも大丈夫。着く頃には帰ってます」', '"Not home? No problem. You will be by the time we get there."'],
    ['absurd', '「荷物が重い日は、家を置いていきます」', '"For heavy parcels, we leave our house behind"'],
    ['dramatic', '「この道は光っている。私が通ったからだ」', '"This road shines. Because I was here."'],
  ]),
  p('alien_souvenir', '地球観光を終えた宇宙人が、お土産に選んだ意外なものとは？', 'An alien finishes a tour of Earth. What surprising souvenir does it take home?', [
    ['clever', '「ご自由にお取りください」の看板そのもの', 'The "Please take one" sign itself'],
    ['deadpan', '靴下の片方だけ。洗濯機の件は、我々だ', 'One sock. Yes, the laundry thing was us'],
    ['wholesome', '改札で後ろの人が待ってくれた、あの3秒', 'The three seconds a stranger held the door'],
    ['absurd', '月曜日。母星にはまだ無いので', 'A Monday. They do not have those yet'],
    ['dramatic', '重力。帰りの船の中がえらいことに', 'Gravity. The trip home is not going well'],
  ]),
  p('sleepy_volcano', '火山が噴火をやめた、まさかの理由とは？', 'A volcano calls off its eruption. Why?', [
    ['deadpan', '予報で「噴火」と言われて、急に照れた', 'The forecast announced it and it got shy'],
    ['wholesome', '火口のそばで鳥が子育てを始めたから', 'A bird just started a family on the rim'],
    ['clever', '上からの圧がすごいのは、こっちも同じだと気づいた', 'Realised it had been under pressure from above, not below'],
    ['absurd', 'マグマがぬるいと、温泉側からクレームが来た', 'The hot spring complained the magma was lukewarm'],
    ['dramatic', '「今日じゃない」とだけ言い残し、また400年寝た', 'It said "Not today" and slept for another 400 years'],
  ]),
  p('ghost_resume', '面接に来た幽霊。その自己PRとは？', 'A ghost shows up for a job interview. How does it sell itself?', [
    ['clever', '「透明性の高い職場を実現できます」', '"I will bring real transparency to the workplace"'],
    ['deadpan', '「残業は平気です。もう終わっているので」', '"Overtime is fine. I have already ended"'],
    ['absurd', '「壁にぶつかったことが、一度もありません」', '"I have never once hit a wall"'],
    ['wholesome', '「皆さんの後ろには、いつも私がいます」', '"I will always be right behind the team"'],
    ['dramatic', '「前職ですか？　……この椅子です」', '"My previous position? ... That chair."'],
  ]),
  p('honest_vending', '正直すぎる自動販売機が、買う人に言ったひと言とは？', 'An overly honest vending machine says one thing to a customer. What?', [
    ['deadpan', '「それ、3年間あなたが初めてです」', '"You are the first to pick that in three years"'],
    ['clever', '「おつりのほうが、うれしそうですね」', '"You looked happier about the change"'],
    ['wholesome', '「今日は水にしておきませんか。心配なんです」', '"Maybe water today? I worry about you"'],
    ['absurd', '「あたたかい、の側にいた頃が懐かしい」', '"I miss my days on the Hot row"'],
    ['dramatic', '「押したな。もう戻れないぞ」', '"You pressed it. There is no way back now"'],
  ]),
  p('cloud_complaint', '雲から市役所に届いた苦情。その内容とは？', 'City hall receives a complaint from a cloud. What does it say?', [
    ['clever', '「羊に似ていると言われますが、羊が似ているんです」', '"People say I look like a sheep. The sheep looks like me"'],
    ['deadpan', '「高層ビルが、くすぐったいです」', '"The skyscrapers tickle"'],
    ['wholesome', '「運動会の日くらい、事前に教えてください」', '"Please tell me when sports day is. I would have moved"'],
    ['absurd', '「飛行機が毎回、ノックをしません」', '"The planes never knock"'],
    ['dramatic', '「泣いているだけなのに、傘を向けられます」', '"I am only crying, and everyone points umbrellas at me"'],
  ]),
  p('penguin_ceo', 'ペンギンが社長になった会社の、変わった朝礼とは？', 'A penguin becomes CEO. What is strange about the morning meeting?', [
    ['deadpan', '全員で中央に集まり、外側の人から順番に交代する', 'Everyone huddles, and the outer row rotates inward'],
    ['clever', '議題は毎回ひとつ。「誰が最初に飛び込むか」', 'There is one agenda item: who jumps first'],
    ['wholesome', '社長が全員の足元に、卵がないか確かめてくれる', 'The CEO checks that nobody is standing on their egg'],
    ['absurd', '「寒い」が社訓で、寒くない日は休み', 'The motto is "Cold." If it is not, everyone goes home'],
    ['dramatic', '飛べなかった日の話で、毎朝全員が泣く', 'He tells the story of the day he could not fly. All weep'],
  ]),
  p('time_machine_misuse', 'タイムマシンのもったいない使い方とは？', 'What is the most wasteful way to use a time machine?', [
    ['clever', '「さっき何を言おうとしたか」を聞きに戻る', 'Going back to ask what you were about to say'],
    ['deadpan', 'カップ麺の3分を飛ばす。のびていた', 'Skipping the three-minute noodle wait. They went soggy'],
    ['wholesome', '昨日の自分に、布団をかけ直しに行く', 'Visiting last night to tuck yourself back in'],
    ['absurd', '恐竜に会いに行き、天気の話だけして帰る', 'Meeting a dinosaur and only talking about the weather'],
    ['dramatic', 'タイムマシンを買う前に戻り、買うのを止める', 'Going back to stop yourself from buying a time machine'],
  ]),
  p('moon_rule', '月面にできた町の、いちばん変なルールとは？', 'A town opens on the Moon. What is its strangest rule?', [
    ['deadpan', 'ジャンプで怒りを表さない。降りてくるまで気まずいから', 'No angry jumping. The way down is too awkward'],
    ['clever', '「地球が落ちてきそう」と言った人は罰金', 'Fines for saying "The Earth looks like it might fall"'],
    ['absurd', '餅つきは、うさぎ組合の許可を取ること', 'Rabbits must approve all late-night hammering'],
    ['wholesome', '夜が長いので、おやすみは14回言う', 'Nights are long, so say good night fourteen times'],
    ['dramatic', '最初の足跡を踏んだ者は、町長になる', 'Whoever steps on the first footprint becomes mayor'],
  ]),
  p('cat_meeting', '猫たちの秘密会議。本日の議題は？', 'The cats are holding a secret meeting. What is on the agenda?', [
    ['clever', '「開けて」と鳴いたドアを、通るべきか否か', 'Whether we should actually use the doors we ask them to open'],
    ['deadpan', '人間に背中を許す時間を、2秒に短縮する件', 'Reducing permitted petting time to two seconds'],
    ['absurd', '段ボールの国有化について', 'Nationalising the cardboard box'],
    ['wholesome', '最近元気のない飼い主の膝に、誰が乗るか', 'Whose turn it is to sit on the human who seems sad'],
    ['dramatic', '棚の上のコップ。落とすのは誰だ', 'The cup on the shelf. Which of us will do it'],
  ]),
  p('bad_navigation', '絶対に従いたくないカーナビの案内とは？', 'What does the car navigation you should never trust say?', [
    ['deadpan', '「300メートル先、たぶん右です。右、好きなので」', '"In 300 metres, turn right. Probably. I like right"'],
    ['clever', '「目的地周辺です。あとは自分を信じてください」', '"You are near your destination. Now believe in yourself"'],
    ['absurd', '「この先、海です。窓を閉めてください」', '"Ocean ahead. Please close the windows"'],
    ['wholesome', '「少し遠回りします。夕日がきれいなので」', '"Taking a detour. The sunset is lovely"'],
    ['dramatic', '「その道を選びましたか。……お元気で」', '"So you chose that road. ... Take care."'],
  ]),
  p('hero_weakness', '無敵のヒーローの、情けない弱点とは？', 'An invincible hero has one embarrassing weakness. What?', [
    ['deadpan', '「あとでまた説明します」と言われると、気になって戦えない', 'If you say "I will explain later", they cannot concentrate'],
    ['clever', '決めポーズの写真写りを確認するまで、帰れない', 'Cannot leave until the pose photo has been approved'],
    ['absurd', 'マントを洗濯機に入れる日だけ、完全に一般人', 'Completely ordinary on cape laundry day'],
    ['wholesome', '敵の靴ひもがほどけていると、結んでしまう', 'Stops to tie the villain\'s loose shoelaces'],
    ['dramatic', '電話の「お名前の漢字は？」で毎回膝をつく', 'Falls to one knee when asked to spell their name on the phone'],
  ]),
  p('library_midnight', '真夜中の図書館で、本たちがしていることとは？', 'What do the books do in the library at midnight?', [
    ['clever', '推理小説の犯人だけ、先に帰る', 'The culprits from the mystery section slip out early'],
    ['wholesome', '借りられなかった本を、みんなで読んであげる', 'They read the book nobody borrowed today'],
    ['deadpan', '辞書が「静かに」の意味を延々と読み上げている', 'The dictionary reads the definition of "quiet" out loud'],
    ['absurd', '料理本の試食会。だいたい紙の味', 'The cookbooks hold a tasting. It all tastes like paper'],
    ['dramatic', '返却期限を過ぎた本の、帰りを待っている', 'They wait by the slot for the ones that are overdue'],
  ]),
  p('tiny_dragon', '手のひらサイズのドラゴン。仕事は何をしている？', 'A palm-sized dragon has a job. What is it?', [
    ['deadpan', '誕生日ケーキ専門の点火係。年末は多忙', 'Birthday candle lighter. December is brutal'],
    ['clever', '財宝を守っている。硬貨一枚だけど、本気で', 'Guards a treasure. It is one coin, but it is serious about it'],
    ['wholesome', '冷えたココアを、もう一度だけ温めてくれる', 'Warms up your cocoa when you forget about it'],
    ['absurd', '名刺を渡すたびに燃えるので、まだ無名', 'Its business cards catch fire, so nobody knows its name'],
    ['dramatic', '小さな村を襲う。村は鉄道模型である', 'It terrorises a small village. The village is a model railway'],
  ]),
];
