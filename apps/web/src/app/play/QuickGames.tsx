"use client";

import { type ReactElement, type ReactNode, useState } from "react";
import { Confetti, LiveBadge, LiveDot } from "./Decor";

export type QuickGame = {
  name: string;
  format: string;
  about: string;
  icon: ReactNode;
  tint: string; // the tile's icon square
  panel: string; // the game's gradient: its tile's glow and the chosen game's stage
  art: ReactNode;
  // The ways in, made on the server; a game with neither shows its note.
  solo: ReactElement | null;
  live: ReactElement | null;
  note: string;
};

// Play hub, web: pick a quick game, then how to play it, then play. Both choices are
// radio groups (hidden inputs under the drawn tiles and segments), so arrow keys and
// screen readers work as for any radios. Only the chosen game's way in is shown.
// Drawn as an arcade cabinet (owner, 2026-12-03): chunky tiles that lift and tilt,
// and a stage where the chosen game's art pops in and keeps moving.
export function QuickGames({ games }: { games: QuickGame[] }) {
  const [chosen, setChosen] = useState(0);
  const [mode, setMode] = useState<"solo" | "live">("solo");
  const game = games[chosen];
  if (game === undefined) return null;
  const both = game.solo !== null && game.live !== null;
  const way = game.solo === null ? "live" : game.live === null ? "solo" : mode;
  const action = way === "solo" ? game.solo : game.live;
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="grid grid-cols-3 gap-3">
        <legend className="sr-only">Quick game</legend>
        {games.map((g, i) => (
          <label
            key={g.name}
            className="group relative flex cursor-pointer flex-col gap-3 overflow-hidden rounded-[22px] border-2 border-hairline bg-card p-4 has-checked:border-ink has-checked:shadow-[0_5px_0_var(--ink)] has-focus-visible:ring-2 has-focus-visible:ring-select has-focus-visible:ring-offset-2 motion-safe:transition-[translate,rotate,box-shadow] motion-safe:duration-200 motion-safe:hover:-translate-y-1 motion-safe:hover:-rotate-1"
          >
            <input
              type="radio"
              name="quick-game"
              value={g.name}
              checked={i === chosen}
              onChange={() => {
                setChosen(i);
              }}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-70 ${g.panel}`}
            />
            <span className="relative flex items-start justify-between gap-2">
              <span
                className={`flex size-12 shrink-0 items-center justify-center rounded-2xl shadow-[inset_0_-3px_0_rgb(0_0_0/0.08)] [&_svg]:size-6 motion-safe:group-hover:animate-play-wiggle ${g.tint}`}
              >
                {g.icon}
              </span>
              {g.live === null ? null : <LiveBadge />}
            </span>
            <span className="relative min-w-0">
              <span className="block text-[16px] leading-tight font-bold">
                {g.name}
              </span>
              <span className="mt-1 block text-xs text-ink-muted">
                {g.format}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div
        className={`relative flex min-h-[150px] flex-wrap items-center gap-x-5 gap-y-3 overflow-hidden rounded-[22px] py-5 pr-5 pl-3 ${game.panel}`}
      >
        <Confetti />
        {/* Keyed by game: a new pick remounts the art, so it pops in again. */}
        <span
          key={game.name}
          aria-hidden="true"
          className="relative flex w-[130px] shrink-0 justify-center motion-safe:animate-play-pop"
        >
          <span className="scale-125 motion-safe:animate-play-bob">
            {game.art}
          </span>
        </span>
        <div className="relative min-w-48 flex-1">
          <h3 className="text-[23px] leading-tight font-extrabold tracking-[-0.02em]">
            {game.name}
          </h3>
          <p className="mt-1 text-[15px] leading-snug text-ink-soft">
            {game.about}
          </p>
        </div>
        <div className="relative flex shrink-0 items-center gap-3">
          {both ? (
            <fieldset className="flex gap-1 rounded-2xl bg-card/80 p-1 shadow-card">
              <legend className="sr-only">How to play</legend>
              {(
                [
                  ["solo", "Solo"],
                  ["live", "1v1 live"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className="flex h-9 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-sm font-semibold text-ink-soft has-checked:bg-ink has-checked:text-page has-focus-visible:ring-2 has-focus-visible:ring-select motion-safe:transition-colors"
                >
                  <input
                    type="radio"
                    name="quick-mode"
                    value={value}
                    checked={mode === value}
                    onChange={() => {
                      setMode(value);
                    }}
                    className="sr-only"
                  />
                  {value === "live" ? <LiveDot /> : null}
                  {label}
                </label>
              ))}
            </fieldset>
          ) : null}
          {action ?? (
            <p className="max-w-40 shrink-0 text-sm text-ink-muted">
              {game.note}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
