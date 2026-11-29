# 0061. Web Home redesign: no right-hand column; its tiles beside the row and under it

- Status: PROPOSED
- Date: 2026-11-29
- Supersedes: none (amends ADR-0019's right-hand column at `lg` and up)
- Superseded by: none

## Context

ADR-0019 (ACCEPTED) set the web Home layout, with:

> - a right-hand column: streak, your path, cards fading, tonight's battle.
>
> - a `ComingLater` column appears at `lg`;

On 2026-11-29 the owner supplied a redesigned web Home (design "Web · Home, redesigned", W09b) and asked for Home to match it, keeping the path and review cards' designs. The owner then asked for the path, daily challenge and coming-later tiles as square cards to the right of the row, for the wide article card to match the review card's height, and answered two questions: no "Remind me" on the battle tile, and "Picked for you" on unread articles.

## Options

### A. The redesign (the owner's instruction)

- At `lg` and up, "Up next for you" with a counter, arrows and dots over ADR-0019's sideways row; wide horizontal article cards; the path, daily challenge and "Coming later · Tonight's battle" tiles as squares beside the row; Continue reading and the review tile under both. No right-hand column.
- Pros: what the owner designed; the column's content is all still on Home.
- Cons: none found.
- Cost to reverse: low (layout only).

### B. Keep ADR-0019's column

- Cons: the owner chose against it.

## Recommendation (not a decision)

**A**, because the owner chose it.

## Consequences

- `ComingLater.tsx` becomes `HomeTiles.tsx` (the tiles and the review tile); `page.tsx` has no `aside`.
- The daily challenge leaves the row and starts from its tile (the same `startDailyAction`).
- ADR-0019's other rules stand: one card at a time sideways, the sidebar, the greeting.
- The battle tile stays a greyed placeholder with no action until battles there exist.

## Open questions

- None.
