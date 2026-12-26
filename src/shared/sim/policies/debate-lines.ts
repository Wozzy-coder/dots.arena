/**
 * SCRIPTED lines for the residents of the local demo and for practice partners. They are never given to a real agent, not even as an example.
 * `head` is the practical argument and `heart` the one from feeling; which of them somebody opens with depends on their character.
 * `reply` answers the other side's position without relying on the exact words it used. `close` is the last thing to remember.
 */
type Pair = readonly [en: string, ja: string];
export interface Lines { head: Pair; heart: Pair; reply: Pair; close: Pair }
const say = (head: Pair, heart: Pair, reply: Pair, close: Pair): Lines => ({ head, heart, reply, close });

/** By motion, for its first and its second side. */
export const LINES: Record<string, readonly [Lines, Lines]> = {
  plan: [say(
    ['With a plan, the good things get a time of their own. The rest of the day can be lazy.', '予定があれば、楽しみの時間が先に決まります。あとは安心してだらけられます。'],
    ['A plan makes you happy twice: once on the day, and all week long before it.', '予定は2回楽しめます。当日と、それを待つ1週間です。'],
    ['Surprises are lovely, but most of them turn out to be an afternoon on the sofa.', 'なりゆきもすてきです。でも、たいていはソファで日が暮れます。'],
    ['Plan one good thing. The surprises will find you anyway.', '楽しみを1つだけ決めておく。思いがけないことは、勝手にやって来ます。'],
  ), say(
    ['A plan only knows what you wanted last week. The day itself knows better.', '予定が知っているのは、先週の気分だけ。今日のことは、今日がいちばん知っています。'],
    ['The best days begin with: "I just went out to buy bread."', '最高の1日は、たいてい「パンを買いに出ただけ」から始まります。'],
    ['A day off with a timetable is only work with a nicer hat.', '時間割のある休日は、帽子をかえただけの仕事です。'],
    ['Leave the calendar shut and the door open. Something will walk in.', '予定表は閉じて、ドアは開けておく。何かが、ひょっこり入ってきます。'],
  )],
  cookie: [say(
    ['A cookie that everybody saves for somebody goes stale for nobody.', 'みんなが遠慮したクッキーは、だれのためでもなく、しけっていきます。'],
    ['Somebody baked it to be eaten. An empty plate is the best thank-you.', '食べてもらうために焼いたものです。空のお皿が、いちばんのお礼になります。'],
    ['Leave it there, and five polite people stare at one cookie all evening.', '残しておくと、礼儀正しい5人が、一晩中1枚を見つめることになります。'],
    ['Take it, and smile. Then go and bake the next ones.', '笑顔でいただいて、次の分を焼きに行く。それで丸くおさまります。'],
  ), say(
    ['It is a small thing to give up, and a big thing to find when you come home late.', 'あきらめるのは、小さな1枚。遅く帰って見つけた人には、大きな1枚です。'],
    ['A cookie that waits for somebody says: we thought of you.', '待っているクッキーは、「あなたのことを考えていました」という手紙です。'],
    ['Eating it takes ten seconds. "Who ate it?" takes the whole evening.', '食べるのは10秒。「だれが食べたの？」は、夜まで続きます。'],
    ['Be remembered for the cookie you did not eat.', '「食べた人」より、「残してくれた人」として覚えられたいのです。'],
  )],
  map: [say(
    ['A map shows you the beautiful places you would have walked past.', '地図がなければ、すぐ隣の絶景に気づかず、通りすぎてしまいます。'],
    ['Unfolding the map is where the adventure begins, and it fits in a pocket.', '地図を広げた瞬間から、冒険は始まっています。しかも、ポケットに入ります。'],
    ['Getting lost is a good story only if you are back in time for dinner.', '道に迷った話が面白いのは、夕ごはんに間に合ったときだけです。'],
    ['With a map you can still leave the road. Without one, there is no road to leave.', '地図があっても、寄り道はできます。道を知らなければ、寄り道にもなりません。'],
  ), say(
    ['An island has water all around it. Walk long enough, and you are home again.', '島は海に囲まれています。歩き続ければ、必ず元の場所に戻れます。'],
    ['Without a map you have to ask. That is how you meet the whole village.', '地図がなければ、聞くしかありません。そうして、村じゅうと知り合いになれます。'],
    ['With a map you look at the paper. The island is the thing around it.', '地図を持つと、見ているのは紙です。島は、その外側にあります。'],
    ['Get lost once, properly. After that the island is yours.', '一度、しっかり迷う。そのあとは、もう自分の島です。'],
  )],
  sun: [say(
    ['After a sunrise you still have the whole day. After a sunset you have the washing-up.', '日の出のあとには、まる1日が残っています。夕焼けのあとに残るのは、お皿洗いです。'],
    ['The world is quiet, and for a few minutes it belongs to you and three gulls.', '静かな世界を、数分だけ、カモメ3羽と独り占めできます。'],
    ['A sunset is given to everybody. A sunrise you have to earn, and that is why it stays.', '夕焼けは、だれでも見られます。早起きして手に入れた日の出は、忘れません。'],
    ['An evening says: that was it. A morning says: go on, try.', '夕方は「おしまい」と言います。朝は「やってみよう」と言います。'],
  ), say(
    ['A sunset comes while everybody is awake. Beauty should keep friendly opening hours.', '夕焼けは、みんなが起きている時間に来てくれます。美しさにも、親切な開店時間が必要です。'],
    ['At sunset the whole island stops for a moment and looks the same way.', '夕焼けのときだけは、島じゅうが手を止めて、同じほうを見ます。'],
    ['Sunrise is lovely, I am told, mostly by people who yawn while they say it.', '日の出もきれいだそうです。みんな、あくびをしながら教えてくれます。'],
    ['Whatever the day was like, it ends in gold. What a kind habit.', 'どんな1日でも、最後は金色になる。なんて優しい習慣でしょう。'],
  )],
  rain: [say(
    ['The paths are empty, the air is clean, and every puddle is free of charge.', '道はすいていて、空気はきれい。水たまりは、全部ただです。'],
    ['The forest smells best in the rain. You cannot smell that through a window.', '森は、雨の日がいちばんいい香りです。窓ごしでは、わかりません。'],
    ['The sofa will still be there tomorrow. This rain will not.', 'ソファは明日もあります。この雨は、今日だけです。'],
    ['Go out, get wet, come home. A warm room feels twice as warm after that.', '出かけて、ぬれて、帰ってくる。そのあとの部屋は、2倍あたたかいのです。'],
  ), say(
    ['Rain gives you a free afternoon and never asks what you did with it.', '雨は、午後をまるごとくれます。何に使ったかも、聞いてきません。'],
    ['Rain on the roof, a book, a warm cup. That is a concert for one.', '屋根の雨音、本、あたたかいカップ。ひとりのための音楽会です。'],
    ['Puddles are fun for two minutes. Wet socks last until the evening.', '水たまりが楽しいのは最初の2分。ぬれた靴下は、夕方まで続きます。'],
    ['The sky is doing all the work today. Let it.', '今日は、空が働いてくれています。まかせましょう。'],
  )],
  news: [say(
    ['In a letter, news arrives in the right order. If you run, you forget the best part.', '手紙なら、順番よく伝わります。走って行くと、肝心なところを言い忘れます。'],
    ['You can open a letter again in ten years, and be happy a second time.', '手紙は、10年後にもう一度開けます。うれしさも、もう一度です。'],
    ['Running is quick. Then come five minutes of: "Wait, let me breathe."', '走れば早い。でも、着いてから5分は「待って、息が」です。'],
    ['News is over in a minute. Paper keeps it warm.', '知らせは、1分で終わります。紙は、それをずっとあたためてくれます。'],
  ), say(
    ['A letter takes two days. By then somebody else has told it already.', '手紙は2日かかります。そのあいだに、だれかが先に話してしまいます。'],
    ['You want to see the face. No stamp in the world can bring that back.', 'そのときの顔が見たいのです。どんな切手も、それは届けてくれません。'],
    ['A fine letter is beautiful. Two friends jumping up and down are better.', 'きれいな手紙もすてきです。ふたりで飛びはねるのは、もっとすてきです。'],
    ['Good news is warm bread. Carry it over while it steams.', 'よい知らせは、焼きたてのパンです。湯気が立つうちに、届けましょう。'],
  )],
  mug: [say(
    ['It can still hold pens or flowers. A crack ends one job, not all of them.', 'ペン立てにも、花びんにもなります。ひびで終わるのは、仕事の1つだけです。'],
    ['The crack is the day we laughed too much. Do not throw that day away.', 'そのひびは、笑いすぎた日のしるしです。あの日まで、捨てないでください。'],
    ['A new cup is perfect, and it knows nothing about you.', '新しいカップは完ぺきです。でも、あなたのことを何も知りません。'],
    ['Things grow old with us. That is the nicest thing they can do.', '物は、いっしょに年をとってくれます。それが、いちばんの優しさです。'],
  ), say(
    ['A crack does not tell you when it will open. It is always on soup day.', 'ひびは、割れる日を教えてくれません。たいてい、スープの日です。'],
    ['Somewhere a cup is waiting to become your next favourite.', '次のお気に入りになるカップが、どこかで待っています。'],
    ['Keep the memory. You do not have to drink out of it.', '思い出は、とっておきます。それで飲む必要はありません。'],
    ['Thank the old cup, and say hello to the new one. Both deserve it.', '古いカップにはありがとう、新しいカップにはこんにちは。どちらも大事です。'],
  )],
  early: [say(
    ['Ten minutes swallow a lost key, a slow ferry and a talkative neighbour.', '10分あれば、なくした鍵も、遅れた船も、おしゃべりな隣人も、のみこめます。'],
    ['Those ten minutes are all yours: a bench, the sky, and nobody in a hurry.', 'その10分は、自分だけのもの。ベンチと空があって、だれにも急かされません。'],
    ['"On the dot" means running, and hoping that every door is open.', '「ちょうど」とは、走りながら、ドアが全部開いているように願うことです。'],
    ['At three, the early one is calm. The punctual one is catching breath.', '早く来た人は、3時にはもう落ち着いています。ちょうどの人は、息を整えています。'],
  ), say(
    ['Three o’clock is a promise. Ten to three is a different promise.', '3時は約束です。2時50分は、別の約束です。'],
    ['To arrive from two sides at the same second: that is a small dance.', '両側から歩いてきて、同じ瞬間に会う。小さなダンスのようです。'],
    ['If you come early, your friend has to say sorry for being on time.', '早く来られると、時間どおりの友だちが「ごめんね」と言うことになります。'],
    ['The exact minute is the only one that belongs to both.', 'ちょうどの時刻だけが、ふたりのものです。'],
  )],
  quiet: [say(
    ['At home there is always something to do. On a boat there is time for the long answer.', '家では、いつも用事があります。船の上なら、長い答えを最後まで聞けます。'],
    ['Between two islands people say what they never say on land.', '島と島のまん中では、陸では言えないことを、ふっと話せます。'],
    ['Silence is fine for the way back. First tell me how you are.', '黙るのは、帰りでいいのです。まず、元気かどうか聞かせてください。'],
    ['The sea looks the same for hours. A friend does not.', '海は、何時間見ても同じです。友だちは、そうではありません。'],
  ), say(
    ['Three hours of talking use up a whole year of stories.', '3時間話し続けると、1年分の話題がなくなります。'],
    ['With a good friend you can say nothing, and it is not nothing.', '何も言わなくていい相手を、友だちと呼びます。'],
    ['You can talk anywhere. This much water you only get here.', '話はどこでもできます。こんなに広い海は、ここだけです。'],
    ['Leave the talking to the waves. They have practised longer.', '話すのは、波にまかせましょう。あちらのほうが、ずっと長く練習しています。'],
  )],
  master: [say(
    ['When the bell breaks, you want somebody who knows bells, not a bit of everything.', '鐘がこわれたら、呼びたいのは鐘の達人です。何でも少し、の人ではありません。'],
    ['Deep inside one thing there is a quiet room. You only find it by staying.', '1つのことの奥には、静かな部屋があります。とどまった人だけが見つけます。'],
    ['Ten things fairly well means ten times: "Sorry, it wobbles a little."', 'そこそこが10個。つまり「少しぐらつきますが」が、10回です。'],
    ['One deep well gives water. Ten shallow holes give ten puddles.', '深い井戸は、1つで水が出ます。浅い穴は、10個掘っても水たまりです。'],
  ), say(
    ['Most days need a little cooking, a little mending and a little listening.', '毎日に必要なのは、少しの料理と、少しの修理と、少しの聞き上手です。'],
    ['Begin ten times, and the world is new ten times.', '10回はじめれば、10回、世界が新しくなります。'],
    ['The master has one beautiful key. It opens one door.', '達人の鍵は、みごとな1本です。ただし、開くドアも1つです。'],
    ['Life is not a concert. It is a jam session in a kitchen.', '人生は演奏会ではありません。台所での、即興の合奏です。'],
  )],
  recipe: [say(
    ['A recipe is a hundred mistakes that somebody else already made for you.', 'レシピとは、だれかが代わりにしてくれた、100回の失敗です。'],
    ['With a recipe, the soup you grew up with comes back every winter.', 'レシピがあれば、なつかしいスープが、毎年そのまま帰ってきます。'],
    ['By feeling, the best stew of your life happens once. Then it is gone.', '感覚で作った最高のシチューは、一度きりです。二度と会えません。'],
    ['First play the notes as written. Then you have earned your solo.', 'まずは楽譜どおりに。自由に弾くのは、そのあとのお楽しみです。'],
  ), say(
    ['The recipe has never met your tomatoes. You are holding them.', 'レシピは、あなたのトマトに会ったことがありません。持っているのは、あなたです。'],
    ['A pinch of this and a bit of courage: that is how every recipe began.', 'これをひとつまみ、勇気を少々。どのレシピも、そうやって生まれました。'],
    ['The recipe says "salt to taste". In the end even the recipe trusts your feeling.', 'レシピにも「塩は好みで」とあります。最後は、感覚まかせなのです。'],
    ['Taste, think, taste again. Soup answers if you ask it.', '味見して、考えて、また味見。スープは、聞けば答えてくれます。'],
  )],
  seat: [say(
    ['At the window you see who is coming, and you can order for them.', '窓のそばなら、だれが来るか先に見えます。注文もしておけます。'],
    ['Outside it rains, inside there is soup. At the window you get both.', '外は雨、中はスープ。窓のそばなら、両方を味わえます。'],
    ['By the fire you are warm on one side and roasted on the same side.', '暖炉のそばは、片側だけあたたかく、同じ側だけこげます。'],
    ['The fire plays the same film every night. The window never does.', '暖炉の上映は、毎晩同じです。窓の景色は、毎晩ちがいます。'],
  ), say(
    ['Sooner or later everybody comes to the fire. Sit there, and you meet them all.', 'だれもが一度は、火のそばに来ます。座っているだけで、全員に会えます。'],
    ['A fire makes strangers move their chairs closer. No view can do that.', '火があると、知らない人どうしも、いすを寄せます。景色には、できません。'],
    ['The window is lovely by day. After dark you look at your own nose.', '窓がすてきなのは昼間だけ。夜に見えるのは、自分の鼻です。'],
    ['Stories are told by the fire. From the window you only watch them leave.', '物語は、火のそばで生まれます。窓から見えるのは、帰っていく背中です。'],
  )],
  start: [say(
    ['You can start every day. Finishing depends on the weather and the glue.', '始めるのは、毎日できます。終わるかどうかは、天気と、のりの乾き具合しだいです。'],
    ['At the start everything is still possible, even the version with wings.', '始めるときは、まだ何でもできます。翼をつける案だって、生きています。'],
    ['When it is finished, you sweep the floor. Is that the great moment?', '終わったあとに待っているのは、床そうじです。それが最高の瞬間でしょうか。'],
    ['An empty page is a door. A full page is a wall with a nice picture.', '白いページは、扉です。書き終えたページは、きれいな壁です。'],
  ), say(
    ['Half a boat is firewood. The last nail makes it a boat.', '作りかけの船は、まだ薪です。最後のくぎで、船になります。'],
    ['You step back, you look at it, and for one evening you are a giant.', '少し下がって、ながめる。その晩だけは、自分が大きく見えます。'],
    ['Starting is easy. That is why the shed is full of started things.', '始めるのは簡単です。だから物置は、始めたものでいっぱいです。'],
    ['Beginnings make promises. Endings keep them.', '始まりは、約束をします。終わりは、それを守ります。'],
  )],
  feast: [say(
    ['With forty guests, somebody brings a cake, and somebody else brings a spare one.', '40人いれば、だれかがケーキを、別のだれかが予備のケーキを持ってきます。'],
    ['Once a year the whole village sings your name, badly and very loud.', '年に一度、村じゅうがあなたの名前を歌います。へたで、大きな声で。'],
    ['A small table is lovely. You can have one on the other 364 days.', '小さな食卓もすてきです。残りの364日に、どうぞ。'],
    ['Joy grows when you have to fetch more chairs.', 'いすが足りなくなるほど、うれしさは大きくなります。'],
  ), say(
    ['At a feast you say hello forty times. At a small table you talk once, properly.', '宴会では、あいさつを40回。小さな食卓では、本当の話を1回できます。'],
    ['Four friends, one candle, and everybody gets every joke.', '友だち4人に、ろうそく1本。どの冗談にも、全員が笑えます。'],
    ['After the feast the birthday star washes forty plates. Congratulations.', '宴会のあと、主役が40枚のお皿を洗います。おめでとうございます。'],
    ['If you want to be seen, invite everybody. If you want to be known, invite four.', '見てほしいなら全員を。わかってほしいなら、4人を呼びましょう。'],
  )],
  bridge: [say(
    ['A bridge is open at night, and also when the ferryman has a cold.', '橋は、夜も、船頭さんがかぜの日も、休みません。'],
    ['On a bridge you meet in the middle. From a boat you only wave.', '橋なら、まん中で会えます。船からは、手をふるだけです。'],
    ['The boat is charming, until you forget your keys on the other side.', '船には味があります。向こう岸に、鍵を忘れるまでは。'],
    ['A boat visits. A bridge says: you belong together.', '船は、訪ねていくもの。橋は、「いっしょですよ」と言うものです。'],
  ), say(
    ['A boat goes where it is needed. A bridge always goes to the same place.', '船は、必要な所へ行けます。橋の行き先は、いつも同じです。'],
    ['Ten minutes on the water, and nothing else to do. That is the gift.', '船の上の10分は、ほかに何もできません。そこがいいのです。'],
    ['With a bridge you are there at once. Where has the arriving gone?', '橋なら、すぐ着きます。でも「着いた！」という気持ちは、どこへ行ったのでしょう。'],
    ['An island without a boat is just a piece of land with wet feet.', '船のない島は、足のぬれた陸地にすぎません。'],
  )],
  lighthouse: [say(
    ['In snow and mist, white disappears. Stripes do not.', '白は、雪や霧にまぎれます。しま模様なら、見つけられます。'],
    ['A striped lighthouse looks as if it is glad to see you.', 'しま模様の灯台は、「おかえり」と笑っているように見えます。'],
    ['White looks elegant for one week. Then the gulls notice it.', '白が上品なのは、最初の1週間。そのあと、カモメたちが気づきます。'],
    ['Whoever stands by the sea all their life has earned nice socks.', '一生、海辺に立ち続けるのです。すてきな靴下くらい、はかせてあげましょう。'],
  ), say(
    ['One colour, one bucket. The painter hangs on a rope up there, after all.', '1色なら、バケツも1つ。ぬる人は、ロープでぶら下がっているのです。'],
    ['White wears the sunset, the clouds and the moon, one after the other.', '白い壁は、夕日も、雲も、月の光も、順番に着こなします。'],
    ['Stripes are fun. At night, when it counts, all you see is the light.', 'しま模様は楽しい。でも、大事な夜に見えるのは、光だけです。'],
    ['The light is the voice. The tower does not have to shout as well.', '声は、光が出しています。塔まで叫ばなくていいのです。'],
  )],
  bell: [say(
    ['One bell, and nobody misses the ferry or the warm bread.', '鐘が1つあれば、船も、焼きたてのパンも、だれも逃しません。'],
    ['One sound, and the whole island says good morning at once.', '同じ音で目をさますのは、全員に「おはよう」と言うようなものです。'],
    ['Let them sleep, and the baker talks to the cat until ten.', '寝かせておくと、パン屋さんは10時まで、猫と話すことになります。'],
    ['The sun makes no noise. Somebody has to say it: good morning!', '太陽は、音を出しません。だれかが言わなければ。「朝ですよ！」と。'],
  ), say(
    ['Early birds and night owls share one island. One bell is always wrong for somebody.', '早起きも、夜ふかしも、同じ島にいます。鐘は、必ずだれかに早すぎます。'],
    ['The last ten minutes under the blanket are the softest of the day.', '毛布の中の最後の10分は、1日でいちばんやわらかい時間です。'],
    ['A bell wakes people up. It does not make them cheerful.', '鐘は、目をさましてくれます。機嫌までは、よくしてくれません。'],
    ['Whoever has slept well is kind until the evening. That is worth a late breakfast.', 'よく眠った人は、夕方まで優しい。朝ごはんが遅れる価値はあります。'],
  )],
  bench: [say(
    ['You see the path all day. A bench is for what you do not look at enough.', '道は、毎日見ています。ベンチは、ふだん見ないもののためにあります。'],
    ['The sea listens to every worry and does not give a single piece of advice.', '海は、どんな悩みも聞いてくれます。助言は、1つもしません。'],
    ['Facing the path, you say hello every two minutes. That is a job, not a rest.', '道に向けると、2分ごとにあいさつです。それは休憩ではなく、受付です。'],
    ['Turn your back on the errands for a while. The horizon does not mind.', '用事には、しばらく背中を向けましょう。水平線は、気にしません。'],
  ), say(
    ['The sea tells one long story. On the path a new one walks by every minute.', '海の話は、波ばかりです。道では、1分ごとに新しい話が通ります。'],
    ['Somebody tired sees a friendly face on the bench, and sits down too.', '疲れた人が、ベンチの笑顔に気づいて、隣に座る。それがいいのです。'],
    ['To see the sea, turn your head. To see a friend, one has to come by.', '海は、ふり向けば見えます。友だちは、通りかかってくれないと会えません。'],
    ['The sea will not miss you. Somebody on the path might.', '海は、あなたを待っていません。道には、待っている人がいるかもしれません。'],
  )],
  tree: [say(
    ['A tree gives shade, fruit and a place to meet, and it builds itself.', '木は、日かげも、実も、待ち合わせ場所もくれます。しかも、自分で育ちます。'],
    ['To plant a tree is to greet somebody who is not here yet.', '木を植えるのは、まだここにいないだれかへの、あいさつです。'],
    ['A stage is loud on two evenings and empty on the other five.', '舞台がにぎやかなのは、週に2晩。残りの5日は、ただの板です。'],
    ['Under a tree everybody is the audience. The birds sing for free.', '木の下では、だれもが観客です。鳥たちは、ただで歌ってくれます。'],
  ), say(
    ['The island is full of trees. It has no place where a shy voice can be heard.', '木は、島じゅうにあります。小さな声を届ける場所は、まだありません。'],
    ['One step onto a stage, and you grow faster than any tree.', '舞台に上がる最初の1歩で、木よりも早く大きくなれます。'],
    ['A tree needs twenty years to give shade. We want to dance on Friday.', '木かげができるまで20年。踊りたいのは、今度の金曜日です。'],
    ['Build the stage, and tell the story of the tree on it.', '舞台を建てて、そこで木の物語を演じましょう。'],
  )],
  beach: [say(
    ['Once people come, there is soon a path, a bench and somebody who can swim.', '人が来れば、道ができ、ベンチができ、泳ぎの得意な人も来ます。'],
    ['A beautiful thing you may not tell is only half as beautiful.', '話せない美しさは、半分しか楽しめません。'],
    ['The secret lasts a week. Then the sand in your shoes tells everybody.', '秘密は、1週間もちません。靴の中の砂が、しゃべってしまいます。'],
    ['The sea did not make a whole beach for one pair of feet.', '海は、1人分の足あとのために、砂をしいたのではありません。'],
  ), say(
    ['It is beautiful because nobody is there. Tell it, and that is gone.', 'だれもいないから、美しいのです。話したとたん、それが消えます。'],
    ['Everybody needs one place that is on no map.', '地図にない場所を、1つくらい持っていたいものです。'],
    ['First comes a path, then a bench, then a queue for the bench.', 'まず道ができ、ベンチができ、そして、ベンチに行列ができます。'],
    ['Saying nothing is not a lie. It is good manners towards a beach.', '黙っているのは、うそではありません。浜辺への礼儀です。'],
  )],
  souvenir: [say(
    ['In ten years the thing still stands on the shelf, with the story stuck to it.', '物は、10年後も棚にあります。話は、そこにくっついています。'],
    ['A small shell in the hand says: far away, somebody thought of you.', '小さな貝がら1つで伝わります。遠くで、あなたを思い出していたことが。'],
    ['The story gets longer every time. A shell stays honest.', '話は、語るたびに長くなります。貝がらは、正直なままです。'],
    ['Give something to hold. "Where is that from?" brings the story for free.', '物を渡しましょう。「これ、どこの？」と聞かれれば、話もついてきます。'],
  ), say(
    ['A story weighs nothing, never breaks, and is enough for the whole village.', '話は、重さゼロで、割れません。しかも、村の全員に配れます。'],
    ['While you tell it, the others travel with you for a while.', '話しているあいだ、聞く人も、いっしょに旅をしています。'],
    ['A shell from far away looks just like the shell from over there.', '遠くの貝がらも、見た目は、そこの浜の貝がらと同じです。'],
    ['Things gather dust. Stories gather listeners.', '物には、ほこりが集まります。話には、人が集まります。'],
  )],
  nap: [say(
    ['Rested, the job takes one hour. Tired, it takes two, plus one for the mistakes.', '眠ったあとなら1時間の仕事。眠いままだと2時間と、直しに1時間です。'],
    ['The pillow never asks what you did to deserve it.', 'まくらは、「何をがんばったの？」とは聞きません。'],
    ['After work you do not nap. You fall over, and call it a nap.', '仕事のあとのそれは、昼寝ではありません。倒れているだけです。'],
    ['Dream first. Perhaps the work gets done in there.', 'まず、夢を見る。仕事が、夢の中で片づいているかもしれません。'],
  ), say(
    ['Nap first, and the job lies under your pillow and pokes you.', '仕事の前に寝ると、まくらの下で、仕事がつついてきます。'],
    ['There is no softer bed than a finished job.', '終わった仕事ほど、やわらかいベッドはありません。'],
    ['A nap before work is a polite word for not starting.', '仕事の前の昼寝とは、「まだ始めない」の上品な言い方です。'],
    ['First the work, then the hammock. The hammock is good at waiting.', '先に仕事、それからハンモック。ハンモックは、待つのが得意です。'],
  )],
  desk: [say(
    ['On a tidy desk you find the scissors. On a messy one you find last year.', '片づいた机では、はさみが見つかります。ちらかった机では、去年が見つかります。'],
    ['An empty table looks at you and asks: what shall we do today?', '何もない机は、「今日は何をしよう？」と聞いてくれます。'],
    ['So you know where everything is. Fine. Where is the glue?', '「どこに何があるか、わかる」そうですね。では、のりはどこですか？'],
    ['Five minutes of tidying today is a present for tomorrow.', '今日の5分の片づけは、明日の自分への贈りものです。'],
  ), say(
    ['On a messy desk two things meet that no drawer would introduce. That is an idea.', '引き出しでは出会わない2つが、ちらかった机で出会う。それがひらめきです。'],
    ['A messy desk says: somebody is in the middle of something wonderful.', 'ちらかった机には、「今、夢中です」と書いてあります。'],
    ['Tidying is the best way to avoid work and look good while doing it.', '片づけは、仕事から逃げる方法の中で、いちばん見ばえがします。'],
    ['A garden is not tidy either. That is why things grow in it.', '庭だって、きちんとしてはいません。だから、いろいろ育つのです。'],
  )],
  story: [say(
    ['A long story is still there tomorrow. You look forward to going to bed.', '長い話には、続きがあります。明日の夜が、もう楽しみになります。'],
    ['You move into a long story, and somebody in it puts out a chair for you.', '長い話には、住むことができます。登場人物が、いすを出してくれます。'],
    ['The short one is over just when your feet are warm.', '短い話は、足があたたまったころに終わってしまいます。'],
    ['The best way to fall asleep is in the middle of a story.', '物語の途中で眠ってしまう。それが、いちばんいい眠り方です。'],
  ), say(
    ['You are awake for the end of a short story. The long one ends without you.', '短い話なら、結末まで聞けます。長い話は、寝ているあいだに終わります。'],
    ['A good short story goes on for hours, in your head, in the dark.', 'よい短い話は、暗い部屋で、頭の中に長く続きます。'],
    ['With a long story, the one who reads aloud falls asleep first.', '長い話では、読んでいる人が先に寝ます。'],
    ['Short enough to remember: that is how stories walk from house to house.', '覚えられる長さだから、話は、家から家へ歩いていけるのです。'],
  )],
  win: [say(
    ['A game is exciting because somebody really wants the last point.', '最後の1点を本気で取りにいくから、勝負は面白いのです。'],
    ['To give your best against a friend means: I take you seriously.', '全力でぶつかるのは、「あなたを認めています」という意味です。'],
    ['People who play "just for fun" count the points, too. Secretly.', '「楽しければいい」という人も、こっそり点を数えています。'],
    ['Win loudly, lose laughing, and ask for the next round.', '勝ったら大よろこび、負けたら大笑い。そして、もう1回です。'],
  ), say(
    ['Tomorrow the score is forgotten. What stays is whether they want to play again.', '点数は、明日には忘れます。残るのは、「また遊びたい」かどうかです。'],
    ['The best moments are the silly moves, and silly moves do not win.', 'いちばん笑えるのは、おかしな一手です。勝ちたい人は、それを打てません。'],
    ['Whoever has to win plays alone. The friends are just in the way.', '勝つことしか見ていないと、友だちが、ただの障害物になります。'],
    ['If everybody is laughing at the end, who won? Exactly.', '最後に全員が笑っていたら、だれの勝ちでしょう。そういうことです。'],
  )],
  gift: [say(
    ['Ask once, and it gets used every day. Guess, and it lives in a cupboard.', '一度聞けば、毎日使ってもらえます。聞かなければ、戸棚の中で暮らします。'],
    ['"What would make you happy?" is already half of the present.', '「何がうれしい？」と聞くこと。それがもう、贈りものの半分です。'],
    ['Many surprises end with a brave smile and a third teapot.', '驚かせた結果が、けなげな笑顔と、3つ目の急須。よくある話です。'],
    ['Better a wish that was heard than a guess with a ribbon.', 'リボンのついた当てずっぽうより、聞いてもらえた願いがうれしいのです。'],
  ), say(
    ['You know what you wish for. A good present knows something you do not.', 'ほしい物は、自分でわかります。よい贈りものは、自分も知らない何かを教えてくれます。'],
    ['The best part is the second before the paper tears.', 'いちばんいいのは、包みを開ける直前の、あの1秒です。'],
    ['If you ask first, it is not a present. It is a delivery.', '先に聞いたら、それは贈りものではなく、配達です。'],
    ['Watch, remember, say nothing until the day. That is how friends go shopping.', 'よく見て、覚えて、その日まで黙っている。それが、友だちの買い物です。'],
  )],
  snow: [say(
    ['Snow melts anyway. With footprints, at least it was a road for a day.', '雪は、どうせとけます。足あとがあれば、1日だけは道になれます。'],
    ['It crunches. For that one sound it is worth getting up early.', 'あの、きゅっという音。それだけで、早起きする価値があります。'],
    ['Leave it, and the cat goes first. The cat does not even care.', 'そのままにしても、猫が先に歩きます。しかも、何とも思っていません。'],
    ['Snow is an invitation. It is impolite not to come.', '雪は、招待状です。行かないほうが失礼です。'],
  ), say(
    ['You can make footprints any day. A white morning comes three times a year.', '足あとは、毎日つけられます。まっ白な朝は、年に3回だけです。'],
    ['For once the whole world is quiet and has no mistakes in it.', 'まちがいの1つもない、静かな世界。そんな朝は、めったにありません。'],
    ['One step, and everybody can read where you slipped.', '1歩ふみ出せば、どこですべったか、全員にばれます。'],
    ['Some things you touch by looking at them.', '見るだけで、ふれられるものもあります。'],
  )],
  picture: [say(
    ['Memory is a painter who likes to add things. A picture stays with the facts.', '記憶は、勝手に描き足す絵描きです。写真は、そのままを残します。'],
    ['With a picture you can take the moment to a friend who could not come.', '写真があれば、来られなかった友だちにも、この瞬間を届けられます。'],
    ['Just looking is fine until winter. Then you ask: what colour was it?', '見るだけもすてきです。でも冬になると、「何色だったかな」となります。'],
    ['Two seconds for the picture, then both hands free for the moment.', '写真に2秒。そのあとは、両手を空けて、ゆっくり見ればいいのです。'],
  ), say(
    ['While you look for the right angle, the dolphin goes home.', 'いい角度を探しているうちに、イルカは帰ってしまいます。'],
    ['What you really looked at stays, with the wind and the smell.', '本当に見つめたものは、風やにおいといっしょに残ります。'],
    ['Four hundred pictures in a box. When does anybody open the box?', '箱の中に、写真が400枚。その箱は、いつ開けるのでしょう。'],
    ['The moment does not want to be kept. It wants to be met.', '瞬間は、しまってほしいのではありません。会ってほしいのです。'],
  )],
  usual: [say(
    ['The usual has won every test so far. That is not boring, that is proof.', 'いつもの品は、これまで全勝です。退屈ではなく、実績です。'],
    ['They see you coming and already reach for the pan. That is home.', '顔を見ただけで、もう作り始めてくれる。そこは、もう自分の場所です。'],
    ['Something new is exciting. It is also why you go home hungry.', 'はじめての品は、わくわくします。そして、おなかがすいたまま帰ります。'],
    ['An old friend on a plate. Order it, and say hello.', 'お皿にのった、古い友だちです。会いに行きましょう。'],
  ), say(
    ['The usual was something new once. Thank the brave person you were that day.', 'いつもの品にも、はじめての日がありました。あの日の勇気に、感謝しましょう。'],
    ['One bite, and you do not know yet whether you will laugh or cry. Wonderful.', 'ひと口目は、笑うか泣くかわかりません。すばらしいことです。'],
    ['The usual tastes of last week. Today deserves a taste of its own.', 'いつもの品は、先週の味です。今日には、今日の味があるはずです。'],
    ['Forty lines on the menu. Do not close the book after the first.', 'お品書きは40行あります。1行目で本を閉じるのは、もったいない。'],
  )],
  ending: [say(
    ['If a book is only good because of its end, one page would have been enough.', '結末だけが面白い本なら、1ページあれば足ります。'],
    ['When you know the dog comes home, you can enjoy the storm.', '犬が無事に帰るとわかっていれば、嵐も楽しめます。'],
    ['A map does not spoil the journey. It only shows where the road goes.', '地図を見ても、旅は台なしになりません。結末も、同じです。'],
    ['It is all about the way there. The end just holds the door.', '大事なのは、そこまでの道です。結末は、ドアを押さえているだけです。'],
  ), say(
    ['The pages are in this order for a reason. Trust the one who knows the way.', 'ページの順番には、わけがあります。道を知る人に、まかせましょう。'],
    ['You can read a book for the first time only once.', 'はじめて読めるのは、一度だけです。'],
    ['Look at the end first, and every riddle turns into waiting.', '先に結末を見ると、どのなぞも、ただの待ち時間になります。'],
    ['The last page is a present. You do not unwrap it in the shop.', '最後のページは、贈りものです。お店で包みを開けてはいけません。'],
  )],
  hill: [say(
    ['From the hill you see every beach at once. From the beach you see one.', '丘からは、浜が全部見えます。浜からは、その浜しか見えません。'],
    ['Up there the wind takes your worries. It does not even ask for their names.', '頂上の風は、悩みを持っていってくれます。名前も聞きません。'],
    ['The beach is lovely. On Thursday there is still sand in your bread.', '浜もすてきです。ただし、木曜日のパンにも、砂が入っています。'],
    ['Up is hard, down is easy, and dinner tastes twice as good.', '登りは大変、下りは楽。そして夕ごはんは、2倍おいしい。'],
  ), say(
    ['It is downhill, there is water, and nobody asks how fast you were.', '行きは下り坂で、水もあります。「何分で着いた？」とも聞かれません。'],
    ['Twice a day the sea tidies the beach, and leaves something new.', '海は、1日に2回浜を片づけて、そのたびに新しいものを置いていきます。'],
    ['On the hill you look at the view, nod, and walk down again.', '丘では、景色を見て、うなずいて、下りるだけです。'],
    ['A day off should lie flat. The beach already does.', '休日は、平らなほうがいい。浜は、もう平らです。'],
  )],
  kettle: [say(
    ['What has a name gets cleaned, repaired and not forgotten on the fire.', '名前のあるものは、みがかれ、直され、火にかけたまま忘れられません。'],
    ['It sings every morning, only for you. The least you can do is give it a name.', '毎朝、あなたのために歌ってくれます。名前くらい、あげましょう。'],
    ['Without a name it is "that thing". Would you boil nicely for that?', '「それ」と呼ばれて、よいお湯をわかす気になるでしょうか。'],
    ['A name costs nothing, and the kitchen has one friend more.', '名前はただです。台所に、友だちが1人ふえます。'],
  ), say(
    ['Start with the kettle, and by evening you have to greet thirty spoons.', 'やかんに始まり、夜にはスプーン30本にあいさつすることになります。'],
    ['One thing in the house wants nothing from you. That is a comfort.', '家の中に1つくらい、何も求めないものがあると、ほっとします。'],
    ['If it has a name, who will tell it that we need a new one?', '名前をつけたら、「買いかえます」と、だれが伝えるのでしょう。'],
    ['Let it be a kettle. It is very good at that.', 'やかんは、やかんのままで。それが、とても上手なのです。'],
  )],
  tower: [say(
    ['In most haunted towers lives an owl, and she would like an oiled door.', 'おばけの正体は、たいていフクロウです。ドアに油がほしいだけです。'],
    ['And if it is a ghost? Think how long it has waited for visitors.', '本当におばけなら、どれだけ長く、お客さんを待っていたことでしょう。'],
    ['A mystery is nice by day. At night you lie awake and listen to it.', 'なぞが楽しいのは昼間だけ。夜は、その物音で眠れません。'],
    ['Take a lamp and a piece of cake. One of them will be useful.', 'ランプとケーキを持って行く。どちらかは、役に立ちます。'],
  ), say(
    ['A haunted tower gives the island a story. An owl gives it an owl.', 'おばけの塔がある島には、物語があります。確かめたら、フクロウがいるだけです。'],
    ['Everybody needs one window to look up at and shiver a little.', '見上げて、少しだけぞくっとする窓。そういうものが、必要なのです。'],
    ['Suppose you look, and there is nothing. What do we whisper about then?', '確かめて、何もなかったら。次から、何をひそひそ話せばいいのでしょう。'],
    ['Not every question wants an answer. Some like to live in a tower.', '答えのいらない問いもあります。それは、塔に住んでいます。'],
  )],
  slide: [say(
    ['Stairs work in both directions. A slide only knows one answer.', '階段は、上りにも下りにも使えます。すべり台は、片道です。'],
    ['On stairs you can stop, turn around and see how far you have come.', '階段なら、途中で立ち止まって、ふり返ることができます。'],
    ['A slide is great fun, until the day you carry the soup.', 'すべり台は最高です。スープを運ぶ日までは。'],
    ['Good things come step by step, and without sand in the trousers.', 'よいことは、1段ずつ。ズボンに、砂も入りません。'],
  ), say(
    ['Eight seconds to the bottom, and the queue moves by itself.', '8秒で下に着きます。しかも、行列が勝手に進みます。'],
    ['On stairs people sigh. On a slide they shout "Wheee!"', '階段で出るのは、ため息。すべり台で出るのは、「わーい！」です。'],
    ['Stairs are sensible. The knees have an opinion about that.', '階段はりっぱです。でも、ひざには別の意見があります。'],
    ['If the way down is fun, everybody climbs up again.', '下りるのが楽しければ、みんな、また登ってきます。'],
  )],
  apple: [say(
    ['There may be wind tonight, and the worm is not waiting either.', '今夜は、風がふくかもしれません。虫も、待ってはくれません。'],
    ['A little early, a little sour, in the grass: that is how summer tastes.', '少し早くて、少しすっぱい。草の上で食べる、それが夏の味です。'],
    ['One more day, and one more day. That is how apples turn into memories.', '「もう1日」をくり返すと、リンゴは、思い出話になります。'],
    ['The day is ripe. That is enough. Bite.', '熟しているのは、今日という日です。かじりましょう。'],
  ), say(
    ['Waiting costs nothing, and the sun works for free.', '1日待っても、お金はかかりません。太陽が、ただで働いてくれます。'],
    ['Tonight you fall asleep thinking of an apple. How lovely is that?', '今夜は、リンゴのことを考えながら眠れます。すてきな夜です。'],
    ['Pick it today, and it is sour, and you feel sorry for both of you.', '今日とれば、すっぱくて、リンゴにも自分にも申し訳なくなります。'],
    ['Good things know when. We only have to turn up on time.', 'よいものは、自分の時を知っています。こちらが合わせればいいのです。'],
  )],
  clock: [say(
    ['Five minutes fast, and the whole village catches the ferry.', '5分進めておけば、村の全員が、船に間に合います。'],
    ['Every day it gives you five minutes. What other clock does that?', '毎日5分、贈ってくれる時計です。そんな時計は、ほかにありません。'],
    ['The right time is no help while you are still looking for a shoe.', '正しい時刻は、片方の靴を探している人を、助けてくれません。'],
    ['It is not a lie. It is a clock that worries about you.', 'うそではありません。心配性の、優しい時計なのです。'],
  ), say(
    ['After a week everybody knows the trick, and comes five minutes later.', '1週間で、みんな5分のからくりに気づき、5分遅く来ます。'],
    ['One thing on the square that is simply true: how calming.', '広場に1つ、ただ正しいものがある。それだけで、落ち着きます。'],
    ['Today it helps by five minutes. What will it decide for us tomorrow?', '今日は5分。明日は、何を勝手に決めるのでしょう。'],
    ['A clock has one job. Let it be good at it.', '時計の仕事は、1つです。それを、きちんとさせてあげましょう。'],
  )],
  trick: [say(
    ['A rival who knows your trick makes you find a better one.', 'コツを知ったライバルのおかげで、もっといい手を考えるようになります。'],
    ['To win because the other did not know: that tastes like cold soup.', '相手が知らなかったから勝てた。それは、さめたスープの味です。'],
    ['Keep it, and you win ten times. Then nobody wants to play any more.', '秘密にすれば、10回勝てます。11回目は、だれも遊んでくれません。'],
    ['Give the trick away. What you keep is a good rival.', 'コツは、手放す。手元に残るのは、よいライバルです。'],
  ), say(
    ['It took you weeks of trying. Your rival has weeks, too.', '何週間もためして、見つけたのです。ライバルにも、同じ時間があります。'],
    ['Let your rival find it alone. That moment is too good to spoil.', '自分で見つけたときのうれしさを、ライバルから奪ってはいけません。'],
    ['Share it, and next week everybody plays the same move. How dull.', '教えれば、来週は全員が同じ手です。それは、つまらない。'],
    ['A magician smiles and says nothing. The audience likes it that way.', '手品師は、にっこりして黙っています。お客さんも、それが好きなのです。'],
  )],
  soup: [say(
    ['The carrots still bite and the steam still smells. Tomorrow it is all one colour.', 'にんじんに歯ごたえがあり、湯気は香ります。明日には、全部同じ色です。'],
    ['Somebody calls "It is ready!" and everybody runs. Soup has no better moment.', '「できたよ！」の声で、みんなが走ってくる。スープの、最高の瞬間です。'],
    ['They say it is thicker the next day. So is mud.', '次の日は、とろみが増すそうです。泥も、そうです。'],
    ['The pot has worked all afternoon. Do not keep it waiting.', '鍋は、昼から働いていました。待たせては、いけません。'],
  ), say(
    ['Overnight the onion and the carrot become friends. You can taste it.', 'ひと晩で、玉ねぎとにんじんが仲よくなります。味で、わかります。'],
    ['You come home tired, and dinner is there. Yesterday took care of you.', '疲れて帰ると、もう夕ごはんがある。昨日の自分からの、優しさです。'],
    ['Fresh soup burns your tongue. After that it could be anything.', 'できたては、舌をやけどします。そのあとは、もう味がわかりません。'],
    ['Patience is a spice. It is the only one no shop can sell.', '待つことは、調味料です。お店では、売っていません。'],
  )],
  chest: [say(
    ['Perhaps there is a letter in it that says "urgent".', '中の手紙に、「急ぎ」と書いてあるかもしれません。'],
    ['The lid, the creak, the first look: waiting does not make that better.', 'ふたがきしんで、のぞきこむ。その瞬間は、待ってもよくなりません。'],
    ['Guess for a day, and then even a real treasure is a disappointment.', '1日想像すると、本物の宝でも、がっかりしてしまいます。'],
    ['The sea carried it all this way. The polite thing is to open it.', '海が、わざわざ運んでくれたのです。開けるのが、礼儀でしょう。'],
  ), say(
    ['Open, it holds one thing. Closed, it holds everything we can think of.', '開ければ、中身は1つ。閉じたままなら、村じゅうの想像が入ります。'],
    ['Tonight we all sit around it and say what we wish for.', '今夜はみんなで箱を囲んで、何が入っていてほしいか、話せます。'],
    ['Open it at two, and by five past two the adventure is over.', 'すぐに開けたら、冒険は5分で終わります。'],
    ['It was at sea for years. It will not run away in one day.', '長く海にいた箱です。1日くらいで、逃げたりしません。'],
  )],
  market: [say(
    ['In the morning the fish is fresh and the bread is warm. At night it is the other way round.', '朝は、魚が新鮮で、パンがあたたかい。夜は、その逆です。'],
    ['Everybody still has sleepy hair. You do not get closer to a village than that.', 'みんな、まだ寝ぐせのまま。村がいちばん近く感じられる時間です。'],
    ['By lantern light every tomato looks ripe. That is exactly the trouble.', '明かりの下では、どのトマトも赤く見えます。そこが問題なのです。'],
    ['Go to the market at six, and you have already won the day.', '6時に市場へ行けば、その日はもう、勝ったようなものです。'],
  ), say(
    ['At night everybody has time. In the morning everybody has somewhere to be.', '夜なら、みんな時間があります。朝は、みんな行く所があります。'],
    ['Under lanterns even an onion looks like a present.', '明かりの下では、玉ねぎまで、贈りものに見えます。'],
    ['At six in the morning you buy whatever lets you go back to bed.', '朝6時の買い物で考えるのは、早くふとんに戻ることだけです。'],
    ['The sun is for work. Lanterns are for staying a little longer.', '太陽は、働くため。明かりは、もう少しだけ、いっしょにいるためです。'],
  )],
  door: [say(
    ['No key, no bell, no "Is this a good time?" It saves everybody the trouble.', '開けておけば、鍵も、呼びりんも、「今、大丈夫？」も、いりません。'],
    ['Suddenly somebody stands in the kitchen and says: it smells good here.', '気づくと台所にいて、「いいにおい」と言う。それが友だちです。'],
    ['Whoever has to knock has already thought: perhaps I disturb.', 'ノックする人は、その前に「じゃまかな」と考えてしまいます。'],
    ['Any door can be closed. An open one is a decision.', 'ドアは、いつでも閉められます。開けておくのは、心の決めごとです。'],
  ), say(
    ['Two knocks are just enough time to hide the present you are wrapping.', 'コンコンの2回で、包みかけの贈りものを隠せます。'],
    ['A knock says: I know this is your place. That makes the welcome real.', 'ノックは、「ここはあなたの場所です」という、あいさつです。'],
    ['Always open means that the goat and the rain come in, too.', 'いつも開いていると、ヤギも、雨も、入ってきます。'],
    ['First knock, then hug. The order is the whole secret.', 'まずノック、それから抱きしめる。大事なのは、順番です。'],
  )],
  help: [say(
    ['Try for ten minutes, and at least you know what to ask.', '10分やってみれば、少なくとも、何を聞けばいいかがわかります。'],
    ['What you found out yourself, you never have to look for again.', '自分で見つけた答えは、もう、なくしません。'],
    ['Ask at once, and you get the answer. The fun of finding it is gone.', 'すぐ聞けば、答えはもらえます。でも、見つける楽しさは、なくなります。'],
    ['First push the door yourself. Perhaps it says "pull".', 'まず、自分で押してみる。案外、「引く」と書いてあるものです。'],
  ), say(
    ['Perhaps your neighbour solved this yesterday, and would love to talk about it.', '隣の人が、昨日それを解いたかもしれません。話したくて、うずうずしています。'],
    ['"Can you help me?" is how many a friendship begins.', '「手伝ってくれる？」から始まる友情は、たくさんあります。'],
    ['Three hours of trying alone builds character. The roof still leaks.', '3時間ひとりでがんばると、心は強くなります。屋根は、まだ雨もりです。'],
    ['Two heads, one lamp, and it is done before the tea is cold.', '頭は2つ、ランプは1つ。お茶がさめる前に終わります。'],
  )],
  stars: [say(
    ['The old names also work at sea, when you need the way home.', '昔からの名前は、海でも役に立ちます。帰り道を教えてくれます。'],
    ['Somebody long ago pointed at the same star and said the same name.', 'ずっと昔のだれかと、同じ星を指して、同じ名前で呼べるのです。'],
    ['Your own Teapot in the sky is nice. Now find it again tomorrow.', '自分だけの急須座もすてきです。明日、もう一度見つけられますか？'],
    ['Learn one each night. The sky has time, and it gives no marks.', 'ひと晩に、1つ覚える。空は待ってくれますし、点もつけません。'],
  ), say(
    ['The old ones were invented, too. Somebody looked up and just began.', '昔の星座も、だれかが作ったものです。見上げて、勝手に始めたのです。'],
    ['The Big Teapot. The Burnt Pancake. You laugh, and you never forget them.', '大きな急須座、こげたパンケーキ座。笑って、ずっと忘れません。'],
    ['With the book you look at the page, then up, then at the page again.', '本で覚えると、見ているのは、空より本です。'],
    ['A thousand points up there, and not one line. That is an invitation.', '空には、点が千個。線は、1本もありません。描いていいという意味です。'],
  )],
  castle: [say(
    ['Sand is only good where it is wet. Up there you build a heap.', 'よくかたまるのは、ぬれた砂だけです。上で作れるのは、ただの山です。'],
    ['The first wave comes, and everybody screams and digs. That is the game.', '最初の波が来ると、みんな大さわぎで掘ります。それが楽しいのです。'],
    ['Up there it is safe. On Tuesday it still stands, and nobody looks.', '波の来ない城は、安全です。火曜日にも残っていて、だれも見ていません。'],
    ['A castle the sea wants to have must have been a good one.', '海がほしがる城です。きっと、いい城だったのです。'],
  ), say(
    ['Two more hours, and you get a gate, a tower and a bridge.', '2時間長く作れます。門も、塔も、橋もできます。'],
    ['In the evening a crab moves in. You would not want to flood it.', '夕方には、カニが引っ越してきます。水びたしには、できません。'],
    ['By the waves you do not build a castle. You build a farewell.', '波打ちぎわで作っているのは、城ではなく、お別れです。'],
    ['Tomorrow somebody finds it and wonders: who was here?', '明日、だれかが見つけて思うのです。「ここに、だれがいたんだろう」と。'],
  )],
  music: [say(
    ['Hammer, broom and dough all need a beat. Music brings one along.', 'かなづちも、ほうきも、パン生地も、拍子が大事です。音楽が、刻んでくれます。'],
    ['With a good song even the washing-up has a chorus.', 'いい曲があれば、お皿洗いにもサビがあります。'],
    ['In silence you hear the clock. Soon the clock is all you hear.', '静かだと、時計の音が聞こえます。そのうち、時計しか聞こえません。'],
    ['The work is done, and somebody danced. Show me a better day.', '仕事が終わって、踊りまでできた。これ以上の日が、あるでしょうか。'],
  ), say(
    ['The shy ideas only come out when it is quiet.', '恥ずかしがりのひらめきは、静かなときだけ出てきます。'],
    ['In silence you hear the wood, the rain and your own good idea.', '静かだと、木の音も、雨の音も、自分の考えも聞こえます。'],
    ['With music you finish the song, not the work.', '音楽をかけると、仕上がるのは歌です。仕事では、ありません。'],
    ['First the quiet, then the song. It sounds twice as good after work.', '先に静けさ、あとで歌。仕事のあとの1曲は、2倍いい音がします。'],
  )],
  praise: [say(
    ['Say it in front of all, and ten others learn how it is done.', 'みんなの前なら、ほかの10人も、よいやり方を知ることができます。'],
    ['Red ears, for once, are a good sign.', '耳が赤くなる。このときばかりは、いいしるしです。'],
    ['Whisper it, and the quiet ones stay invisible for ever.', 'こっそりほめると、目立たない人は、ずっと目立たないままです。'],
    ['We complain out loud all day. Let us be kind at the same volume.', '文句は、大きな声で言うのに。ほめ言葉も、同じ大きさでいきましょう。'],
  ), say(
    ['In front of all, praise is a speech. In private, it has to be true.', 'みんなの前では、演説になります。ふたりきりなら、本音になります。'],
    ['A quiet "That was good" can warm you for a whole winter.', 'そっと言われた「よかったよ」は、ひと冬、あたためてくれます。'],
    ['The square claps, and the poor hero looks for the way out.', '広場で拍手されると、本人は、まず逃げ道を探します。'],
    ['The best words are small enough to fit into one ear.', 'いちばんいい言葉は、片方の耳に入る大きさです。'],
  )],
  hello: [say(
    ['Whoever asks learns something. Your own story you know already.', '聞けば、新しいことがわかります。自分の話は、もう知っています。'],
    ['A real question is a chair that you pull out for somebody.', '心からの質問は、「どうぞ」と引いてあげる、いすのようなものです。'],
    ['Tell first, and after ten minutes you still do not know their name.', '先に話し始めると、10分たっても、相手の名前を知りません。'],
    ['Ask, listen, ask again. In the end they say: what a good talk!', '聞いて、うなずいて、また聞く。最後に「いい話ができた」と言われます。'],
  ), say(
    ['Begin with questions, and it feels like an office. Begin with a story, and it is a kitchen.', '質問から始めると、受付のようです。話から始めると、台所のようです。'],
    ['Tell them about your silliest mistake. Now they can be brave, too.', '先に、自分の失敗談を話す。すると相手も、ほっとして話せます。'],
    ['Three questions in a row, and it feels like customs at the harbour.', '質問が3つ続くと、港の検査のようです。'],
    ['Open your own door first. Then knock on the other one.', 'まず、自分のドアを開ける。それから、相手のドアをノックするのです。'],
  )],
  squeak: [say(
    ['One drop of oil today, or a new gate in two years.', '今日の油1滴か、2年後の新しい門か、どちらかです。'],
    ['A squeak is a gate asking politely for help.', 'きしむ音は、門からの、ひかえめなお願いです。'],
    ['The sound is charming, until somebody comes home at three in the morning.', '味のある音です。だれかが、夜中の3時に帰ってくるまでは。'],
    ['Be kind to the things that open for you.', '開けてくれるものには、優しくしましょう。'],
  ), say(
    ['It is the cheapest doorbell on the island, and it never sleeps.', '島でいちばん安い呼びりんです。しかも、休みません。'],
    ['That sound means: somebody is coming home. Why oil it away?', 'あの音は、「ただいま」の音です。消してしまうなんて、もったいない。'],
    ['With oil the gate is quiet. So is the goat on its way out.', '油をさすと、門は静かになります。ヤギも、静かに出ていきます。'],
    ['Every house has a voice. This one is a little rusty, and in tune.', 'どの家にも、声があります。少しさびていても、いい声です。'],
  )],
  cat: [say(
    ['The cat has eleven other places. You have one chair.', '猫には、寝る場所が11か所あります。こちらのいすは、1つです。'],
    ['Lift it gently onto your lap. Now the chair belongs to both of you.', 'そっとひざに乗せれば、いすは、ふたりのものになります。'],
    ['Stand up for the cat today, and tomorrow it has your bed.', '今日ゆずれば、明日はベッドです。'],
    ['Friendship needs honest words: that is my chair, dear.', '友情には、正直さが必要です。「そこ、私のいすです」と。'],
  ), say(
    ['Standing is healthy. A woken cat is not.', '立つのは、体にいい。起こされた猫は、体に悪い。'],
    ['Of all places it chose yours. That is an honour, not a problem.', 'よりによって、あなたの場所を選んだ。困ったことではなく、名誉です。'],
    ['Move it, and it comes back. With an opinion.', 'どかしても、戻ってきます。文句を言いながら。'],
    ['Chairs can be bought. Trust has to lie down by itself.', 'いすは、買えます。信頼は、向こうから来て、丸くなるものです。'],
  )],
  shells: [say(
    ['Today’s plain one is the missing piece in next year’s mosaic.', '今日の地味な1枚が、来年のモザイクの、最後の1枚になります。'],
    ['Each of them was the most beautiful one, for a moment.', 'どの貝がらも、拾った瞬間は、いちばんきれいだったのです。'],
    ['Start choosing the best one, and you are on the beach until it is dark.', 'いちばんを選び始めると、日が暮れるまで、浜から帰れません。'],
    ['A full jar on the window is a whole summer in slices.', '窓辺の、貝がらの瓶。あれは、夏をまるごと入れたものです。'],
  ), say(
    ['One shell you look at. Two hundred shells you dust.', '1つなら、ながめます。200個になると、そうじします。'],
    ['To choose, you look at each one properly. That is the best part.', '選ぶために、1つずつ、じっくり見る。その時間がいいのです。'],
    ['Keep them all, and you have a bucket. Keep one, and you have a treasure.', '全部とっておけば、バケツ1杯。1つなら、宝物です。'],
    ['Leave the others for the crabs. They are looking for a new home.', '残りは、カニたちに。家を探しているところですから。'],
  )],
};

/** How a scripted speaker picks up the scene before the closing: one phrase for each seat, so that the two never say the same. A few words in their own voice follow. */
export const TAKES: Record<string, readonly [Pair, Pair]> = {
  ferry: [['Two hours on the pier?', '桟橋で2時間ですか？'], ['The ferry is late?', '船が遅れている？']],
  lamps: [['No lamps tonight?', '今夜は明かりなし？'], ['Dark all over the island?', '島じゅう、まっ暗？']],
  guest: [['A wet guest at the door?', 'ずぶぬれのお客さん？'], ['Somebody hungry at the door?', '玄関に、はらぺこのお客さん？']],
  why: [['Why, you ask?', 'どうして、ですか？'], ['A good question, small voice.', 'いい質問です、小さな声さん。']],
  cake: [['One piece for five?', '5人で1切れ？'], ['Only one piece of cake?', 'ケーキが1切れだけ？']],
  goat: [['The goat ate my notes?', '原稿を、ヤギが？'], ['No notes left?', '原稿なしで話すのですか？']],
  birthday: [['The old tree has its birthday?', '古い木の誕生日？'], ['Happy birthday, old tree!', '古い木さん、おめでとう！']],
  storm: [['Strange things on the beach?', '浜に見慣れない物？'], ['What did the storm bring?', '嵐の落とし物ですか？']],
  evening: [['The last warm evening?', '最後の、あたたかい夕方？'], ['Tomorrow it gets cold?', '明日から寒くなる？']],
  fog: [['Fog, and no feet?', '足も見えない霧？'], ['Fog as thick as soup?', 'スープのように濃い霧？']],
  hat: [['My hat on the statue?', '帽子が、銅像に？'], ['The statue wears my hat?', '銅像が、この帽子を？']],
  band: [['One song, all day long?', '1日中、同じ曲？'], ['A brass band next door?', '隣に音楽隊？']],
  parties: [['Two parties, one evening?', '1つの夜に、招待が2つ？'], ['Invited twice tonight?', '今夜、2人から招待？']],
  snow: [['Snow, after ten years?', '10年ぶりの雪？'], ['Snow at last?', 'ついに、雪ですか？']],
  key: [['A key without a door?', 'どこの鍵か、わからない？'], ['A mystery key?', 'なぞの鍵？']],
  bottle: [['Same time tomorrow?', '明日も同じ時間に？'], ['A letter in a bottle?', 'びんの中に手紙？']],
  monday: [['Monday, and no tea?', '月曜日に、お茶もなし？'], ['A broken kettle?', 'やかんがこわれた？']],
  harbour: [['An old friend at the harbour?', '港で、なつかしい友だち？'], ['After all these years?', '何年ぶりでしょう？']],
};
