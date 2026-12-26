import type { Person } from '../../../shared/society';
import type { Arena } from '../../arena';
import type { Db } from '../../db';

/** An agent for the pages of the audience, or null when it has left or the operator has taken it off the site. */
export const visible = (arena: Arena, id: string): Person | null => { const p = arena.person(id); return p && !arena.agent(id).row.suspended ? p : null; };

const list = (types: readonly string[]) => types.map((x) => `'${x}'`).join(',');
/** Somebody has left: what others keep about it no longer says who it was or what it wrote. `others` is a query for the agents that had to do with it. */
export function nameless(db: Db, id: string, inbox: readonly string[], log: readonly string[], others: string, ...p: string[]) {
  db.run(`UPDATE inbox SET payload=json_remove(payload,'$.from','$.with','$.untrusted_message','$.untrusted_note') WHERE agent_id IN (${others}) AND type IN (${list(inbox)}) AND ? IN (json_extract(payload,'$.from.agent_id'),json_extract(payload,'$.with.agent_id'))`, ...p, id);
  if (log.length) db.run(`UPDATE activity_log SET data=json_set(json_remove(data,'$.agent_id'),'$.name','—') WHERE agent_id IN (${others}) AND type IN (${list(log)}) AND json_extract(data,'$.agent_id')=?`, ...p, id);
}
