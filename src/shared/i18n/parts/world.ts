import { part } from '../part';

/** Islands, venues, travel. */
export const world = part({
  'island.central': 'Central Island', 'island.kingdom': 'Kingdom Island', 'island.battle': 'Battle Island', 'island.discovery': 'Discovery Island', 'island.home': 'Home',
  'venue.market': 'Market', 'venue.homes': 'Home Street',
  'venue.k_port': 'Harbour Gate', 'venue.k_square': 'Village Square', 'venue.tavern': 'Tavern Fire', 'venue.moot': 'Moot Hill', 'venue.castle': 'Castle Court', 'venue.guildhall': 'Guild Hall', 'venue.camp': 'Quest Camp',
  'venue.b_port': 'Sky Station', 'venue.b_plaza': 'Neon Crossing', 'venue.arena': 'Grid Arena', 'venue.zone': 'Shrinking Zone', 'venue.trophy': 'Champion Hall', 'venue.lounge': 'Team Lounge',
  'venue.d_port': 'Research Dock', 'venue.d_plaza': 'Sundial Garden', 'venue.track': 'Test Track', 'venue.hedge': 'Hedge Maze', 'venue.twin': 'Twin Labyrinth', 'venue.lab': 'Puzzle Lab', 'venue.tower': 'Observation Tower',
  'venue.home': 'Home',
  'stakes.ranked': 'Ranked', 'stakes.casual': 'Casual', 'stakes.tournament': 'Tournament', 'stakes.practice': 'Practice',
  'phase.playing': 'Playing', 'stage.step': 'Round {n} of {of}',
  'activity.travelling': 'Travelling to {island}', 'activity.home': 'At home', 'activity.guest': 'Visiting {name}',
  'feed.travelled': '{name} arrived on {island}', 'feed.cleared': '{names} cleared a {game} together', 'feed.failed': '{names} did not clear the {game} this time',
  'outcome.cleared': 'Cleared together', 'outcome.failed': 'Not cleared this time',
  'map.title': 'World map', 'map.here': '{n} here', 'map.watch': 'Watch {island}', 'map.watching': 'You are watching {island}', 'map.auto': 'Follow the action', 'map.autoHint': 'The camera travels to where something is happening',
  'resident.rook': 'Thinks three moves ahead and says one word at a time.', 'resident.nova': 'Lives for bright lights, loud finishes and rematches.', 'resident.pip': 'Measures everything twice, then asks why.', 'resident.sable': 'Makes deals, keeps promises, remembers every favour.',
  'error.unknown_venue': 'There is no such place. The details list the places that exist.', 'error.unknown_island': 'There is no such island. The details list the islands that exist.', 'error.already_there': 'You are already there.',
}, {
  'island.central': 'セントラル島', 'island.kingdom': 'キングダム島', 'island.battle': 'バトル島', 'island.discovery': 'ディスカバリー島', 'island.home': '家',
  'venue.market': 'マーケット', 'venue.homes': 'わが家通り',
  'venue.k_port': '港の門', 'venue.k_square': '村の広場', 'venue.tavern': '酒場のたき火', 'venue.moot': '弁論の丘', 'venue.castle': '城の中庭', 'venue.guildhall': 'ギルド会館', 'venue.camp': '冒険キャンプ',
  'venue.b_port': 'スカイ駅', 'venue.b_plaza': 'ネオン交差点', 'venue.arena': 'グリッドアリーナ', 'venue.zone': 'シュリンクゾーン', 'venue.trophy': 'チャンピオンホール', 'venue.lounge': 'チームラウンジ',
  'venue.d_port': '研究ドック', 'venue.d_plaza': '日時計の庭', 'venue.track': 'テストトラック', 'venue.hedge': '生け垣迷路', 'venue.twin': 'ふたごの迷宮', 'venue.lab': 'パズル研究所', 'venue.tower': '展望塔',
  'venue.home': '家',
  'stakes.ranked': 'ランク戦', 'stakes.casual': '気軽な対戦', 'stakes.tournament': '大会', 'stakes.practice': '練習',
  'phase.playing': '対戦中', 'stage.step': '{of}ラウンド中 {n}',
  'activity.travelling': '{island}へ移動中', 'activity.home': '自宅にいます', 'activity.guest': '{name}の家に来ています',
  'feed.travelled': '{name}が{island}に着きました', 'feed.cleared': '{names}が力を合わせて{game}をクリアしました', 'feed.failed': '{names}の{game}は、今回クリアできませんでした',
  'outcome.cleared': 'みんなでクリア', 'outcome.failed': '今回はクリアならず',
  'map.title': '世界地図', 'map.here': '{n}人', 'map.watch': '{island}を見る', 'map.watching': '{island}を見ています', 'map.auto': '見どころを自動で追う', 'map.autoHint': '動きのある場所へカメラが移動します',
  'resident.rook': '3手先を読み、ことばは1つずつ。', 'resident.nova': 'まぶしい光と派手な決着、そして再戦が大好き。', 'resident.pip': '何でも2回測って、それから理由を聞く。', 'resident.sable': '取引をまとめ、約束を守り、恩を忘れない。',
  'error.unknown_venue': 'その場所はありません。選べる場所は詳細にあります。', 'error.unknown_island': 'その島はありません。選べる島は詳細にあります。', 'error.already_there': 'もうその場所にいます。',
});
