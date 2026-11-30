# 0061. Web Home as a deck: no right-hand column; the tiles beside the deck

- Status: PROPOSED
- Date: 2026-11-29
- Supersedes: none (amends ADR-0019's right-hand column at `lg` and up)
- Superseded by: none

## Context

ADR-0019 (ACCEPTED) set the web Home layout, with:

> - a right-hand column: streak, your path, cards fading, tonight's battle.
>
> - a `ComingLater` column appears at `lg`;

On 2026-11-29 the owner supplied a redesigned web Home (design "Web · Home, redesigned", W09b), then replaced it the same day with "Web · Home, the deck" (W09c), keeping the path and review cards' designs. The owner answered: the deck holds every feed card; no "Remind me" on the battle tile (no battle reminder exists); "Picked for you" on unread articles (removed again by the owner on 2026-11-30: an unread article shows no state chip).

## Options

### A. The deck (the owner's design)

- "Up next for you" with "N of M" and arrows over a deck: the current card upright in front, its neighbours fanned and tilted behind it (inert; clicking one brings it forward). Flip by the arrows, a drag or swipe, ← → (Home, End), or a sideways wheel.
- No tab strip or dots under the deck (the design's strip was removed by the owner the same day); the hint "Drag, swipe or use ← → to flip" stays for screen readers.
- Article cards are the vertical ticket (cover on top). The path and review cards keep their designs.
- The path, daily challenge and "Coming later · Tonight's battle" tiles in a column beside the deck; Continue reading (View all, Continue, ×) and the review tile under it. No right-hand column.
- Pros: what the owner designed; the column's content is all still on Home.
- Cons: a vertical mouse wheel over the deck scrolls the page instead of flipping one card (it did on the old row, owner 2026-10-26); a sideways wheel or trackpad swipe flips.
- Cost to reverse: low (layout only).

### B. Keep ADR-0019's column

- Cons: the owner chose against it.

## Recommendation (not a decision)

**A**, because the owner chose it.

## Consequences

- `FeedRow` becomes `FeedDeck`; `ComingLater.tsx` becomes `HomeTiles.tsx`; `page.tsx` has no `aside`.
- The daily challenge leaves the feed and starts from its tile (the same `startDailyAction`).
- ADR-0019's other rules stand: one card at a time (now as a deck, not a scroll-snapped row), the sidebar, the greeting.
- The battle tile stays a greyed placeholder with no action until battles there exist.

## Open questions

- None.
