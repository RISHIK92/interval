# 0062. Visual explainers v2: personalised, interactive, exportable

- Status: PROPOSED (draft, kept in interval-video until filed with /adr in interval)
- Date: 2026-11-30
- Supersedes: none (extends TTS-5; conflicts listed below need the owner's call)
- Superseded by: none

## Context

TTS-5 says "Visual explainers are scene-timeline JSON rendered as SVG, not generated video, using the shared diagram library that the HLD canvas also uses." That is built: `packages/diagrams` (grid shapes, Q-P4.5-01), steps anchored to caption words (Q-P4.5-02), drafted by `EXPLAINER_MODEL` and approved on `/admin/explainers` (Q-P4.5-03), played above the captions on web and in the app (Q-P4.5-04).

The owner wants more (session, 2026-11-30):

- 60-second concept videos at the quality of hand-drawn explainer channels. In the POC (`interval-video-poc`), a sketch style with Interval's tokens, concrete numbers and worked arithmetic was approved.
- The same videos as MP4 for YouTube Shorts.
- Series that follow a goal concept through `prerequisite of` edges.
- As much personalisation as possible with no model call at play time.
- Pause-and-predict questions inside the video, feeding concept state.
- Real mathematical motion (hash rings, quorums, curves) from Manim.
- A native renderer in the app.
- Publishing with no human review.

## Options

### A. A new video system beside TTS-5 (Remotion-first, as in the POC)

- Pros: fastest path to Shorts.
- Cons: two explainer formats, two pipelines and two players. It breaks ARCH-2 (nothing twice), ignores the grid and anchor decisions, and drops what's already approved.
- Cost to reverse: high (content written in the wrong format).

### B. Extend the TTS-5 timeline into an explainer spec v2; every output is a renderer of one frame function

- One spec: beats, each with narration and a visual. A diagram beat holds `@interval/diagrams` shapes on the existing grid, with steps anchored to its words (as today). Motion (request flows, meters, shape states, counters) is added as data.
- `@interval/video-core` (TS, pure, no DOM) does three things:
  - `personalize(spec, learner)` picks beats, fills slots and computes numbers, all deterministically.
  - `frame(t)` returns a display list (paths, text runs, circles, opacity).
  - It holds the seeded hand-drawn geometry (rough.js) and checks the shape of the spec.
- Renderers only draw the display list:
  - web: extending `apps/web` `DiagramSvg` / `Scene`;
  - app: extending `apps/mobile` `DiagramSvg` on `react-native-svg`, which is already a dependency;
  - MP4: Remotion renders the web renderer frame by frame.
- Manim, through a thin fork, adds an exporter that writes display-list keyframes, so a mathematical beat plays live and can be personalised.
- Pros: one format and one source of truth, and it keeps Q-P4.5-01, Q-P4.5-02 and Q-P4.5-04. Players stay in step by construction, and parity tests diff the renderers.
- Cons: the frame function has to be expressive enough for Shorts-quality motion. Three renderers need parity CI.
- Cost to reverse: medium. Renderers are thin, and the spec is versioned.

## Recommendation (not a decision)

B. It is TTS-5 done further rather than replaced. MP4 export renders the same SVG scene, so it is still "not generated video" in TTS-5's sense. Motion Canvas is dropped: its strength, hand-written timelines, is what the compiler replaces.

What would change it: if Shorts need effects SVG can't express (3D, particles), add a Remotion-only beat kind that the app shows as a clip.

## Conflicts the owner must settle

1. **Q-P4.5-03 (the owner approves each timeline) vs "publish with no human review".** Proposal: publish without review only when every automatic gate passes:
   - the schema and spec rules;
   - frame-level collision and overflow checks on rendered keyframes;
   - every number derived from the spec's own variables, so the model never writes figures;
   - claims checked against two or more sources with a confidence score (AI-1, AI-3).
   Anything else goes to `/admin/explainers`. Every video has a kill switch and a "report a mistake" button.
2. **TTS-1 (ElevenLabs vs Inworld, Polly fallback) vs Sarvam/Deepgram.** Add both to the blind test behind the existing provider abstraction. Sarvam is there for Indian-language narration.
3. **TTS-4 (generate once per concept; personalised intros as separate clips).** Extend to "generate once per beat variant". Text-to-speech is cached by content hash, and only beats with slots get variants.
4. **Q-P4.5-03's "draw only from the script, never a source's figures."** Kept. Scenario numbers are the spec's own illustrative variables, labelled as illustrative.
5. **Q-P4.5-01 (no automatic layout).** Kept. The POC's hand-placed coordinates move onto the grid. ELK is not needed.

## Personalisation (play time, on device, no model)

These all come from data in the spec:

- **Slots:** tech names from GitHub dependency names (§5H, ADR-0024), and the project name, filled on the device only.
- **Level:** each beat has intro, core and deep variants, chosen by concept state.
- **Prerequisites:** a mastered prerequisite shrinks to a recap card; a concept due for review gets a callback beat.
- **Length:** beat priorities fit a time budget (the agent's expected wait).
- **Mistakes:** a missed question about a beat slows that beat and adds its extra example.
- **Domain:** a scenario (e-commerce, gaming, fintech) supplies the illustrative variables.
- **Series:** "last time" and "next up" beats come from the concept graph and the learner's history.
- **Language:** captions translated when the spec is written; narration chosen per language.
- **Display:** theme (the tokens' light and dark), reduced motion (Q-P4.5-04), caption size.

## Consequences

- New: `@interval/video-core` (spec v2, expressions, personalisation, frame function), renderer adapters in `apps/web` and `apps/mobile`, a Remotion render worker, a Manim-fork exporter worker (Python).
- `@interval/diagrams` keeps its shapes and grid. Spec v2 imports its `Diagram`.
- New dependencies to approve: `remotion` and `@remotion/cli` (renderer license: free at 3 people or fewer), `roughjs` (MIT), a Manim Community fork (MIT).
- New events (DB-5): explainer started, beat skipped, prediction answered, explainer finished.
- Cost budget (OPS-4): text-to-speech per beat variant, and render minutes.

## Open questions

- MP4 distribution: which concepts and which channel, and does a public MP4 need the "AI-generated" label burned in as well as in metadata?
- Should pause-and-predict answers count as practice for the concept-state ladder (explored → practiced)?
- Should the parity tolerance between the web and app renderers be pixel-exact or perceptual?
