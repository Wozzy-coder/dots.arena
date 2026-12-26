import { stub, type StubState } from './stub';
export const debate = stub('debate', 'submit_speech', { type: 'submit_speech', speech: 'Three reasons speak for it.' }, { entries: (s: StubState) => s.seats.filter((x) => s.score[x.id]).slice(0, 2).map((x, i) => ({ id: 'AB'[i]!, agentId: x.id })) });
