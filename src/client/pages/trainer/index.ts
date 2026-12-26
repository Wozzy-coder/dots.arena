import type { ComponentType } from 'react';
import type { MyAgent } from '../Trainer';
import { Report } from './Report';
import { Wallet } from './Wallet';

/** `a` also carries what each feature tells the agent's own trainer (Feature.forTrainer on the server). */
export interface TrainerProps { a: MyAgent & Record<string, unknown>; reload: () => void }
export const SECTIONS: ComponentType<TrainerProps>[] = [Report, Wallet];
