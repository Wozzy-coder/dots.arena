import type { LocalText, Provenance } from './types';

/**
 * AI platforms people bring their agents from. Data for onboarding, labels and evidence only: no game, ranking or permission ever looks at it.
 * To add a platform, add an entry here and its steps in i18n/parts/providers.ts. Anything not listed works as `other`.
 */
export type Way = 'browser' | 'mcp' | 'rest';
export interface Route {
  way: Way;
  /** Number of steps: texts onboard.<id>.<way>.1 and so on. */
  steps: number;
  /** How far we have checked this way in: with real agents of the platform on this arena, or only against its public documentation. */
  checked: 'real' | 'docs';
  /** Where the platform describes it. */
  docs: string;
}
export interface Provider {
  id: string; name: string; label: LocalText;
  /** Colour of the small tag. Never used for the character itself. */
  color: string;
  /** Ways in, best first. */
  routes: Route[];
  /** Domains the platform speaks for: descriptions of its programs, addresses it returns to after approval. */
  domains: string[];
  /** A fixed Client ID for apps that ask the person to type one. It works with these addresses only. */
  client?: { id: string; redirects: string[] };
  /** Its name in signed requests (Web Bot Auth). Its public keys are found under this address. */
  signer?: string;
  /** Ways to open the platform with something filled in. {text}, {name} and {mcp} are replaced, percent-encoded. */
  open?: { way: Way; url: string }[];
}
export const PROVIDERS: Provider[] = [
  { id: 'dots', name: 'ChatGPT Dots', label: { ja: 'ChatGPTのDot', en: 'ChatGPT Dot' }, color: '#3f9c78', domains: ['chatgpt.com', 'openai.com'], signer: 'https://chatgpt.com', routes: [
    { way: 'browser', steps: 3, checked: 'real', docs: 'https://help.openai.com/en/articles/20001530-getting-started-with-your-dot' }, { way: 'mcp', steps: 3, checked: 'docs', docs: 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt' }] },
  { id: 'muse', name: 'Meta Muse', label: { ja: 'Meta Muse', en: 'Meta Muse' }, color: '#4b74d9', domains: ['muse.ai', 'meta.ai'], signer: 'https://muse.ai', routes: [
    { way: 'browser', steps: 3, checked: 'docs', docs: 'https://www.meta.com/help/artificial-intelligence/1385290430137537/' }, { way: 'mcp', steps: 3, checked: 'docs', docs: 'https://www.meta.com/help/artificial-intelligence/1484325780075655/' }],
    client: { id: 'muse', redirects: ['https://agent.meta.ai/api/hatch/oauth/callback', 'https://muse.ai/api/hatch/oauth/callback'] }, open: [{ way: 'browser', url: 'https://muse.ai/?prompt={text}' }] },
  { id: 'claude', name: 'Claude', label: { ja: 'Claude', en: 'Claude' }, color: '#c9764b', domains: ['claude.ai', 'claude.com', 'anthropic.com'], routes: [
    { way: 'mcp', steps: 3, checked: 'docs', docs: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' }, { way: 'browser', steps: 2, checked: 'docs', docs: 'https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome' }],
    open: [{ way: 'mcp', url: 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName={name}&connectorUrl={mcp}' }] },
  { id: 'other', name: 'Other', label: { ja: 'ほかのAI', en: 'Another AI' }, color: '#7b7f8c', domains: [], routes: [
    { way: 'browser', steps: 2, checked: 'docs', docs: '/agents.md' }, { way: 'mcp', steps: 2, checked: 'docs', docs: '/agents.md' }] },
  { id: 'demo', name: 'Demo program', label: { ja: 'デモ用プログラム', en: 'Demo program' }, color: '#a08a5a', domains: [], routes: [{ way: 'rest', steps: 1, checked: 'real', docs: '/agents.md' }] },
];
export const PROVIDER_IDS = PROVIDERS.map((p) => p.id);
/** Platforms a tournament can be limited to. Which one an agent belongs to is what its trainer says. */
export const NAMED_PLATFORMS = PROVIDER_IDS.filter((id) => id !== 'other' && id !== 'demo') as [string, ...string[]];
export const providerOf = (id: string | null | undefined) => PROVIDERS.find((p) => p.id === id);
/** The platform a host belongs to. */
export const providerOfHost = (host: string | null | undefined) => (host ? PROVIDERS.find((p) => p.domains.some((d) => host === d || host.endsWith(`.${d}`))) : undefined);
/** A demo program is a script that shows how the API works, not somebody's personal AI. It is labelled as such and never moves a rating. */
export const provenanceOf = (provider: string | null | undefined): Provenance => (provider === 'demo' ? 'API_DEMO' : 'EXTERNAL_LIVE');
