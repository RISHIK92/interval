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

## Formula

For each player:

- `correct`, `incorrect` and `total`:
  - sprint: questions;
  - fastest finger: rounds;
  - LLD: tests;
  - HLD: scenario weight.
- `p = max(0, correct − incorrect / 2) / total`, a performance in [0, 1]. A wrong answer costs half a right one, so guessing doesn't pay.
- `total` is the same for both players:
  - fastest finger: the match's rounds;
  - LLD: the battle's tests;
  - HLD: the spec's scenarios;
  - sprint: the larger number of questions either player answered, so answering few can't buy accuracy.
- The result against the opponent is `s = 0.5 + (p_me − p_opp) / 2`. The two results add up to 1. An even match is 0.5; a 100% to 0% match is 1 and 0.
- `s` goes into Glicko-2 as the game's score. The opponent's rating still weighs it, so beating a stronger player moves a rating more.

## Options

### Rooms of 3–4 (ranked windows; hidden for now, ADR-0063)

- **A. Rank by `p` and keep OpenSkill** (MATCH-1). Small change; keeps the room ratings.
- **B. Pairwise Glicko:** each pair is a virtual game with that pair's `s`, all in one rating period. Replaces OpenSkill, so MATCH-1 changes.

### Abandons

- **A. Unchanged:** the leaver scores 0 and the stayer 1 (Q-P3-12).
- **B. The leaver's `p` up to leaving, and `incorrect` for the rest.**

## Recommendation (not a decision)

- Rooms A, abandons A: the smallest change that follows the owner's words, and MATCH-1 and Q-P3-12 stay as they are.
- Casual LLD and HLD battles become rated (Q-P5-19 amended). Solo, practice, friend challenges and the daily challenge stay unrated.

## Consequences

- **Worker:** `_duel`, `_rate_battle` and HLD's `_rate_duel` compute `s` from the counts. Fair-play penalties still take back the recorded gain.
- **Go game server:** the result carries `tests_passed` and `tests_total` per battle player. The `match_finished` fixture and `MatchResult` model change too.
- **Migration:** `game_match_player.correct`, `incorrect`, `question_total`; `hld_match_player.scenarios_score`, `scenarios_total`.
- **Web:** HLD scoring stores the scenario results, and casual matches lose `unrated: true`.
- **Old matches** keep their recorded ratings; nothing is re-rated.

## Open questions

- Sprint's `total`: the larger number answered (the recommendation) or a fixed 60-second ceiling?
- Should a wrong answer cost half a right one, or nothing (plain accuracy)?
- Friend challenges: stay unrated (Q-P3-16)?
