# 0065. Ratings by accuracy, and rated casual battles

- Status: PROPOSED
- Date: 2026-12-01
- Supersedes: none (amends the outcome MATCH-1, ADR-0034, Q-P5-18, Q-P5-19 and Q-P6-06 rate on)
- Superseded by: none

## Context

Owner, 2026-12-01: "casual battles will be rated with a formula for number of correct, number of incorrect, total questions, accuracy and opponent score (solo remain unrated)". Asked which games, the owner said LLD, HLD "and all games". Asked how the formula moves a rating, the owner chose "accuracy as the result": each player's accuracy against the opponent's becomes a result between 0 and 1, which goes through the existing rating maths.

How games are rated today:

- **Glicko-2** (`workers/jobs/src/interval_jobs/ratings.py` `update`, ADR-0034). It already takes a fractional score in [0, 1].
  - Quick games (sprint 1v1, fastest finger) use win 1, draw 0.5, loss 0 (`postgres.py` `_duel`), with one shared rating (MATCH-2).
  - 1v1 LLD battles use the same, per battle mode.
  - 1v1 HLD matches score by place.
- **OpenSkill Plackett-Luce** rates ranked-window rooms of 3–4 by rank (MATCH-1, Q-P5-18, Q-P6-06).
- **Unrated:**
  - casual LLD and HLD battles (Q-P5-19);
  - solo battles;
  - practice;
  - friend challenges (Q-P3-16);
  - the daily challenge, solo sprint and estimation, which are never rated.

What each game stores, and what's missing:

- **Sprint:** `total` is the number correct. Each answer's correctness is in `quiz_answer`. Players answer different numbers of questions in the 60 seconds.
- **Fastest finger:** `total` is the number of rounds _taken_ (first correct answer), not accuracy. The answers are in `quiz_answer`; unanswered rounds are dropped.
- **LLD battle:** `total` is layer-weighted points (0–1000). Tests passed and total tests are known to the Go server (`bestSubmission.Passed`, `def.Battle.tests`) but are not in the match result.
- **HLD:** each scenario's 0..1 score and weight are computed (`packages/hld/src/simulate.ts`) but not stored; only `simulation_points`, `speed_points` and `total` are stored.

## Formula (as built)

For each player, a performance `p` in [0, 1] out of a `total` both players share:

- **Quick games:** `p = max(0, right − wrong / 2) / total`. A wrong answer costs half a right one, so guessing doesn't pay; an unanswered round costs nothing.
  - Fastest finger: `total` is the match's rounds.
  - Sprint: `total` is the larger number of questions either player answered, so answering few can't buy accuracy.
- **LLD battle:** `p = max(0, tests passed / tests total − hint cost / 1000)`. A failed test is no guess, so it costs nothing. Hints (Q-WD-17) cost the same share of 1000 that they cost the points. `tests_total` is the tests judged when the battle ended: the extension's count only once it was revealed.
- **HLD:** `p = scenarios met / the spec's scenarios`. A missed scenario costs nothing.
- **Result:** `s = 0.5 + (p_me − p_opp) / 2`. The two results add up to 1. An even match is 0.5; 100% against 0% is 1 and 0. `s` goes into Glicko-2 as the game's score, so the opponent's rating still weighs it. The winner on points, or by place, can lose rating.
- **Against a bot or a ghost (BOT-4, half weight):** the same, when the replay's seat answered at least once. Otherwise win or loss, as before.

Answers (owner, 2026-12-01):

- a wrong answer costs half a right one;
- sprint's `total` is the larger number answered;
- failed tests and missed scenarios cost nothing;
- hints come off a battle's `p`;
- a system design no-show (its starter design auto-submitted) is scored by accuracy too, not as a loss;
- friend challenges stay unrated (Q-P3-16).

## What stays as it was

- **Abandons:** the leaver scores 0 and the stayer 1 (Q-P3-12).
- **Rooms of 3–4:** ranked-window rooms, hidden by ADR-0063, are still ranked by points and rated with OpenSkill (MATCH-1). Rating them by accuracy is for when ranked play comes back.
- **A result without the counts** is scored as before: by win, draw or loss, or by place for HLD. That means a battle from an older game server, or an HLD match scored before the scenarios were kept.
- **Unrated:** solo, practice, friend challenges and the daily challenge stay unrated. Casual LLD and HLD battles become rated (Q-P5-19 amended).

## Consequences

- **Worker (`postgres.py`):**
  - `_performances` and `_duel` compute `s` for quick games and LLD 1v1s; `_rate_against_replay` does the same against a bot or ghost.
  - HLD's `rate` and `_rate_duel` compute it from the stored scenarios.
  - `PlayerResult` takes `tests_passed` and `tests_total`, both or neither, with passed ≤ total.
  - Fair-play penalties still take back the recorded gain; season closes read only `rating_after`.
- **Go game server:** a battle player's result carries `tests_passed` and `tests_total`, pinned by `testdata/battle_finished.json`. Quick games' results are unchanged (`match_finished.json`).
- **Migration (`20261201000000_ratings_by_accuracy`):**
  - the three `*_rating_history.score` checks become `between 0 and 1`;
  - `hld_match_player.scenarios_passed` and `scenarios_total` are added, both or neither.
- **Web:** HLD submissions store the scenarios met. The casual queues create rated matches, and the lobbies say "Rated 1v1 … unrated" for the solo fallback.
- **Old matches** keep their recorded ratings; nothing is re-rated.

## Open questions

- None open. Rooms by accuracy come back with ranked play.
