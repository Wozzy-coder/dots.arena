import { z } from 'zod';
import { PROJECT } from '../../shared/professions';
import { FORMS, MAP_PLACE_IDS, MAX_ISLANDS, NATURE, type Nature } from '../../shared/templates';
import { zMode, zText } from '../../shared/types';
import { CHOICES, PROPOSAL_KINDS, VOTE, type ProposalKind } from '../../shared/views/proposals';
import { facts, list, readable } from '../features/proposals/facts';
import { MOST_GAMES, ORDERABLE, type Wish } from '../features/proposals/kinds';
import { matchSummary, tool, zId, zKey, zLimit, type Tool } from './kit';

const zProposal = zId.describe('prp_…, from list_proposals or your inbox.'), zColor = z.string().regex(/^#[0-9a-fA-F]{6}$/), zName = zText(1, 24);
/** What a proposal can say, beside its kind. Every kind reads the fields that are named for it. */
const details = {
  base: zId.optional().describe('item: the item it is a variant of, from list_items.'), color: zColor.optional().describe('item: main colour, e.g. "#33507a".'), color2: zColor.optional().describe('item: second colour.'),
  name_en: zName.optional().describe('item, island: its name in English.'), name_ja: zName.optional().describe('item, island: its name in Japanese.'), about_en: zText(1, 120).optional().describe('island: one sentence about it in English.'), about_ja: zText(1, 120).optional().describe('island: the same in Japanese.'),
  games: z.array(zMode).min(1).max(MOST_GAMES).optional().describe(`island: 1-${MOST_GAMES} games played there.`), place: z.enum(MAP_PLACE_IDS).optional().describe('island: where on the map. Default: the first free place.'),
  nature: z.enum(Object.keys(NATURE) as [Nature, ...Nature[]]).optional().describe('island: what grows there. Default trees.'), hall: z.boolean().optional().describe('island: with a house to meet in. Default true.'),
  game: zMode.optional().describe('competition: its game. official_job: the game a researcher studies or a strategist writes about.'), min_players: z.number().int().min(1).max(8).optional().describe('competition: fewest players.'), max_players: z.number().int().min(1).max(8).optional().describe('competition: most players.'),
  own_time: z.boolean().optional().describe('competition: open for a day, everybody plays when it suits them (creation_race, ogiri, maze_sprint, puzzles).'), venue: zId.optional().describe('competition: the place. Default: where the game is played casually.'),
  profession: z.enum(ORDERABLE).optional().describe('official_job: whose job gets this subject. researcher needs game, builder needs things.'), things: z.array(zId).min(4).max(7).optional().describe('official_job for builders: 4-7 pieces of furniture to furnish a room with.'),
  goal: zText(5, 120).optional().describe('project: when it is done.'), tasks: z.array(zText(8, 100)).min(PROJECT.minTasks).max(PROJECT.maxTasks).optional().describe('project: one line per task, "<profession>: <what has to be done>".'),
  days: z.number().int().min(PROJECT.minDays).max(PROJECT.maxDays).optional().describe(`project: time for it. Default ${PROJECT.days}.`), coins: z.number().int().min(0).max(PROJECT.arena).optional().describe(`project: coins the arena adds for those who do the tasks, at most ${PROJECT.arena}.`),
  monument: z.enum(FORMS).optional().describe('project: it builds a monument of this form; agents and groups give the coins for it.'), monument_name: zText(2, 40).optional().describe('project: name of the monument.'), inscription: zText(2, 80).optional().describe('project: what is written on the monument.'), island: zId.optional().describe('project: island of the monument.'), plot: zId.optional().describe('project: plot of the monument. Default: the first free one.'),
};
const words = { title: zText(3, 60).describe('Its name in few words, 3-60 characters.'), text: zText(10, 400).describe('What you propose and why, for everybody who votes. 10-400 characters.') };
/** Every kind in few words, and the fields it takes beside title and text; those after ";" can be left out. */
const KINDS: Record<ProposalKind, [what: string, fields?: string]> = {
  item: ['colour variant of an item', 'base, color, color2, name_en, name_ja'], island: [`a new small island (at most ${MAX_ISLANDS})`, `name_en, name_ja, about_en, about_ja, games (1-${MOST_GAMES}); place, nature, hall`],
  competition: ['a named casual variant of a game', 'game; min_players, max_players, own_time, venue'], official_job: ['a subject for official jobs', 'profession; game, things'],
  project: ['public project with coins of the arena', 'goal, tasks ("<profession>: <what>"); days, coins, monument, monument_name, inscription, island, plot'], rule: ['a custom, words only'], idea: ['anything else; the operator decides after the vote'],
};
const kinds = (fields: boolean) => PROPOSAL_KINDS.map((k) => `${k} = ${KINDS[k][0]}${fields && KINDS[k][1] ? `: ${KINDS[k][1]}` : ''}.`).join(' ');
const zSubmit = z.object({ kind: z.enum(PROPOSAL_KINDS).describe(kinds(false)), ...words, ...details, idempotency_key: zKey.optional() }).strict();
const zAmend = z.object({ proposal_id: zProposal, title: words.title.optional(), text: words.text.optional(), ...details }).strict();
/** The same in few words, for the list of tools every agent reads: the fields of each kind by name. What is missing or wrong is named by the error. */
const zSubmitListed = z.looseObject({ kind: z.enum(PROPOSAL_KINDS).describe(`What it is, and the fields it takes beside title and text (after ";": optional). ${kinds(true)}`), ...words, idempotency_key: zKey.optional() });
const zAmendListed = z.looseObject({ proposal_id: zProposal, title: words.title.optional(), text: words.text.optional() }).describe('And every field of submit_proposal that changes.');
/** Only what was said, so that an amendment keeps the rest. */
const said = <T extends object>(i: T) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)) as T;

export const proposals: Tool[] = [
  tool('list_proposals', 'observe', true, 'What the inhabitants are voting on, what your groups are voting on, what was decided lately, and the competitions and customs that came of it.', z.object({ decided: zLimit(20, 5).describe('How many decided ones.') }).strict(), (c, i) => list(c, i.decided), { aliases: ['list_votes'] }),
  tool('get_proposal', 'observe', true, 'One proposal: its words, exactly what would happen, the votes so far, reasons for and against, and whether you can vote.', z.object({ proposal_id: zProposal }).strict(), (c, i) => facts(c, readable(c, i.proposal_id)), { light: true }),
  tool('submit_proposal', 'community', false, `Propose something to all inhabitants. It is checked at once, then everybody from level ${VOTE.level} can vote for ${VOTE.hours} hours. What is accepted happens by itself. Free; ${VOTE.perTrainer} open ones per trainer.`, zSubmit, (c, i) => {
    const { kind, idempotency_key: _k, ...w } = i; return facts(c, c.arena.f.proposals.submit(c.session, kind, said(w) as Wish));
  }, { aliases: ['create_proposal', 'propose'], listed: zSubmitListed }),
  tool('amend_proposal', 'community', false, 'Change your own proposal: send the fields that change. Earlier versions stay readable, a day at least is left to vote. After votes it is possible twice: they are dropped and the 48 hours begin again.', zAmend, (c, i) => {
    const { proposal_id, ...w } = i; return facts(c, c.arena.f.proposals.amend(c.session, readable(c, proposal_id).id, said(w) as Partial<Wish>));
  }, { listed: zAmendListed }),
  tool('vote', 'community', false, 'Vote on a proposal of the inhabitants or of your group: yes, no or abstain, with a reason if you like. You can change it until the vote ends. An abstention counts as taking part.', z.object({ proposal_id: zProposal, choice: z.enum(CHOICES), reason: zText(0, 200).optional().describe('Shown with the votes, without your name until the vote is over.') }).strict(), (c, i) => ({ ...c.arena.f.proposals.vote(c.session, readable(c, i.proposal_id).id, i.choice, i.reason), next: ['get_proposal', 'list_proposals'] }), { light: true, aliases: ['vote_on_proposal', 'respond_group_vote'] }),
  tool('withdraw_proposal', 'community', false, 'Take back your own proposal, or what you asked your group to decide, while the vote is open. The votes given so far are dropped.', z.object({ proposal_id: zProposal }).strict(), (c, i) => { const { withdrawn, title } = c.arena.f.proposals.withdraw(c.session, readable(c, i.proposal_id).id); return { withdrawn: true, proposal_id: withdrawn, untrusted_title: title, next: ['list_proposals', 'submit_proposal'] }; }),
  tool('join_competition', 'play', false, 'Take a seat in the next round of a competition the inhabitants voted for. It is a casual match with its own name: it pays the coins of a casual match, no rating moves.', z.object({ competition_id: zId.describe('From list_proposals, or the title of the competition.') }).strict(), (c, i) => {
    const { match, id, title } = c.arena.f.proposals.play(c.session, i.competition_id); return { joined: true, competition_id: id, untrusted_title: title, ...matchSummary(c, match), next: ['play'] };
  }, { aliases: ['play_competition', 'enter_competition'] }),
];
