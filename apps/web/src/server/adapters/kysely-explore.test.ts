import { randomUUID } from "node:crypto";
import type { DB } from "@interval/db";
import { sql, type Transaction } from "kysely";
import { afterAll, expect, test } from "vitest";
import { createDb } from "./kysely";
import { kyselyExplore } from "./kysely-explore";

// ADR-0046: Explore's search, spaces, gap card and "Saved most this week", against
// Postgres. Words are random so the shared catalogue never matches them.
const connectionString = process.env["DATABASE_URL"];
if (connectionString === undefined) {
  throw new Error("DATABASE_URL is not set; copy .env.example to .env");
}
const db = createDb(connectionString);

afterAll(async () => {
  await db.destroy();
});

class Rollback extends Error {}

async function inRollback(
  body: (trx: Transaction<DB>) => Promise<void>,
): Promise<void> {
  await expect(
    db.transaction().execute(async (trx) => {
      await body(trx);
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
}

// Letters only: the text search parser keeps them as one word.
const word = () =>
  Array.from(
    { length: 10 },
    () => "abcdefghijklmnopqrstuvwxyz"[Math.floor(Math.random() * 26)],
  ).join("");

async function user(trx: Transaction<DB>): Promise<string> {
  const id = randomUUID();
  await trx
    .insertInto("app_user")
    .values({ id, name: "Ada Lovelace", email: `${id}@example.test` })
    .execute();
  return id;
}

async function source(
  trx: Transaction<DB>,
  values: {
    name?: string;
    rights?: "metadata_only" | "excerpt" | "full_text_internal";
    active?: boolean;
    topics?: string[];
  } = {},
): Promise<string> {
  const rights = values.rights ?? "full_text_internal";
  const row = await trx
    .insertInto("source")
    .values({
      name: values.name ?? `explore-${randomUUID()}`,
      feed_url: `https://${randomUUID()}.example.test/feed.xml`,
      rights_profile: rights,
      active: values.active ?? true,
      topics: values.topics ?? ["databases"],
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

async function item(
  trx: Transaction<DB>,
  sourceId: string,
  values: {
    title?: string;
    author?: string;
    excerpt?: string;
    broken?: boolean;
    published?: Date;
  } = {},
): Promise<string> {
  const row = await trx
    .insertInto("content_item")
    .values({
      source_id: sourceId,
      guid: randomUUID(),
      canonical_url: `https://example.test/${randomUUID()}`,
      title: values.title ?? "An article",
      author: values.author ?? null,
      excerpt: values.excerpt ?? null,
      link_broken_at: values.broken === true ? new Date() : null,
      published_at: values.published ?? null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

// An article's reading time: item_minutes counts its sections' words, 230 a minute.
async function lasts(
  trx: Transaction<DB>,
  itemId: string,
  minutes: number,
): Promise<void> {
  await trx
    .insertInto("content_item_section")
    .values({ content_item_id: itemId, ordinal: 0, word_count: minutes * 230 })
    .execute();
}

async function concept(
  trx: Transaction<DB>,
  name: string,
  topic = "databases",
): Promise<string> {
  const row = await trx
    .insertInto("concept")
    .values({ slug: `explore-${randomUUID()}`, name, topic })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

// Concept tags hang off a tagging row (AI-3).
async function tagItem(
  trx: Transaction<DB>,
  itemId: string,
  conceptId: string,
): Promise<void> {
  await trx
    .insertInto("item_tagging")
    .values({
      content_item_id: itemId,
      difficulty: "beginner",
      model: "test",
      prompt_version: 1,
    })
    .onConflict((c) => c.column("content_item_id").doNothing())
    .execute();
  await trx
    .insertInto("item_concept")
    .values({ content_item_id: itemId, concept_id: conceptId })
    .execute();
}

test("search finds an item by its title, author, source or concept, never its private text", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const [t, a, s, c, hidden] = [word(), word(), word(), word(), word()];
    const src = await source(trx, { name: `Weekly ${s}` });
    const byTitle = await item(trx, src, { title: `Indexes ${t}` });
    const byAuthor = await item(trx, src, { author: `Grace ${a}` });
    const byConcept = await item(trx, src);
    const conceptId = await concept(trx, `Idea ${c}`);
    await tagItem(trx, byConcept, conceptId);
    await trx
      .insertInto("content_item_private_text")
      .values({ content_item_id: byTitle, text: `Body text ${hidden}` })
      .execute();
    const ids = async (q: string) =>
      (await explore.search(me, q, 20)).map((r) => r.itemId);
    expect(await ids(t)).toEqual([byTitle]);
    expect(await ids(a)).toEqual([byAuthor]);
    expect(await ids(c)).toEqual([byConcept]);
    expect((await ids(s)).sort()).toEqual(
      [byTitle, byAuthor, byConcept].sort(),
    );
    // ING-2: full text for internal processing stays internal.
    expect(await ids(hidden)).toEqual([]);
  });
});

test("an excerpt is searched only where the source stores one; metadata_only by its metadata", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const [e, m] = [word(), word()];
    const excerptSource = await source(trx, { rights: "excerpt" });
    const withExcerpt = await item(trx, excerptSource, {
      excerpt: `A short excerpt about ${e}`,
    });
    const metadataSource = await source(trx, { rights: "metadata_only" });
    const metadataOnly = await item(trx, metadataSource, {
      title: `Caching ${m}`,
    });
    expect((await explore.search(me, e, 20)).map((r) => r.itemId)).toEqual([
      withExcerpt,
    ]);
    const [found] = await explore.search(me, m, 20);
    expect(found).toMatchObject({
      itemId: metadataOnly,
      articleTitle: `Caching ${m}`,
    });
  });
});

// ADR-0058: a result is the whole article, with its reading time.
test("a result is the whole article with its minutes", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const w = word();
    const src = await source(trx);
    const itemId = await item(trx, src, { title: `Designing ${w}` });
    await lasts(trx, itemId, 6);
    expect(await explore.search(me, w, 20)).toEqual([
      {
        itemId,
        articleTitle: `Designing ${w}`,
        sourceName: expect.any(String) as string,
        author: null,
        minutes: 6,
        saved: false,
        note: null,
      },
    ]);
  });
});

test("search leaves out hidden sources, broken links and switched-off sources", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const w = word();
    const hiddenSource = await source(trx);
    await item(trx, hiddenSource, { title: `Hidden ${w}` });
    await trx
      .insertInto("user_hidden_source")
      .values({ user_id: me, source_id: hiddenSource })
      .execute();
    await item(trx, await source(trx), { title: `Broken ${w}`, broken: true });
    await item(trx, await source(trx, { active: false }), {
      title: `Off ${w}`,
    });
    const shown = await item(trx, await source(trx), { title: `Shown ${w}` });
    expect((await explore.search(me, w, 20)).map((r) => r.itemId)).toEqual([
      shown,
    ]);
    // Another user didn't hide the source.
    const other = await user(trx);
    expect(await explore.search(other, w, 20)).toHaveLength(2);
  });
});

test("search covers the user's own notes and marks saves, and never another user's notes", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const other = await user(trx);
    const w = word();
    const itemId = await item(trx, await source(trx), { title: "Raft" });
    await trx
      .insertInto("user_note")
      .values({ user_id: me, content_item_id: itemId, body: `Ask about ${w}` })
      .execute();
    await trx
      .insertInto("user_save")
      .values({ user_id: me, content_item_id: itemId })
      .execute();
    expect(await explore.search(me, w, 20)).toEqual([
      expect.objectContaining({ itemId, saved: true, note: `Ask about ${w}` }),
    ]);
    expect(await explore.search(other, w, 20)).toEqual([]);
  });
});

test("spaces count learners and this week's unopened items per topic", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const now = new Date();
    const before = await explore.spaces(me, now);
    const learners = (topic: string, spaces: typeof before) =>
      spaces.find((s) => s.topic === topic)?.learners ?? -1;
    const fresh = (topic: string, spaces: typeof before) =>
      spaces.find((s) => s.topic === topic)?.fresh ?? -1;
    await trx
      .insertInto("user_preferences")
      .values({
        user_id: me,
        goals: ["stay-sharp"],
        topics: ["backend"],
        level: "beginner",
      })
      .execute();
    const src = await source(trx, { topics: ["backend"] });
    const unopened = await item(trx, src);
    const opened = await item(trx, src);
    // ADR-0058: opened is the article's.
    await trx
      .insertInto("user_article_opened")
      .values({ user_id: me, content_item_id: opened })
      .execute();
    const after = await explore.spaces(me, now);
    expect(learners("backend", after)).toBe(learners("backend", before) + 1);
    expect(fresh("backend", after)).toBe(fresh("backend", before) + 1);
    // Older than a week: not new.
    await trx
      .updateTable("content_item")
      .set({ fetched_at: sql<Date>`now() - interval '8 days'` })
      .where("id", "=", unopened)
      .execute();
    expect(fresh("backend", await explore.spaces(me, now))).toBe(
      fresh("backend", before),
    );
  });
});

test("the gap is an unmastered concept between two mastered ones, at its shortest article, until dismissed", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const [replication, caching, consistency, lonely] = await Promise.all([
      concept(trx, "Replication"),
      concept(trx, "Caching"),
      concept(trx, "Consistency models"),
      concept(trx, "Lonely"),
    ]);
    for (const id of [replication, caching])
      await trx
        .insertInto("concept_mastery")
        .values({
          user_id: me,
          concept_id: id,
          state: "mastered",
          probability: 0.97,
          evidence_count: 5,
        })
        .execute();
    await trx
      .insertInto("concept_edge")
      .values([
        { from_id: replication, to_id: consistency, type: "prerequisite_of" },
        { from_id: consistency, to_id: caching, type: "related_to" },
        { from_id: replication, to_id: lonely, type: "related_to" },
      ])
      .execute();
    const src = await source(trx);
    const [long, itemId, lonelyItem, unknown] = [
      await item(trx, src, { title: "Long" }),
      await item(trx, src, { title: "Short" }),
      await item(trx, src, { title: "Lonely" }),
      await item(trx, src, { title: "No length" }),
    ];
    await lasts(trx, long, 9);
    await lasts(trx, itemId, 4);
    await lasts(trx, lonelyItem, 1);
    await tagItem(trx, long, consistency);
    await tagItem(trx, itemId, consistency);
    // With no body text its length is unknown, so it isn't "the shortest".
    await tagItem(trx, unknown, consistency);
    await tagItem(trx, lonelyItem, lonely);
    expect(await explore.gap(me)).toEqual({
      conceptId: consistency,
      concept: "Consistency models",
      topic: "databases",
      known: ["Caching", "Replication"],
      itemId,
      minutes: 4,
    });
    await explore.dismissGap(me, consistency);
    await explore.dismissGap(me, consistency);
    expect(await explore.gap(me)).toBeNull();
  });
});

test("saved most this week needs 5 savers, and leaves out what the user read or hid", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const savers = await Promise.all(
      Array.from({ length: 5 }, () => user(trx)),
    );
    const src = await source(trx, { topics: ["backend"] });
    const popular = await item(trx, src, { title: "Popular" });
    const fewer = await item(trx, src, { title: "Fewer" });
    const read = await item(trx, src, { title: "Read" });
    const hidden = await item(trx, src, { title: "Hidden" });
    const old = await item(trx, src, {
      title: "Old",
      published: new Date("2020-01-01"),
    });
    for (const [i, saver] of savers.entries())
      await trx
        .insertInto("user_save")
        .values(
          [popular, read, hidden, old, ...(i < 4 ? [fewer] : [])].map(
            (content_item_id) => ({ user_id: saver, content_item_id }),
          ),
        )
        .execute();
    await trx
      .insertInto("user_article_finished")
      .values({ user_id: me, content_item_id: read, method: "mark_done" })
      .execute();
    await trx
      .insertInto("item_feedback")
      .values({ user_id: me, content_item_id: hidden, kind: "not_interested" })
      .execute();
    await trx
      .updateTable("content_item")
      .set({ published_at: new Date() })
      .where("id", "=", popular)
      .execute();
    const now = new Date();
    const titles = async (
      tab: "everyone" | "spaces" | "new",
      followed: ("backend" | "databases")[] = [],
    ) =>
      (await explore.savedMost(me, tab, followed, now)).items
        .map((r) => r.title)
        .filter((t) =>
          ["Popular", "Fewer", "Read", "Hidden", "Old"].includes(t),
        );
    expect((await explore.savedMost(me, "everyone", [], now)).basis).toBe(
      "saved_most",
    );
    expect((await titles("everyone")).sort()).toEqual(["Old", "Popular"]);
    expect((await titles("spaces", ["backend"])).sort()).toEqual([
      "Old",
      "Popular",
    ]);
    expect(await titles("spaces", ["databases"])).toEqual([]);
    expect(await titles("new")).toEqual(["Popular"]);
  });
});

// ADR-0067: with too few savers, the week's newest items stand in, with the same
// exclusions and the tab's scope.
test("with nothing saved by 5 people, saved most falls back to the week's newest", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    // The shared catalogue, made old and unsaved inside this rolled-back transaction.
    await trx.deleteFrom("user_save").execute();
    await trx
      .updateTable("content_item")
      .set({
        published_at: sql<Date>`now() - interval '30 days'`,
        fetched_at: sql<Date>`now() - interval '30 days'`,
      })
      .execute();
    const now = new Date();
    const daysAgo = (days: number) =>
      new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const backend = await source(trx, { topics: ["backend"] });
    const databases = await source(trx, { topics: ["databases"] });
    // No publication date: its week is when it was fetched (now).
    const undated = await item(trx, backend, { title: "Undated" });
    const newest = await item(trx, backend, { published: daysAgo(1) });
    const other = await item(trx, databases, { published: daysAgo(2) });
    const older = await item(trx, backend, { published: daysAgo(3) });
    const read = await item(trx, backend, { published: daysAgo(1) });
    const hidden = await item(trx, backend, { published: daysAgo(1) });
    await item(trx, backend, { published: daysAgo(1), broken: true });
    await item(trx, backend, { published: daysAgo(10) });
    // A feed's future date isn't this week.
    await item(trx, backend, { published: daysAgo(-2) });
    const hiddenSource = await source(trx, { topics: ["backend"] });
    await item(trx, hiddenSource, { published: daysAgo(1) });
    await trx
      .insertInto("user_hidden_source")
      .values({ user_id: me, source_id: hiddenSource })
      .execute();
    const off = await source(trx, { topics: ["backend"], active: false });
    await item(trx, off, { published: daysAgo(1) });
    // Saved, but by fewer than 5.
    await trx
      .insertInto("user_save")
      .values({ user_id: me, content_item_id: older })
      .execute();
    await trx
      .insertInto("user_article_finished")
      .values({ user_id: me, content_item_id: read, method: "mark_done" })
      .execute();
    await trx
      .insertInto("item_feedback")
      .values({ user_id: me, content_item_id: hidden, kind: "not_interested" })
      .execute();
    const shown = async (
      tab: "everyone" | "spaces" | "new",
      followed: ("backend" | "databases")[] = [],
    ) => {
      const list = await explore.savedMost(me, tab, followed, now);
      return { basis: list.basis, ids: list.items.map((r) => r.itemId) };
    };
    expect(await shown("everyone")).toEqual({
      basis: "newest",
      ids: [undated, newest, other, older],
    });
    expect(await shown("spaces", ["databases"])).toEqual({
      basis: "newest",
      ids: [other],
    });
    // The New tab's "added this week" is the fallback's: undated counts by its fetch.
    expect(await shown("new")).toEqual({
      basis: "newest",
      ids: [undated, newest, other, older],
    });
  });
});

test("search matches a partial word as a prefix", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const w = word();
    const itemId = await item(trx, await source(trx), {
      title: `Running ${w}etes in production`,
    });
    expect(
      (await explore.search(me, w.slice(0, 6), 20)).map((r) => r.itemId),
    ).toEqual([itemId]);
  });
});

// A partial word longer than its English stem ("connecti", stem "connect") still
// finds the whole word.
test("a partial word longer than its stem finds the word", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const itemId = await item(trx, await source(trx), {
      title: "Connection pooling and observability",
    });
    for (const q of ["connecti", "observab", "poolin", "connection pooling"])
      expect((await explore.search(me, q, 100)).map((r) => r.itemId)).toContain(
        itemId,
      );
  });
});

test("an item with every word ranks above one with only some", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const [a, b] = [word(), word()];
    const src = await source(trx);
    const some = await item(trx, src, { title: `About ${a} and ${a} again` });
    const every = await item(trx, src, { title: `About ${a} and ${b}` });
    expect(
      (await explore.search(me, `${a} ${b}`, 20)).map((r) => r.itemId),
    ).toEqual([every, some]);
  });
});

test("an item tagged with a concept the query names in full ranks above a partial title match", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const [a, b] = [word(), word()];
    const src = await source(trx);
    const partial = await item(trx, src, { title: `Notes on ${a}` });
    const tagged = await item(trx, src, { title: "Something else" });
    await tagItem(trx, tagged, await concept(trx, `${a} ${b}`));
    expect(
      (await explore.search(me, `${a} ${b}`, 20)).map((r) => r.itemId),
    ).toEqual([tagged, partial]);
  });
});

// A concept counts once per item, and in full only when the query names all of it.
test("several concepts sharing a query's word don't outrank a title holding it", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    const a = word();
    const src = await source(trx);
    const titled = await item(trx, src, { title: `Notes on ${a}` });
    const tagged = await item(trx, src, { title: "Something else" });
    for (let i = 0; i < 4; i++)
      await tagItem(trx, tagged, await concept(trx, `${a} ${word()}`));
    expect((await explore.search(me, a, 20)).map((r) => r.itemId)).toEqual([
      titled,
      tagged,
    ]);
  });
});

test("a query of only symbols or stop words finds nothing and doesn't throw", async () => {
  await inRollback(async (trx) => {
    const explore = kyselyExplore(trx);
    const me = await user(trx);
    for (const q of ["", "!!", "&|:*()'\\", "the of and", '"'])
      expect(await explore.search(me, q, 20)).toEqual([]);
  });
});
