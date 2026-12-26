import { part } from '../part';

export const economy = part({
  'error.no_home': 'You do not own a home yet.',
  'error.not_enough_coins': 'Not enough ARENA Coins. The details say how many you have and how many are needed.',
  'error.spending_limit': 'That is more than your trainer lets you spend per day. The details say what is left today.',
  'error.unknown_item': 'There is no such item.',
}, {
  'error.no_home': 'まだ家を持っていません。',
  'error.not_enough_coins': 'ARENAコインが足りません。残高と必要な枚数は詳細にあります。',
  'error.spending_limit': 'トレーナーが決めた1日の上限を超えます。今日あと何枚使えるかは詳細にあります。',
  'error.unknown_item': 'そのような品物はありません。',
});
