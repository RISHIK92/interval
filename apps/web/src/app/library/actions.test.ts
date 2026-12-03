import { afterEach, expect, test, vi } from "vitest";
import type { Actor, Feedback } from "../../server/ports";

const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const unsave = vi.fn<Feedback["unsave"]>(() => Promise.resolve(true));
const enqueue = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve(),
);
vi.mock("../../server/container", () => ({
  sessionReader: () => ({ current }),
  feedback: () => ({ unsave }),
  jobQueue: () => ({ enqueue }),
}));
vi.mock("../../env", () => ({
  env: () => ({ BETTER_AUTH_URL: "http://localhost:3100" }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const user: Actor = { userId: "g1", isGuest: false, betaGroup: "student" };
const guest: Actor = { ...user, isGuest: true };

afterEach(() => {
  vi.clearAllMocks();
});

function form(itemId: string, back?: string): FormData {
  const data = new FormData();
  data.set("itemId", itemId);
  if (back !== undefined) data.set("back", back);
  return data;
}

test("unsave from the Library returns to the Library and queues a recompute", async () => {
  const { libraryUnsaveAction } = await import("./actions");
  current.mockResolvedValue(user);
  await expect(libraryUnsaveAction(form("7"))).rejects.toThrow(
    /^redirect:\/library$/,
  );
  expect(unsave).toHaveBeenCalledExactlyOnceWith("g1", "7");
  expect(enqueue).toHaveBeenCalledOnce();
  unsave.mockResolvedValueOnce(false);
  enqueue.mockClear();
  await expect(libraryUnsaveAction(form("7"))).rejects.toThrow("redirect:");
  expect(enqueue).not.toHaveBeenCalled();
});

test("a bad id or no session changes nothing", async () => {
  const { libraryUnsaveAction } = await import("./actions");
  current.mockResolvedValue(user);
  await expect(libraryUnsaveAction(form("7x"))).rejects.toThrow(
    /^redirect:\/library$/,
  );
  current.mockResolvedValue(null);
  await expect(libraryUnsaveAction(form("7"))).rejects.toThrow(
    "redirect:/join",
  );
  expect(unsave).not.toHaveBeenCalled();
});

// ADR-0029: guests play, and only play; this action is for accounts.
test("a guest is sent to sign up before anything is written", async () => {
  current.mockResolvedValue(guest);
  const all = await import("./actions");
  await expect(all.libraryUnsaveAction(new FormData())).rejects.toThrow(
    "redirect:/sign-up",
  );
});

// Owner, 2026-12-03: back to the Saved tab's search it was unsaved from; the Library's
// own pages only, never another site or another page.
test("unsave comes back to the search it was made from, on the Library only", async () => {
  const { libraryUnsaveAction } = await import("./actions");
  current.mockResolvedValue(user);
  await expect(
    libraryUnsaveAction(form("7", "/library?q=raft+in")),
  ).rejects.toThrow(/^redirect:\/library\?q=raft\+in$/);
  for (const back of [
    "https://evil.test/library",
    "//evil.test/library",
    "/settings",
    "/library-not",
  ]) {
    await expect(libraryUnsaveAction(form("7", back))).rejects.toThrow(
      /^redirect:\/library$/,
    );
  }
  // A bad id still goes back there, unsaving nothing.
  unsave.mockClear();
  await expect(
    libraryUnsaveAction(form("7x", "/library?q=raft")),
  ).rejects.toThrow(/^redirect:\/library\?q=raft$/);
  expect(unsave).not.toHaveBeenCalled();
});
