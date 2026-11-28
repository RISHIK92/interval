import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ReviewCard } from "./ReviewCard";

// P2-W9-S06: the review card says why it's here (§5B): each due concept and when it
// was last recalled, as quiz tiles, two at most (owner, 2026-10-30), then a count.
const due = (...days: (number | null)[]) =>
  days.map((daysSince, i) => ({ name: `C${String(i + 1)}`, daysSince }));
const words = (list: ReturnType<typeof due>) =>
  renderToStaticMarkup(<ReviewCard due={list} />).replace(/<[^>]+>/g, "|");

test("each due concept says when it was last recalled", () => {
  const w = words(due(0, 1));
  expect(w).toContain("|C1||last recalled today|");
  expect(w).toContain("|C2||last recalled yesterday|");
  expect(words(due(6))).toContain("|C1||last recalled 6 days ago|");
  // Numbered like a quiz's questions (owner, 2026-10-30), not question marks.
  expect(w).toMatch(/\|1\|+C1\|.*\|2\|+C2\|/);
  expect(w).not.toContain("|?|");
  expect(words(due(null))).toContain("|C1||not recalled yet|");
  expect(w).toContain("Due for review: can you still recall these?");
  expect(words(due(2))).toContain("can you still recall this?");
});

test("two are named, then the rest are counted", () => {
  const w = words(due(1, 1, 1, 1, 1));
  expect(w).toContain("C2");
  expect(w).not.toContain("C3");
  expect(w).toContain("and 3 more");
  expect(words(due(1, 1))).not.toContain("more");
});

// Owner (2026-10-30, 2026-11-28): the card leads with a Review-coloured quiz stage (the
// deck of question cards), decorative only.
test("the card leads with a Review-coloured stage, hidden from screen readers", () => {
  const html = renderToStaticMarkup(<ReviewCard due={due(1)} />);
  expect(html).toMatch(/<div aria-hidden="true"[^>]*var\(--review-left\)/);
  expect(html.indexOf('aria-hidden="true"')).toBeLessThan(html.indexOf("<h2"));
});
