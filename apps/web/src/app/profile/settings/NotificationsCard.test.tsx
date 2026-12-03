// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { NotificationsCard } from "./NotificationsCard";

const competitive = vi.hoisted(() => ({ shown: true }));
vi.mock("../../competitive", () => ({
  get LEAGUES_AND_RANKED_SHOWN() {
    return competitive.shown;
  },
}));
afterEach(() => {
  competitive.shown = true;
  vi.unstubAllGlobals();
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// Owner (2026-12-01, ADR-0063): with ranked play hidden, the ranked-window push isn't
// offered, but a change to another keeps the choice saved for it.
test("with ranked hidden, Battle windows isn't offered and its saved choice is kept", async () => {
  competitive.shown = false;
  const fetch = vi.fn(() =>
    Promise.resolve(new Response(null, { status: 204 })),
  );
  vi.stubGlobal("fetch", fetch);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <NotificationsCard
        initial={{
          dailyChallenge: false,
          pathReminder: false,
          digest: false,
          battleWindow: true,
          hour: 9,
        }}
        pushKey={null}
      />,
    );
  });
  expect(host.textContent).not.toContain("Battle windows");
  await act(async () => {
    host.querySelector<HTMLInputElement>("#push-dailyChallenge")?.click();
    await Promise.resolve();
  });
  expect(fetch).toHaveBeenCalledOnce();
  const [, init] = fetch.mock.calls[0] as unknown as [string, { body: string }];
  expect(JSON.parse(init.body)).toMatchObject({
    dailyChallenge: true,
    battleWindow: true,
  });
  act(() => {
    root.unmount();
  });
});
