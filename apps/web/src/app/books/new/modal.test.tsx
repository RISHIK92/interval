import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  Actor,
  Entitlements,
  PreferencesStore,
} from "../../../server/ports";

// Owner, 2026-12-03: "Add a book" from Paths or Explore opens as a card over the page
// (@modal/(..)books/new), with the page's form, limits, notice and guards (P2-W11-S01).
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const limit = vi.fn<Entitlements["limit"]>((_user, capability) =>
  Promise.resolve(capability === "books.max_mb" ? 50 : 5),
);
const get = vi.fn<PreferencesStore["get"]>(() =>
  Promise.resolve({
    goals: [],
    topics: ["backend"],
    level: "beginner",
    onboardedAt: new Date(0),
    firstName: null,
    name: null,
  }),
);
vi.mock("../../../server/container", () => ({
  sessionReader: () => ({ current }),
  preferences: () => ({ get }),
  entitlements: () => ({ limit }),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  useRouter: () => ({ back: vi.fn() }),
}));

const user: Actor = { userId: "u1", isGuest: false, betaGroup: "student" };

afterEach(() => {
  vi.clearAllMocks();
});

const over = {
  Paths: () => import("../../paths/@modal/(..)books/new/page"),
  Explore: () => import("../../explore/@modal/(..)books/new/page"),
};

describe.each(Object.entries(over))("over %s", (_, load) => {
  async function modal(error?: string): Promise<string> {
    const { default: AddBook } = await load();
    return renderToStaticMarkup(
      await AddBook({
        searchParams: Promise.resolve(error === undefined ? {} : { error }),
      }),
    );
  }

  test("a dialog named by its heading, with the page's form, limit and notice", async () => {
    current.mockResolvedValue(user);
    const html = await modal();
    expect(html).toMatch(/<dialog[^>]*aria-labelledby="new-book-title"/);
    expect(html).toMatch(/<h2 id="new-book-title"[^>]*>Add a book</);
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('action="/api/books"');
    expect(html).toContain('accept="application/pdf,.pdf"');
    expect(html).toContain("Up to 50 MB");
    expect(html).toContain(
      "Checkpoints send a chapter&#x27;s text to our AI providers to write questions.",
    );
    // Cancel closes the card rather than opening Paths over it.
    expect(html).toMatch(/<button[^>]*formMethod="dialog"[^>]*>Cancel</);
    expect(html).not.toContain('href="/paths"');
    expect(await modal("limit")).toContain(
      "You have 5 books, the most for now.",
    );
  });

  test("the page's guards: join, sign up for guests, onboarding first", async () => {
    current.mockResolvedValue(null);
    await expect(modal()).rejects.toThrow("redirect:/join");
    current.mockResolvedValue({ ...user, isGuest: true });
    await expect(modal()).rejects.toThrow("redirect:/sign-up");
    current.mockResolvedValue(user);
    get.mockResolvedValueOnce(null);
    await expect(modal()).rejects.toThrow("redirect:/onboarding");
  });
});
