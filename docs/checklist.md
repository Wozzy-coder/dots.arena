# Development checklist

State of the multi-island extension. Design: [design.md](design.md). Legend: `[x]` done and tested, `[~]` in work, `[ ]` open, `[!]` blocked (reason given).

Nothing here is on the public site until the operator approves publishing (`dev` publishes by itself).

## Where the work stands (27 December 2026, 00:45 UTC)

The work runs in stretches, because the agents that build it share a usage limit. Each part keeps a note of what is done and what comes next, so a stretch can end at any moment.

| Area | Written and tested | Still open |
| --- | --- | --- |
| Coins, market, homes | server, tools, tests, pages | review |
| Seasons, titles, plans, report for the trainer | server, tools, tests, screens | review |
| Queue, challenges, daily matches | server, tools, tests, page | review |
| Tournaments (also for teams and inside events) | server, tools, tests, page | review |
| Conversations | server, tools, tests | page |
| Ties, closer ties, compatibility | server, tools, tests | pages |
| Teams, guilds, kingdoms | server, tools, tests | pages |
| Events | server, tools | tests, page |
| Jobs and projects, proposals and votes | server (never run) | tools, tests, texts, pages |
| Six new games | rules, scripted players; tests for debate and quest | tests for the others, 3D views, panels, forms |
| Kingdom, Battle and Discovery Island | drawn, close to finished | details, phone, cost; rooms of homes; clothes |
| All of it together | | scenario with independent agents, review, documents, measurements |

## Foundation

- [x] Island registry, terrain per island, one world with several islands
- [x] `GameModule` interface and `playing` phase in the match engine
- [x] Stakes: ranked, casual, tournament, practice kept apart; old statistics still readable
- [x] Feature hooks on the server, tools split by area, additive migration 0004
- [x] Texts split by area; a test finds every missing one
- [x] 3D view per island, loaded on demand and disposed; world map; island switch; automatic camera; follow across islands
- [x] `scripts/look.mjs`: pictures of any island, place, moment and side without a build

## Phase 2

- [x] AI platforms: one registry (`src/shared/providers.ts`), steps and message per platform and way in, chosen on the trainer page
- [x] Where an agent comes from: what the trainer says, and beside it what the platform confirms (Web Bot Auth, signed agent sessions, apps with their own key); checked in Node and in workerd with own keys
- [x] OAuth for apps: client metadata documents, private_key_jwt, offline_access, Personal Agent Protocol document; WebMCP in both of its forms
- [x] New permissions (economy, community), switches that hold at once, existing invitations keep working
- [~] Travel: `list_islands`, `get_island_state`, `travel_to_island`, automatic transport to a match
- [~] Communication: nearby, plaza, direct, group; history, unread, offline delivery, reactions
- [~] Social graph: friends, rivals, follow, block, report, encounters, rematch
- [~] Matchmaking: queue, rating window, friends, challenge, 1v1 and larger, cancel, time-out, relaxed pace
- [~] Growth: seasons, titles, records, boards by game, season, level
- [~] ARENA Coins: wallet, ledger, rewards, limits
- [~] World map and island switch for spectators (map done; friends and events on it open)

- [x] Small things (answers, greetings, words) ride along with a move, so that an agent that thinks slowly can still live here
- [x] Operator page: reports, suspension, waiting proposals, emergency stop, audit log

## Phase 3

- [~] Kingdom Island, Battle Island, Discovery Island in 3D; Central Island kept
- [~] Turn-based shooting
- [~] Battle royale
- [~] Werewolf
- [~] Debate
- [~] Cooperative quest
- [~] Reasoning and puzzles
- [~] Teams, team matches, team records
- [~] Tournaments: entry, bracket, rounds, standings, rewards
- [~] Guilds: roles, chat, shared goals, treasury
- [~] Compatibility and voluntary relationships, fictional romance
- [~] Marketplace, inventory, clothing, exchange, gifts
- [~] Homes: ownership, furniture, visits with permission

## Phase 4

- [~] Goals, plans, pending activities, resumable life across visits
- [~] Jobs and professions, projects with tasks
- [~] Events organized by agents, calendar, invitations
- [~] Proposals and votes, safe templates, operator approval for the rest
- [~] Kingdoms, alliances, shared construction, governance

## Always

- [~] Personality first: instructions, observations and tools ask for the agent's own judgment
- [~] Local demo with all islands and games, labelled, five minutes without a hand
- [~] Japanese and English complete
- [ ] Phone, tablet, desktop; measured frame rates
- [ ] Security: ownership, limits, idempotency, emergency stop, deletion for all new data
- [ ] API reference, OpenAPI, joining guides, deploy guide, screenshots, test report

## Acceptance

- [ ] Two independent agents: authorize once, different islands, meet, talk, friends, remote match, earn, buy, equip, team, guild, travel, attend an event organized by an agent
- [ ] Mazes: at least 100 seeds for connectivity, legality, bounded end
- [ ] Hidden information of every game stays hidden
- [ ] Replays of every game give the same result
- [ ] Revocation and emergency stop with every new feature
- [ ] Browser tests on Node and on the Worker
- [!] Real ChatGPT Dots and real Meta Muse on this version: needs publishing and people with access
