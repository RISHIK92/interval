import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { EVENT_NAMES, EVENT_VERSIONS, envelopeSchema } from "./generated.js";

type Spec = { events: Record<string, { version: number; props: object }> };
const spec = JSON.parse(
  readFileSync(new URL("../events.json", import.meta.url), "utf8"),
) as Spec;

describe("the event list (Q-P1-20)", () => {
  test("holds exactly the accepted names", () => {
    expect([...EVENT_NAMES].sort()).toEqual(
      [
        "session_started",
        "onboarding_completed",
        "feed_viewed",
        "card_impression",
        "card_opened",
        // ADR-0058: replaces section_finished and article_finished.
        "article_completed",
        "continue_clicked",
        "item_saved",
        "feedback_given",
        // Added by the owner with W4-S07's plan (2026-10-26): Not interested undone.
        "feedback_undone",
        "source_hidden",
        "signup_completed",
        "guest_merged",
        "pwa_installed",
        "outbound_click",
        // Phase 2, in the owner-approved Week 7 plan (2026-10-27, P2-W7-S03).
        "note_saved",
        "note_deleted",
        // The owner-approved Week 9 plan (2026-10-27, Q-P2-20, P2-W9-S01).
        "quiz_started",
        "quiz_answered",
        "quiz_finished",
        "question_flagged",
        // The owner-approved Week 10 plan (2026-10-28, Q-P2-28, P2-W10-S03).
        "path_started",
        "checkpoint_started",
        "checkpoint_finished",
        "path_paused",
        "path_section_skipped",
        // The owner-approved Week 11 plan (2026-10-28, P2-W11-S01).
        "book_uploaded",
        "book_deleted",
        "book_session_finished",
        "book_opened", // P2-W11-S05
        "book_checkpoint_started", // P2-W11-S06
        "book_checkpoint_finished",
        "github_connected", // P2-W12-S01
        "github_disconnected",
        "reason_reported", // ADR-0026
        "game_started", // P3-W13-S02
        "game_finished",
        "estimate_answered", // P3-W13-S04
        // The owner's answer of 2026-11-02 (P3-W14-S03).
        "country_changed",
        "university_changed",
        "player_followed", // P3-W14-S05
        "player_unfollowed",
        "match_finished", // P3-W15-S05
        "match_found", // P3-W16-S02
        "concept_missed", // P3-W18-S03 (owner, 2026-11-05, Q-P3-29)
        // The owner's answers of 2026-11-03 (Q-P3-28, P3-W17-S04): nothing about the task.
        "agent_task_started",
        "agent_task_finished",
        // The owner-approved W23-S01 plan (2026-11-10): for W24-S02's listen metrics.
        "explainer_started",
        "explainer_finished",
        // The owner-approved W24-S01 plan (2026-11-11): for W24-S02's opt-in metric.
        "push_setting_changed",
        // The owner's answers of 2026-11-13 (Q-P5-19, P5-W32): the 80% matched metric.
        "battle_window_grouped",
        // ADR-0048 (accepted by the owner, 2026-11-23): LLD practice, ids and counts only.
        "lld_practice_started",
        "lld_practice_submitted",
        // ADR-0045 (accepted by the owner, 2026-11-23): weekly leagues.
        "league_placed",
        // ADR-0064 (owner, 2026-12-01): Reels, for tuning the feed's order.
        "reel_started",
        "reel_finished",
        "reel_skipped",
        "reel_quiz_answered",
        "league_week_closed",
        "league_viewed",
        // ADR-0046 (accepted by the owner, 2026-11-23): Explore and Ask, no query text.
        "explore_searched",
        "space_followed",
        "space_unfollowed",
        "gap_opened",
        "gap_dismissed",
        "ask_submitted",
        "ask_answered",
        "ask_session_started",
      ].sort(),
    );
  });

  test("names are snake_case object_action", () => {
    for (const name of EVENT_NAMES) expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
  });

  test("the generated code follows events.json", () => {
    expect(Object.keys(spec.events).sort()).toEqual([...EVENT_NAMES].sort());
    for (const [name, event] of Object.entries(spec.events)) {
      expect(EVENT_VERSIONS[name as keyof typeof EVENT_VERSIONS]).toBe(
        event.version,
      );
    }
  });
});

const base = {
  event_id: "6f1c1f3e-0b7a-4c55-9d43-0d6a1f0b2c11",
  occurred_at: "2026-10-25T10:00:00.000Z",
  user_id: "u1",
  is_guest: true,
  beta_group: "student",
  session_id: "v1",
  source: "web",
};

describe("the envelope", () => {
  test("accepts an event with its own props", () => {
    const event = {
      ...base,
      name: "feed_viewed",
      version: 1,
      props: { card_count: 3 },
    };
    expect(envelopeSchema.parse(event)).toEqual(event);
  });

  // ADR-0018: an open says where it opened, Interval's reader or the browser; P7-W46
  // (v4): and whether Home's feed or a companion surface offered it. ADR-0058 (v5):
  // always an article, with no moment or time chip.
  test("card_opened v5 carries its surface and where it was offered", () => {
    const props = { position: 1, item_id: "5" };
    const event = { ...base, name: "card_opened", version: 5 };
    for (const surface of ["in_app", "browser"]) {
      for (const via of ["feed", "agent"]) {
        expect(
          envelopeSchema.safeParse({
            ...event,
            props: { ...props, surface, via },
          }).success,
        ).toBe(true);
      }
    }
    expect(
      envelopeSchema.safeParse({
        ...event,
        props: { ...props, surface: "browser" },
      }).success,
    ).toBe(false);
    expect(
      envelopeSchema.safeParse({ ...event, props: { ...props, via: "feed" } })
        .success,
    ).toBe(false);
    expect(
      envelopeSchema.safeParse({
        ...event,
        props: { ...props, surface: "app", via: "feed" },
      }).success,
    ).toBe(false);
    expect(
      envelopeSchema.safeParse({
        ...event,
        props: { ...props, surface: "browser", via: "vscode" },
      }).success,
    ).toBe(false);
    expect(
      envelopeSchema.safeParse({
        ...event,
        version: 4,
        props: { ...props, surface: "browser", via: "feed" },
      }).success,
    ).toBe(false);
    expect(
      envelopeSchema.safeParse({
        ...event,
        props: { ...props, moment_id: "9", surface: "browser", via: "feed" },
      }).success,
    ).toBe(false);
  });

  test.each([
    [
      "props from another event",
      { name: "feed_viewed", version: 1, props: { method: "mark_done" } },
    ],
    [
      "a negative count",
      { name: "feed_viewed", version: 1, props: { card_count: -1 } },
    ],
    [
      "an unknown enum value",
      { name: "article_completed", version: 1, props: { method: "skipped" } },
    ],
    [
      "a stale version",
      { name: "feed_viewed", version: 2, props: { card_count: 1 } },
    ],
    ["an unknown name", { name: "page_viewed", version: 1, props: {} }],
  ])("rejects %s", (_case, event) => {
    expect(envelopeSchema.safeParse({ ...base, ...event }).success).toBe(false);
  });

  test.each([
    ["a non-uuid event_id", { event_id: "1" }],
    ["a local time", { occurred_at: "2026-10-25T10:00:00" }],
    ["an unknown beta group", { beta_group: "teacher" }],
    ["an extra field", { extra: 1 }],
  ])("rejects %s", (_case, change) => {
    const event = {
      ...base,
      name: "session_started",
      version: 1,
      props: {},
      ...change,
    };
    expect(envelopeSchema.safeParse(event).success).toBe(false);
  });

  // ADR-0056: a user who joined after the private beta has no group.
  test("beta_group may be null, never missing", () => {
    const event = {
      ...base,
      name: "signup_completed",
      version: 1,
      props: {},
    };
    expect(
      envelopeSchema.safeParse({ ...event, beta_group: null }).success,
    ).toBe(true);
    const missing: Record<string, unknown> = { ...event };
    delete missing["beta_group"];
    expect(envelopeSchema.safeParse(missing).success).toBe(false);
  });

  test("session_id may be null", () => {
    const event = {
      ...base,
      session_id: null,
      name: "signup_completed",
      version: 1,
      props: {},
    };
    expect(envelopeSchema.safeParse(event).success).toBe(true);
  });
});
