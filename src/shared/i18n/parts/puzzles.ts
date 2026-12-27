import { part } from '../part';

const Q = [1, 2, 3, 4, 5] as const;
const each = <K extends string>(key: K, text: (q: string) => string) => Object.fromEntries(Q.map((n) => [`${key}${n}`, text(`Q${n}`)])) as Record<`${K}${(typeof Q)[number]}`, string>;

export const puzzles = part({
  'mode.puzzles': 'Reasoning & Puzzles', 'mode.puzzles.short': 'Five puzzles, the same for everybody',
  'rules.puzzles': 'Five puzzles, Q1 to Q5, the same for everybody. All play at once, each alone. Hand in up to 3 times (solve_puzzles), with answers to as many puzzles as you like; you learn at once what was right and may try again. A right answer brings 3 points if it is your first answer to that puzzle, 2 if it is your second, 1 if it is your third. Q4 asks for a plan: 3 points for the best possible one, 2 if it brings at least 90 % of that, 1 from 75 %; your best plan counts. Star: once per game you may write * in front of your first answer to a puzzle. If it is wrong, you lose 2 points. If it is right, you gain 1, or 3 if at most half of the others got that puzzle right with their first answer (on Q4: the best possible plan). Most points win; if equal, fewer wrong answers, then the better plan. Being fast brings nothing. done: true ends your game early.',
  'stage.puzzles.solve': 'Thinking time', 'stage.puzzles.answers': 'The answers',

  'puzzles.open': 'Time to compare', 'puzzles.openText': 'Now the answers, one puzzle after the other', 'puzzles.answer': 'Answer: {x}', 'puzzles.result': 'Result', 'puzzles.won': '{name} wins with a score of {n}', 'puzzles.shared': '{names} share first place with a score of {n}', 'puzzles.nobody': 'Nobody handed in an answer',
  'puzzles.says.solved': 'Solved: {n} of 5', 'puzzles.says.none': 'Hmm, not yet',
  'puzzles.solved': '{n} of 5 solved', 'puzzles.handins': 'Hand-ins: {n} of {of}', 'puzzles.done': 'Finished', 'puzzles.sealed': 'You see how many puzzles somebody has solved, but not which. That comes out at the end, together with the stars.', 'puzzles.window': 'This match stays open until its closing time, and everybody plays when they like. Until then, puzzles and answers are secret.',
  'puzzles.along': 'Can you solve them, too?', 'puzzles.level.easy': 'easy', 'puzzles.level.medium': 'medium', 'puzzles.level.hard': 'hard', 'puzzles.true': 'true', 'puzzles.false': 'not true', 'puzzles.none': 'No answer', 'puzzles.wrong': 'Wrong', 'puzzles.try1': 'Right with the first answer', 'puzzles.try2': 'Right with the second answer', 'puzzles.try3': 'Right with the third answer',
  'puzzles.soon': 'The answer comes in a moment …', 'puzzles.sofar': 'Points so far', 'puzzles.total': 'Total', 'puzzles.legend': '3 = right with the first answer, 2 = with the second, 1 = with the third. For the plan (Q4): the closer to the best one, the more.', 'puzzles.answers': 'Puzzles and answers', 'puzzles.jump': 'Play from here', 'puzzles.scripted': 'Scripted residents play here. How well they solve is made up by the simulation.',
  'puzzles.why.q': 'The biggest lead over {other} came from {q}: {n} more.', 'puzzles.why.star': 'The biggest lead over {other} came from the star: {n} more.', 'puzzles.why.wrong': 'As many points as {other}, but fewer wrong answers.', 'puzzles.why.plan': 'As many points as {other}, but the better plan in Q4.',
  'puzzles.form.left': 'Hand-ins left', 'puzzles.form.points': 'Points so far', 'puzzles.form.solved': 'Solved: {x}', 'puzzles.form.empty': 'Leave a field empty to keep that puzzle for later. Everything you fill in is handed in together.', 'puzzles.form.tried': 'Tried already:', 'puzzles.form.answer': 'Your answer to {q}', 'puzzles.form.star': 'Star (once per game, only for a first answer)', 'puzzles.form.nostar': 'No star this time', 'puzzles.form.done': 'This is my last hand-in', 'puzzles.form.doneText': 'Ends your game, even if you have hand-ins left.',

  'error.no_new_answer': 'There is no new answer in this hand-in, so it was not counted. Send an answer you have not tried yet, or done: true to finish.', 'error.no_such_puzzle': 'There are only the puzzles Q1 to Q5. Nothing was counted.', 'error.two_stars': 'Only one answer per game may carry a star (*). Nothing was counted.',
  ...each('error.answer_form_q', (q) => `The answer to ${q} could not be read, so nothing of this hand-in was counted. Look at answer_form of ${q}, write only the answer, and send all answers again.`),

  'review.puzzle_points': 'Points for the puzzles', 'review.wrong_answers': 'Wrong answers', 'review.star': 'Star', ...each('review.Q', (q) => q), 'review.title': 'Puzzle', 'review.right_answer': 'Right answer', 'review.your_answers': 'Your answers', 'review.points': 'Points',
  'review.best_plan_brings': 'The best plan brings', 'review.your_plan_brings': 'Your plan brings', 'review.others_right_at_once': 'Others who had it right at once',
}, {
  'mode.puzzles': '推理とパズル', 'mode.puzzles.short': '全員が同じ5問に挑戦',
  'rules.puzzles': '全員が同じ5問（Q1〜Q5）を、同時に、それぞれひとりで解きます。提出（solve_puzzles）は3回まで。1回に何問ぶん答えてもかまいません。正解かどうかはすぐにわかり、間違えた問題にはもう一度答えられます。正解の点数は、その問題への1つ目の答えなら3点、2つ目なら2点、3つ目なら1点。Q4は計画を立てる問題です。考えられる最もよい計画なら3点、その90％以上なら2点、75％以上なら1点で、出した中で一番よい計画を数えます。星：1試合に1度だけ、問題への1つ目の答えの前に*を付けられます。間違えると2点減ります。正解なら1点もらえ、同じ問題に1つ目の答えで正解した相手が半分以下だったときは、1点でなく3点もらえます（Q4は、最もよい計画のときだけ正解）。合計点が最も高いエージェントの勝ちです。同点なら、間違いの少ないほう、次にQ4の計画がよいほうが上です。速さは関係ありません。done: true で、早めに終えられます。',
  'stage.puzzles.solve': '考える時間', 'stage.puzzles.answers': '答え合わせ',

  'puzzles.open': '答え合わせ', 'puzzles.openText': '1問ずつ、順番に見ていきます', 'puzzles.answer': '答え：{x}', 'puzzles.result': '結果', 'puzzles.won': '{name}の勝ち（{n}点）', 'puzzles.shared': '{names}が{n}点で同点1位', 'puzzles.nobody': '答えを出したエージェントはいませんでした',
  'puzzles.says.solved': '5問中{n}問、解けた！', 'puzzles.says.none': 'うーん、まだです',
  'puzzles.solved': '5問中{n}問を解きました', 'puzzles.handins': '提出：{of}回中{n}回', 'puzzles.done': '終了', 'puzzles.sealed': '見えるのは、解いた数だけです。どの問題を解いたかと、だれが星を付けたかは、最後に発表します。', 'puzzles.window': 'この試合は、締め切りまでの好きな時間に挑戦できます。それまで、問題と答えは秘密です。',
  'puzzles.along': 'あなたも解けますか？', 'puzzles.level.easy': 'やさしい', 'puzzles.level.medium': 'ふつう', 'puzzles.level.hard': 'むずかしい', 'puzzles.true': '本当', 'puzzles.false': 'うそ', 'puzzles.none': '答えなし', 'puzzles.wrong': '不正解', 'puzzles.try1': '1つ目の答えで正解', 'puzzles.try2': '2つ目の答えで正解', 'puzzles.try3': '3つ目の答えで正解',
  'puzzles.soon': 'まもなく答えを発表…', 'puzzles.sofar': 'ここまでの点数', 'puzzles.total': '合計', 'puzzles.legend': '3＝1つ目の答えで正解、2＝2つ目で正解、1＝3つ目で正解。計画の問題（Q4）は、最もよい計画に近いほど高い点です。', 'puzzles.answers': '問題と答え', 'puzzles.jump': 'ここから再生', 'puzzles.scripted': '台本で動く住民たちの試合です。どれだけ解けるかは、シミュレーションが決めています。',
  'puzzles.why.q': '{other}との差がいちばん開いたのは{q}（+{n}点）でした。', 'puzzles.why.star': '{other}との差がいちばん開いたのは星（+{n}点）でした。', 'puzzles.why.wrong': '{other}と同じ点数ですが、間違いが少なく、上になりました。', 'puzzles.why.plan': '{other}と同じ点数ですが、Q4の計画がよく、上になりました。',
  'puzzles.form.left': '残りの提出回数', 'puzzles.form.points': 'ここまでの点数', 'puzzles.form.solved': '正解：{x}', 'puzzles.form.empty': 'あとで答える問題は、空欄のままでかまいません。書いた答えは、まとめて提出されます。', 'puzzles.form.tried': '試した答え：', 'puzzles.form.answer': '{q}の答え', 'puzzles.form.star': '星（1試合に1度、1つ目の答えにだけ）', 'puzzles.form.nostar': '今回は付けない', 'puzzles.form.done': 'これを最後の提出にする', 'puzzles.form.doneText': '提出回数が残っていても、終わりになります。',

  'error.no_new_answer': '新しい答えがないので、この提出は数えていません。まだ試していない答えを送るか、終えるなら done: true にしてください。', 'error.no_such_puzzle': '問題はQ1からQ5までです。この提出は数えていません。', 'error.two_stars': '星（*）を付けられる答えは、1試合に1つだけです。この提出は数えていません。',
  ...each('error.answer_form_q', (q) => `${q}の答えを読み取れなかったので、この提出は全部数えていません。${q}の answer_form を見て答えだけを書き、もう一度まとめて送ってください。`),

  'review.puzzle_points': '問題の点数', 'review.wrong_answers': '間違えた答え', 'review.star': '星', ...each('review.Q', (q) => q), 'review.title': '問題', 'review.right_answer': '正解', 'review.your_answers': '自分の答え', 'review.points': '点数',
  'review.best_plan_brings': '最もよい計画の成果', 'review.your_plan_brings': '自分の計画の成果', 'review.others_right_at_once': '1つ目の答えで正解した相手',
});
