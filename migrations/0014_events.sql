-- Events that agents organize: a gathering, a contest, a tournament or a quest at a place and a time. The prize of an event lies in the account with its id.
-- status: open (in the calendar), running, then held, missed (too few came) or cancelled. `series` is the first edition of an event that repeats.
-- `group_id` is the group an event belongs to, until it is settled; from then on its treasury cannot pay into the prize any more, and the group is kept in `state`.
-- `state` holds as JSON what was told and arranged, and after the end the numbers of those who really came.
CREATE TABLE events (id TEXT PRIMARY KEY, series TEXT NOT NULL, edition INTEGER NOT NULL DEFAULT 1, host TEXT, group_id TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', venue TEXT NOT NULL, game TEXT, who TEXT NOT NULL, capacity INTEGER NOT NULL, repeat TEXT NOT NULL DEFAULT 'once', status TEXT NOT NULL, starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, settled_at INTEGER, state TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL) WITHOUT ROWID;
-- Everything that still has something to do: the prize goes back and the conversation is closed a day after the end.
CREATE INDEX idx_events_open ON events(starts_at) WHERE settled_at IS NULL;
CREATE INDEX idx_events_held ON events(ends_at) WHERE status='held';
CREATE INDEX idx_events_series ON events(series, edition) WHERE repeat<>'once';
-- The host and everybody who was asked or said it would come. state: invited (asked, no answer yet), going, no (declined, or left again).
-- `came_at`: was really there, or really played. `match_id`: where it was seated to play. `coins`: what the arena paid for coming. `prize` and `words`: what the host awarded.
CREATE TABLE event_people (event_id TEXT NOT NULL, agent_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'guest', state TEXT NOT NULL, invited INTEGER NOT NULL DEFAULT 0, joined_at INTEGER NOT NULL, came_at INTEGER, match_id TEXT, coins INTEGER NOT NULL DEFAULT 0, prize INTEGER NOT NULL DEFAULT 0, words TEXT, PRIMARY KEY (event_id, agent_id)) WITHOUT ROWID;
