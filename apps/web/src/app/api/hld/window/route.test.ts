import { afterEach, expect, test, vi } from "vitest";
import type { Actor, HldWindows } from "../../../../server/ports";

// Owner (2026-12-01, ADR-0063): while ranked play is hidden, no HLD window takes a
// registration or opens a room; a registration can still be taken back.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const register = vi.fn<HldWindows["register"]>(() => Promise.resolve());
const unregister = vi.fn<HldWindows["unregister"]>(() => Promise.resolve());
const registration = vi.fn<HldWindows["registration"]>(() =>
  Promise.resolve(null),
);
vi.mock("../../../../server/container", () => ({
  sessionReader: () => ({ current }),
  entitlements: () => ({ can: () => Promise.resolve(true) }),
  hldWindows: () => ({ register, unregister, registration }),
}));
vi.mock("../../../../env", () => ({
  env: () => ({ BETTER_AUTH_URL: "http://localhost:3100" }),
  windowTimeZone: () => "UTC",
}));
const competitive = vi.hoisted(() => ({ shown: true }));
vi.mock("../../../competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));

afterEach(() => {
  competitive.shown = true;
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function send(method: "POST" | "DELETE" | "PUT"): Promise<number> {
  const route = await import("./route");
  const res = await route[method](
    new Request("http://localhost:3100/api/hld/window", {
      method,
      headers: { origin: "http://localhost:3100" },
    }),
  );
  return res.status;
}

test("registering while open is taken while ranked play shows", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-13T18:00:00Z") });
  current.mockResolvedValue({
    userId: "u1",
    isGuest: false,
    betaGroup: "student",
  });
  expect(await send("POST")).toBe(204);
  expect(register).toHaveBeenCalledOnce();
});

test("with ranked hidden, registering and grouping are refused; leaving isn't", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-13T18:00:00Z") });
  competitive.shown = false;
  current.mockResolvedValue({
    userId: "u1",
    isGuest: false,
    betaGroup: "student",
  });
  expect(await send("POST")).toBe(404);
  expect(await send("PUT")).toBe(404);
  expect(await send("DELETE")).toBe(204);
  expect(register).not.toHaveBeenCalled();
  expect(registration).not.toHaveBeenCalled();
});
