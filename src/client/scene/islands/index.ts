import { isHome } from '../../../shared/world/islands';
import type { IslandDef } from '../../../shared/world/terrain';
import type { BuildIsland, IslandScene } from '../view';

/** Every island is a file of its own that is only fetched when somebody looks at it. `theme` in the island's data names it. */
const THEMES: Record<string, () => Promise<{ build: BuildIsland }>> = {
  central: () => import('./central'), kingdom: () => import('./kingdom'), battle: () => import('./battle'), discovery: () => import('./discovery'), home: () => import('./home'),
};
export async function loadIsland(def: IslandDef): Promise<IslandScene> {
  const make = THEMES[isHome(def.id) ? 'home' : def.theme]; return (make ? await make() : await import('./generic')).build(def);
}
