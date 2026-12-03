import type { ReactNode } from "react";
import Link from "next/link";
import type { Topic } from "@interval/db";
import type { Preferences } from "../../server/ports";
import { LEVEL_NAMES } from "../../server/choice-names";
import { TabBar } from "../TabBar";

type Tab = "progress" | "preferences" | "settings";

const TABS: { tab: Tab; name: string; href: string }[] = [
  { tab: "progress", name: "Progress", href: "/profile" },
  { tab: "preferences", name: "Preferences", href: "/profile/preferences" },
  { tab: "settings", name: "Settings", href: "/profile/settings" },
];

// A topic family's colour by role (tokens.css): the design's T, L, M, S and D are tint,
// top, left, right and line.
export const topicVar = (
  topic: Topic | "review",
  role: "tint" | "top" | "left" | "right" | "line",
) => `var(--${topic}-${role})`;

// The design's block in a topic family's three tones; decorative.
export function Cube({
  family,
  className,
}: {
  family: Topic | "review";
  className: string;
}) {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className={className}>
      <path d="M20 6 32 12 20 18 8 12z" fill={topicVar(family, "top")} />
      <path d="M8 12 20 18v14L8 26z" fill={topicVar(family, "left")} />
      <path d="M20 18 32 12v14L20 32z" fill={topicVar(family, "right")} />
    </svg>
  );
}

// Profile's three tabs (owner, 2026-12-03): the header (initial, name, then @username,
// level and how many topics) and the segmented control under it. Wide screens keep the
// sidebar; phones reach Profile from a header and leave by Back.
export function ProfileFrame({
  current,
  firstName,
  username,
  chosen,
  action,
  children,
}: {
  current: Tab;
  firstName: string | null;
  username: string;
  chosen: Preferences;
  // Beside the name: Progress's "Edit goals and topics".
  action?: ReactNode;
  children: ReactNode;
}) {
  const topics = chosen.topics.length;
  return (
    <main className="px-4 pt-6 pb-24 lg:pt-10 lg:pr-8 lg:pb-[72px] lg:pl-[14.5rem]">
      <div className="hidden lg:block">
        <TabBar current="profile" firstName={firstName} />
      </div>
      <div className="mx-auto flex max-w-[1120px] flex-col gap-6 lg:gap-7">
        <Link
          href="/"
          aria-label="Back to your feed"
          className="flex size-10 items-center justify-center rounded-full border border-hairline bg-page lg:hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <header className="flex flex-wrap items-center gap-4 lg:gap-5">
          <span
            aria-hidden="true"
            className="flex size-16 shrink-0 items-center justify-center rounded-full bg-(--distributed-systems-tint) text-[28px] font-bold text-(--distributed-systems-right) lg:size-20 lg:text-[34px]"
          >
            {(firstName ?? username).charAt(0).toUpperCase()}
          </span>
          <div className="min-w-[200px] flex-1">
            <h1 className="text-[32px] leading-[1.05] font-bold tracking-[-0.03em] lg:text-[40px]">
              {firstName ?? `@${username}`}
            </h1>
            <p className="mt-1.5 text-base text-ink-muted">
              @{username} · {LEVEL_NAMES[chosen.level]} · {topics}{" "}
              {topics === 1 ? "topic" : "topics"}
            </p>
          </div>
          {action}
        </header>
        <nav
          aria-label="Profile sections"
          className="flex flex-wrap gap-1 self-start rounded-[14px] bg-well p-1"
        >
          {TABS.map((tab) => (
            <Link
              key={tab.tab}
              href={tab.href}
              aria-current={tab.tab === current ? "page" : undefined}
              className={`flex h-11 items-center rounded-[10px] px-4 text-[15px] lg:px-5 ${tab.tab === current ? "bg-lift font-semibold text-ink shadow-card" : "font-medium text-ink-soft hover:text-ink"}`}
            >
              {tab.name}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </main>
  );
}
