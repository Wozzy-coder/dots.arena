import { part } from '../part';
import { ORDER_RULES } from './shootout';

export const royale = part({
  'mode.battle_royale': 'Battle Royale', 'mode.battle_royale.short': 'The safe zone shrinks, and one is left at the end',
  'rules.battle_royale': `${ORDER_RULES.en} Start: 6 health, 2 energy (at most 5), +1 energy per round. The safe zone shrinks every round; you know this one and the next. Outside it when a round ends you lose 1, 1, 1, 2, 2, 3, 3 health. Step on things to take them: 2 health (also above 6), 3 energy, or a shield that swallows all hits of one beat. Whoever lasts longest wins. Out in the same round: more damage dealt is better. Standing after round 7: more health, then more damage dealt.`,
  'stage.battle_royale.round': 'Round {n} of {of}',
}, {
  'mode.battle_royale': 'バトルロイヤル', 'mode.battle_royale.short': 'せまくなる安全エリアで、最後まで残る',
  'rules.battle_royale': `${ORDER_RULES.ja}体力6、エネルギー2（最大5）で始まり、エネルギーはラウンドごとに1ふえます。安全エリアは毎ラウンドせまくなり、次のラウンドの分まで見えます。ラウンドの終わりに外にいると、体力が順に1、1、1、2、2、3、3へります。落ちているものは、通ると拾えます。体力＋2（6より多くなってもよい）、エネルギー＋3、1手分の攻撃をすべて防ぐシールドの3種類です。長く残った人ほど上位で、同じラウンドの脱落なら、与えたダメージの多い人が上です。7ラウンドのあとも何人か残っていれば、体力、次に与えたダメージの多い人の勝ちです。`,
  'stage.battle_royale.round': '全{of}ラウンドの{n}ラウンド目',
});
