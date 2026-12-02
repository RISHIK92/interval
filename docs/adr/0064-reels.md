# 0064. Reels: a vertical feed of concept videos with a quiz card every few

- Status: PROPOSED
- Date: 2026-12-01
- Supersedes: none (builds on ADR-0062; amends ADR-0019's phone tabs)
- Superseded by: none

## Context

ADR-0062 (ACCEPTED) makes one explainer video per concept: a spec v2 played live by a web and an app renderer, with pause-and-predict questions, generated daily. Today about 25 concepts are `ready` in `video/` (each with 4 checked quiz questions in `manifest.quiz.questions`: stem, options, `correct`, the beat it comes from, a cited line). Publishing puts them under `/media/videos/<concept>/<version>/` (`video/docs/publishing.md`). The renderers exist as `video/packages/render-web` (React SVG) and `video/packages/render-native` (`react-native-svg`), over `video/packages/core` (`roughjs`, `zod`, `@interval/diagrams`, `@interval/tokens`), in `video/`'s own npm tree, outside the pnpm workspace.

Owner, 2026-12-01, a new page with reels:

1. "The feed: a vertical, full-screen, swipe-to-next list. On web and PWA that's CSS scroll-snap; in the app it's a vertical paged list. Each reel plays live from its spec and audio, and the next 2 are preloaded so swipes are instant."
2. "A quiz card every 4–6 videos, with the gap randomised per session (seeded, so it's stable on reload). It shows one question from the videos just watched, preferring the concept the learner is weakest on or is due to review."
3. "Answers feed the concept state, so watching and answering counts as practice and the spaced-review schedule picks it up." This answers ADR-0062's open question on whether predict and quiz answers count as practice.
4. "Order: from Interval's existing ranking (concept graph, learner state, interests). Concepts you've mastered show up less, and their prerequisites come first."
5. "Events (DB-5): reel started, finished, skipped, quiz answered."

And: "quiz will be asked from videos that user watched at least 70%… if user watches 2 videos of at least 70% duration out of 5-7 videos then quiz them from the 2 quizzes set (never repeat a correct marked quiz question, skip showing if only repeat is possible); if user watches 0 videos of 5-7 then don't show quiz question, move the total window."

Answers to follow-up questions (owner, 2026-12-01):

- **Playback:** live render now (not the MP4 first).
- **Where:** Reels replaces Library in the phone tab bar.
- **Watched:** at least 60% of the video actually played **and** the playhead reached 80%.
- **Platforms:** web (and PWA) and the app together.

## Decision (as the owner stated it; open points below)

- **The window.** A session's feed is cut into windows of N videos, N drawn from 4–6 by a seeded random per session (seed stored with the session, so a reload keeps it). A quiz card closes each window.
- **Which videos qualify.** A video in the window qualifies when it was watched: ≥ 60% of its seconds played (seeking doesn't count, replays of the same part count once) and the playhead reached 80%.
- **Which question.** One question, from the qualifying videos' quiz sets only. Never a question this user already answered correctly. Among the rest, the concept the learner is weakest on or due for review first.
- **No quiz.** No qualifying video, or only already-correct questions left: no quiz card. The next window starts.
- **Answers.** A quiz answer is practice for its concept (concept state and spaced review), like Quiz me. Pause-and-predict answers inside a video count the same (ADR-0062's open question).
  - PROVISIONAL, lead's call while the owner was away (2026-12-01); owner to confirm: predict answers move mastery like quiz answers, and spaced review is rated once per concept per session (on the session's first answer for that concept).
- **Order.** The feed uses the existing concept ranking (concept graph, learner state, interests). Mastered concepts come less often, and their prerequisites come first. Only `ready`, published videos are shown.
- **Players.** The web plays `@interval/video-render-web` and the app plays `@interval/video-render-native`, both from spec and audio. The next 2 reels are preloaded (spec, audio, clips).
- **Where.** On phones, a Reels tab replaces Library. Wide screens have both in the sidebar.
- **Events (DB-5).** `reel_started`, `reel_finished`, `reel_skipped`, `reel_quiz_answered`.
- **A reel's end** (owner, 2026-12-02). A finished reel loops back to its start and plays on. `reel_finished` is reported once. Predicts already answered or passed over don't hold again on the loop.

Answers (owner, 2026-12-01): phones reach Library from a row on Profile. The renderers move into the pnpm workspace and `roughjs` 4.6.6 is approved (option A).

Answer (owner, 2026-12-02): the app adds `expo-font`, so phones show the videos' own fonts.

## Options for the open technical point: bringing the renderers into the apps

### A. Move `video/packages/{core,render-web,render-native}` into the pnpm workspace

- Pros: one copy; the apps import them like any workspace package (ARCH-2: nothing twice).
- Cons: `video/` is mid-port in another session and builds with npm. Its scripts must keep resolving these packages. `roughjs` 4.6.6 becomes a workspace dependency, which needs approval (already listed in ADR-0062).
- Cost to reverse: moderate.

### B. Copy the renderers into the apps

- Cons: two copies. Breaks ARCH-2.

## Recommendation (not a decision)

A. ADR-0062 already plans `packages/video-core` beside `packages/diagrams`. Approval needed: `roughjs` 4.6.6 (MIT), as listed in ADR-0062.

## Consequences

- New tables (migrations, ADR-0002):
  - a video catalogue: concept, version, seconds, published at, quiz questions (stem, options, correct, beat, citation, question key `<slug>:q:<sha256(stem)[:12]>`, so it survives re-renders; a predict beat's is `<slug>:p:<beat id>`);
  - `reel_view`: user, concept, version, seconds played, max reached, qualified;
  - `reel_answer`: user, question id, correct, answered at.
  - `reel_quiz_card`: the question each session's quiz card was served, so a reload asks the same and only that question is answered there.
- The publish step writes the catalogue row, or a catalogue sync reads `latest.json` and `manifest.json` from the bucket.
- The web gets a `/reels` page and the app a Reels tab. Library moves out of the phone tabs; where phones reach it from is an open question.
- Concept state: reel answers write the same evidence that Quiz me's answers write.
- Events added to `packages/events/events.json`.

Answers (owner, 2026-12-01, later):

- A qualifying watch with no quiz marks its concept explored. Only a quiz answer counts as practice and feeds spaced review.
- Guests can watch reels. A guest's views and answers are kept on the guest account, like their games. A signed-out visitor goes to /join.
- A session is one visit to Reels: a new seed each time Reels opens, and the same seed on a reload of that visit.
- The ready videos are published to the local media bucket for development (`./worker publish --ready`, no model calls).

## Open questions

- None open.
