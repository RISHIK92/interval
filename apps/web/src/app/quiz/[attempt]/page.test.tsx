import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, QuizAttempt, Quizzes } from "../../../server/ports";

// Test 60s (Q-P2-14, P2-W9-S02, wireframe 12 variant test): one question at a time,
// instant feedback, the server's clock.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const attempt = vi.fn<Quizzes["attempt"]>();
const next = vi.fn<Quizzes["next"]>();
const answered = vi.fn<Quizzes["answered"]>();
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  quizzes: () => ({ attempt, next, answered }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const user: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const running: QuizAttempt = {
  review: false,
  sprint: false,
  estimation: null,
  daily: null,
  itemId: "5",
  title: "Raft",
  startedAt: new Date(Date.now() - 20_000),
  endsAt: new Date(Date.now() + 40_000),
  secondsLeft: 40,
  finishedAt: null,
  answered: 2,
  correct: 1,
  avgMs: 4000,
  concepts: [{ name: "Raft", state: "explored" }],
  checkpoint: null,
  missed: [],
};

afterEach(() => {
  vi.clearAllMocks();
});

async function render(
  search: Record<string, string>,
  got: QuizAttempt | null = running,
) {
  current.mockResolvedValue(user);
  attempt.mockResolvedValue(got);
  const { default: QuizPage } = await import("./page");
  return renderToStaticMarkup(
    await QuizPage({
      params: Promise.resolve({ attempt: "41" }),
      searchParams: Promise.resolve(search),
    }),
  );
}

test("a question is four answer buttons and never its key", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "What does a candidate need?",
    kind: "choice",
    options: ["A majority", "Everyone", "The longest log", "A lease"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render({});
  expect(next).toHaveBeenCalledWith("u1", "41");
  expect(html).toContain("Test yourself · 60s");
  expect(html).toContain("What does a candidate need?");
  expect(html.match(/name="chosen"/g)).toHaveLength(4);
  for (const i of [0, 1, 2, 3]) expect(html).toContain(`value="${String(i)}"`);
  expect(html).toContain('name="questionId" value="7"');
  // ADR-0058: no chip rides along any more.
  expect(html).not.toContain('name="chip"');
  // 2 answered so far; the countdown and Close are there.
  expect(html).toContain("2 answered");
  expect(html).toContain("Close");
  expect(html).not.toMatch(/correct/i);
  // ADR-0037: hand-written, so no label.
  expect(html).not.toContain("AI-drafted");
});

// ADR-0037 (AI-3): a question a model drafted says so beside the question.
test("a model-drafted question is labeled AI-drafted", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "What does a candidate need?",
    kind: "choice",
    options: ["A majority", "Everyone", "The longest log", "A lease"],
    servedAt: new Date(),
    aiDrafted: true,
  });
  expect(await render({})).toContain("AI-drafted");
});

test("feedback marks the choice and the right option in words", async () => {
  answered.mockResolvedValue({
    stem: "What does a candidate need?",
    kind: "choice",
    options: ["A majority", "Everyone", "The longest log", "A lease"],
    chosen: 1,
    correctOption: 0,
    correct: false,
    flagged: false,
    aiDrafted: false,
  });
  const html = await render({ answered: "7" });
  expect(answered).toHaveBeenCalledWith("u1", "41", "7");
  expect(next).not.toHaveBeenCalled();
  expect(html).toContain("Not quite.");
  expect(html).toContain("Your answer");
  expect(html).toContain("Right answer");
  expect(html).toContain('href="/quiz/41"');
  // Owner, 2026-10-28: no Finish; the sprint runs to its end or is exited.
  expect(html).not.toContain(">Finish<");
});

test("Close warns before exiting; exiting ends the test and leaves", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render({});
  // Owner, 2026-10-28: warn that exiting affects the score.
  expect(html).toMatch(/<button[^>]*popovertarget="quiz-exit"[^>]*>/i);
  expect(html).toContain(
    "Exiting now ends this test and will affect your score.",
  );
  expect(html).toMatch(
    /<form[^>]*>(?:(?!<\/form>)[^])*name="leave" value="feed"(?:(?!<\/form>)[^])*Exit test/,
  );
  expect(html).toContain("Keep going");
});

test("a right answer says so", async () => {
  answered.mockResolvedValue({
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    chosen: 2,
    correctOption: 2,
    correct: true,
    flagged: false,
    aiDrafted: false,
  });
  const html = await render({ answered: "7" });
  expect(html).toContain("Correct.");
  expect(html).not.toContain("Your answer");
});

test("when time is up or the questions run out, it offers Finish", async () => {
  next.mockResolvedValue("over");
  const html = await render(
    {},
    { ...running, endsAt: new Date(Date.now() - 1_000), secondsLeft: 0 },
  );
  expect(html).toContain("Time&#x27;s up");
  expect(html).toContain("See results");
  // Out of questions with time left: it ends early, and says so (Q-P2-14).
  const early = await render({});
  expect(early).toContain("That&#x27;s every question for now.");
  expect(early).not.toContain("Time&#x27;s up");
});

test("the footer names where the questions come from", async () => {
  next.mockResolvedValue("over");
  // ADR-0058: an article's quiz, whatever chip an old link still carries.
  expect(await render({ chip: "3-8" })).toContain(
    "Questions from this article",
  );
});

test("a finished attempt goes to its results", async () => {
  await expect(
    render({}, { ...running, finishedAt: new Date() }),
  ).rejects.toThrow("redirect:/quiz/41/results");
});

test("someone else's attempt, or bad input, goes home", async () => {
  await expect(render({}, null)).rejects.toThrow("redirect:/");
  await expect(render({ answered: "x" })).rejects.toThrow("redirect:/");
});

test("feedback for a question not answered goes back to the quiz", async () => {
  answered.mockResolvedValue(null);
  await expect(render({ answered: "7" })).rejects.toThrow("redirect:/quiz/41");
});

// P2-W9-S05: a review is untimed, one question per concept due.
test("a review has no clock and says when every due concept is done", async () => {
  const review: QuizAttempt = {
    ...running,
    review: true,
    itemId: null,
    title: "Review",
    endsAt: null,
    secondsLeft: null,
  };
  next.mockResolvedValue({
    questionId: "7",
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render({}, review);
  expect(html).toContain("Review");
  expect(html).not.toContain('role="progressbar"');
  expect(html).toContain("One question per concept due for review");
  // Leaving a review: its own words, and back to the Library.
  expect(html).toContain(
    "Exiting ends this review. Concepts you haven&#x27;t answered stay due.",
  );
  expect(html).toContain('name="leave" value="library"');
  expect(html).not.toContain("will affect your score");
  next.mockResolvedValue("over");
  const done = await render({}, review);
  expect(done).toContain("That&#x27;s every concept due.");
  expect(done).toContain("See results");
});

// P2-W9-S07 (Q-P2-18): a Flag control on each answered question.
test("an answered question can be flagged with a reason, then says it was", async () => {
  answered.mockResolvedValue({
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    chosen: 2,
    correctOption: 2,
    correct: true,
    flagged: false,
    aiDrafted: false,
  });
  const html = await render({ answered: "7" });
  expect(html).toContain("Report a problem with this question");
  for (const value of ["wrong_key", "unclear", "not_in_section", "other"])
    expect(html).toContain(`value="${value}"`);
  expect(html).toContain("The answer marked right is wrong");
  // No reason is picked for the user: the metric's reasons are theirs.
  expect(html).not.toMatch(/name="reason"[^>]*checked/);
  expect(html).toContain("What&#x27;s wrong with it?");
  expect(html).not.toMatch(/sr-only[^>]*>What/);
  expect(html).toMatch(
    /<form[^>]*>(?:(?!<\/form>)[^])*name="questionId" value="7"(?:(?!<\/form>)[^])*Send report/,
  );
  answered.mockResolvedValue({
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    chosen: 2,
    correctOption: 2,
    correct: true,
    flagged: true,
    aiDrafted: false,
  });
  const done = await render({ answered: "7" });
  expect(done).not.toContain("Send report");
  expect(done).toContain("Thanks. This question is out of quizzes until it");
});

test("a checkpoint says what passing unlocks, and Close goes back to the path", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "What does a quorum need?",
    kind: "choice",
    options: ["A majority", "Everyone", "One", "None"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render(
    {},
    {
      ...running,
      itemId: null,
      title: "Quorums",
      checkpoint: {
        at: { kind: "path", pathId: "6", sectionId: "60" },
        title: "Quorums",
        concepts: ["Quorums"],
        size: 5,
        passMark: 4,
        passed: false,
        next: ["Leases"],
        missed: ["Quorums"],
      },
    },
  );
  expect(html).toContain("Checkpoint · 60s");
  expect(html).toContain("Pass 4 of 5 to unlock Leases");
  expect(html).toContain("Exit the checkpoint?");
  expect(html).toContain('name="leave" value="path"');
  expect(html).not.toContain("Test yourself");
});

// P3-W13-S02 (§6.3): a solo sprint from Play, on the same clock.
test("a sprint is named as one, and Close goes back to Play", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "What does a quorum need?",
    kind: "choice",
    options: ["A majority", "Everyone", "One", "None"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render(
    {},
    {
      ...running,
      sprint: true,
      estimation: null,
      daily: null,
      itemId: null,
      title: "2-minute sprint",
    },
  );
  expect(html).toContain("2-minute sprint");
  expect(html).not.toContain("Test yourself");
  expect(html).toMatch(/name="leave" value="play"/);
  expect(html).toContain("Exit the sprint?");
  expect(html).toContain("Questions picked for you");
});

test("a guest gets no report form: a flag isn't theirs to make (ADR-0029)", async () => {
  answered.mockResolvedValue({
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    chosen: 2,
    correctOption: 2,
    correct: true,
    flagged: false,
    aiDrafted: false,
  });
  current.mockResolvedValue({ ...user, isGuest: true });
  attempt.mockResolvedValue({
    ...running,
    sprint: true,
    estimation: null,
    daily: null,
    itemId: null,
  });
  const { default: QuizPage } = await import("./page");
  const html = renderToStaticMarkup(
    await QuizPage({
      params: Promise.resolve({ attempt: "41" }),
      searchParams: Promise.resolve({ answered: "7" }),
    }),
  );
  expect(html).toContain("Next question");
  expect(html).not.toContain("Report a problem");
});

// P3-W13-S04 (§6.3, C-27, AI-3): an estimation round on the sprint's clock; each
// estimate is a number in its unit, and the reveal cites its source.
const round: QuizAttempt = {
  ...running,
  sprint: true,
  estimation: { points: 0, answers: [] },
  itemId: null,
  title: "Estimation",
};

test("an estimate asks for a positive number in its unit, named as an estimation round", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "How long is a disk seek?",
    kind: "estimate",
    unit: "ms",
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render({}, round);
  expect(html).toContain("How long is a disk seek?");
  const input = /<input[^>]*name="guess"[^>]*>/.exec(html)?.[0] ?? "";
  for (const attribute of [
    'type="number"',
    'step="any"',
    'min="0"',
    "required",
  ])
    expect(input).toContain(attribute);
  expect(html).toContain(">ms<");
  expect(html).toContain('name="questionId" value="7"');
  expect(html).not.toContain('name="chosen"');
  expect(html).toContain("Exit the round?");
  expect(html).toMatch(/name="leave" value="play"/);
  expect(html).toContain("Questions picked for you");
  expect(html).not.toContain("2-minute sprint");
});

const reveal = {
  kind: "estimate" as const,
  questionId: "7",
  stem: "How long is a disk seek?",
  guess: 30,
  answer: 10,
  unit: "ms",
  score: 0.47,
  source: {
    kind: "page" as const,
    citation: "a seek takes about 10 ms",
    title: "Latency numbers",
    url: "https://docs.example.test/latency",
  },
  flagged: false,
  aiDrafted: false,
};

test("the reveal shows the guess, the answer, the points and the cited source", async () => {
  answered.mockResolvedValue(reveal);
  const html = await render({ answered: "7" }, round);
  const text = html.replace(/<[^>]+>/g, "|");
  expect(text).toContain("Your guess");
  expect(text).toMatch(/30\|?\s*ms/);
  expect(text).toMatch(/10\|?\s*ms/);
  expect(text).toContain("47 points");
  // Words, never colour alone: under half points, way off.
  expect(text).toContain("Way off");
  expect(html).toContain("a seek takes about 10 ms");
  expect(html).toMatch(
    /<a[^>]*href="https:\/\/docs.example.test\/latency"[^>]*rel="noopener noreferrer"[^>]*>[^<]*Latency numbers/,
  );
  expect(html).toContain("Next question");
  expect(html).toContain("Report a problem");
});

// P3-W13-S03b (Q-P2-12): an article's estimate links its article, never quotes it.
test("an article's estimate reveals its article through the reader, without a quote", async () => {
  answered.mockResolvedValue({
    ...reveal,
    source: {
      kind: "article",
      itemId: "5",
      articleTitle: "Replication",
      frameable: true,
    },
  });
  const html = await render({ answered: "7" }, round);
  expect(html).toMatch(/href="\/read\/5\?from=reader"[^>]*>Replication</);
  expect(html).not.toContain("&ldquo;");
  expect(html).not.toContain("\u201c");
  answered.mockResolvedValue({ ...reveal, source: null });
  const gone = await render({ answered: "7" }, round);
  expect(gone).toContain("47 points");
  expect(gone).not.toContain("<blockquote");
});

test("the reveal names full points and close guesses", async () => {
  answered.mockResolvedValue({ ...reveal, guess: 11, score: 1 });
  expect(await render({ answered: "7" }, round)).toContain("Full points");
  answered.mockResolvedValue({ ...reveal, guess: 25, score: 0.56 });
  expect(await render({ answered: "7" }, round)).toContain("Close");
});

test("the daily challenge is named as one, says it's one attempt, and Close goes back to Play", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "What does a quorum need?",
    kind: "choice",
    options: ["A majority", "Everyone", "One", "None"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const html = await render(
    {},
    {
      ...running,
      daily: {
        points: 0,
        answers: [],
        streak: { days: 0, freezes: 0 },
        shareId: "3f2c1a9e-5b7d-4c8e-9a1b-2d3e4f5a6b7c",
      },
      itemId: null,
      title: "Daily challenge",
    },
  );
  expect(html).toContain("Daily challenge");
  expect(html).not.toContain("Test yourself");
  expect(html).toMatch(/name="leave" value="play"/);
  expect(html).toContain("Exit today&#x27;s challenge?");
  expect(html).toContain("one attempt a day");
  expect(html).toContain("the same for everyone");
});

// Owner, 2026-12-05: a sprint's answer shows for a glimpse, longer when wrong, then the
// next question opens; an article's quiz waits for Next question.
test("a sprint's feedback moves on by itself; an article quiz's waits", async () => {
  const choice = (correct: boolean) => ({
    stem: "Q?",
    kind: "choice" as const,
    options: ["a", "b", "c", "d"],
    chosen: correct ? 2 : 1,
    correctOption: 2,
    correct,
    flagged: false,
    aiDrafted: false,
  });
  const sprint = { ...running, sprint: true, itemId: null };
  answered.mockResolvedValue(choice(true));
  const right = await render({ answered: "7" }, sprint);
  expect(right).toContain("animate-glimpse");
  expect(right).toContain("animation-duration:900ms");
  answered.mockResolvedValue(choice(false));
  const wrong = await render({ answered: "7" }, sprint);
  expect(wrong).toContain("animation-duration:1600ms");
  answered.mockResolvedValue(choice(true));
  const quiz = await render({ answered: "7" });
  expect(quiz).not.toContain("animate-glimpse");
  expect(quiz).toContain("Next question");
});

// The clock's bar is out of the attempt's own length: a daily's 2 minutes too.
test("the clock spans the attempt's own length", async () => {
  next.mockResolvedValue({
    questionId: "7",
    stem: "Q?",
    kind: "choice",
    options: ["a", "b", "c", "d"],
    servedAt: new Date(),
    aiDrafted: false,
  });
  const startedAt = new Date(Date.now() - 20_000);
  const long = await render(
    {},
    { ...running, startedAt, endsAt: new Date(startedAt.getTime() + 120_000) },
  );
  expect(long).toContain('aria-valuemax="120"');
  const short = await render({});
  expect(short).toContain('aria-valuemax="60"');
});
