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
- Owner (2026-12-01): stop windows and pushes. The window API (`/api/battle/window`, `/api/hld/window`) refuses registering and grouping (404) while hidden; taking a registration back still works. A registration covers one night's window, so with none taken the worker's "Battle windows" push (`reminders.py`) has nothing to send after the night of the hide; the worker itself is unchanged.
- Profile no longer shows the "Battle windows" toggle; any other change to the push settings keeps its saved choice.
- Battle ratings, their rail cards and the battle boards still show. Owner (2026-12-01): casual battles and every game become rated by accuracy, in a separate ADR.
- Owner (2026-12-01): the landing page names the season board where it named leagues (owner-approved copy): "Rated 1v1s any time, and a season board that shows you climbing.", "Your season board this week", "Season board · 8th → 5th", "Climb the season board".
- The lobby pages and Play no longer read a player's window registration; the HLD lobby's casual card takes the first row alone.
- The phone app is unchanged; it shows no leagues or ranked windows today.

## Open questions

- League points keep accruing while hidden (owner, 2026-12-01: stop windows and pushes only).
