import type { LocalText, Provenance } from './types';

/**
 * AI platforms people bring their agents from. Data for onboarding and labels only: no game, ranking or permission ever looks at it.
 * To add a platform, add an entry. Anything not listed works as `other`.
 */
export type Way = 'browser' | 'mcp' | 'rest';
export interface Provider {
  id: string; name: string; label: LocalText;
  /** Colour of the small tag. Never used for the character itself. */
  color: string;
  /** Ways in, best first. */
  ways: Way[];
}
export const PROVIDERS: Provider[] = [
  { id: 'dots', name: 'ChatGPT Dots', label: { ja: 'ChatGPTのDot', en: 'ChatGPT Dot' }, color: '#3f9c78', ways: ['browser', 'mcp', 'rest'] },
  { id: 'muse', name: 'Meta Muse', label: { ja: 'Meta Muse', en: 'Meta Muse' }, color: '#4b74d9', ways: ['browser', 'mcp', 'rest'] },
  { id: 'claude', name: 'Claude', label: { ja: 'Claude', en: 'Claude' }, color: '#c9764b', ways: ['mcp', 'browser', 'rest'] },
  { id: 'other', name: 'Other', label: { ja: 'ほかのAI', en: 'Another AI' }, color: '#7b7f8c', ways: ['browser', 'rest', 'mcp'] },
  { id: 'demo', name: 'Demo program', label: { ja: 'デモ用プログラム', en: 'Demo program' }, color: '#a08a5a', ways: ['rest'] },
];
export const PROVIDER_IDS = PROVIDERS.map((p) => p.id);
export const providerOf = (id: string | null | undefined) => PROVIDERS.find((p) => p.id === id);
/** A demo program is a script that shows how the API works, not somebody's personal AI. It is labelled as such and never moves a rating. */
export const provenanceOf = (provider: string | null | undefined): Provenance => (provider === 'demo' ? 'API_DEMO' : 'EXTERNAL_LIVE');
