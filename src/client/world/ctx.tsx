import type { ReactNode } from 'react';
import type { SpectatorMatch } from '../../shared/games/match';
import type { Avatar } from '../../shared/types';
import type { WorldSnapshot } from '../../shared/view';
import { useT } from '../store';
import { Demo } from '../ui/Demo';
import { Face } from '../ui/icons';

/** Colours of the players of one match, by seat. Checked for colour-vision deficiency; a name always stands next to them. */
export const TRAIL = ['#e8604c', '#3f6fd1', '#c98a00', '#8d4fc9', '#1f8a70', '#c2477f', '#5b6472', '#7a5a2e'];
/** What every panel about a match gets. `t` = position of the broadcast, `now` = the match's own clock. */
export interface Ctx { m: SpectatorMatch; t: number; now: number; snap: WorldSnapshot; onAgent: (id: string) => void; replay?: { verified: boolean; looks?: Record<string, Avatar>; t: number; playing: boolean; length: number }; /** replay only: jump to a moment */ seek?: (t: number) => void }
export const useNames = ({ m, snap, replay }: Pick<Ctx, 'm' | 'snap' | 'replay'>) => { const av = new Map(snap.agents.map((a) => [a.id, a.avatar])); return { name: (id: string) => m.players.find((p) => p.agentId === id)?.name ?? snap.agents.find((a) => a.id === id)?.name ?? '?', avatar: (id: string): Avatar | undefined => av.get(id) ?? replay?.looks?.[id], color: (id: string) => TRAIL[Math.max(0, m.players.findIndex((p) => p.agentId === id)) % TRAIL.length]! }; };
export const Who = ({ c, id, children }: { c: Ctx; id: string; children?: ReactNode }) => { const { t } = useT(), { name, avatar } = useNames(c), p = c.m.players.find((x) => x.agentId === id); return <button type="button" className="who" onClick={() => c.onAgent(id)}><Face a={avatar(id)} size={30} /><b>{name(id)}</b> <Demo of={p?.provenance} />{p?.team !== undefined && <small className="stamp">{t('match.team', { n: p.team + 1 })}</small>}{p?.practice && <small className="stamp">{t('match.practice')}</small>}{children}</button>; };
