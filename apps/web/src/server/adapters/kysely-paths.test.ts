import { randomUUID } from "node:crypto";
import type { DB } from "@interval/db";
import { sql, type Transaction } from "kysely";
import { afterAll, expect, test } from "vitest";
import { createDb } from "./kysely";
import { kyselyPaths } from "./kysely-paths";
import { kyselyProgress } from "./kysely-progress";

// Following topic paths (§5F, Q-P2-27, P2-W10-S03).
const connectionString = process.env["DATABASE_URL"];
if (connectionString === undefined) {
  throw new Error("DATABASE_URL is not set; copy .env.example to .env");
}
const db = createDb(connectionString);

afterAll(async () => {
  await db.destroy();
});

class Rollback extends Error {}

type Seeded = {
  userId: string;
  live: string;
  other: string;
  draft: string;
  // ADR-0058: a reading is a whole article: A1 and B1 in the first source, A2 and B2
  // in the other.
  items: string[];
  otherSource: string;
};

// An article of `minutes` reading minutes (item_minutes counts 230 words a minute),
// tagged with `concept` when given.
async function article(
  trx: Transaction<DB>,
  sourceId: string,
  title: string,
  minutes: number,
  options: { frameable?: boolean; broken?: boolean; concept?: string } = {},
): Promise<string> {
  const item = await trx
    .insertInto("content_item")
    .values({
      source_id: sourceId,
      guid: randomUUID(),
      canonical_url: `https://follow.example.test/${randomUUID()}`,
      title,
      frameable: options.frameable ?? false,
      link_broken_at: options.broken === true ? sql<Date>`now()` : null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await trx
    .insertInto("content_item_section")
    .values({ content_item_id: item.id, ordinal: 0, word_count: minutes * 230 })
    .execute();
  if (options.concept !== undefined) await tag(trx, item.id, options.concept);
  return item.id;
}

async function tag(
  trx: Transaction<DB>,
  itemId: string,
  conceptId: string,
): Promise<void> {
  await trx
    .insertInto("item_tagging")
    .values({
      content_item_id: itemId,
      difficulty: "beginner",
      model: "m",
      prompt_version: 1,
    })
    .onConflict((oc) => oc.column("content_item_id").doNothing())
    .execute();
  await trx
    .insertInto("item_concept")
    .values({ content_item_id: itemId, concept_id: conceptId })
    .execute();
}

async function makePath(
  trx: Transaction<DB>,
  name: string,
  status: "draft" | "live" | "retired",
  sections: string[][],
): Promise<string> {
  const path = await trx
    .insertInto("path")
    .values({
      name,
      why: `${name}, why.`,
      model: "m",
      prompt_version: 1,
      status,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  for (const [ordinal, items] of sections.entries()) {
    const section = await trx
      .insertInto("path_section")
      .values({ path_id: path.id, ordinal: ordinal * 10 })
      .returning("id")
      .executeTakeFirstOrThrow();
    const concept = await trx
      .selectFrom("concept")
      .select("id")
      .where("name", "=", `Concept ${String(ordinal + 1)}`)
      .orderBy("id", "desc")
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("path_section_concept")
      .values({ section_id: section.id, concept_id: concept.id })
      .execute();
    await trx
      .insertInto("path_session")
      .values(
        items.map((content_item_id, i) => ({
          section_id: section.id,
          ordinal: i,
          content_item_id,
        })),
      )
      .execute();
  }
  return path.id;
}

async function inRollback(
  body: (trx: Transaction<DB>, seeded: Seeded) => Promise<void>,
): Promise<void> {
  await expect(
    db.transaction().execute(async (trx) => {
      const sources = await trx
        .insertInto("source")
        .values(
          [1, 2].map((n) => ({
            name: `follow-${String(n)}-${randomUUID()}`,
            feed_url: `https://follow.example.test/${randomUUID()}.xml`,
            rights_profile: "full_text_internal" as const,
          })),
        )
        .returning("id")
        .execute();
      const [one, two] = sources;
      if (!one || !two) throw new Error("seed");
      const items = [
        await article(trx, one.id, "A1", 3, { frameable: true }),
        await article(trx, one.id, "B1", 4, { frameable: true }),
        await article(trx, two.id, "A2", 3),
        await article(trx, two.id, "B2", 4),
      ];
      await trx
        .insertInto("concept")
        .values(
          [1, 2].map((n) => ({
            slug: `concept-${String(n)}-${randomUUID()}`,
            name: `Concept ${String(n)}`,
            topic: "distributed-systems",
          })),
        )
        .execute();
      const [m1, m2, m3, m4] = items;
      if (!m1 || !m2 || !m3 || !m4) throw new Error("seed");
      const live = await makePath(trx, "Replication", "live", [
        [m1, m3],
        [m2, m4],
      ]);
      const other = await makePath(trx, "Caching", "live", [[m2], [m4]]);
      const draft = await makePath(trx, "Draft", "draft", [[m1], [m2]]);
      const code = await trx
        .insertInto("invite_code")
        .values({
          code: `PATH${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
          beta_group: "student",
          max_uses: 1,
          expires_at: sql<Date>`now() + interval '1 day'`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const userId = randomUUID();
      await trx
        .insertInto("app_user")
        .values({
          id: userId,
          name: "n",
          email: `${userId}@example.test`,
          beta_group: "student",
          invite_code_id: code.id,
        })
        .execute();
      await body(trx, {
        userId,
        live,
        other,
        draft,
        items,
        otherSource: two.id,
      });
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
}

test("live paths are listed with their size and the user's status", async () => {
  await inRollback(async (trx, { userId, live, other, draft }) => {
    const paths = kyselyPaths(trx);
    const listed = (await paths.live(userId)).filter((p) =>
      [live, other, draft].includes(p.pathId),
    );
    expect(listed.map((p) => p.pathId).sort()).toEqual([live, other].sort());
    const replication = listed.find((p) => p.pathId === live);
    expect(replication).toMatchObject({
      name: "Replication",
      sections: 2,
      readings: 4,
      minutes: 3 + 3 + 4 + 4,
      mine: null,
      progress: null,
    });
  });
});

// ADR-0066: any number of paths are active at once; a start pauses none.
test("starting a path makes it active and leaves the others active", async () => {
  await inRollback(async (trx, { userId, live, other, draft }) => {
    const paths = kyselyPaths(trx);
    expect(await paths.start(userId, live)).toEqual({ firstTime: true });
    expect(await paths.start(userId, live)).toEqual({ firstTime: false });
    expect(await paths.start(userId, other)).toEqual({ firstTime: true });
    const mine = () =>
      paths
        .live(userId)
        .then((all) => Object.fromEntries(all.map((p) => [p.pathId, p.mine])));
    expect(await mine()).toMatchObject({ [live]: "active", [other]: "active" });
    // Pause stays the user's: one paused, the other still active, and a resume
    // makes it active again.
    await paths.pause(userId, live);
    expect(await mine()).toMatchObject({ [live]: "paused", [other]: "active" });
    expect(await paths.start(userId, live)).toEqual({ firstTime: true });
    expect(await mine()).toMatchObject({ [live]: "active", [other]: "active" });
    expect(await paths.start(userId, draft)).toBeNull();
  });
});

test("the timeline ticks completed readings and opens only the first section", async () => {
  await inRollback(async (trx, { userId, live, items }) => {
    const [m1] = items;
    if (!m1) throw new Error("seed");
    await trx
      .insertInto("user_article_finished")
      .values({ user_id: userId, content_item_id: m1, method: "mark_done" })
      .execute();
    const timeline = await kyselyPaths(trx).path(userId, live);
    expect(timeline).toMatchObject({
      name: "Replication",
      retired: false,
      mine: null,
    });
    expect(timeline?.sections.map((s) => s.open)).toEqual([true, false]);
    expect(timeline?.sections[0]?.concepts).toEqual(["Concept 1"]);
    expect(
      timeline?.sections[0]?.readings.map((r) => [r.articleTitle, r.finished]),
    ).toEqual([
      ["A1", true],
      ["A2", false],
    ]);
    expect(timeline?.sections[0]?.readings[0]).toMatchObject({
      itemId: m1,
      minutes: 3,
      frameable: true,
      linkBroken: false,
    });
  });
});

// An article twice in a section counts once there (a backstop to the worker's
// dedupe), though another section may teach it again.
test("an article counts once per section in a path's readings and minutes", async () => {
  await inRollback(async (trx, { userId, items }) => {
    const [a1, , a2] = items;
    if (a1 === undefined || a2 === undefined) throw new Error("seed");
    const twice = await makePath(trx, "Twice", "live", [[a1, a1, a2], [a1]]);
    const listed = (await kyselyPaths(trx).live(userId)).find(
      (p) => p.pathId === twice,
    );
    expect(listed).toMatchObject({ readings: 3, minutes: 3 + 3 + 3 });
  });
});

test("readings whose rights changed are left out (ING-2)", async () => {
  await inRollback(async (trx, { userId, live, otherSource }) => {
    await sql`set local session_replication_role = replica`.execute(trx);
    await trx
      .updateTable("source")
      .set({ rights_profile: "metadata_only" })
      .where("id", "=", otherSource)
      .execute();
    await sql`set local session_replication_role = origin`.execute(trx);
    // The list counts what the timeline shows (ING-2): A1 (3 min) and B1 (4 min).
    const listed = (await kyselyPaths(trx).live(userId)).find(
      (p) => p.pathId === live,
    );
    expect(listed).toMatchObject({ readings: 2, minutes: 3 + 4 });
    const timeline = await kyselyPaths(trx).path(userId, live);
    expect(
      timeline?.sections.map((s) => s.readings.map((r) => r.articleTitle)),
    ).toEqual([["A1"], ["B1"]]);
  });
});

test("a draft isn't readable; a retired path stays, read-only, for those who follow it", async () => {
  await inRollback(async (trx, { userId, live, draft }) => {
    const paths = kyselyPaths(trx);
    expect(await paths.path(userId, draft)).toBeNull();
    await paths.start(userId, live);
    // As the admin's Retire does (owner, 2026-10-28): retired, followers paused.
    await trx
      .updateTable("path")
      .set({ status: "retired" })
      .where("id", "=", live)
      .execute();
    await trx
      .updateTable("user_path")
      .set({ status: "paused" })
      .where("path_id", "=", live)
      .execute();
    expect(await paths.path(userId, live)).toMatchObject({
      retired: true,
      mine: "paused",
    });
    expect(await paths.path("someone-else", live)).toBeNull();
    // In the follower's list, marked retired; not in anyone else's.
    expect(
      (await paths.live(userId)).find((p) => p.pathId === live),
    ).toMatchObject({ retired: true, mine: "paused" });
    expect(
      (await paths.live("someone-else")).some((p) => p.pathId === live),
    ).toBe(false);
    // And it can't be resumed.
    expect(await paths.start(userId, live)).toBeNull();
  });
});

// P2-W10-S05 (C-25, Q-P2-23): edits to the user's own copy; the approved path never
// changes.
async function sectionsOf(
  trx: Transaction<DB>,
  userId: string,
  pathId: string,
): Promise<[string, string]> {
  const timeline = await kyselyPaths(trx).path(userId, pathId);
  const [one, two] = timeline?.sections ?? [];
  if (!one || !two) throw new Error("seed");
  return [one.sectionId, two.sectionId];
}

test("pause pauses the active path once", async () => {
  await inRollback(async (trx, { userId, live }) => {
    const paths = kyselyPaths(trx);
    expect(await paths.pause(userId, live)).toBe(false);
    await paths.start(userId, live);
    expect(await paths.pause(userId, live)).toBe(true);
    expect(await paths.pause(userId, live)).toBe(false);
    expect((await paths.path(userId, live))?.mine).toBe("paused");
  });
});

test("moving a section reorders the user's copy, flags it, and leaves the approved path", async () => {
  await inRollback(async (trx, { userId, live }) => {
    const paths = kyselyPaths(trx);
    const [one, two] = await sectionsOf(trx, userId, live);
    // Not on a path the user doesn't follow.
    expect(await paths.moveSection(userId, two, "up")).toBeNull();
    await paths.start(userId, live);
    expect(await paths.moveSection(userId, one, "up")).toBeNull();
    expect(await paths.moveSection(userId, two, "up")).toBe(live);
    // The deferred place constraint holds at what would be the commit.
    await sql`set constraints all immediate`.execute(trx);
    await sql`set constraints all deferred`.execute(trx);
    const timeline = await paths.path(userId, live);
    expect(timeline?.sections.map((s) => [s.concepts, s.warning])).toEqual([
      [["Concept 2"], ["Concept 1"]],
      [["Concept 1"], null],
    ]);
    // First now, so open; the one moved down waits for it.
    expect(timeline?.sections.map((s) => s.open)).toEqual([true, false]);
    expect(
      (
        await trx
          .selectFrom("path_section")
          .select(["id", "ordinal"])
          .where("path_id", "=", live)
          .orderBy("ordinal")
          .execute()
      ).map((r) => r.id),
    ).toEqual([one, two]);
    // And back, which is in order again.
    expect(await paths.moveSection(userId, two, "down")).toBe(live);
    expect(
      (await paths.path(userId, live))?.sections.map((s) => s.warning),
    ).toEqual([null, null]);
    // Someone else's view of the path is the approved one.
    expect(await paths.moveSection("someone-else", two, "up")).toBeNull();
  });
});

test("a skip opens the next section with no credit; an unskip brings its checkpoint back", async () => {
  await inRollback(async (trx, { userId, live }) => {
    const paths = kyselyPaths(trx);
    const [one, two] = await sectionsOf(trx, userId, live);
    await paths.start(userId, live);
    expect(await paths.skipSection(userId, one)).toBe(live);
    expect(await paths.skipSection(userId, one)).toBeNull();
    let timeline = await paths.path(userId, live);
    expect(
      timeline?.sections.map((s) => [s.skipped, s.open, s.checkpoint]),
    ).toEqual([
      [true, true, "skipped"],
      [false, true, "reading"],
    ]);
    expect(
      await trx
        .selectFrom("concept_mastery")
        .select("concept_id")
        .where("user_id", "=", userId)
        .execute(),
    ).toEqual([]);
    expect(await paths.unskipSection(userId, one)).toBe(live);
    expect(await paths.unskipSection(userId, one)).toBeNull();
    timeline = await paths.path(userId, live);
    // The checkpoint is back; the next section stays open (owner, 2026-10-28).
    expect(
      timeline?.sections.map((s) => [s.skipped, s.open, s.checkpoint]),
    ).toEqual([
      [false, true, "reading"],
      [false, true, "reading"],
    ]);
    expect(await paths.skipSection(userId, one)).toBe(live);
    expect(await paths.unskipSection(userId, two)).toBeNull();
  });
});

test("a session swaps for another article on its concepts, and falls back when that goes", async () => {
  await inRollback(async (trx, { userId, live, items }) => {
    const paths = kyselyPaths(trx);
    const [one] = await sectionsOf(trx, userId, live);
    const [m1, , m3] = items;
    if (!m1 || !m3) throw new Error("seed");
    await paths.start(userId, live);
    const source = await trx
      .selectFrom("content_item")
      .select("source_id")
      .where("id", "=", m1)
      .executeTakeFirstOrThrow();
    const concepts = await trx
      .selectFrom("path_section_concept as pc")
      .innerJoin("path_section as s", "s.id", "pc.section_id")
      .select(["pc.concept_id", "s.ordinal"])
      .where("s.path_id", "=", live)
      .orderBy("s.ordinal")
      .execute();
    const [c1, c2] = concepts.map((c) => c.concept_id);
    if (!c1 || !c2) throw new Error("seed");
    // On Concept 1, on Concept 2, and on Concept 1 behind a broken link.
    const onC1 = await article(trx, source.source_id, "Swap 0", 5, {
      concept: c1,
    });
    const onC2 = await article(trx, source.source_id, "Swap 1", 5, {
      concept: c2,
    });
    await article(trx, source.source_id, "Swap 2", 5, {
      concept: c1,
      broken: true,
    });
    // The approved session's own article is on Concept 1 too.
    await tag(trx, m1, c1);
    const offered = await paths.alternatives(userId, one, 0);
    expect(offered.map((o) => o.itemId)).toEqual([onC1]);
    expect(offered[0]).toMatchObject({ articleTitle: "Swap 0", minutes: 5 });
    expect(await paths.swapSession(userId, one, 0, onC2)).toBeNull();
    expect(await paths.swapSession(userId, one, 0, onC1)).toBe(live);
    // ADR-0058: the swap names the article alone.
    expect(
      await trx
        .selectFrom("user_path_session")
        .select("content_item_id")
        .where("user_id", "=", userId)
        .execute(),
    ).toEqual([{ content_item_id: onC1 }]);
    const titles = async () =>
      (await paths.path(userId, live))?.sections[0]?.readings.map((r) => [
        r.ordinal,
        r.articleTitle,
      ]);
    expect(await titles()).toEqual([
      [0, "Swap 0"],
      [1, "A2"],
    ]);
    // The approved article is offered first, untagged or not, to swap back.
    await trx
      .deleteFrom("item_concept")
      .where("content_item_id", "=", m1)
      .execute();
    expect((await paths.alternatives(userId, one, 0))[0]?.itemId).toBe(m1);
    expect(await paths.swapSession(userId, one, 0, m1)).toBe(live);
    expect(
      await trx
        .selectFrom("user_path_session")
        .select("content_item_id")
        .where("user_id", "=", userId)
        .execute(),
    ).toEqual([]);
    expect(await titles()).toEqual([
      [0, "A1"],
      [1, "A2"],
    ]);
    // Its rights lowered, a swapped article gives way to the approved one (ING-2),
    // and comes back with them.
    expect(await paths.swapSession(userId, one, 0, onC1)).toBe(live);
    const own = await trx
      .insertInto("source")
      .values({
        name: `follow-swap-${randomUUID()}`,
        feed_url: `https://follow.example.test/${randomUUID()}.xml`,
        rights_profile: "full_text_internal",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await trx
      .updateTable("content_item")
      .set({ source_id: own.id })
      .where("id", "=", onC1)
      .execute();
    const rights = async (to: "metadata_only" | "full_text_internal") => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await trx
        .updateTable("source")
        .set({ rights_profile: to })
        .where("id", "=", own.id)
        .execute();
      await sql`set local session_replication_role = origin`.execute(trx);
    };
    await rights("metadata_only");
    expect(await titles()).toEqual([
      [0, "A1"],
      [1, "A2"],
    ]);
    await rights("full_text_internal");
    expect(await titles()).toEqual([
      [0, "Swap 0"],
      [1, "A2"],
    ]);
    // A completed reading isn't swapped.
    await trx
      .insertInto("user_article_finished")
      .values({ user_id: userId, content_item_id: m3, method: "mark_done" })
      .execute();
    expect(await paths.alternatives(userId, one, 1)).toEqual([]);
    // Its article deleted, the session is the approved one again.
    await trx.deleteFrom("content_item").where("id", "=", onC1).execute();
    expect(await titles()).toEqual([
      [0, "A1"],
      [1, "A2"],
    ]);
  });
});

// P2-W10-S06 (REC-1, Q-P2-27): the active path's next step, for the feed.
test("next is the first unfinished reading of the active path, then its checkpoint", async () => {
  await inRollback(async (trx, { userId, live, items }) => {
    const paths = kyselyPaths(trx);
    const [one] = await sectionsOf(trx, userId, live);
    const [m1, , m3] = items;
    if (!m1 || !m3) throw new Error("seed");
    expect(await paths.next(userId)).toBeNull();
    await paths.start(userId, live);
    expect(await paths.next(userId)).toMatchObject({
      kind: "reading",
      pathId: live,
      pathName: "Replication",
      concepts: ["Concept 1"],
      reading: { itemId: m1 },
      n: 1,
      of: 2,
    });
    await trx
      .insertInto("user_article_finished")
      .values({ user_id: userId, content_item_id: m1, method: "mark_done" })
      .execute();
    expect(await paths.next(userId)).toMatchObject({
      reading: { itemId: m3 },
      n: 2,
    });
    // Readings done but no live question: no checkpoint to offer, so nothing.
    await trx
      .insertInto("user_article_finished")
      .values({ user_id: userId, content_item_id: m3, method: "mark_done" })
      .execute();
    expect(await paths.next(userId)).toBeNull();
    // Skipped, the next section's first reading is next.
    await paths.skipSection(userId, one);
    expect(await paths.next(userId)).toMatchObject({
      kind: "reading",
      concepts: ["Concept 2"],
      reading: { articleTitle: "B1" },
      n: 1,
    });
    // A paused path has no next step in the feed.
    await paths.pause(userId, live);
    expect(await paths.next(userId)).toBeNull();
  });
});

// ADR-0066: with several active paths, the feed's card is the one last worked on.
test("next follows the active path last worked on", async () => {
  await inRollback(async (trx, { userId, live, other }) => {
    const paths = kyselyPaths(trx);
    await paths.start(userId, live);
    await paths.start(userId, other);
    const workedOn = (pathId: string, ago: string) =>
      trx
        .updateTable("user_path")
        .set({ updated_at: sql<Date>`now() - ${ago}::interval` })
        .where("user_id", "=", userId)
        .where("path_id", "=", pathId)
        .execute();
    await workedOn(live, "1 hour");
    await workedOn(other, "2 hours");
    expect(await paths.next(userId)).toMatchObject({ pathId: live });
    await workedOn(live, "3 hours");
    expect(await paths.next(userId)).toMatchObject({ pathId: other });
    // A paused path is never the card, however recent.
    await paths.pause(userId, other);
    await workedOn(other, "0 seconds");
    expect(await paths.next(userId)).toMatchObject({ pathId: live });
  });
});

// ADR-0066 (owner, 2026-12-03): a last-worked-on path with nothing left to do no
// longer hides the others: the card is the latest one that still has a next step.
test("next falls back to the latest active path that still has a step", async () => {
  await inRollback(async (trx, { userId, live, other, items }) => {
    const paths = kyselyPaths(trx);
    const [m1, , m3] = items;
    if (!m1 || !m3) throw new Error("seed");
    await paths.start(userId, live);
    await paths.start(userId, other);
    await trx
      .updateTable("user_path")
      .set({ updated_at: sql<Date>`now() - interval '2 hours'` })
      .where("user_id", "=", userId)
      .where("path_id", "=", other)
      .execute();
    expect(await paths.next(userId)).toMatchObject({ pathId: live });
    // Replication's first section read, with no question to ask: nothing next on it
    // (its second section waits for a checkpoint that can't be taken).
    await trx
      .insertInto("user_article_finished")
      .values(
        [m1, m3].map((content_item_id) => ({
          user_id: userId,
          content_item_id,
          method: "mark_done" as const,
        })),
      )
      .execute();
    expect(await paths.next(userId)).toMatchObject({
      pathId: other,
      kind: "reading",
    });
    // Nothing next on either: no card.
    await paths.pause(userId, other);
    expect(await paths.next(userId)).toBeNull();
  });
});

// ADR-0066 (owner, 2026-12-03): every section passed or skipped is a finished path.
test("a path is finished once every section is passed or skipped", async () => {
  await inRollback(async (trx, { userId, live }) => {
    const paths = kyselyPaths(trx);
    const finished = async () =>
      (await paths.live(userId)).find((p) => p.pathId === live)?.finished;
    expect(await finished()).toBe(false);
    await paths.start(userId, live);
    const [one, two] = await sectionsOf(trx, userId, live);
    await paths.skipSection(userId, one);
    expect(await finished()).toBe(false);
    await trx
      .insertInto("quiz_attempt")
      .values({
        user_id: userId,
        path_section_id: two,
        checkpoint_size: 1,
        started_at: sql<Date>`now() - interval '2 minutes'`,
        ends_at: sql<Date>`now() - interval '1 minute'`,
        finished_at: sql<Date>`now() - interval '1 minute'`,
        checkpoint_passed: true,
      })
      .execute();
    expect(await finished()).toBe(true);
    // An unskip brings the section back: not finished any more.
    await paths.unskipSection(userId, one);
    expect(await finished()).toBe(false);
  });
});

// ADR-0066: "last worked on" moves on a start or resume, and on a finished reading of
// the path (only the paths the article is in).
test("a start and a finished reading mark the path as last worked on", async () => {
  await inRollback(async (trx, { userId, live, other, items }) => {
    const paths = kyselyPaths(trx);
    const [m1] = items;
    if (!m1) throw new Error("seed");
    await paths.start(userId, live);
    await paths.start(userId, other);
    await trx
      .updateTable("user_path")
      .set({ updated_at: sql<Date>`now() - interval '1 day'` })
      .where("user_id", "=", userId)
      .execute();
    const recent = async () =>
      (
        await trx
          .selectFrom("user_path")
          .select("path_id")
          .where("user_id", "=", userId)
          .where(sql<boolean>`updated_at > now() - interval '1 hour'`)
          .orderBy("path_id")
          .execute()
      ).map((r) => r.path_id);
    expect(await recent()).toEqual([]);
    // A1 is a reading of Replication only.
    expect(
      await kyselyProgress(trx).finishArticle(userId, m1, "mark_done"),
    ).toBe(true);
    expect(await recent()).toEqual([live]);
    expect(await paths.next(userId)).toMatchObject({ pathId: live });
    // ADR-0066: Your paths shows each one's progress over the user's copy.
    const progress = Object.fromEntries(
      (await paths.live(userId)).map((p) => [p.pathId, p.progress]),
    );
    expect(progress[live]).toEqual({ completed: 1, of: 4 });
    expect(progress[other]).toEqual({ completed: 0, of: 2 });
    // A skipped section is set aside, as the path page counts it.
    const [firstOfOther] = await sectionsOf(trx, userId, other);
    await paths.skipSection(userId, firstOfOther);
    expect(
      (await paths.live(userId)).find((p) => p.pathId === other)?.progress,
    ).toEqual({ completed: 0, of: 1 });
    // A resume moves it too.
    await paths.pause(userId, other);
    await trx
      .updateTable("user_path")
      .set({ updated_at: sql<Date>`now() - interval '1 day'` })
      .where("user_id", "=", userId)
      .execute();
    await paths.start(userId, other);
    expect(await recent()).toEqual([other]);
  });
});

// P2-W10-S07 (Q-P2-29): a section whose live concepts are all mastered.
test("a section is mastered when every live concept in it is, for this user", async () => {
  await inRollback(async (trx, { userId, live }) => {
    const paths = kyselyPaths(trx);
    await paths.start(userId, live);
    const concepts = await trx
      .selectFrom("path_section_concept as pc")
      .innerJoin("path_section as s", "s.id", "pc.section_id")
      .select(["pc.concept_id", "pc.section_id"])
      .where("s.path_id", "=", live)
      .orderBy("s.ordinal")
      .execute();
    const [c1, c2] = concepts;
    if (!c1 || !c2) throw new Error("seed");
    const mastered = async () =>
      (await paths.path(userId, live))?.sections.map((s) => s.mastered);
    const set = (state: "practiced" | "mastered") =>
      trx
        .insertInto("concept_mastery")
        .values({
          user_id: userId,
          concept_id: c1.concept_id,
          probability: state === "mastered" ? 0.9 : 0.6,
          state,
          evidence_count: 3,
        })
        .onConflict((oc) =>
          oc.columns(["user_id", "concept_id"]).doUpdateSet({ state }),
        )
        .execute();
    expect(await mastered()).toEqual([false, false]);
    await set("practiced");
    expect(await mastered()).toEqual([false, false]);
    await set("mastered");
    expect(await mastered()).toEqual([true, false]);
    expect(await paths.next(userId)).toMatchObject({
      kind: "reading",
      sectionId: c1.section_id,
      mastered: true,
    });
    // A passed section with a reading left (a swap) isn't offered for skipping.
    await trx
      .insertInto("quiz_attempt")
      .values({
        user_id: userId,
        path_section_id: c1.section_id,
        checkpoint_size: 1,
        ends_at: sql<Date>`now() + interval '1 minute'`,
        finished_at: sql<Date>`now()`,
        checkpoint_passed: true,
      })
      .execute();
    expect(await paths.next(userId)).toMatchObject({
      sectionId: c1.section_id,
      mastered: false,
    });
    await trx
      .deleteFrom("quiz_attempt")
      .where("path_section_id", "=", c1.section_id)
      .execute();
    // Someone else's mastery doesn't count.
    expect(
      (await paths.path("someone-else", live))?.sections[0]?.mastered,
    ).toBe(false);
    // A retired concept in the section doesn't hold it back.
    const old = await trx
      .insertInto("concept")
      .values({
        slug: `old-${randomUUID()}`,
        name: "Old",
        topic: "distributed-systems",
        retired_at: sql<Date>`now()`,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("path_section_concept")
      .values({ section_id: c1.section_id, concept_id: old.id })
      .execute();
    expect(await mastered()).toEqual([true, false]);
    // Its only live concept retired too, the section has none: not mastered.
    await trx
      .updateTable("concept")
      .set({ retired_at: sql<Date>`now()` })
      .where("id", "=", c1.concept_id)
      .execute();
    expect(await mastered()).toEqual([false, false]);
  });
});

// P2-W10-S08 (Q-P2-30): direct prerequisites outside the path, never explored.
test("an open section lists its missing foundations, each with a reading if one is allowed", async () => {
  await inRollback(async (trx, { userId, live, items }) => {
    const paths = kyselyPaths(trx);
    const [one] = await sectionsOf(trx, userId, live);
    const [m1] = items;
    if (!m1) throw new Error("seed");
    await paths.start(userId, live);
    const inPath = await trx
      .selectFrom("path_section_concept as pc")
      .innerJoin("path_section as s", "s.id", "pc.section_id")
      .select("pc.concept_id")
      .where("s.path_id", "=", live)
      .orderBy("s.ordinal")
      .execute();
    const [c1, c2] = inPath.map((c) => c.concept_id);
    if (!c1 || !c2) throw new Error("seed");
    const made = await trx
      .insertInto("concept")
      .values(
        // Ids out of name order, so the listing's order is by name.
        ["F3", "F1", "F4", "F2", "Deeper", "Retired"].map((name) => ({
          slug: `${name.toLowerCase()}-${randomUUID()}`,
          name,
          topic: "databases" as const,
          retired_at: name === "Retired" ? sql<Date>`now()` : null,
        })),
      )
      .returning(["id", "name"])
      .execute();
    const id = (name: string) => made.find((c) => c.name === name)?.id ?? "0";
    const edge = (from: string, to: string) =>
      trx
        .insertInto("concept_edge")
        .values({ from_id: from, to_id: to, type: "prerequisite_of" })
        .execute();
    for (const f of ["F1", "F2", "F3", "F4", "Retired"]) await edge(id(f), c1);
    await edge(id("Deeper"), id("F1")); // two hops: not listed
    await edge(c2, c1); // taught by the path itself: not listed
    await edge(id("F4"), c2); // section two's, listed only once it opens
    // F1 has a reading; F2's only reading is behind a broken link (ING-6), F3's in a
    // source whose rights were lowered since (ING-2).
    const source = await trx
      .selectFrom("content_item")
      .select("source_id")
      .where("id", "=", m1)
      .executeTakeFirstOrThrow();
    const lowered = await trx
      .insertInto("source")
      .values({
        name: `foundation-${randomUUID()}`,
        feed_url: `https://follow.example.test/${randomUUID()}.xml`,
        rights_profile: "full_text_internal",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    for (const [f, broken, sourceId] of [
      ["F1", false, source.source_id],
      ["F2", true, source.source_id],
      ["F3", false, lowered.id],
    ] as const)
      await article(trx, sourceId, `On ${f}`, 4, {
        frameable: true,
        broken,
        concept: id(f),
      });
    await sql`set local session_replication_role = replica`.execute(trx);
    await trx
      .updateTable("source")
      .set({ rights_profile: "metadata_only" })
      .where("id", "=", lowered.id)
      .execute();
    await sql`set local session_replication_role = origin`.execute(trx);
    const listed = async () =>
      (await paths.path(userId, live))?.sections.map((s) =>
        s.foundations.map((f) => [f.name, f.reading?.articleTitle ?? null]),
      );
    // Up to 3 by name; the locked second section lists none.
    expect(await listed()).toEqual([
      [
        ["F1", "On F1"],
        ["F2", null],
        ["F3", null],
      ],
      [],
    ]);
    // Explored (any mastery row): gone, and the fourth shows.
    await trx
      .insertInto("concept_mastery")
      .values({
        user_id: userId,
        concept_id: id("F1"),
        probability: 0.2,
        state: "explored",
        evidence_count: 1,
      })
      .execute();
    expect((await listed())?.[0]?.map(([name]) => name)).toEqual([
      "F2",
      "F3",
      "F4",
    ]);
    // A skipped section lists none; the second, open now, lists its own.
    await paths.skipSection(userId, one);
    expect(await listed()).toEqual([[], [["F4", null]]]);
  });
});

// The Paths first visit (wireframe): each path's topic, and whether it fits the user's
// goal (any of its concepts among user_goal_concepts, ADR-0015).
test("paths carry their topic and whether they fit the user's goal", async () => {
  await inRollback(async (trx, { userId, live, other }) => {
    const paths = kyselyPaths(trx);
    const fits = async () =>
      Object.fromEntries(
        (await paths.live(userId))
          .filter((p) => [live, other].includes(p.pathId))
          .map((p) => [p.pathId, [p.topic, p.fitsGoal]]),
      );
    // No preferences yet: nothing fits.
    expect(await fits()).toEqual({
      [live]: ["distributed-systems", false],
      [other]: ["distributed-systems", false],
    });
    const concept = await trx
      .selectFrom("concept")
      .select("slug")
      .where("name", "=", "Concept 1")
      .orderBy("id", "desc")
      .executeTakeFirstOrThrow();
    await trx
      .insertInto("goal_concept")
      .values({ goal: "system-design-interviews", concept_slug: concept.slug })
      .execute();
    await trx
      .insertInto("user_preferences")
      .values({
        user_id: userId,
        goals: ["system-design-interviews"],
        topics: ["backend"],
        level: "beginner",
      })
      .execute();
    // Both paths' first sections teach Concept 1.
    expect(await fits()).toEqual({
      [live]: ["distributed-systems", true],
      [other]: ["distributed-systems", true],
    });
    // "Stay sharp" points at no concepts.
    await trx
      .updateTable("user_preferences")
      .set({ goals: ["stay-sharp"] })
      .where("user_id", "=", userId)
      .execute();
    expect(Object.values(await fits()).map(([, fit]) => fit)).toEqual([
      false,
      false,
    ]);
  });
});
