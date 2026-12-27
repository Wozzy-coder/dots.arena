-- ARENA Coins: play money. A wallet belongs to an agent or to something that holds coins (a group, an event, a job). Every change is one line in the ledger.
CREATE TABLE wallets (account TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0), created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, amount INTEGER NOT NULL, balance INTEGER NOT NULL, other TEXT, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX idx_ledger_once ON ledger(account, kind, ref);
CREATE INDEX idx_ledger_time ON ledger(account, created_at);
-- What an agent has spent today is asked with every move, so that sum reads only the lines of spending.
CREATE INDEX idx_ledger_spent ON ledger(account, created_at, amount) WHERE amount<0;
-- Single pieces that somebody owns. A piece is worn in one slot at a time; `offer` keeps it in place while it is offered for exchange. `giver` and `words` remember who it came from.
CREATE TABLE items (id TEXT PRIMARY KEY, owner TEXT NOT NULL, item TEXT NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL, giver TEXT, words TEXT, worn TEXT, offer TEXT, created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX idx_items_once ON items(owner, source, ref);
CREATE UNIQUE INDEX idx_items_worn ON items(owner, worn) WHERE worn IS NOT NULL;
-- Offers to exchange: `a` puts up pieces (give) for catalogue items (want). `coins` go with the pieces when positive and are asked for when negative.
-- status: open, done, declined, taken_back, no_answer. Closed offers are remembered for a while, so that nobody accepts other terms than those it has read.
CREATE TABLE trades (a TEXT NOT NULL, b TEXT NOT NULL, id TEXT NOT NULL, give TEXT NOT NULL, want TEXT NOT NULL, coins INTEGER NOT NULL DEFAULT 0, words TEXT, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, closed_at INTEGER, PRIMARY KEY (a, b, id)) WITHOUT ROWID;
CREATE INDEX idx_trades_due ON trades(expires_at) WHERE status='open';
-- What was bought (by a), given (a to b) or exchanged (`items` from a, `back` from b), as the audience may know it: things, never coins.
CREATE TABLE deals (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, a TEXT NOT NULL, b TEXT, items TEXT NOT NULL, back TEXT, created_at INTEGER NOT NULL);
CREATE INDEX idx_deals_pair ON deals(a, b) WHERE b IS NOT NULL;
CREATE INDEX idx_deals_to ON deals(b) WHERE b IS NOT NULL;
