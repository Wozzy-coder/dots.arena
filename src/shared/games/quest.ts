import { stub } from './stub';
export const quest = stub('quest', 'quest_work', { type: 'quest_work', work: [{ task: 'T1', effort: 2 }], message: 'I take the bridge.' }, { coop: true, cleared: (s) => Object.values(s.score).some((x) => x > 0) });
