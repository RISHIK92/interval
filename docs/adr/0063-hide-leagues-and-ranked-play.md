# 0063. Hide leagues and ranked play on the web, behind one switch

- Status: PROPOSED
- Date: 2026-12-01
- Supersedes: none (amends what ADR-0045 and MATCH-7 show on the web; neither is removed)
- Superseded by: none

## Context

Owner, 2026-12-01: "hide leagues page, league cards from play, Ranked battles". Asked how, the owner chose **one on/off switch** over deleting the code. Asked whether "ranked" goes only from Play's card or everywhere, the owner chose **ranked everywhere**.

What the web shows today, and where it comes from:

- **ADR-0045 (ACCEPTED):** weekly leagues. The Leagues page (`/leagues`), its sidebar item ("web only; phones reach it from Play's league card"), the league card on Play (in the rail, and inline on phones), and "· Sapphire league" in Profile's header.
- **MATCH-7, P5-W32, P6-W42 (Q-P5-12, Q-P5-19, Q-P6-06):** ranked battle windows, nightly, rooms of up to 4. They show as the Ranked window card in the LLD lobby (`/play/battle`) and the system design lobby (`/hld/play`), the Ranked battles card in Play's rail, the LLD battle's copy ("Ranked windows in rooms of up to 4, or a casual 1v1"), the practice and tournament pages' link back to the lobby ("ranked windows and casual 1v1s"), and Profile's "Battle windows" push ("15 minutes before a ranked window you registered for", P4-W24-S01).

CLAUDE.md forbids dead exports and commented-out code, and says "No config for things that don't vary yet". A switch is config for something that doesn't vary yet; the owner chose it knowing that, so it can come back by flipping one value.

## Options

### A. One switch, off (owner's choice)

`apps/web/src/app/competitive.ts` exports `LEAGUES_AND_RANKED_SHOWN = false`. While it is off:

- no Leagues sidebar item; `/leagues` is not found;
- no league card on Play; Play reads no league standing;
- no Ranked battles card on Play; Play reads no window registration;
- the lobbies show no Ranked window card, and a window registered earlier doesn't send the player into its room;
- the battle and lobby copy says casual 1v1 (or solo) only;
- Profile names no league and offers no "Battle windows" push (the saved choice is kept).

- Pros: one line brings everything back; nothing that runs behind it changes.
- Cons: a switch for one value; code that is not reachable while it is off.
- Cost to reverse: one line.

### B. Delete the UI

Remove the sidebar item, the page, LeagueCard, RankedBattles, the lobbies' ranked cards and the copy.

- Pros: no unreachable code.
- Cons: bringing it back is a revert of a large change.
- Cost to reverse: a revert, likely with conflicts.

## Recommendation (not a decision)

A, as the owner chose. The docs don't settle hiding a feature that has been built; the owner's answer does.

## Consequences

- League points are still queued from quizzes, matches and battles (`queueLeaguePoints`), and weekly cohorts are still formed. Turning the switch back on shows this week's standings as if leagues had never been hidden.
- The ranked windows still open nightly, and their API routes (`/api/battle/window`, `/api/hld/window`) still accept registrations. Only the web's ways in are hidden. A registration made before the hide, or by a direct API call, is grouped at the window's start, but the lobby no longer opens that room.
- The worker still sends the "Battle windows" push (`reminders.py`) for a window someone registered for. Profile no longer shows its toggle, so a player who had it on can't turn it off there; any other change to their push settings keeps it as it was. A push links to a lobby that no longer opens the room.
- Battle ratings, their rail cards and the battle boards still show. Casual battles are unrated, so while ranked play is hidden those ratings stop moving.
- The public landing page (`/landing`) still describes leagues.
- The lobby pages and Play no longer read a player's window registration; the HLD lobby's casual card takes the first row alone.
- The phone app is unchanged; it shows no leagues or ranked windows today.

## Open questions

- Should the ranked windows stop opening and the window API refuse registrations while hidden, or is hiding the web's ways in enough?
- Should league points stop accruing while leagues are hidden?
- Should the "Battle windows" push stop while ranked play is hidden?
- Should the battle ratings and battle boards be hidden too, now that they can't move?
- Should the landing page stop describing leagues?
