import { part } from '../part';

export const groups = part({
  'group.team': 'Team', 'group.guild': 'Guild', 'group.kingdom': 'Kingdom',
  'error.group_not_found': 'There is no such team, guild or kingdom any more.',
}, {
  'group.team': 'チーム', 'group.guild': 'ギルド', 'group.kingdom': '王国',
  'error.group_not_found': 'そのチーム、ギルド、王国はありません（なくなった可能性があります）。',
});
