import { ReelQuizResponse } from "@interval/api-client";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor, ReelQuizCandidate, Reels } from "../../../../server/ports";

// ADR-0064 (owner, 2026-12-01): a quiz card's question, or none.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const quizCard = vi.fn<Reels["quizCard"]>();
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  reels: () => ({ quizCard }),
}));
vi.mock("../../../../env", () => ({
  env: () => ({
    BETTER_AUTH_URL: "http://localhost:3100",
    NODE_ENV: "production",
  }),
}));

const guest: Actor = { userId: "g1", isGuest: true, betaGroup: "student" };
const APP = { "expo-origin": "interval://", "interval-platform": "ios" };
const SESSION = "3b1f8e0c-6a52-4d5e-9a3c-0f4f1b2c7d11";
afterEach(() => {
  vi.clearAllMocks();
});
const post = async (body: unknown, headers: Record<string, string> = APP) => {
  const { POST } = await import("./route");
  return POST(
    new Request("http://localhost:3100/api/reels/quiz", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
};
const candidate = (
  key: string,
  due: boolean,
  probability: number,
): ReelQuizCandidate => ({
  key,
  conceptId: "7",
  slug: "jwt",
  conceptName: "JSON Web Tokens",
  stem: `${key}?`,
  options: ["a", "b", "c", "d"],
  citation: `On ${key}.`,
  due,
  probability,
});
const card = { session: SESSION, slot: 1, slugs: ["jwt", "cors"] };

test("the card's question, picked due for review first; only what the learner sees", async () => {
  current.mockResolvedValue(guest);
  quizCard.mockImplementation((_u, _s, _slot, _slugs, pick) =>
    Promise.resolve(
      pick([candidate("weak", false, 0.1), candidate("due", true, 0.6)]),
    ),
  );
  const body = ReelQuizResponse.parse(await (await post(card)).json());
  expect(body).toEqual({
    question: {
      key: "due",
      slug: "jwt",
      conceptName: "JSON Web Tokens",
      stem: "due?",
      options: ["a", "b", "c", "d"],
      // AI-3: the question cites its source line.
      citation: "On due.",
    },
  });
  expect(quizCard).toHaveBeenCalledWith(
    "g1",
    SESSION,
    1,
    ["jwt", "cors"],
    expect.any(Function),
  );
});

test("nothing to ask, or the card already answered: no card", async () => {
  current.mockResolvedValue(guest);
  quizCard.mockResolvedValueOnce(null);
  expect(await (await post(card)).json()).toEqual({ question: null });
});

test("refused: bad body, not from the site or app, signed out", async () => {
  current.mockResolvedValue(guest);
  expect((await post({ ...card, slugs: [] })).status).toBe(400);
  expect((await post({ ...card, slugs: ["Not A Slug"] })).status).toBe(400);
  expect((await post({ ...card, slot: -1 })).status).toBe(400);
  // A slot no visit reaches is refused, not passed to a smallint.
  expect((await post({ ...card, slot: 1000 })).status).toBe(400);
  expect((await post(card, {})).status).toBe(403);
  current.mockResolvedValue(null);
  expect((await post(card)).status).toBe(401);
  expect(quizCard).not.toHaveBeenCalled();
});
