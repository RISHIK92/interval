# 0066. Several active paths at once, and an Explore catalog on Paths

- Status: PROPOSED
- Date: 2026-12-03
- Supersedes: none
- Superseded by: none

## Context

The owner (2026-12-03), on the Paths page: "this doesnt have an option to view more paths (the flow should be explore paths and let them enroll in multiple paths at same time)".

That reverses the owner's earlier answer to Q-P2-27 (2026-10-28, docs/questions/phase-2.md): "Start makes one the user's active path (one at a time; starting another pauses the current one); its next session shows as a card in the feed." The rule is in force in three places:

- the database: `user_path_one_active`, a unique index on `user_path (user_id) where status = 'active'` (migration 20261028150000);
- `Paths.start`, which pauses the other active path and emits `path_paused` with cause `started_other` (Q-P2-28);
- `Paths.next`, the feed's first card (REC-1, P2-W10-S06), which reads "the" active path. Checkpoints (Q-P2-26) and the worker's path read in `adapters/postgres.py` make the same assumption.

§5F and REC-1 do not limit the number of paths; the limit came only from Q-P2-27.

The owner answered three questions (2026-12-03):

- Paths at once: **unlimited**.
- The feed: **one card, the next session of the path the user last worked on**.
- The Paths page: **"Your paths" (each with progress and Continue), then an "Explore paths" catalog of the other paths**, with topic filters, See the path and Start. Start adds a path without pausing the others.

## Options

### A. Several active paths, the feed follows the last one worked on (the owner's answers)

- Pros:
  - Users can mix topics, for example a book path next to a system-design path.
  - The feed still shows one path card, so REC-1's "continue items" stays focused.
  - Pause stays a user action.
- Cons:
  - Progress can spread thin.
  - "Last worked on" needs a signal: the path's `updated_at`, moved on start, on a finished reading of the path and on a checkpoint taken.
  - The `started_other` pause cause stops being emitted, so the continuity metric (Q-P2-28) loses that kind of pause. The `path_progress.sql` query already counts per active path and still works.
- Cost to reverse:
  - Low. A new migration restores the unique index after pausing all but the last-worked path for each user.
  - Start would pause again.

### B. Keep one active path; add only the Explore catalog

- Pros:
  - No schema or feed change.
- Cons:
  - Does not do what the owner asked ("enroll in multiple paths at same time").
- Cost to reverse:
  - None.

## Recommendation (not a decision)

Option A, as the owner answered. No decision ID limits paths: §5F and REC-1 are silent, and the limit is only an owner answer (Q-P2-27), which the owner now changes.

## Consequences

- **A new migration** drops `user_path_one_active`. Merged migrations stay unchanged (ADR-0002).
- **`Paths.start`** no longer pauses other paths. Its result no longer names a paused path, and `path_paused` keeps only the `user` cause from now on.
- **`Paths.next`** (feed card) reads the active path with the latest `updated_at`. That timestamp moves on start, on a finished reading of the path and on a checkpoint.
- **Checkpoints and the worker's path read** take "an active path the user follows" instead of "the" active one.
- **`/paths`** shows "Your paths" (active and paused, each with progress) and "Explore paths" (the other live paths, filterable by topic). The app's Paths tab follows.
- **Q-P2-27's** "one at a time" no longer holds once this is accepted. docs/questions is history and stays as written.

## Owner follow-ups (2026-12-03)

- **Feed card when a path is finished:** the feed card and the reminder go to the most recently worked-on active path that still has a next step. One SQL function, `user_path_has_step`, decides "has a next step" for both, so they always agree.
- **Finished group:** a finished path moves out of "Your paths" into a Finished group, on the web and in the app.
- **App:** the app's Paths tab shows progress and topic filters, like the web.
- **Path page label:** an active path's chip reads "Active" there too.

## Open questions

- None.
