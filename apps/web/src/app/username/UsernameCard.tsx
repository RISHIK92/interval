"use client";

import type { Topic } from "@interval/db";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/Button";
import { FIELD_OUTLINED } from "../ui/field";
import { chooseUsernameAction } from "./actions";

// The rule the server holds too (server/usernames.ts usernameOf); here only to tick the
// checks as the name is typed.
const LENGTH = /^.{3,20}$/;
const LETTERS = /^[a-z0-9_]*$/;

// P3-W14-S05 (§6.7, Q-P3-11; owner, 2026-11-02): every account chooses a username once.
// Owner, 2026-12-04: asked as a card over home that can't be closed (no close button,
// Esc does nothing, nothing behind it can be reached), with the name shown live on a
// board as it is typed.
export function UsernameCard({
  next,
  problem,
  tried,
}: {
  next: string;
  problem: string | null;
  tried: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(tried ?? "");
  // The server renders it open but not modal, so it shows before (or without) JS; here it
  // becomes modal, which puts it in the top layer and makes the page behind inert.
  const modal = useRef(false);
  const lift = () => {
    const element = dialog.current;
    if (element === null || (element.open && modal.current)) return;
    modal.current = false;
    if (element.open) element.close();
    if (!element.open) element.showModal();
    modal.current = true;
  };
  useEffect(lift, []);
  const typed = name.trim().toLowerCase();
  const checks = [
    { label: "3 to 20 characters", ok: LENGTH.test(typed) },
    { label: "a–z, 0–9 or _", ok: typed !== "" && LETTERS.test(typed) },
  ];
  return (
    <dialog
      ref={dialog}
      open
      aria-labelledby="username-title"
      // Not closable: the name is needed before anything else (Q-P3-11). closedby="none"
      // stops Esc where it is supported; elsewhere Esc's cancel is refused, and should the
      // browser close it anyway (Chrome lets a second Esc through), it opens again.
      {...{ closedby: "none" }}
      onCancel={(event) => {
        event.preventDefault();
      }}
      onClose={lift}
      className="inset-0 z-50 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[56rem] overflow-y-auto rounded-[32px] border-2 border-hairline bg-card p-0 text-ink shadow-card backdrop:bg-black/70 motion-safe:animate-modal-in"
    >
      <div className="grid md:grid-cols-[1.05fr_1fr]">
        {/* The board: the name as others will see it, live. */}
        <div
          aria-hidden="true"
          className="relative hidden flex-col justify-between gap-6 overflow-hidden bg-(--review-tint) p-6 sm:flex md:p-9"
        >
          <Cube
            topic="system-design"
            className="top-5 right-6 w-10 [--play-tilt:8deg]"
          />
          <Cube
            topic="databases"
            className="right-24 bottom-6 w-7 [--play-tilt:-8deg] [animation-delay:-2s]"
          />
          <p className="inline-flex self-start rounded-full bg-card px-3 py-1 text-xs font-bold tracking-[0.08em] text-(--review-line) uppercase shadow-card">
            ◆ Your name on the boards
          </p>
          <ol className="relative flex flex-col gap-2.5">
            {/* Made-up neighbours; decorative. */}
            <Row place={1} name="ada_l" score={1840} />
            <li
              className="flex -rotate-1 items-center gap-3 rounded-2xl border-2 border-(--review-line) bg-card px-4 py-3.5 motion-safe:transition-transform"
              style={{ boxShadow: "0 6px 0 var(--review-left)" }}
            >
              <span className="w-6 text-center font-mono text-sm font-bold text-(--review-line)">
                2
              </span>
              <span className="flex size-9 items-center justify-center rounded-xl bg-(--review-left) text-sm font-extrabold text-page uppercase">
                {typed === "" ? "?" : typed[0]}
              </span>
              <span className="min-w-0 flex-1 truncate text-lg font-extrabold tracking-[-0.02em]">
                @{typed === "" ? "you" : typed}
                <span className="ml-0.5 inline-block h-5 w-0.5 translate-y-0.5 bg-ink motion-safe:animate-glow" />
              </span>
              <span className="rounded-lg bg-(--review-tint) px-2 py-0.5 font-mono text-sm font-bold text-(--review-line)">
                YOU
              </span>
            </li>
            <Row place={3} name="grace_h" score={1490} />
          </ol>
        </div>
        {/* The form. */}
        <form
          action={chooseUsernameAction}
          className="flex flex-col gap-5 p-6 md:p-9"
        >
          <input type="hidden" name="next" value={next} />
          <h2
            id="username-title"
            className="text-[34px] leading-[1.02] font-extrabold tracking-[-0.04em] md:text-[44px]"
          >
            Claim your{" "}
            <span
              className="inline-block -rotate-2 rounded-2xl bg-(--review-tint) px-3 text-(--review-line)"
              style={{ boxShadow: "0 5px 0 var(--review-left)" }}
            >
              name
            </span>
          </h2>
          <p className="-mt-2 text-ink-soft">
            Your name on the boards: players follow you and challenge you by it.
          </p>
          <div className="flex flex-col gap-2">
            <label htmlFor="username" className="text-section">
              Username
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-lg font-bold text-ink-muted"
              >
                @
              </span>
              <input
                id="username"
                name="username"
                required
                minLength={3}
                maxLength={20}
                pattern="[A-Za-z0-9_]{3,20}"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
                aria-invalid={problem === null ? undefined : true}
                aria-describedby={
                  problem === null
                    ? "username-rule"
                    : "username-rule username-error"
                }
                className={`${FIELD_OUTLINED} h-14 pl-9 text-lg font-semibold`}
              />
            </div>
            <ul id="username-rule" className="flex flex-wrap gap-2">
              {checks.map((check) => (
                <li
                  key={check.label}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold motion-safe:transition-colors ${check.ok ? "bg-go/15 text-go-text" : "bg-well text-ink-soft"}`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex size-4 items-center justify-center rounded-full text-[10px] ${check.ok ? "bg-go text-page motion-safe:animate-play-pop" : "bg-track"}`}
                  >
                    {check.ok ? "✓" : ""}
                  </span>
                  {check.label}
                  <span className="sr-only">
                    {check.ok ? ", met" : ", not yet"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {problem === null ? null : (
            <p id="username-error" role="alert" className="text-wrong">
              {problem}
            </p>
          )}
          <p className="rounded-2xl bg-well px-4 py-3 text-sm text-ink-soft">
            It can&apos;t be changed later.
          </p>
          <Button
            type="submit"
            className="mt-auto h-14 text-[17px] motion-safe:enabled:active:translate-y-0.5"
          >
            {checks.every((c) => c.ok) ? `Claim @${typed}` : "Save username"}
          </Button>
        </form>
      </div>
    </dialog>
  );
}

function Row({
  place,
  name,
  score,
}: {
  place: number;
  name: string;
  score: number;
}) {
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-card/70 px-4 py-2.5 opacity-70">
      <span className="w-6 text-center font-mono text-sm font-bold text-ink-muted">
        {place}
      </span>
      <span className="size-7 rounded-lg bg-track" />
      <span className="flex-1 font-semibold text-ink-soft">@{name}</span>
      <span className="font-mono text-sm text-ink-muted">{score}</span>
    </li>
  );
}

// One of our isometric cubes in a topic family's faces, bobbing; decorative.
function Cube({ topic, className }: { topic: Topic; className: string }) {
  const c = (role: string) => `var(--${topic}-${role})`;
  return (
    <svg
      viewBox="0 0 40 40"
      className={`absolute motion-safe:animate-play-bob ${className}`}
    >
      <path d="M20 4 35 12 20 20 5 12z" fill={c("top")} />
      <path d="M5 12 20 20v17L5 29z" fill={c("left")} />
      <path d="M20 20 35 12v17L20 37z" fill={c("right")} />
    </svg>
  );
}
