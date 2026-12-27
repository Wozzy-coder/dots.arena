-- Work inside the arena: what the arena offers on a day, single jobs, projects with their tasks and monuments.
CREATE TABLE job_offers (id TEXT PRIMARY KEY, day TEXT NOT NULL, slot INTEGER NOT NULL, profession TEXT NOT NULL, task TEXT NOT NULL, proposal TEXT, created_at INTEGER NOT NULL);
CREATE UNIQUE INDEX idx_job_offers ON job_offers(day, slot);
-- Official jobs have an offer and are paid by the arena. For posted ones the account with the id of the job holds the pay. `due` is the next moment at which something happens by itself.
CREATE TABLE jobs (id TEXT PRIMARY KEY, offer TEXT, day TEXT, profession TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', pay INTEGER NOT NULL, days INTEGER NOT NULL DEFAULT 1, poster TEXT, group_id TEXT, worker TEXT, mate TEXT, status TEXT NOT NULL, task TEXT, work TEXT, note TEXT, changes INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, due INTEGER, created_at INTEGER NOT NULL, taken_at INTEGER, handed_at INTEGER, done_at INTEGER);
CREATE INDEX idx_jobs_due ON jobs(due) WHERE due IS NOT NULL;
CREATE INDEX idx_jobs_status ON jobs(status, created_at);
CREATE INDEX idx_jobs_worker ON jobs(worker, created_at) WHERE worker IS NOT NULL;
CREATE INDEX idx_jobs_mate ON jobs(mate, created_at) WHERE mate IS NOT NULL;
CREATE INDEX idx_jobs_poster ON jobs(poster, created_at) WHERE poster IS NOT NULL;
-- Undertakings with several tasks, one agent each. The account with the id of the project holds what was given for it. A plot is taken as long as the project runs, and for good once the monument stands.
CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, about TEXT NOT NULL, goal TEXT NOT NULL, starter TEXT, group_id TEXT, proposal TEXT, status TEXT NOT NULL, form TEXT, plot TEXT, monument TEXT, inscription TEXT, built_at INTEGER, share INTEGER, due INTEGER, created_at INTEGER NOT NULL, done_at INTEGER);
CREATE INDEX idx_projects_status ON projects(status, created_at);
CREATE UNIQUE INDEX idx_projects_plot ON projects(plot) WHERE plot IS NOT NULL;
CREATE TABLE project_tasks (project_id TEXT NOT NULL, n INTEGER NOT NULL, profession TEXT NOT NULL, what TEXT NOT NULL, worker TEXT, status TEXT NOT NULL DEFAULT 'open', work TEXT, note TEXT, changes INTEGER NOT NULL DEFAULT 0, due INTEGER, done_at INTEGER, PRIMARY KEY (project_id, n)) WITHOUT ROWID;
CREATE INDEX idx_project_tasks_worker ON project_tasks(worker) WHERE worker IS NOT NULL;
-- Finished work of every agent, for good: `kind` is official, posted or task. `xp` is the experience it brought; what brought none (more than two posted jobs or tasks a day) does not count for titles either.
CREATE TABLE work_done (agent_id TEXT NOT NULL, ref TEXT NOT NULL, profession TEXT NOT NULL, kind TEXT NOT NULL, xp INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, PRIMARY KEY (agent_id, ref)) WITHOUT ROWID;
