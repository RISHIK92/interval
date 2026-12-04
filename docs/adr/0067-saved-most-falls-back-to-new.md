# 0067. "Saved most this week" falls back to "New this week"

- Status: PROPOSED
- Date: 2026-12-04
- Supersedes: none (amends ADR-0046's "Saved most this week" paragraph; answers Q-WD-03)
- Superseded by: none

## Context

ADR-0046 (ACCEPTED) built Explore's "Saved most this week" on Q-WD-03's recommendation, pending the owner: "An item appears only once at least 5 distinct users saved it in the last 7 days; items the user read or hid are left out; the heading always says 'Saved most this week'. Tabs: Everyone …, Spaces (the user's followed topics), New (items published in the last 7 days)."

With a handful of users no item ever reaches 5 savers, so the card is always empty (owner report, 2026-12-04). Q-WD-03 has no recorded answer.

The rules the card must keep:

- §5C ranks the feed "not by popularity"; C-28 and ADR-0046 allow popularity on Explore only as a labelled browse list.
- Q-WD-03's recommendation: the label never presents the list as something it isn't.
- ADR-0046's exclusions: items the user read or hid, hidden sources, broken links, switched-off sources.

## Options

### A. Keep the 5-saver rule; when nothing qualifies, show the week's newest items as "New this week" (the owner's answer)

- Pros: the card is never empty while there is new reading; the popularity rule stays honest; the heading never claims popularity for items that didn't earn it.
- Cons: until the user base grows, the card is mostly a "new this week" list.
- Cost to reverse: low. One adapter branch and the card's heading.

### B. Lower the threshold (for example, 2 savers)

- Pros: a real popularity list sooner.
- Cons: with few users, one or two people's saves become "saved most"; easy to game and not meaningful.
- Cost to reverse: low.

### C. Hide the card until something qualifies

- Pros: nothing misleading shown.
- Cons: the design's card disappears for most users today.
- Cost to reverse: low.

## Recommendation (not a decision)

**A**, the owner's answer (2026-12-04, chosen from these options in a working session). It records Q-WD-03's answer and amends ADR-0046's "Saved most this week" paragraph as follows:

- **Q-WD-03 answered:** an item is listed as saved most only once at least 5 distinct users saved it in the last 7 days; items the user read or hid are left out.
- **Fallback:** when no item qualifies for the chosen tab, the card lists the newest items added in the last 7 days instead, at most 5, newest first, with the same exclusions (items the user read or hid, hidden sources, broken links, switched-off sources, duplicates) and the tab's scope (Spaces: the user's followed topics).
- **"Added this week"** is one definition for both the New tab and the fallback: the item's publication date, or its fetch date when the feed gave none, within the last 7 days and not in the future. An item without a publication date still counts as new in the week it arrived.
- **Heading:** "Saved most this week" only for qualifying items; "New this week" for the fallback, with a note saying nothing was saved by 5 people. The card never calls fallback items saved most.
- **Empty:** when nothing was added this week either, the card says so.

What would change it: a user base where items regularly reach 5 savers (then the fallback is rarely seen, and nothing needs to change), or the owner preferring C.

## Consequences

- **Web:** `Explore.savedMost` returns which list it is (`saved_most` or `newest`) with its items; the Explore page's card picks its heading and note from that.
- **Docs:** Q-WD-03 is answered by this ADR once accepted; docs/conflicts.md's C-28 note ("pending the owner") can then point here.
- **No DB change.**

## Open questions

- Should "Engineers" (the design's first tab) wait for a role (Q-WD-26), or stay "Everyone"? Unchanged from ADR-0046.
