import { ReelRelatedResponse } from "@interval/api-client";
import { afterEach, expect, test, vi } from "vitest";
import type { Actor } from "../../../../server/ports";

// Owner, 2026-12-02: the Reels feed's last card, articles on what was watched this visit.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const related = vi.fn();
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  reels: () => ({ related }),
}));

const SESSION = "3b1f8e0c-6a52-4d5e-9a3c-0f4f1b2c7d11";
const ARTICLE = {
  itemId: "42",
  title: "Indexes, plainly",
  sourceName: "A blog",
  minutes: 6,
};
afterEach(() => {
  vi.clearAllMocks();
});
const get = async (query: string) => {
  const { GET } = await import("./route");
  // A browser sends no Origin on a same-origin GET.
  return GET(new Request(`http://localhost:3100/api/reels/related${query}`));
};

test("an account gets up to three articles on this visit's watched concepts", async () => {
  current.mockResolvedValue({
    userId: "u1",
    isGuest: false,
    betaGroup: "student",
  });
  related.mockResolvedValue([ARTICLE]);
  const response = await get(`?session=${SESSION}`);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(ReelRelatedResponse.parse(await response.json())).toEqual({
    articles: [ARTICLE],
  });
  expect(related).toHaveBeenCalledWith("u1", SESSION, 3);
});

// ADR-0029: guests play, and only play; they aren't offered reading.
test("a guest gets none, without asking the store", async () => {
  current.mockResolvedValue({
    userId: "g1",
    isGuest: true,
    betaGroup: "student",
  });
  expect(await (await get(`?session=${SESSION}`)).json()).toEqual({
    articles: [],
  });
  expect(related).not.toHaveBeenCalled();
});

test("refused: signed out, or no session", async () => {
  current.mockResolvedValue({
    userId: "u1",
    isGuest: false,
    betaGroup: "student",
  });
  expect((await get("?session=nope")).status).toBe(400);
  current.mockResolvedValue(null);
  expect((await get(`?session=${SESSION}`)).status).toBe(401);
  expect(related).not.toHaveBeenCalled();
});
