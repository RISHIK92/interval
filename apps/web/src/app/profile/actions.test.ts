import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  Accounts,
  AgentHook,
  Actor,
  Feedback,
  GitHubAccounts,
  Leaderboards,
  PlayerCountries,
  Follows,
  PlayerUniversities,
  PreferencesStore,
  Usernames,
  University,
} from "../../server/ports";

// §5A, PER-1, Q-P1-36, P1-W4-S08: Profile's actions; since the redesign (owner,
// 2026-12-03) the choices land on /profile/preferences, the rest on /profile/settings.
const current = vi.fn<(headers: Headers) => Promise<Actor | null>>();
const update = vi.fn<PreferencesStore["update"]>(() => Promise.resolve(true));
const resetInferred = vi.fn<Feedback["resetInferred"]>(() => Promise.resolve());
const unhideSource = vi.fn<Feedback["unhideSource"]>(() =>
  Promise.resolve(true),
);
const give = vi.fn();
const enqueue = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve(),
);
const addDevice = vi.fn<AgentHook["addDevice"]>();
const revokeDevice = vi.fn<AgentHook["revoke"]>(() => Promise.resolve());
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath }));
// ADR-0036: what the plan grants (all, unless a test says not).
const can = vi.fn<(userId: string, capability: string) => Promise<boolean>>(
  () => Promise.resolve(true),
);
const renameAccount = vi.fn<Accounts["rename"]>(() => Promise.resolve(true));
vi.mock("../../server/container", () => ({
  accounts: () => ({ rename: renameAccount }),
  entitlements: () => ({ can }),
  agentHook: () => ({ addDevice, revoke: revokeDevice }),
  sessionReader: () => ({ current }),
  preferences: () => ({ update, get: savedGet }),
  feedReader: () => ({ topicsWithReading: () => Promise.resolve([]) }),
  feedback: () => ({ resetInferred, unhideSource, give }),
  jobQueue: () => ({ enqueue }),
  githubAccounts: () => ({ disconnect, get: githubGet }),
  events: () => ({ emit }),
  playerCountries: () => ({ set: setCountry, remove: removeCountry }),
  leaderboards: () => ({ invalidate }),
  usernames: () => ({ get: usernameGet, byName, setSearchable }),
  follows: () => ({ follow, unfollow }),
  playerUniversities: () => ({
    set: setUniversity,
    setTyped: setTypedUniversity,
    remove: removeUniversity,
  }),
}));
const usernameGet = vi.fn<Usernames["get"]>(() =>
  Promise.resolve({ username: "bob", searchable: true }),
);
const byName = vi.fn<Usernames["byName"]>(() => Promise.resolve("b2"));
const setSearchable = vi.fn<Usernames["setSearchable"]>(() =>
  Promise.resolve(),
);
const follow = vi.fn<Follows["follow"]>(() => Promise.resolve(true));
const unfollow = vi.fn<Follows["unfollow"]>(() => Promise.resolve(true));
const LISTED: University = {
  id: "7",
  name: "Indian Institute of Technology Delhi",
  country: "IN",
  listed: true,
};
const TYPED: University = {
  id: "9",
  name: "Night School",
  country: null,
  listed: false,
};
const setUniversity = vi.fn<PlayerUniversities["set"]>(() =>
  Promise.resolve({ ok: true, university: LISTED, previous: TYPED }),
);
const setTypedUniversity = vi.fn<PlayerUniversities["setTyped"]>(() =>
  Promise.resolve({ ok: true, university: TYPED, previous: null }),
);
const removeUniversity = vi.fn<PlayerUniversities["remove"]>(() =>
  Promise.resolve(TYPED),
);
const setCountry = vi.fn<PlayerCountries["set"]>(() =>
  Promise.resolve({ ok: true, previous: "IN" }),
);
const removeCountry = vi.fn<PlayerCountries["remove"]>(() =>
  Promise.resolve("BR"),
);
const invalidate = vi.fn<Leaderboards["invalidate"]>(() => Promise.resolve());
const disconnect = vi.fn<GitHubAccounts["disconnect"]>(() =>
  Promise.resolve(true),
);
const emit = vi.fn();
const githubGet = vi.fn<GitHubAccounts["get"]>(() =>
  Promise.resolve({
    login: "octo",
    connectedAt: new Date(),
    installations: [],
    syncedMinutesAgo: null,
    repositories: [],
  }),
);
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === "iv_visit" ? { name, value: "visit-1.1790000000" } : undefined,
    }),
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

// A goal unless the test gives its own (ADR-0015 needs one).
function form(fields: [string, string][]): FormData {
  const data = new FormData();
  const withGoal: [string, string][] = fields.some(([name]) => name === "goal")
    ? fields
    : [["goal", "system-design-interviews"], ...fields];
  for (const [name, value] of withGoal) data.append(name, value);
  return data;
}

async function actions() {
  current.mockResolvedValue(user);
  return import("./actions");
}

const savedGet = vi.fn<PreferencesStore["get"]>(() => Promise.resolve(null));

describe("editing the explicit choices", () => {
  test("replaces them, queues a recompute, and touches no feedback", async () => {
    const { updatePreferencesAction } = await actions();
    await expect(
      updatePreferencesAction(
        form([
          ["topic", "backend"],
          ["topic", "databases"],
          ["level", "advanced"],
          ["breakLength", "8-15"],
        ]),
      ),
    ).rejects.toThrow("redirect:/profile/preferences?saved=choices");
    // ADR-0058: a break length an old form still posts is not kept.
    expect(update).toHaveBeenCalledExactlyOnceWith("g1", {
      goals: ["system-design-interviews"],
      topics: ["backend", "databases"],
      level: "advanced",
    });
    expect(enqueue).toHaveBeenCalledOnce();
    expect(give).not.toHaveBeenCalled();
    expect(resetInferred).not.toHaveBeenCalled();
  });

  test("before onboarding there is nothing to edit: off to onboarding", async () => {
    const { updatePreferencesAction } = await actions();
    update.mockResolvedValueOnce(false);
    await expect(
      updatePreferencesAction(
        form([
          ["topic", "backend"],
          ["level", "advanced"],
        ]),
      ),
    ).rejects.toThrow("redirect:/onboarding");
    expect(enqueue).not.toHaveBeenCalled();
  });

  // ADR-0049: a hidden topic can't be added by a forged form (offeredTopics).
  test("a topic that isn't offered is refused", async () => {
    const { updatePreferencesAction } = await actions();
    await expect(
      updatePreferencesAction(
        form([
          ["topic", "software-design"],
          ["level", "advanced"],
        ]),
      ),
    ).rejects.toThrow(
      "redirect:/profile/preferences?missing=topic-unavailable",
    );
    expect(update).not.toHaveBeenCalled();
  });

  test("an edit with no topic is refused and changes nothing", async () => {
    const { updatePreferencesAction } = await actions();
    await expect(
      updatePreferencesAction(form([["level", "advanced"]])),
    ).rejects.toThrow("redirect:/profile/preferences?missing=topic");
    expect(update).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });
});

// Owner, 2026-12-03: Save name in Settings, with sign-up's limits.
describe("saving the display name", () => {
  const named = (firstName: string) => {
    const data = new FormData();
    data.set("firstName", firstName);
    return data;
  };

  test("a name is trimmed and saved", async () => {
    const { saveNameAction } = await actions();
    await expect(saveNameAction(named("  Grace "))).rejects.toThrow(
      "redirect:/profile/settings?saved=name",
    );
    expect(renameAccount).toHaveBeenCalledExactlyOnceWith("g1", "Grace");
  });

  test.each([
    ["empty", ""],
    ["blank", "   "],
    ["over 80 characters", "x".repeat(81)],
  ])("a name %s is refused and nothing is saved", async (_why, name) => {
    const { saveNameAction } = await actions();
    await expect(saveNameAction(named(name))).rejects.toThrow(
      "redirect:/profile/settings?name=invalid",
    );
    expect(renameAccount).not.toHaveBeenCalled();
  });

  test("no session goes to /join, a guest to /sign-up", async () => {
    const { saveNameAction } = await actions();
    current.mockResolvedValue(null);
    await expect(saveNameAction(named("Grace"))).rejects.toThrow(
      "redirect:/join",
    );
    current.mockResolvedValue(guest);
    await expect(saveNameAction(named("Grace"))).rejects.toThrow(
      "redirect:/sign-up",
    );
    expect(renameAccount).not.toHaveBeenCalled();
  });
});

test("reset clears the inferred layer and never the explicit choices", async () => {
  const { resetInferredAction } = await actions();
  await expect(resetInferredAction()).rejects.toThrow(
    "redirect:/profile/preferences?saved=reset",
  );
  expect(resetInferred).toHaveBeenCalledExactlyOnceWith("g1");
  expect(update).not.toHaveBeenCalled();
  expect(enqueue).toHaveBeenCalledOnce();
});

test("unhide restores one source on the next recompute", async () => {
  const { unhideSourceAction } = await actions();
  await expect(unhideSourceAction(form([["sourceId", "7"]]))).rejects.toThrow(
    "redirect:/profile/preferences?saved=unhidden",
  );
  expect(unhideSource).toHaveBeenCalledExactlyOnceWith("g1", "7");
  expect(enqueue).toHaveBeenCalledOnce();
  expect(enqueue.mock.calls[0]?.[0]).toBe("recompute_feed");
});

test("a malformed source id is refused", async () => {
  const { unhideSourceAction } = await actions();
  await expect(
    unhideSourceAction(form([["sourceId", "7 or 1=1"]])),
  ).rejects.toThrow(/^redirect:\/profile\/preferences$/);
  expect(unhideSource).not.toHaveBeenCalled();
});

test("without a session every action sends the visitor to /join", async () => {
  const all = await import("./actions");
  current.mockResolvedValue(null);
  const valid = form([
    ["topic", "backend"],
    ["level", "advanced"],
    ["sourceId", "7"],
  ]);
  await expect(all.updatePreferencesAction(valid)).rejects.toThrow(
    "redirect:/join",
  );
  await expect(all.resetInferredAction()).rejects.toThrow("redirect:/join");
  await expect(all.unhideSourceAction(valid)).rejects.toThrow("redirect:/join");
  expect(update).not.toHaveBeenCalled();
  expect(resetInferred).not.toHaveBeenCalled();
  expect(unhideSource).not.toHaveBeenCalled();
});

// P2-W12-S01 (§5H, ADR-0024): disconnecting deletes Interval's copy, recorded once.
test("disconnect deletes the user's GitHub connection and says how to revoke on GitHub", async () => {
  const { disconnectGitHubAction } = await import("./actions");
  current.mockResolvedValue(user);
  await expect(disconnectGitHubAction()).rejects.toThrow(
    "redirect:/profile/settings?saved=github-off",
  );
  expect(disconnect).toHaveBeenCalledWith("g1");
  expect(emit).toHaveBeenCalledWith(
    "github_disconnected",
    {},
    expect.objectContaining({ userId: "g1", sessionId: "visit-1" }),
  );
  // P2-W12-S04: the feed drops its project picks on the recompute.
  expect(enqueue).toHaveBeenCalledWith(
    "recompute_feed",
    { user_id: "g1" },
    expect.anything(),
  );
  // Nothing was connected: nothing recorded.
  emit.mockClear();
  disconnect.mockResolvedValueOnce(false);
  await expect(disconnectGitHubAction()).rejects.toThrow(
    "redirect:/profile/settings",
  );
  expect(emit).not.toHaveBeenCalled();
});

test("refresh queues a read of the user's repositories, one a minute", async () => {
  const { refreshGitHubAction } = await import("./actions");
  current.mockResolvedValue(user);
  await expect(refreshGitHubAction()).rejects.toThrow(
    "redirect:/profile/settings?saved=github-refresh",
  );
  expect(enqueue).toHaveBeenCalledWith(
    "github_sync",
    { user_id: "g1" },
    {
      idempotencyKey: expect.stringMatching(/^github-sync-g1-m\d+$/) as unknown,
    },
  );
});

test("refresh does nothing for someone not connected, and says so when the queue is down", async () => {
  const { refreshGitHubAction } = await import("./actions");
  current.mockResolvedValue(user);
  githubGet.mockResolvedValueOnce(null);
  await expect(refreshGitHubAction()).rejects.toThrow(
    "redirect:/profile/settings",
  );
  expect(enqueue).not.toHaveBeenCalled();
  enqueue.mockRejectedValueOnce(new Error("valkey down"));
  await expect(refreshGitHubAction()).rejects.toThrow(
    "redirect:/profile/settings?github=refresh-failed",
  );
});

// ADR-0029: guests play, and only play; this action is for accounts.
test("a guest is sent to sign up before anything is written", async () => {
  current.mockResolvedValue(guest);
  const all = await import("./actions");
  await expect(all.updatePreferencesAction(new FormData())).rejects.toThrow(
    "redirect:/sign-up",
  );
  await expect(all.resetInferredAction()).rejects.toThrow("redirect:/sign-up");
  await expect(all.unhideSourceAction(new FormData())).rejects.toThrow(
    "redirect:/sign-up",
  );
  await expect(all.refreshGitHubAction()).rejects.toThrow("redirect:/sign-up");
  await expect(all.disconnectGitHubAction()).rejects.toThrow(
    "redirect:/sign-up",
  );
});

// P3-W14-S02 (Q-P3-08; owner, 2026-11-02): the country, and its boards worked out again.
describe("country", () => {
  const country = (code: string) => {
    const data = new FormData();
    data.set("country", code);
    return data;
  };

  test("saving sets it and rebuilds the boards of the country it was", async () => {
    const { setCountryAction } = await actions();
    await expect(setCountryAction(country("BR"))).rejects.toThrow(
      "redirect:/profile/settings?saved=country",
    );
    expect(setCountry).toHaveBeenCalledExactlyOnceWith("g1", "BR");
    expect(invalidate).toHaveBeenCalledExactlyOnceWith("g1", [
      { country: "IN" },
    ]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "country_changed",
      { action: "set" },
      expect.objectContaining({ userId: "g1", sessionId: "visit-1" }),
    );
  });

  test("saving the country it already has is no event", async () => {
    const { setCountryAction } = await actions();
    setCountry.mockResolvedValueOnce({ ok: true, previous: "BR" });
    await expect(setCountryAction(country("BR"))).rejects.toThrow(
      "redirect:/profile/settings?saved=country",
    );
    expect(emit).not.toHaveBeenCalled();
  });

  test("inside the month it's refused, and the boards are left alone", async () => {
    const { setCountryAction } = await actions();
    setCountry.mockResolvedValueOnce({
      ok: false,
      changeableFrom: new Date("2026-12-02T10:00:00Z"),
    });
    await expect(setCountryAction(country("BR"))).rejects.toThrow(
      "redirect:/profile/settings?country=soon",
    );
    expect(invalidate).not.toHaveBeenCalled();
  });

  test.each(["", "br", "XX", "EU", "BRA"])(
    "%j isn't a country: nothing is written",
    async (code) => {
      const { setCountryAction } = await actions();
      await expect(setCountryAction(country(code))).rejects.toThrow(
        "redirect:/profile/settings",
      );
      expect(setCountry).not.toHaveBeenCalled();
    },
  );

  test("removing is always allowed, and rebuilds the boards it was on", async () => {
    const { removeCountryAction } = await actions();
    await expect(removeCountryAction()).rejects.toThrow(
      "redirect:/profile/settings?saved=country-removed",
    );
    expect(removeCountry).toHaveBeenCalledExactlyOnceWith("g1");
    expect(invalidate).toHaveBeenCalledExactlyOnceWith("g1", [
      { country: "BR" },
    ]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "country_changed",
      { action: "removed" },
      expect.objectContaining({ userId: "g1" }),
    );
    // Nothing to remove: no event.
    removeCountry.mockResolvedValueOnce(null);
    await expect(removeCountryAction()).rejects.toThrow(
      "redirect:/profile/settings?saved=country-removed",
    );
    expect(emit).toHaveBeenCalledOnce();
  });

  test("a guest is sent to sign up", async () => {
    const { removeCountryAction, setCountryAction } = await actions();
    current.mockResolvedValue(guest);
    await expect(setCountryAction(country("BR"))).rejects.toThrow(
      "redirect:/sign-up",
    );
    await expect(removeCountryAction()).rejects.toThrow("redirect:/sign-up");
    expect(setCountry).not.toHaveBeenCalled();
    expect(removeCountry).not.toHaveBeenCalled();
  });
});

// P3-W14-S03 (§6.7, ADR-0032): picked from the list or typed; unverified, no email.
describe("university", () => {
  const fields = (name: string, value: string) => {
    const data = new FormData();
    data.set(name, value);
    return data;
  };

  test("choosing a listed one sets it and records the change", async () => {
    const { chooseUniversityAction } = await actions();
    await expect(
      chooseUniversityAction(fields("universityId", "7")),
    ).rejects.toThrow("redirect:/profile/settings?saved=university");
    expect(setUniversity).toHaveBeenCalledExactlyOnceWith("g1", "7");
    // P3-W14-S04: its boards, and the averages of the one it left.
    expect(invalidate).toHaveBeenCalledExactlyOnceWith("g1", [
      { university: "9" },
    ]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "university_changed",
      { action: "set", listed: true },
      expect.objectContaining({ userId: "g1", sessionId: "visit-1" }),
    );
  });

  test("choosing the one it already has is no event", async () => {
    const { chooseUniversityAction } = await actions();
    setUniversity.mockResolvedValueOnce({
      ok: true,
      university: LISTED,
      previous: LISTED,
    });
    await expect(
      chooseUniversityAction(fields("universityId", "7")),
    ).rejects.toThrow("redirect:/profile/settings?saved=university");
    expect(emit).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  test.each(["", "x", "7; drop", "-1", "1.5"])(
    "%j isn't an id: nothing is written",
    async (id) => {
      const { chooseUniversityAction } = await actions();
      await expect(
        chooseUniversityAction(fields("universityId", id)),
      ).rejects.toThrow("redirect:/profile/settings");
      expect(setUniversity).not.toHaveBeenCalled();
    },
  );

  test("an id that isn't a university goes back to Profile", async () => {
    const { chooseUniversityAction } = await actions();
    setUniversity.mockResolvedValueOnce({ ok: false, reason: "unknown" });
    await expect(
      chooseUniversityAction(fields("universityId", "8")),
    ).rejects.toThrow(/^redirect:\/profile\/settings$/);
    expect(emit).not.toHaveBeenCalled();
  });

  test("inside the month it's refused", async () => {
    const { chooseUniversityAction, typeUniversityAction } = await actions();
    const refused = {
      ok: false as const,
      reason: "soon" as const,
      changeableFrom: new Date("2026-12-02T10:00:00Z"),
    };
    setUniversity.mockResolvedValueOnce(refused);
    setTypedUniversity.mockResolvedValueOnce(refused);
    await expect(
      chooseUniversityAction(fields("universityId", "7")),
    ).rejects.toThrow("redirect:/profile/settings?university=soon");
    await expect(
      typeUniversityAction(fields("name", "Night School")),
    ).rejects.toThrow("redirect:/profile/settings?university=soon");
    expect(emit).not.toHaveBeenCalled();
  });

  test("a name of 120 letters outside the BMP is allowed", async () => {
    const { typeUniversityAction } = await actions();
    await expect(
      typeUniversityAction(fields("name", "𝔘".repeat(120))),
    ).rejects.toThrow("redirect:/profile/settings?saved=university");
  });

  test("a typed name is set as typed, and recorded as not listed", async () => {
    const { typeUniversityAction } = await actions();
    await expect(
      typeUniversityAction(fields("name", "  Night   School ")),
    ).rejects.toThrow("redirect:/profile/settings?saved=university");
    expect(setTypedUniversity).toHaveBeenCalledExactlyOnceWith(
      "g1",
      "Night School",
    );
    // Nothing before: only its own boards.
    expect(invalidate).toHaveBeenCalledExactlyOnceWith("g1", []);
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "university_changed",
      { action: "set", listed: false },
      expect.anything(),
    );
  });

  // Counted as Postgres counts (code points); hidden characters could spoof a name.
  test.each([
    "",
    " ",
    "a",
    "x".repeat(121),
    "😀",
    "\u202Eevil U",
    "A\u200BB",
    "A\u0000B",
  ])("a typed name that can't be shown (%j) is sent back", async (name) => {
    const { typeUniversityAction } = await actions();
    await expect(typeUniversityAction(fields("name", name))).rejects.toThrow(
      "redirect:/profile/settings?university=name",
    );
    expect(setTypedUniversity).not.toHaveBeenCalled();
  });

  test("removing is always allowed and records the change", async () => {
    const { removeUniversityAction } = await actions();
    await expect(removeUniversityAction()).rejects.toThrow(
      "redirect:/profile/settings?saved=university-removed",
    );
    expect(removeUniversity).toHaveBeenCalledExactlyOnceWith("g1");
    expect(invalidate).toHaveBeenCalledExactlyOnceWith("g1", [
      { university: "9" },
    ]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "university_changed",
      { action: "removed", listed: false },
      expect.anything(),
    );
    removeUniversity.mockResolvedValueOnce(null);
    await expect(removeUniversityAction()).rejects.toThrow(
      "redirect:/profile/settings?saved=university-removed",
    );
    expect(emit).toHaveBeenCalledOnce();
  });

  test("a guest is sent to sign up", async () => {
    const {
      chooseUniversityAction,
      removeUniversityAction,
      typeUniversityAction,
    } = await actions();
    current.mockResolvedValue(guest);
    await expect(
      chooseUniversityAction(fields("universityId", "7")),
    ).rejects.toThrow("redirect:/sign-up");
    await expect(
      typeUniversityAction(fields("name", "Night School")),
    ).rejects.toThrow("redirect:/sign-up");
    await expect(removeUniversityAction()).rejects.toThrow("redirect:/sign-up");
    expect(setUniversity).not.toHaveBeenCalled();
    expect(setTypedUniversity).not.toHaveBeenCalled();
    expect(removeUniversity).not.toHaveBeenCalled();
  });
});

// P3-W14-S05 (§6.7, Q-P3-11; owner, 2026-11-02): one-way follows by username.
describe("friends", () => {
  const fields = (entries: Record<string, string>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(entries)) data.set(k, v);
    return data;
  };

  test("following a player found in search records it once", async () => {
    const { followAction } = await actions();
    await expect(followAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/profile/settings?saved=followed#friends",
    );
    expect(usernameGet).toHaveBeenCalledWith("g1");
    expect(usernameGet).toHaveBeenCalledWith("b2");
    expect(follow).toHaveBeenCalledExactlyOnceWith("g1", "b2");
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "player_followed",
      {},
      expect.objectContaining({ userId: "g1", sessionId: "visit-1" }),
    );
    // Already followed: no event.
    follow.mockResolvedValueOnce(false);
    await expect(followAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/profile/settings?saved=followed#friends",
    );
    expect(emit).toHaveBeenCalledOnce();
  });

  test("following by an exact username, typed in any case", async () => {
    const { followAction } = await actions();
    await expect(followAction(fields({ username: " Bob " }))).rejects.toThrow(
      "redirect:/profile/settings?saved=followed#friends",
    );
    expect(byName).toHaveBeenCalledExactlyOnceWith("bob");
    expect(follow).toHaveBeenCalledExactlyOnceWith("g1", "b2");
  });

  test("nobody by that name, not a username, a player without one, or oneself: nothing", async () => {
    const { followAction } = await actions();
    byName.mockResolvedValueOnce(null);
    await expect(followAction(fields({ username: "nobody" }))).rejects.toThrow(
      "redirect:/profile/settings?friend=nobody#friends",
    );
    await expect(followAction(fields({ username: "a b" }))).rejects.toThrow(
      "redirect:/profile/settings?friend=nobody#friends",
    );
    usernameGet
      .mockResolvedValueOnce({ username: "me", searchable: true })
      .mockResolvedValueOnce(null);
    await expect(followAction(fields({ userId: "x9" }))).rejects.toThrow(
      "redirect:/profile/settings?friend=nobody#friends",
    );
    byName.mockResolvedValueOnce("g1");
    await expect(followAction(fields({ username: "mine" }))).rejects.toThrow(
      "redirect:/profile/settings?friend=self#friends",
    );
    expect(follow).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  test("unfollowing records it only when there was a follow", async () => {
    const { unfollowAction } = await actions();
    await expect(unfollowAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/profile/settings?saved=unfollowed#friends",
    );
    expect(unfollow).toHaveBeenCalledExactlyOnceWith("g1", "b2");
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      "player_unfollowed",
      {},
      expect.anything(),
    );
    unfollow.mockResolvedValueOnce(false);
    await expect(unfollowAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/profile/settings?saved=unfollowed#friends",
    );
    expect(emit).toHaveBeenCalledOnce();
  });

  test("showing or hiding oneself in people search", async () => {
    const { searchableAction } = await actions();
    await expect(
      searchableAction(fields({ searchable: "off" })),
    ).rejects.toThrow("redirect:/profile/settings?saved=search-off#friends");
    expect(setSearchable).toHaveBeenLastCalledWith("g1", false);
    await expect(
      searchableAction(fields({ searchable: "on" })),
    ).rejects.toThrow("redirect:/profile/settings?saved=search-on#friends");
    expect(setSearchable).toHaveBeenLastCalledWith("g1", true);
  });

  test("a player without a username picks one before following", async () => {
    const { followAction } = await actions();
    usernameGet.mockResolvedValueOnce(null);
    await expect(followAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/username?next=%2Fprofile%2Fsettings",
    );
    expect(follow).not.toHaveBeenCalled();
  });

  test("a guest is sent to sign up", async () => {
    const { followAction, searchableAction, unfollowAction } = await actions();
    current.mockResolvedValue(guest);
    await expect(followAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/sign-up",
    );
    await expect(unfollowAction(fields({ userId: "b2" }))).rejects.toThrow(
      "redirect:/sign-up",
    );
    await expect(
      searchableAction(fields({ searchable: "on" })),
    ).rejects.toThrow("redirect:/sign-up");
    expect(follow).not.toHaveBeenCalled();
    expect(unfollow).not.toHaveBeenCalled();
    expect(setSearchable).not.toHaveBeenCalled();
  });
});

// P3-W17-S04 (§7, Q-P3-28): a named device, its token returned once (never in a URL);
// up to 10; revoked by its owner; accounts only.
test("adding a device returns its token this once; a bad name or a full list says why", async () => {
  current.mockResolvedValue(user);
  const { addAgentDeviceAction } = await import("./actions");
  const named = (name: string) => {
    const f = new FormData();
    f.set("name", name);
    return f;
  };
  addDevice.mockResolvedValueOnce({
    device: {
      id: "d1",
      name: "Work laptop",
      createdAt: new Date(),
      lastUsedAt: null,
    },
    token: "ivd_secret",
  });
  expect(await addAgentDeviceAction(null, named("  Work laptop "))).toEqual({
    token: "ivd_secret",
    name: "Work laptop",
  });
  expect(addDevice).toHaveBeenCalledWith("g1", "Work laptop");
  expect(revalidatePath).toHaveBeenCalledWith("/profile/settings");
  expect(await addAgentDeviceAction(null, named("   "))).toEqual({
    message: "Name the device in 1 to 40 characters.",
  });
  addDevice.mockResolvedValueOnce("full");
  expect(await addAgentDeviceAction(null, named("Eleventh"))).toEqual({
    message: "You have 10 devices: revoke one to add another.",
  });
});

test("revoking is the account's own; a guest has no devices", async () => {
  current.mockResolvedValue(user);
  const { revokeAgentDeviceAction, addAgentDeviceAction } =
    await import("./actions");
  const f = new FormData();
  f.set("device", "7d3c8f0e-5b7a-4a33-9a8e-1f2e3d4c5b6a");
  await revokeAgentDeviceAction(f);
  expect(revokeDevice).toHaveBeenCalledWith(
    "g1",
    "7d3c8f0e-5b7a-4a33-9a8e-1f2e3d4c5b6a",
  );
  // Not a device id: nothing to revoke, and no database error.
  revokeDevice.mockClear();
  const junk = new FormData();
  junk.set("device", "'; drop table agent_device; --");
  await revokeAgentDeviceAction(junk);
  expect(revokeDevice).not.toHaveBeenCalled();
  current.mockResolvedValue(guest);
  await expect(addAgentDeviceAction(null, f)).rejects.toThrow(
    "redirect:/sign-up",
  );
});

// ADR-0036: no new device on a plan without the agent hook; revoking still works, so a
// downgraded user can clean up.
test("without agent.hook, no device is added", async () => {
  current.mockResolvedValue(user);
  can.mockResolvedValueOnce(false);
  const { addAgentDeviceAction } = await import("./actions");
  const f = new FormData();
  f.set("name", "Work laptop");
  expect(await addAgentDeviceAction(null, f)).toEqual({
    message: "The agent hook isn't on your plan.",
  });
  expect(addDevice).not.toHaveBeenCalled();
});
