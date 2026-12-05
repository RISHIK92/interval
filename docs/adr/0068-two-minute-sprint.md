# 0068. The sprint runs 2 minutes, and a sprint answer moves on by itself

- Status: PROPOSED
- Date: 2026-12-05
- Supersedes: none
- Superseded by: none

## Context

docs/product.md §6.3's game table reads:

> | 60-second sprint | Solo or 1v1 | Most correct in 60 seconds |

The solo sprint (P3-W13-S02, Q-P3-04) and the live 1v1 sprint (P3-W16-S04, Q-P3-23) both run 60 seconds. A live sprint plays at most 30 questions (`LIVE_QUESTIONS`, owner 2026-11-03). After each answer the solo sprint shows the right answer and waits for "Next question".

Owner instructions, 2026-12-05: "increase time to 120 seconds instead of 60 seconds (call it 2 mins sprint)". The owner chose "Solo and 1v1 sprints" over solo-only or every timed quiz. The owner also asked that a sprint answer show "just a small glimpse of corrected answer and incorrect and auto open next question".

Out of scope: the article quiz (Test 60s, Q-P2-14), path checkpoints (§5F) and estimation rounds keep their 60 seconds.

## Options

### A. Both sprints 2 minutes, with the answer shown for a glimpse

- Pros: what the owner asked for. One length for the game whether played solo or 1v1. More questions per game, so a score says more.
- Cons:
  - A live sprint needs up to 60 questions, which doubles the bank each match draws on.
  - Ghost runs recorded at 60 seconds cover only half a 2-minute match.
  - Auto-advance leaves less time to read the right answer. A report must still be possible, so opening "Report a problem" holds the advance.
- Cost to reverse: low. The length is one constant per side (web `SPRINT_SECONDS`, game server `sprintTime`), plus `LIVE_QUESTIONS.sprint` and the copy.

### B. Solo sprint only

- Pros: no game-server change; ghosts are unaffected.
- Cons: the same name would mean two lengths. The owner chose against it.
- Cost to reverse: low.

## Recommendation (not a decision)

A, as the owner instructed. The docs give no reason to prefer 60 seconds beyond the table row this amends.

## Consequences

- §6.3's row reads "2-minute sprint | Solo or 1v1 | Most correct in 2 minutes".
- Web: `SPRINT_SECONDS = 120` times the solo sprint, and its countdown scales to it.
- Web: a sprint answer shows for about 0.9 s (right) or 1.6 s (wrong), then the next question opens. Opening "Report a problem" holds it, and the Next question link stays for a page without script.
- Game server: `sprintTime` becomes 120 s, and `LIVE_QUESTIONS.sprint` becomes 60.
- Database: migration `20261205000000_two_minute_sprint` widens `game_match_question.round` to between 1 and 60.
- Worker: the match result accepts round numbers up to 60 and up to 120 fair-play signals. A sprint sends a speed signal and a focus signal per question.
- Fair play: twice the questions means twice the chances to trip the speed signal, against the same 3-signal flag threshold, so an honest fast player may be flagged a little more often.
- Ghost runs that played fewer than a full sprint's questions are no longer picked. A run recorded at 60 seconds would sit out half the clock. Bot timelines are unaffected.

## Open questions

- None.
