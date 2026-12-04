import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

// Owner, 2026-12-04: /home is another way to the home page, which lives at /.
test("/home goes to /", async () => {
  const { default: HomeAlias } = await import("./page");
  expect(() => HomeAlias()).toThrow(/^redirect:\/$/);
});
