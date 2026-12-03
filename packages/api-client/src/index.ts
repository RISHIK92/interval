import { z } from "zod";

// ARCH-3, P4-W20-S01: the shapes the site's JSON API answers with, parsed by the native
// app; the web routes' tests check their output against the same schemas, so the two
// can't drift.

const Reasons = z
  .object({ text: z.string(), kinds: z.array(z.string()) })
  .nullable();

// ADR-0058: an article is the only reading unit: unread, opened and not completed
// ("Continue reading"), or completed.
const ARTICLE_STATES = ["unread", "continue_reading", "completed"] as const;
const ArticleState = z.enum(ARTICLE_STATES);

export const FeedCard = z.object({
  itemId: z.string(),
  articleTitle: z.string(),
  author: z.string().nullable(),
  sourceName: z.string(),
  // ADR-0027: the card's one explanation.
  reasons: Reasons,
  // AI-3: the notes model's line, always labeled as AI where it's shown.
  projectNote: z
    .object({ text: z.string(), repositories: z.array(z.string()) })
    .nullable(),
  saved: z.boolean(),
  frameable: z.boolean(),
  topic: z.string().nullable(),
  difficulty: z.string().nullable(),
  estimatedMinutes: z.number().nullable(), // null: no body text to count
  state: ArticleState,
});
export type FeedCard = z.infer<typeof FeedCard>;

// A first visit waits for its feed or gets the starter feed (ADR-0008), as the PWA's;
// an account not yet onboarded gets 409 instead (onboarding is on the web).
// ADR-0058: one list, with no time chip.
export const FeedResponse = z.object({ cards: z.array(FeedCard) });
export type FeedResponse = z.infer<typeof FeedResponse>;

// The card controls (§5C, Q-P1-15), as the PWA's card menu has them.
export const CARD_CONTROLS = [
  "more_like_this",
  "less_like_this",
  "not_interested",
  "hide_source",
  "save",
  "unsave",
  "undo_not_interested",
] as const;
export type CardControl = (typeof CARD_CONTROLS)[number];

// A 409 from the feed: what the account must finish on the web first.
export const FeedSetup = z.object({
  setup: z.enum(["onboarding", "username"]),
});
export type FeedSetup = z.infer<typeof FeedSetup>;

// P4-W20-S02 (ADR-0018, §3.2): what the app's reader shows around the publisher's live
// page: titles, the user's save and note, never the page's text. `url` opens in the
// WebView when `inApp`; anything not https goes to the browser. ADR-0058: always the
// whole article.
export const ReaderResponse = z.object({
  url: z.string(),
  inApp: z.boolean(),
  title: z.string(),
  domain: z.string(),
  saved: z.boolean(),
  state: ArticleState,
  note: z.string().nullable(),
  // Test 60s has a live question on what's shown (P4-W21-S01): its Quiz me.
  testable: z.boolean(),
  // A concept of what's shown has a voiced AI explainer: Listen (P4-W23-S02).
  listen: z.boolean(),
  // P4-W20-S03: the reader completes the article by itself once the page has been read
  // to its end for about this long; null when its length is unknown.
  measure: z.object({ minutes: z.number().int().positive() }).nullable(),
});
export type ReaderResponse = z.infer<typeof ReaderResponse>;
// As the web's notes (P2-W7-S03).
export const NOTE_MAX = 2000;
// The longest body a note may be saved with: NOTE_MAX, or the stored note's own length
// when that is longer (ADR-0058 joined section notes into one, never cutting them), so
// an edit never has to shorten what is already there.
export function noteMax(stored: string | null): number {
  return Math.max(NOTE_MAX, stored?.length ?? 0);
}

// P4-W21-S01 (§6.3, Q-P2-14): the solo games, the daily challenge and Test 60s. The
// server holds the clock and the key: a question comes without its answer.
const ID = z.string().min(1);
export const GAMES = ["sprint", "estimation", "daily"] as const;
export type Game = (typeof GAMES)[number];
export const Streak = z.object({
  days: z.number().int().nonnegative(),
  freezes: z.number().int().nonnegative(),
});
export const PlayResponse = z.object({
  // What the plan includes (OPS-3).
  games: z.object({
    sprint: z.boolean(),
    estimation: z.boolean(),
    daily: z.boolean(),
  }),
  // P4-W21-S02 (Q-P4-05): live 1v1. offered: the game server is set up (else "Coming
  // later", as the web's Play); each mode: the plan has it.
  live: z.object({
    offered: z.boolean(),
    sprint: z.boolean(),
    fastest_finger: z.boolean(),
  }),
  daily: z.object({
    today: z.union([
      z.enum(["none", "open"]),
      z.object({ attemptId: ID, finished: z.boolean(), points: z.number() }),
    ]),
    streak: Streak,
  }),
});
export type PlayResponse = z.infer<typeof PlayResponse>;

export const QuizStarted = z.object({ attemptId: ID });

export const QuizQuestion = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("choice"),
    questionId: ID,
    stem: z.string(),
    aiDrafted: z.boolean(),
    options: z.array(z.string()).min(2),
  }),
  z.object({
    kind: z.literal("estimate"),
    questionId: ID,
    stem: z.string(),
    aiDrafted: z.boolean(),
    unit: z.string(),
  }),
]);
export type QuizQuestion = z.infer<typeof QuizQuestion>;
export const QUIZ_KINDS = [
  "test",
  "sprint",
  "estimation",
  "daily",
  "review",
  "checkpoint",
] as const;
export const QuizView = z.object({
  title: z.string(),
  kind: z.enum(QUIZ_KINDS),
  // The server's clock; null when the attempt has none.
  secondsLeft: z.number().int().nonnegative().nullable(),
  // Null: over (time, or no more questions).
  question: QuizQuestion.nullable(),
});
export type QuizView = z.infer<typeof QuizView>;

// Where an estimate's answer comes from (AI-3): a quoted page, or an article to read.
export const EstimateSource = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("page"),
    url: z.string(),
    title: z.string(),
    citation: z.string(),
  }),
  z.object({
    kind: z.literal("article"),
    itemId: ID,
    articleTitle: z.string(),
  }),
]);
export const AnswerResult = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("choice"),
    correct: z.boolean(),
    correctOption: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal("estimate"),
    answer: z.number(),
    unit: z.string(),
    score: z.number().min(0).max(1),
    source: EstimateSource.nullable(),
  }),
]);
export type AnswerResult = z.infer<typeof AnswerResult>;
export const AnswerBody = z.union([
  z.object({ questionId: ID, chosen: z.number().int().min(0).max(3) }),
  z.object({ questionId: ID, guess: z.number().positive() }),
]);
export type AnswerBody = z.infer<typeof AnswerBody>;

export const QuizResults = z.object({
  kind: z.enum(QUIZ_KINDS),
  title: z.string(),
  answered: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
  // A game's score (a sprint's: its right answers); null for Test 60s.
  points: z.number().nullable(),
  daily: z.object({ shareId: ID, streak: Streak }).nullable(),
  // Articles to read again (§6.1, ADR-0058).
  missed: z.array(z.object({ itemId: ID, articleTitle: z.string() })),
});
export type QuizResults = z.infer<typeof QuizResults>;

// P4-W21-S03 (§6.7): a board as the web's boards page shows it, with its labels.
const BoardRow = z.object({
  id: ID,
  name: z.string(),
  score: z.string(),
  rank: z.number().int().positive(),
});
export const BoardResponse = z.object({
  game: z.enum(["daily", "sprint", "estimation", "season"]),
  scope: z.enum(["global", "country", "university", "friends", "universities"]),
  period: z.enum(["current", "previous"]),
  // Chips: label by key, in order (a guest's scopes are only global and universities).
  games: z.array(z.object({ key: z.string(), label: z.string() })),
  scopes: z.array(z.object({ key: z.string(), label: z.string() })),
  periods: z.array(z.object({ key: z.string(), label: z.string() })),
  body: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("rows"),
      rows: z.array(BoardRow),
      mine: z.string().nullable(),
      mark: z.enum(["You", "Yours"]),
      unit: z.string(),
      pinned: BoardRow.extend({ note: z.string() }).nullable(),
      missing: z
        .enum(["not_yet", "set_university", "university_absent"])
        .nullable(),
    }),
    z.object({
      kind: z.literal("unset"),
      what: z.enum(["country", "university", "follows"]),
    }),
  ]),
});
export type BoardResponse = z.infer<typeof BoardResponse>;

// P4-W21-S03 (§5F): topic paths in the app: the list, a path's sections with their
// readings and checkpoint. Editing a path stays on the web (owner, 2026-11-09).
const PathMine = z.enum(["active", "paused"]).nullable();
export const PathsResponse = z.object({
  paths: z.array(
    z.object({
      pathId: ID,
      name: z.string(),
      why: z.string(),
      sections: z.number().int().nonnegative(),
      readings: z.number().int().nonnegative(),
      minutes: z.number().nonnegative(),
      mine: PathMine,
      retired: z.boolean(),
      // ADR-0066 (owner, 2026-12-03): as the web's Paths page shows them: the
      // topic (its chips), readings completed on a followed path (null otherwise),
      // and finished (every section passed or skipped).
      topic: z.string().nullable(),
      progress: z
        .object({
          completed: z.number().int().nonnegative(),
          of: z.number().int().nonnegative(),
        })
        .nullable(),
      finished: z.boolean(),
    }),
  ),
});
export type PathsResponse = z.infer<typeof PathsResponse>;
export const PathResponse = z.object({
  pathId: ID,
  name: z.string(),
  why: z.string(),
  retired: z.boolean(),
  mine: PathMine,
  sections: z.array(
    z.object({
      sectionId: ID,
      concepts: z.array(z.string()),
      open: z.boolean(),
      checkpoint: z.enum([
        "locked",
        "reading",
        "ready",
        "no_questions",
        "passed",
        "skipped",
      ]),
      skipped: z.boolean(),
      // Its checkpoint gates the sections after it (a locked one names it).
      holdsBack: z.boolean(),
      mastered: z.boolean(),
      size: z.number().int().nonnegative(),
      passMark: z.number().int().nonnegative(),
      readings: z.array(
        // ADR-0058: a reading is an article.
        z.object({
          itemId: ID,
          articleTitle: z.string(),
          sourceName: z.string(),
          minutes: z.number().nonnegative().nullable(), // null: no body text to count
          linkBroken: z.boolean(),
          finished: z.boolean(),
        }),
      ),
    }),
  ),
});
export type PathResponse = z.infer<typeof PathResponse>;

// P4-W21-S04 (§5F, DB-6): the user's own PDF books, read in sessions in the app.
export const BooksResponse = z.object({
  books: z.array(
    z.object({
      bookId: ID,
      title: z.string(),
      done: z.number().int().nonnegative(),
      of: z.number().int().nonnegative(),
      first: ID,
      started: z.boolean(),
      // Where it opens; null once every session is finished.
      next: ID.nullable(),
    }),
  ),
});
export type BooksResponse = z.infer<typeof BooksResponse>;
export const BookReading = z.object({
  bookId: ID,
  bookTitle: z.string(),
  chapterTitle: z.string(),
  sessionId: ID,
  title: z.string(),
  minutes: z.number().nonnegative(),
  firstPage: z.number().int().positive(),
  lastPage: z.number().int().positive(),
  finished: z.boolean(),
  // Where the user left off in this session, 0 to 1.
  fraction: z.number().min(0).max(1).nullable(),
  previous: ID.nullable(),
  next: ID.nullable(),
  place: z.number().int().positive(),
  of: z.number().int().positive(),
});
export type BookReading = z.infer<typeof BookReading>;
export const BookFinished = z.object({
  // A chapter's last session: its checkpoint is being made.
  chapterDone: ID.nullable(),
});
export const ChapterEnd = z.object({
  bookId: ID,
  bookTitle: z.string(),
  chapterId: ID,
  title: z.string(),
  finished: z.boolean(),
  state: z.enum(["none", "preparing", "ready", "failed"]),
  stuck: z.boolean(),
  failure: z.string().nullable(),
  size: z.number().int().nonnegative(),
  passMark: z.number().int().nonnegative(),
  concepts: z.array(z.string()),
  last: z
    .object({
      passed: z.boolean(),
      correct: z.number().int().nonnegative(),
      size: z.number().int().nonnegative(),
    })
    .nullable(),
  next: z.object({ sessionId: ID, title: z.string() }).nullable(),
});
export type ChapterEnd = z.infer<typeof ChapterEnd>;
export * from "./place";

// TTS-3 (P4-W23-S03): one word of the explainer as written, and when it's said.
export const Caption = z.object({
  text: z.string(),
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
});
export type Caption = z.infer<typeof Caption>;

// P4-W23-S03 (owner, 2026-11-11): the sentence being said, for both players' captions.
// `current` is the last word begun, so the highlight holds through the gaps between
// words; -1 before the sentence's first. After the last word, the last sentence.
export function sentenceAt(
  captions: Caption[],
  seconds: number,
): { words: Caption[]; current: number } {
  const sentences: Caption[][] = [[]];
  for (const caption of captions) {
    sentences.at(-1)?.push(caption);
    if (/[.!?]["')\]]*$/.test(caption.text)) sentences.push([]);
  }
  const whole = sentences.filter((s) => s.length > 0);
  const words =
    whole.find((s) => seconds < (s.at(-1)?.end ?? 0)) ?? whole.at(-1) ?? [];
  let current = -1;
  for (const [i, w] of words.entries()) if (w.start <= seconds) current = i;
  return { words, current };
}

// P4-W23-S01 (§5G, §5I): the audio queue and its saved positions, shared by the PWA and
// the native player. Every explainer is AI (AI-1) and cites its sections (AI-3).
export const ListenExplainer = z.object({
  explainerId: ID,
  conceptId: ID,
  concept: z.string(),
  // The HLS playlist, a same-origin path under /media/.
  src: z.string().startsWith("/media/"),
  durationSeconds: z.number().positive(),
  positionSeconds: z.number().nonnegative(),
  sources: z.array(z.object({ title: z.string(), href: z.url() })),
  // TTS-3 (P4-W23-S03): each word as written, with when it's said.
  captions: z.array(Caption),
  // P4.5-W27-S01 (TTS-5, Q-P4.5-04): the approved scene timeline, a same-origin JSON
  // file under /media/, drawn in the full players; null when there is none yet.
  scene: z.string().startsWith("/media/").nullable(),
});
export type ListenExplainer = z.infer<typeof ListenExplainer>;
export const ListenResponse = z.object({
  queue: z.array(ListenExplainer),
  // Wireframe 07: a connected concept, offered once the queue is done; never autoplayed.
  upNext: ListenExplainer.nullable(),
});
export type ListenResponse = z.infer<typeof ListenResponse>;
export const ListenQueued = z.object({ first: ID });

// P4-W24-S01 (Q-P4-13; owner, 2026-11-11): which pushes, and the one hour of the day for
// any of them. The device's time zone comes with every save.
export const PUSH_HOURS = { min: 8, max: 20 } as const;
export const PushPreferences = z.object({
  digest: z.boolean(),
  pathReminder: z.boolean(),
  dailyChallenge: z.boolean(),
  // P5-W32 (Q-P5-12, Q-P5-19): a registered window's reminder, 15 minutes before. Absent
  // from the app, which has no battles (§6.5): a save without it keeps it as it was.
  battleWindow: z.boolean().optional(),
  hour: z.number().int().min(PUSH_HOURS.min).max(PUSH_HOURS.max),
});
export type PushPreferences = z.infer<typeof PushPreferences>;
export const PushPreferencesBody = PushPreferences.extend({
  timeZone: z.string().min(1).max(64),
});
export type PushPreferencesBody = z.infer<typeof PushPreferencesBody>;

// P7-W46 (§7; Q-P7-02, owner 2026-11-20 and 2026-11-27): what the companion surfaces
// (the CLI's `interval status` and the VS Code extension; ADR-0057 dropped the desktop app) read with a
// device token. Only what a hook sent (started, finished) and links into the web app,
// never content: a suggestion is a title, its minutes and where it opens.
const AgentTask = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("running"),
    startedAt: z.string(),
    seconds: z.number().int().nonnegative(),
  }),
  // For 10 minutes after the finish (owner, 2026-11-27), then idle.
  z.object({ state: z.literal("finished"), finishedAt: z.string() }),
  z.object({ state: z.literal("idle") }),
]);
const AgentSuggestion = z.object({
  title: z.string(),
  minutes: z.number().int().nullable(),
  url: z.string(),
});
// ADR-0058: no time chip; the suggestions are the feed's first articles.
export const AgentStatus = z.object({
  task: AgentTask,
  suggestions: z.array(AgentSuggestion).max(3),
});
export type AgentStatus = z.infer<typeof AgentStatus>;

// ADR-0064 (owner, 2026-12-01): Reels, a vertical feed of concept videos played live
// from their published spec and audio, with a quiz card closing each window of 4 to 6.
// A session is one visit to Reels: the client makes its id, kept for a reload.
export const ReelSession = z.uuid();

// One reel: its concept and the published version, all under `base`
// (`/media/videos/<slug>/<version>/`): spec.json, timing.json when voiced, and the
// files listed (clips/*.clip.json, audio/<beat>.mp3).
export const Reel = z.object({
  slug: z.string(),
  name: z.string(),
  version: z.string(),
  seconds: z.number().positive(),
  base: z.string(),
  files: z.array(z.string()),
});
export type Reel = z.infer<typeof Reel>;

// GET /api/reels?session=<uuid>: the feed in order, and after which reels (0-based
// indices) a quiz card comes, from the session's seed: every 4 to 6, the same on a
// reload of the session.
export const ReelsResponse = z.object({
  reels: z.array(Reel),
  quizAfter: z.array(z.number().int().nonnegative()),
});
export type ReelsResponse = z.infer<typeof ReelsResponse>;

// Owner, 2026-12-02: the feed's last card offers articles on the concepts watched this
// visit, as deep links into the publisher's page (ADR-0058); none for a guest.
export const ReelRelatedArticle = z.object({
  itemId: z.string().regex(/^[0-9]+$/),
  title: z.string(),
  sourceName: z.string(),
  minutes: z.number().int().nonnegative().nullable(),
});
export type ReelRelatedArticle = z.infer<typeof ReelRelatedArticle>;
export const ReelRelatedResponse = z.object({
  articles: z.array(ReelRelatedArticle),
});
export type ReelRelatedResponse = z.infer<typeof ReelRelatedResponse>;

// A concept's slug and a published version (12 hex), as the feed gave them.
const ReelSlug = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const ReelVersion = z.string().regex(/^[0-9a-f]{12}$/);
// A quiz card's index in the session; a visit never reaches the cap.
const ReelSlot = z.number().int().nonnegative().max(999);

// POST /api/reels/view: what the viewer has watched of a reel so far this session,
// sent as it plays and when it's left. `played`: seconds actually played (each moment
// once, seeking skipped); `reached`: the furthest second. `event` names what happened
// (DB-5): started once, finished at the end, skipped when left before qualifying.
export const ReelViewBody = z.object({
  session: ReelSession,
  slug: ReelSlug,
  version: ReelVersion,
  played: z.number().nonnegative(),
  reached: z.number().nonnegative(),
  event: z.enum(["progress", "started", "finished", "skipped"]),
});
export type ReelViewBody = z.infer<typeof ReelViewBody>;
// Watched: 60% of it played and 80% reached (owner, 2026-12-01).
export const ReelViewResult = z.object({ qualified: z.boolean() });
export type ReelViewResult = z.infer<typeof ReelViewResult>;

// POST /api/reels/quiz: the quiz card at `slot` (which card of the session, from 0),
// for the reels of the window it closes. One question from those watched, never one
// the viewer has answered right; null when there's none (no card: the next window
// starts).
export const ReelQuizBody = z.object({
  session: ReelSession,
  slot: ReelSlot,
  slugs: z.array(ReelSlug).min(1).max(6),
});
export type ReelQuizBody = z.infer<typeof ReelQuizBody>;
export const ReelQuestion = z.object({
  key: z.string(),
  slug: z.string(),
  conceptName: z.string(),
  stem: z.string(),
  options: z.array(z.string()).min(2).max(4),
  // AI-3: the source line the AI-drafted question rests on, shown with it.
  citation: z.string(),
});
export type ReelQuestion = z.infer<typeof ReelQuestion>;
export const ReelQuizResponse = z.object({ question: ReelQuestion.nullable() });
export type ReelQuizResponse = z.infer<typeof ReelQuizResponse>;

// POST /api/reels/answer: a quiz card's answer (`slot` set) or a pause-and-predict
// beat's inside a reel (`slot` null). Practice for its concept either way (ADR-0064).
// A quiz card's key is the one its question came with; a predict beat's is
// `<slug>:p:<beat id>` (reelPredictKey).
export const ReelAnswerBody = z.object({
  session: ReelSession,
  slot: ReelSlot.nullable(),
  key: z.string().max(200),
  chosen: z.number().int().min(0).max(3),
});
export type ReelAnswerBody = z.infer<typeof ReelAnswerBody>;
export const ReelAnswerResult = z.object({
  correct: z.boolean(),
  correctOption: z.number().int().nonnegative(),
  explain: z.string(),
});
export type ReelAnswerResult = z.infer<typeof ReelAnswerResult>;
export const reelPredictKey = (slug: string, beatId: string): string =>
  `${slug}:p:${beatId}`;

// Owner, 2026-12-03: Profile in the app, as the web's Profile shows it: who the player
// is, their goals, and their concepts by topic. A guest has no profile (ADR-0029); an
// account not yet onboarded or without a username gets 409 with FeedSetup, as the feed
// does. The three-tab redesign (owner, 2026-12-03) adds the level, the chosen topics
// and GitHub, and the Preferences and display-name routes below.

// §3.1's learner states (LearnerState in @interval/db); `due` is its FSRS card having
// come due (P2-W9-S04), shown beside the state.
const LEARNER_STATES = [
  "explored",
  "practiced",
  "mastered",
  "due_for_review",
] as const;
const Count = z.number().int().nonnegative();
// The explicit choices' level (Difficulty in @interval/db).
const Level = z.enum(["beginner", "intermediate", "advanced"]);
const ProfileConcept = z.object({
  slug: z.string(),
  name: z.string(),
  state: z.enum(LEARNER_STATES),
  due: z.boolean(),
});
const ProfileTopic = z.object({
  topic: z.string(),
  name: z.string(),
  // Of the concepts the player has evidence for in this topic (no row is unseen).
  mastered: Count,
  total: Count,
  concepts: z.array(ProfileConcept),
});
export const ProfileResponse = z.object({
  firstName: z.string().nullable(),
  // The whole stored name, which Save name edits (owner, 2026-12-03); its first word
  // is firstName.
  displayName: z.string().nullable(),
  username: z.string(),
  // ADR-0045: the league tier's name, on a plan with leagues; null while leagues are
  // hidden (ADR-0063, PROPOSED).
  league: z.string().nullable(),
  country: z.object({ code: z.string(), name: z.string() }).nullable(),
  university: z.object({ name: z.string() }).nullable(),
  // Each goal with the topic family it's drawn in (owner, 2026-12-03).
  goals: z.array(
    z.object({ id: z.string(), text: z.string(), topic: z.string() }),
  ),
  stats: z.object({
    mastered: Count,
    practiced: Count,
    explored: Count,
    due: Count,
  }),
  topics: z.array(ProfileTopic),
  following: Count,
  followers: Count,
  // The explicit choices' level and topics (PER-1), for the header and Your goals.
  level: Level,
  topicsChosen: z.array(z.object({ id: z.string(), name: z.string() })),
  // §5H, ADR-0024: who is connected and how many repositories were read; null when not
  // connected (or GitHub isn't offered).
  github: z.object({ login: z.string(), repositories: Count }).nullable(),
});
export type ProfileResponse = z.infer<typeof ProfileResponse>;

// Owner, 2026-12-03: Profile's Preferences (§5A, PER-1, Q-P1-36): the explicit choices,
// what was inferred from feedback, and the hidden sources. Goal and topic ids are the
// web's (LearningGoal and Topic in @interval/db), sent as strings as ProfileTopic's are.
export const PreferencesResponse = z.object({
  goals: z.array(z.string()),
  topics: z.array(z.string()),
  level: Level,
  // ADR-0015: the goals offered, each in its topic family's colour.
  goalOptions: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      detail: z.string(),
      topic: z.string(),
    }),
  ),
  // ADR-0049: the topics offered, plus any the user already has (PER-1).
  topicOptions: z.array(z.object({ id: z.string(), name: z.string() })),
  inferred: z.object({
    more: z.array(z.object({ itemId: z.string(), title: z.string() })),
    less: z.array(z.object({ itemId: z.string(), title: z.string() })),
    avoided: z.array(z.object({ slug: z.string(), name: z.string() })),
  }),
  hidden: z.array(z.object({ sourceId: z.string(), name: z.string() })),
});
export type PreferencesResponse = z.infer<typeof PreferencesResponse>;
export const PreferencesBody = z.object({
  goals: z.array(z.string()),
  topics: z.array(z.string()),
  level: z.string(),
});
export type PreferencesBody = z.infer<typeof PreferencesBody>;
// A PUT refused (400): what's missing, as the web's form says it. "topic-unavailable":
// a topic that isn't offered (ADR-0049).
export const PreferencesProblem = z.object({
  missing: z.enum(["goal", "topic", "level", "topic-unavailable"]),
});
export type PreferencesProblem = z.infer<typeof PreferencesProblem>;
export const UnhideSourceBody = z.object({ sourceId: ID });
export type UnhideSourceBody = z.infer<typeof UnhideSourceBody>;

// Owner, 2026-12-03: the display name, with sign-up's limits (1 to 80 characters once
// trimmed). Its first word is the name the app greets with.
export const ProfileNameBody = z.object({ firstName: z.string() });
export type ProfileNameBody = z.infer<typeof ProfileNameBody>;
export const ProfileNameProblem = z.object({ problem: z.literal("name") });
export type ProfileNameProblem = z.infer<typeof ProfileNameProblem>;

// Owner, 2026-12-03: the Library in the app, as the web's /library shows it: a header
// of counts, the review queue when concepts are due, then one tab at a time. GET
// /api/library?tab=saved|notes|history&q= (the app's Audio tab is its own queue,
// /api/listen). A guest has no library (ADR-0029); an account not yet onboarded gets
// 409 with FeedSetup.
export const LIBRARY_TABS = ["saved", "notes", "history"] as const;
// The newest of each that the Library lists; a count at the limit means "at least".
export const LIBRARY_LIMIT = 50;
export type LibraryTab = (typeof LIBRARY_TABS)[number];
// ADR-0058: each is a deep link into the publisher's page (the app's reader opens it);
// `linkBroken`: the weekly check found the page gone (P1-W6-S03), so there's no link
// to follow, but the row stays.
export const LibraryItem = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("saved"),
    itemId: z.string(),
    title: z.string(),
    sourceName: z.string(),
    minutes: z.number().int().positive().nullable(), // null: no body text to count
    state: ArticleState,
    linkBroken: z.boolean(),
  }),
  z.object({
    kind: z.literal("note"),
    // P2-W7-S04: a note is edited by its own id (/api/notes takes the article's).
    noteId: z.string(),
    itemId: z.string(),
    title: z.string(),
    sourceName: z.string(),
    note: z.string(),
    updatedAt: z.iso.datetime(),
    linkBroken: z.boolean(),
  }),
  z.object({
    kind: z.literal("history"),
    itemId: z.string(),
    title: z.string(),
    sourceName: z.string(),
    // The later of its last open and its completion (ADR-0058).
    openedAt: z.iso.datetime(),
    state: ArticleState,
    linkBroken: z.boolean(),
  }),
]);
export type LibraryItem = z.infer<typeof LibraryItem>;
export const LibraryResponse = z.object({
  // Of the newest LIBRARY_LIMIT of each that the Library lists (so the limit means
  // "that many or more");
  // `audio` is the listening queue's length and `due` the concepts due for review.
  counts: z.object({ saved: Count, notes: Count, audio: Count, due: Count }),
  // About how long the due review takes (wireframe 08); null when nothing is due.
  reviewMinutes: z.number().int().positive().nullable(),
  // The asked-for tab's rows, newest first, narrowed by `q` when one was sent.
  items: z.array(LibraryItem),
});
export type LibraryResponse = z.infer<typeof LibraryResponse>;
