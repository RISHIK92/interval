import { afterEach, describe, expect, test, vi } from "vitest";
import type { Actor, Usernames } from "../../server/ports";
import { usernameOf } from "../../server/usernames";

// P3-W14-S05 (Q-P3-11; owner, 2026-11-02): every account chooses a username once.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const get = vi.fn<Usernames["get"]>(() => Promise.resolve(null));
const claim = vi.fn<Usernames["claim"]>(() =>
  Promise.resolve("claimed" as const),
);
vi.mock("../../server/container", () => ({
  sessionReader: () => ({ current }),
  usernames: () => ({ get, claim }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const account: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };
const guest: Actor = { ...account, isGuest: true };

afterEach(() => {
  vi.clearAllMocks();
});

test.each([
  ["ada", "ada"],
  ["  Ada_Lovelace1 ", "ada_lovelace1"],
  ["abc", "abc"],
  ["a".repeat(20), "a".repeat(20)],
  ["ab", null],
  ["a".repeat(21), null],
  ["ada lovelace", null],
  ["ada-l", null],
  ["adá", null],
  ["", null],
])("usernameOf(%j) is %j", (raw, expected) => {
  expect(usernameOf(raw)).toBe(expected);
});

async function page(query: Record<string, string> = {}): Promise<void> {
  const { default: UsernamePage } = await import("./page");
  await UsernamePage({ searchParams: Promise.resolve(query) });
}

// Owner, 2026-12-04: the username is asked on a card over home; an old link to the page
// lands there, keeping where to go back.
describe("the old page", () => {
  test("sends to home with where to go back", async () => {
    await expect(page({ next: "/play" })).rejects.toThrow(
      "redirect:/?next=%2Fplay",
    );
    await expect(page({ next: "https://evil.example" })).rejects.toThrow(
      /^redirect:\/$/,
    );
    await expect(page()).rejects.toThrow(/^redirect:\/$/);
  });
});

describe("the action", () => {
  const form = (username: string, next = "/play") => {
    const data = new FormData();
    data.set("username", username);
    data.set("next", next);
    return data;
  };

  test("claims it and goes back", async () => {
    const { chooseUsernameAction } = await import("./actions");
    current.mockResolvedValue(account);
    await expect(chooseUsernameAction(form(" Ada "))).rejects.toThrow(
      "redirect:/play",
    );
    expect(claim).toHaveBeenCalledExactlyOnceWith("u1", "ada");
  });

  test("taken, or not a username: asked again, with where to go back and what was typed", async () => {
    const { chooseUsernameAction } = await import("./actions");
    current.mockResolvedValue(account);
    claim.mockResolvedValueOnce("taken");
    await expect(chooseUsernameAction(form("ada"))).rejects.toThrow(
      "redirect:/?username_error=taken&next=%2Fplay&tried=ada",
    );
    await expect(chooseUsernameAction(form("a b"))).rejects.toThrow(
      "redirect:/?username_error=format&next=%2Fplay",
    );
    expect(claim).toHaveBeenCalledOnce();
  });

  // Owner, 2026-11-02: nobody poses as the site.
  test.each(["admin", "Interval", "SUPPORT", "guest", "player"])(
    "%j is reserved: asked again",
    async (name) => {
      const { chooseUsernameAction } = await import("./actions");
      current.mockResolvedValue(account);
      await expect(chooseUsernameAction(form(name))).rejects.toThrow(
        "redirect:/?username_error=reserved&next=%2Fplay",
      );
      expect(claim).not.toHaveBeenCalled();
    },
  );

  test("already has one: goes back, nothing changes", async () => {
    const { chooseUsernameAction } = await import("./actions");
    current.mockResolvedValue(account);
    claim.mockResolvedValueOnce("has-one");
    await expect(chooseUsernameAction(form("bob"))).rejects.toThrow(
      "redirect:/play",
    );
  });

  test.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil",
    "",
    "/username?next=%2F",
    "/\t/evil.example",
    "/./username",
  ])("goes back only within the app (%j becomes the feed)", async (next) => {
    const { chooseUsernameAction } = await import("./actions");
    current.mockResolvedValue(account);
    await expect(chooseUsernameAction(form("ada", next))).rejects.toThrow(
      /^redirect:\/$/,
    );
  });

  test("a guest or nobody claims nothing", async () => {
    const { chooseUsernameAction } = await import("./actions");
    current.mockResolvedValue(guest);
    await expect(chooseUsernameAction(form("ada"))).rejects.toThrow(
      "redirect:/play",
    );
    current.mockResolvedValue(null);
    await expect(chooseUsernameAction(form("ada"))).rejects.toThrow(
      "redirect:/join",
    );
    expect(claim).not.toHaveBeenCalled();
  });
});
