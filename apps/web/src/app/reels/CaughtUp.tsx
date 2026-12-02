"use client";

import { ReelRelatedResponse } from "@interval/api-client";
import type { ReelRelatedArticle } from "@interval/api-client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { readHref } from "../../server/outbound";
import { liveHref } from "../play/live/href";
import { startSprintAction } from "../quiz/actions";
import { Card } from "../ui/Card";

type Related =
  { at: "waiting" } | { at: "ready"; articles: ReelRelatedArticle[] };

// The feed's last card (owner, 2026-12-02): every reel of this visit is seen. Ways on:
// a sprint (its picker puts the concepts just explored first), a live 1v1, and up to
// three articles on what was watched, asked for once the card is in view, after the
// visit's last views are in (leaving the last reel sends its own). None (a guest, nothing tagged, or a failed read): the
// reading section is left out.
export function CaughtUp({
  session,
  active,
  viewsSent,
}: {
  session: string;
  active: boolean;
  viewsSent: () => Promise<unknown>;
}) {
  const [related, setRelated] = useState<Related>({ at: "waiting" });
  const waiting = related.at === "waiting";

  useEffect(() => {
    if (!active || !waiting) return;
    let gone = false;
    viewsSent()
      .then(() =>
        fetch(`/api/reels/related?session=${encodeURIComponent(session)}`),
      )
      .then(async (res) => {
        if (!res.ok)
          throw new Error(`/api/reels/related: HTTP ${String(res.status)}`);
        return ReelRelatedResponse.parse(await res.json());
      })
      .then(
        ({ articles }) => {
          if (!gone) setRelated({ at: "ready", articles });
        },
        (e: unknown) => {
          console.error("reels related", e);
          if (!gone) setRelated({ at: "ready", articles: [] });
        },
      );
    return () => {
      gone = true;
    };
  }, [active, waiting, session, viewsSent]);

  return (
    <article
      aria-labelledby="caught-up"
      className="flex h-full items-center justify-center px-4"
    >
      <Card className="w-full max-w-[380px] overflow-hidden">
        <div
          className="flex flex-col items-center gap-2 px-5 pt-7 pb-5 text-center"
          style={{
            background:
              "linear-gradient(160deg, var(--review-left), var(--review-right))",
          }}
        >
          <span
            aria-hidden="true"
            className="flex size-12 items-center justify-center rounded-full bg-card text-go shadow-sm"
          >
            <Icon path="M5 12.5l4.5 4.5L19 7.5" />
          </span>
          <h2
            id="caught-up"
            className="text-[22px] leading-tight font-bold tracking-[-0.02em]"
          >
            You&apos;re caught up
          </h2>
          <p className="text-sm text-ink-soft">
            That&apos;s every reel for now. Keep it going:
          </p>
        </div>
        <div className="flex flex-col gap-2.5 p-4">
          <form action={startSprintAction}>
            <button type="submit" className={WAY}>
              <WayIcon path="M13 2 4 14h7l-1 8 9-12h-7z" />
              <WayText
                title="Test your knowledge"
                line="A quick sprint, starting with concepts you've explored"
              />
            </button>
          </form>
          <Link href={liveHref("fastest_finger")} className={WAY}>
            <WayIcon path="M4 4l9 9M20 4l-9 9M5 14l5 5M19 14l-5 5M7 17l-3 3M17 17l3 3" />
            <WayText
              title="Battle others"
              line="A live 1v1: first right answer takes the round"
            />
          </Link>
          {related.at === "waiting" ? (
            <div role="status" className="mt-2 flex flex-col gap-2">
              <span className="sr-only">Finding related reading</span>
              <div
                aria-hidden="true"
                className="h-4 w-28 rounded bg-well motion-safe:animate-pulse"
              />
              <div
                aria-hidden="true"
                className="h-14 rounded-xl bg-well motion-safe:animate-pulse"
              />
            </div>
          ) : related.articles.length > 0 ? (
            <section aria-labelledby="caught-up-reading" className="mt-2">
              <h3
                id="caught-up-reading"
                className="px-1 pb-1.5 text-[13px] font-semibold text-ink-muted"
              >
                Read related articles
              </h3>
              <ul className="flex flex-col divide-y divide-hairline rounded-xl border border-hairline">
                {related.articles.map((a) => (
                  <li key={a.itemId}>
                    <Link
                      href={readHref({ itemId: a.itemId, from: "reels" })}
                      className="flex items-center gap-3 px-3 py-2.5 hover:bg-well focus-visible:outline-2 focus-visible:outline-select"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-sm leading-snug font-semibold">
                          {a.title}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-ink-muted">
                          {a.sourceName}
                          {a.minutes === null
                            ? ""
                            : ` · ${String(a.minutes)} min`}
                        </span>
                      </span>
                      <Icon path="M9 6l6 6-6 6" small />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </Card>
    </article>
  );
}

const WAY =
  "flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-hairline bg-page px-3.5 py-3 text-left hover:bg-well focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-select";

function WayIcon({ path }: { path: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--review-tint) text-(--review-line)"
    >
      <Icon path={path} />
    </span>
  );
}

function WayText({ title, line }: { title: string; line: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] leading-tight font-semibold">
        {title}
      </span>
      <span className="mt-0.5 block text-xs text-ink-muted">{line}</span>
    </span>
  );
}

function Icon({ path, small }: { path: string; small?: boolean }): ReactNode {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={small === true ? "size-4 shrink-0 text-ink-muted" : "size-5"}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}
