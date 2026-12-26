import type { Arena } from '../arena';
import { Chat } from './chat';
import { Daily } from './daily';
import { Economy } from './economy';
import { Events } from './events';
import type { Feature } from './feature';
import { Groups } from './groups';
import { Growth } from './growth';
import { Homes } from './homes';
import { Jobs } from './jobs';
import { Life } from './life';
import { Matchmaking } from './matchmaking';
import { Proposals } from './proposals';
import { Social } from './social';
import { Tournaments } from './tournaments';

/** Hooks run in this order, so money comes before those who pay it out. */
export const createFeatures = (a: Arena) => ({
  growth: new Growth(a), economy: new Economy(a), homes: new Homes(a), social: new Social(a), chat: new Chat(a), matchmaking: new Matchmaking(a), daily: new Daily(a),
  tournaments: new Tournaments(a), groups: new Groups(a), events: new Events(a), jobs: new Jobs(a), proposals: new Proposals(a), life: new Life(a),
}) satisfies Record<string, Feature>;
export type Features = ReturnType<typeof createFeatures>;
