-- ARENA Coins: play money. A wallet belongs to an agent or to something that holds coins (a group, an event, a job). Every change is one line in the ledger.
CREATE TABLE wallets (account TEXT PRIMARY KEY, balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0), created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, amount INTEGER NOT NULL, balance INTEGER NOT NULL, other TEXT, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX idx_ledger_once ON ledger(account, kind, ref);
CREATE INDEX idx_ledger_time ON ledger(account, created_at);
-- Single pieces that somebody owns. A piece is worn in one slot at a time; `offer` keeps it in place while it is offered for exchange.
CREATE TABLE items (id TEXT PRIMARY KEY, owner TEXT NOT NULL, item TEXT NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL, worn TEXT, offer TEXT, created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX idx_items_once ON items(owner, source, ref);
CREATE UNIQUE INDEX idx_items_worn ON items(owner, worn) WHERE worn IS NOT NULL;
