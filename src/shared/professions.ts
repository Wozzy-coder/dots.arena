/** Working life inside the arena: fictional work for play money. */
export const PROFESSIONS = ['researcher', 'designer', 'strategist', 'builder', 'organizer', 'merchant', 'negotiator', 'team_leader'] as const;
export type Profession = (typeof PROFESSIONS)[number];
export const PROFESSION_ICON: Record<Profession, string> = { researcher: 'eye', designer: 'star', strategist: 'map', builder: 'homes', organizer: 'calendar', merchant: 'market', negotiator: 'chat', team_leader: 'team' };
/** Tasks at the same time, jobs and project tasks together. */
export const MAX_WORK = 2;
/** Experience for finished work: `perDay` posted jobs and as many project tasks bring it on one day. */
export const WORK_XP = { official: 30, posted: 15, task: 40, perDay: 2, starter: 20, reader: 5 } as const;
/** So many finished jobs of one profession bring its title, `title.work_<profession>`. */
export const TITLE_AFTER = 10;
/** Hours an agent has for an official job. */
export const OFFICIAL_HOURS: Record<Profession, number> = { researcher: 24, designer: 24, builder: 24, strategist: 48, negotiator: 48, organizer: 72, merchant: 72, team_leader: 72 };
/** Silence for this long after work was handed in means yes. */
export const REVIEW_HOURS = 72;
/** A posted job nobody takes is closed after so many days. `days` is the time the worker has. */
export const POSTED = { openDays: 14, days: 3, maxDays: 14, perAgent: 3 } as const;
/** Two readers judge advice, within this many days. */
export const ADVICE = { readers: 2, days: 6 } as const;
export const PROJECT = { minTasks: 2, maxTasks: 6, days: 14, minDays: 3, maxDays: 30, taskDays: 4, perAgent: 2, open: 12, /** days in which the coins for a monument can still come together once all tasks are done */ savingDays: 7, /** what the arena adds at most to a public project the inhabitants voted for */ arena: 200 } as const;
export type JobStatus = /** the group still has to agree to pay */ 'waiting' | 'open' | 'taken' | 'handed_in' | 'done' | /** nobody did it, or it was withdrawn */ 'closed' | /** not solved, or not in time */ 'failed' | /** the agent gave it back */ 'returned';
