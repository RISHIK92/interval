import { ReelAnswerResult } from "@interval/api-client";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, ReelAnswered } from "../../../../server/ports";

// ADR-0064: an answer, checked by the server; practice for its concept.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const answer = vi.fn<() => Promise<ReelAnswered | "repeat" | null>>();
const emit = vi.fn();
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  reels: () => ({ answer }),
  events: () => ({ emit }),
}));
vi.mock("../../../../env", () => ({
  env: () => ({
    BETTER_AUTH_URL: "http://localhost:3100",
    NODE_ENV: "production",
  }),
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const APP = { "expo-origin": "interval://", "interval-platform": "android" };
const SESSION = "3b1f8e0c-6a52-4d5e-9a3c-0f4f1b2c7d11";
afterEach(() => {
  vi.clearAllMocks();
});
const post = async (body: unknown, headers: Record<string, string> = APP) => {
  const { POST } = await import("./route");
  return POST(
    new Request("http://localhost:3100/api/reels/answer", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};
const quizAnswer = { session: SESSION, slot: 0, key: "jwt:q:abc", chosen: 2 };

test("right or wrong, the right option and why; counted", async () => {
  current.mockResolvedValue(account);
  answer.mockResolvedValue({
    conceptId: "7",
    kind: "quiz",
    correct: false,
    correctOption: 1,
    explain: "Three parts.",
  });
  const response = await post(quizAnswer);
  expect(ReelAnswerResult.parse(await response.json())).toEqual({
    correct: false,
    correctOption: 1,
    explain: "Three parts.",
  });
  expect(answer).toHaveBeenCalledWith("u1", SESSION, 0, "jwt:q:abc", 2);
  expect(emit).toHaveBeenCalledWith(
    "reel_quiz_answered",
    { concept_id: "7", kind: "quiz", result: "wrong" },
    expect.objectContaining({ sessionId: null, source: "android" }),
  );
});

test("a predict beat's answer has no card", async () => {
  current.mockResolvedValue(account);
  answer.mockResolvedValue({
    conceptId: "7",
    kind: "predict",
    correct: true,
    correctOption: 0,
    explain: "The payload.",
  });
  await post({
    ...quizAnswer,
    slot: null,
    key: "jwt:p:predict-head",
    chosen: 0,
  });
  expect(answer).toHaveBeenCalledWith(
    "u1",
    SESSION,
    null,
    "jwt:p:predict-head",
    0,
  );
  expect(emit).toHaveBeenCalledWith(
    "reel_quiz_answered",
    { concept_id: "7", kind: "predict", result: "right" },
    expect.anything(),
  );
});

test("a repeat is 409, a key not answerable here 404, and neither is counted", async () => {
  current.mockResolvedValue(account);
  answer.mockResolvedValueOnce("repeat");
  expect((await post(quizAnswer)).status).toBe(409);
  answer.mockResolvedValueOnce(null);
  expect((await post(quizAnswer)).status).toBe(404);
  expect(emit).not.toHaveBeenCalled();
});

test("refused: bad body, not from the site or app, signed out", async () => {
  current.mockResolvedValue(account);
  expect((await post({ ...quizAnswer, chosen: 4 })).status).toBe(400);
  expect((await post({ ...quizAnswer, slot: 1000 })).status).toBe(400);
  expect((await post({ ...quizAnswer, key: "k".repeat(201) })).status).toBe(
    400,
  );
  expect((await post({ ...quizAnswer, session: "x" })).status).toBe(400);
  expect((await post({ ...quizAnswer, slot: undefined })).status).toBe(400);
  expect((await post(quizAnswer, {})).status).toBe(403);
  current.mockResolvedValue(null);
  expect((await post(quizAnswer)).status).toBe(401);
  expect(answer).not.toHaveBeenCalled();
});
