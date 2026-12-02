import { randomUUID } from "node:crypto";
import type { DB } from "@interval/db";
import { sql, type Transaction } from "kysely";
import { afterAll, expect, test } from "vitest";
import type { ReelCatalogueEntry, ReelQuestionEntry } from "../ports";
import { createDb } from "./kysely";
import { kyselyReels } from "./kysely-reels";

// ADR-0064 (owner, 2026-12-01): the Reels catalogue, what was watched, the quiz cards'
// questions, and answers as practice.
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
  // Slugs, each a live concept: a and b in databases, c in backend.
  a: string;
  b: string;
  c: string;
  ids: Record<string, string>;
};

const VERSION = "0123456789ab";
const question = (
  slug: string,
  kind: "quiz" | "predict",
  n: number,
): ReelQuestionEntry => ({
  key:
    kind === "quiz" ? `${slug}:q:${String(n)}` : `${slug}:p:beat${String(n)}`,
  kind,
  stem: `${slug} ${kind} ${String(n)}?`,
  options: ["zero", "one", "two"],
  correct: 1,
  explain: "Because.",
  beat: `beat${String(n)}`,
  citation: kind === "quiz" ? `Cited ${String(n)}.` : null,
});
const entry = (slug: string, seconds = 100): ReelCatalogueEntry => ({
  slug,
  version: VERSION,
  seconds,
  files: ["audio/hook.mp3", "timing.json"],
  questions: [
    question(slug, "quiz", 1),
    question(slug, "quiz", 2),
    question(slug, "predict", 3),
  ],
});

async function inRollback(
  body: (trx: Transaction<DB>, seeded: Seeded) => Promise<void>,
): Promise<void> {
  await expect(
    db.transaction().execute(async (trx) => {
      const code = await trx
        .insertInto("invite_code")
        .values({
          code: `REEL${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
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
      const [a, b, c] = ["a", "b", "c"].map(
        (s) => `reel-${s}-${randomUUID().slice(0, 8)}`,
      );
      if (a === undefined || b === undefined || c === undefined)
        throw new Error("slugs");
      const concepts = await trx
        .insertInto("concept")
        .values([
          { slug: a, name: "Alpha", topic: "databases" },
          { slug: b, name: "Beta", topic: "databases" },
          { slug: c, name: "Gamma", topic: "backend" },
        ])
        .returning(["id", "slug"])
        .execute();
      await body(trx, {
        userId,
        a,
        b,
        c,
        ids: Object.fromEntries(concepts.map((x) => [x.slug, x.id])),
      });
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
}

const mastery = (trx: Transaction<DB>, userId: string, conceptId: string) =>
  trx
    .selectFrom("concept_mastery")
    .select(["probability", "state", "evidence_count"])
    .where("user_id", "=", userId)
    .where("concept_id", "=", conceptId)
    .executeTakeFirst();

test("sync upserts published reels and removes the rest, but not those kept", async () => {
  await inRollback(async (trx, { a, b, c }) => {
    const reels = kyselyReels(trx);
    // Other reels in the database are this test's to remove (rolled back).
    expect(await reels.sync([entry(a), entry(b), entry(c)], [])).toMatchObject({
      upserted: 3,
    });
    expect(
      await reels.sync([{ ...entry(a), seconds: 50 }, entry("no-such")], [c]),
    ).toEqual({ upserted: 1, removed: 1 });
    const rows = await trx
      .selectFrom("reel_video as v")
      .innerJoin("concept as k", "k.id", "v.concept_id")
      .select(["k.slug", "v.seconds", "v.version", "v.files"])
      .orderBy("k.slug")
      .execute();
    expect(rows).toEqual([
      {
        slug: a,
        seconds: 50,
        version: VERSION,
        files: ["audio/hook.mp3", "timing.json"],
      },
      {
        slug: c,
        seconds: 100,
        version: VERSION,
        files: ["audio/hook.mp3", "timing.json"],
      },
    ]);
    expect(await reels.liveSlugs()).toContain(b);
  });
});

test("the catalogue carries the learner's signals", async () => {
  await inRollback(async (trx, { userId, a, b, c, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a), entry(b), entry(c)], []);
    const [idA, idB, idC] = [ids[a], ids[b], ids[c]];
    if (idA === undefined || idB === undefined || idC === undefined)
      throw new Error("ids");
    await trx
      .insertInto("user_preferences")
      .values({
        user_id: userId,
        goals: ["stay-sharp"],
        level: "intermediate",
        topics: ["backend"],
      })
      .execute();
    await trx
      .insertInto("concept_mastery")
      .values([
        {
          user_id: userId,
          concept_id: idA,
          probability: 0.9,
          state: "mastered",
          evidence_count: 4,
        },
        {
          user_id: userId,
          concept_id: idB,
          probability: 0.2,
          state: "explored",
          evidence_count: 1,
        },
      ])
      .execute();
    await trx
      .insertInto("concept_review")
      .values({
        user_id: userId,
        concept_id: idB,
        due: sql<Date>`now() - interval '1 day'`,
        stability: 1,
        difficulty: 5,
        scheduled_days: 1,
        learning_steps: 0,
        reps: 1,
        lapses: 0,
        state: 2,
        last_review: sql<Date>`now() - interval '2 days'`,
      })
      .execute();
    // a (mastered) and b come before c; only b's prerequisite is unmastered.
    await trx
      .insertInto("concept_edge")
      .values([
        { from_id: idA, to_id: idC, type: "prerequisite_of" },
        { from_id: idB, to_id: idC, type: "prerequisite_of" },
      ])
      .execute();
    const session = randomUUID();
    const other = randomUUID();
    for (const s of [session, other])
      await trx
        .insertInto("reel_view")
        .values({
          user_id: userId,
          session_id: s,
          concept_id: s === other ? idA : idB,
          version: VERSION,
          played_seconds: 90,
          reached_seconds: 100,
          qualified_at: sql<Date>`now() - interval '1 day'`,
        })
        .execute();
    const cards = await reels.catalogue(userId, session);
    const bySlug = new Map(cards.map((card) => [card.slug, card]));
    expect(bySlug.get(a)).toMatchObject({
      conceptId: idA,
      name: "Alpha",
      version: VERSION,
      seconds: 100,
      mastered: true,
      due: false,
      interest: false,
      // Watched in another session lately.
      watchedRecently: true,
    });
    expect(bySlug.get(b)).toMatchObject({
      due: true,
      probability: 0.2,
      mastered: false,
      // This session's watch doesn't count.
      watchedRecently: false,
    });
    expect(bySlug.get(c)).toMatchObject({
      probability: null,
      interest: true,
      prerequisites: [idB],
    });
  });
});

test("a view keeps the most played and reached, within the reel; unknown is null", async () => {
  await inRollback(async (trx, { userId, a, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a, 60)], []);
    const session = randomUUID();
    const seen = (played: number, reached: number) =>
      reels.view(userId, session, {
        slug: a,
        version: VERSION,
        played,
        reached,
      });
    expect(await seen(10, 20)).toEqual({
      conceptId: ids[a],
      seconds: 60,
      played: 10,
      reached: 20,
      qualified: false,
      first: true,
    });
    expect(await seen(5, 30)).toMatchObject({
      played: 10,
      reached: 30,
      first: false,
    });
    expect(await seen(500, 500)).toMatchObject({ played: 60, reached: 60 });
    expect(
      await reels.view(userId, session, {
        slug: "no-such",
        version: VERSION,
        played: 1,
        reached: 1,
      }),
    ).toBeNull();
  });
});

test("the first watch of a concept ever credits it explored; later ones don't", async () => {
  await inRollback(async (trx, { userId, a, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a)], []);
    const idA = ids[a] ?? "";
    const [first, second] = [randomUUID(), randomUUID()];
    for (const s of [first, second])
      await reels.view(userId, s, {
        slug: a,
        version: VERSION,
        played: 90,
        reached: 100,
      });
    await reels.qualify(userId, first, idA);
    expect(await mastery(trx, userId, idA)).toEqual({
      probability: 0.1,
      state: "explored",
      evidence_count: 1,
    });
    // The same view again, and another session's: no more credit.
    await reels.qualify(userId, first, idA);
    await reels.qualify(userId, second, idA);
    expect(await mastery(trx, userId, idA)).toMatchObject({ probability: 0.1 });
    const view = await reels.view(userId, second, {
      slug: a,
      version: VERSION,
      played: 0,
      reached: 0,
    });
    expect(view?.qualified).toBe(true);
  });
});

type Store = ReturnType<typeof kyselyReels>;

// A reel watched through this session.
async function watch(
  reels: Store,
  userId: string,
  session: string,
  slug: string,
  conceptId: string,
): Promise<void> {
  await reels.view(userId, session, {
    slug,
    version: VERSION,
    played: 90,
    reached: 100,
  });
  await reels.qualify(userId, session, conceptId);
}

// The card at `slot`, served `key` if the store offers it (the route's pick seeded by
// the card stands in here); the keys offered are recorded.
async function serve(
  reels: Store,
  userId: string,
  session: string,
  slot: number,
  slugs: string[],
  key?: string,
): Promise<{ served: string | null; offered: string[] | null }> {
  let offered: string[] | null = null;
  const got = await reels.quizCard(userId, session, slot, slugs, (cs) => {
    offered = cs.map((c) => c.key);
    return cs.find((c) => key === undefined || c.key === key) ?? null;
  });
  return { served: got?.key ?? null, offered };
}

test("a quiz card asks of this session's watched reels, never a question answered right", async () => {
  await inRollback(async (trx, { userId, a, b, c, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a), entry(b), entry(c)], []);
    const session = randomUUID();
    await watch(reels, userId, session, a, ids[a] ?? "");
    // b was played but not watched; c not at all.
    await reels.view(userId, session, {
      slug: b,
      version: VERSION,
      played: 30,
      reached: 30,
    });
    // Answered right in an earlier session: never again.
    await trx
      .insertInto("reel_answer")
      .values({
        user_id: userId,
        session_id: randomUUID(),
        slot: 0,
        question_key: `${a}:q:1`,
        concept_id: ids[a] ?? "",
        chosen: 1,
        correct: true,
      })
      .execute();
    const first = await serve(reels, userId, session, 0, [a, b, c]);
    expect(first).toEqual({ served: `${a}:q:2`, offered: [`${a}:q:2`] });
    const card = await reels.quizCard(userId, session, 0, [a], () => null);
    // Kept as the card's: the same question again, without picking.
    expect(card).toEqual({
      key: `${a}:q:2`,
      conceptId: ids[a],
      slug: a,
      conceptName: "Alpha",
      stem: `${a} quiz 2?`,
      options: ["zero", "one", "two"],
      citation: "Cited 2.",
      due: false,
      probability: 0.1,
    });
    // Answered (wrong) at this card: the card is done, and the question isn't asked
    // again this session.
    expect(await reels.answer(userId, session, 0, `${a}:q:2`, 0)).toMatchObject(
      {
        correct: false,
      },
    );
    expect(await serve(reels, userId, session, 0, [a])).toEqual({
      served: null,
      offered: null,
    });
    expect(await serve(reels, userId, session, 1, [a])).toEqual({
      served: null,
      offered: [],
    });
  });
});

test("an answer is practice: mastery moves on each, the review card is rated once a session", async () => {
  await inRollback(async (trx, { userId, a, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a)], []);
    const idA = ids[a] ?? "";
    const session = randomUUID();
    await watch(reels, userId, session, a, idA);
    await serve(reels, userId, session, 0, [a], `${a}:q:1`);
    expect(await reels.answer(userId, session, 0, `${a}:q:1`, 1)).toEqual({
      conceptId: idA,
      kind: "quiz",
      correct: true,
      correctOption: 1,
      explain: "Because.",
    });
    // 0.1 + 0.3 (1 - 0.1)
    const after = await mastery(trx, userId, idA);
    expect(after?.probability).toBeCloseTo(0.37);
    expect(after).toMatchObject({ state: "explored", evidence_count: 2 });
    const review = () =>
      trx
        .selectFrom("concept_review")
        .select(["reps", "due"])
        .where("user_id", "=", userId)
        .where("concept_id", "=", idA)
        .executeTakeFirstOrThrow();
    const card = await review();
    expect(card.reps).toBe(1);
    expect(card.due.getTime()).toBeGreaterThan(Date.now());
    // The same question again: a repeat, no evidence.
    expect(await reels.answer(userId, session, 0, `${a}:q:1`, 0)).toBe(
      "repeat",
    );
    // A predict beat: no slot; wrong leaves 0.7 p, but the session already rated
    // the concept's review card.
    expect(
      await reels.answer(userId, session, null, `${a}:p:beat3`, 2),
    ).toMatchObject({ kind: "predict", correct: false, correctOption: 1 });
    expect((await mastery(trx, userId, idA))?.probability).toBeCloseTo(
      0.7 * 0.37,
    );
    expect(await review()).toEqual(card);
    // Another session rates it again.
    const next = randomUUID();
    await reels.view(userId, next, {
      slug: a,
      version: VERSION,
      played: 1,
      reached: 1,
    });
    await reels.answer(userId, next, null, `${a}:p:beat3`, 1);
    expect((await review()).reps).toBe(2);
    // Reel answers stay out of the question bank's counts: there's no bank question.
    expect(
      await trx
        .selectFrom("reel_answer")
        .select("question_key")
        .where("user_id", "=", userId)
        .orderBy("id")
        .execute(),
    ).toEqual([
      { question_key: `${a}:q:1` },
      { question_key: `${a}:p:beat3` },
      { question_key: `${a}:p:beat3` },
    ]);
  });
});

test("a quiz card takes only the question it was served", async () => {
  await inRollback(async (trx, { userId, a, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a)], []);
    const session = randomUUID();
    await watch(reels, userId, session, a, ids[a] ?? "");
    // No card served yet at slot 0.
    expect(await reels.answer(userId, session, 0, `${a}:q:1`, 1)).toBeNull();
    await serve(reels, userId, session, 0, [a], `${a}:q:1`);
    // A key other than the card's question, or the card's at another slot.
    expect(await reels.answer(userId, session, 0, `${a}:q:2`, 1)).toBeNull();
    expect(await reels.answer(userId, session, 1, `${a}:q:1`, 1)).toBeNull();
    expect(await reels.answer(userId, session, null, `${a}:q:1`, 1)).toBeNull();
    expect(
      await trx
        .selectFrom("reel_answer")
        .select("id")
        .where("user_id", "=", userId)
        .execute(),
    ).toEqual([]);
  });
});

test("a question answered right in an earlier session can't be answered again", async () => {
  await inRollback(async (trx, { userId, a, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a)], []);
    const idA = ids[a] ?? "";
    const [earlier, later] = [randomUUID(), randomUUID()];
    for (const session of [earlier, later]) {
      await watch(reels, userId, session, a, idA);
      // Both cards served before either was answered.
      await serve(reels, userId, session, 0, [a], `${a}:q:1`);
    }
    expect(await reels.answer(userId, earlier, 0, `${a}:q:1`, 1)).toMatchObject(
      { correct: true },
    );
    expect(await reels.answer(userId, later, 0, `${a}:q:1`, 1)).toBeNull();
  });
});

test("answers only where they can be asked", async () => {
  await inRollback(async (trx, { userId, a, b }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a), entry(b)], []);
    const session = randomUUID();
    await reels.view(userId, session, {
      slug: a,
      version: VERSION,
      played: 10,
      reached: 10,
    });
    // a is playing but not watched: no card asks of it, but its predict beats count.
    expect(await serve(reels, userId, session, 0, [a])).toEqual({
      served: null,
      offered: [],
    });
    // A predict key takes no card.
    expect(
      await reels.answer(userId, session, 3, `${a}:p:beat3`, 1),
    ).toBeNull();
    expect(
      await reels.answer(userId, session, null, `${a}:p:beat3`, 1),
    ).toMatchObject({ correct: true });
    // b never played this session.
    expect(
      await reels.answer(userId, session, null, `${b}:p:beat3`, 1),
    ).toBeNull();
    // Unknown key; an option the question hasn't.
    expect(await reels.answer(userId, session, 0, `${a}:q:9`, 1)).toBeNull();
    const other = randomUUID();
    await reels.view(userId, other, {
      slug: a,
      version: VERSION,
      played: 1,
      reached: 1,
    });
    expect(
      await reels.answer(userId, other, null, `${a}:p:beat3`, 3),
    ).toBeNull();
  });
});

test("right reel answers on two UTC days reach mastered", async () => {
  await inRollback(async (trx, { userId, a, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a)], []);
    const idA = ids[a] ?? "";
    await trx
      .insertInto("concept_mastery")
      .values({
        user_id: userId,
        concept_id: idA,
        probability: 0.8,
        state: "practiced",
        evidence_count: 5,
      })
      .execute();
    await trx
      .insertInto("reel_answer")
      .values({
        user_id: userId,
        session_id: randomUUID(),
        slot: null,
        question_key: `${a}:p:beat3`,
        concept_id: idA,
        chosen: 1,
        correct: true,
        answered_at: sql<Date>`now() - interval '2 days'`,
      })
      .execute();
    const session = randomUUID();
    await watch(reels, userId, session, a, idA);
    await serve(reels, userId, session, 0, [a], `${a}:q:1`);
    await reels.answer(userId, session, 0, `${a}:q:1`, 1);
    expect(await mastery(trx, userId, idA)).toMatchObject({
      state: "mastered",
    });
  });
});

// Owner, 2026-12-02: the feed's last card offers articles on what was watched this
// visit: deep links (ADR-0058), never one finished, not wanted, hidden or broken.
test("related articles: on this visit's watched concepts, most shared first", async () => {
  await inRollback(async (trx, { userId, a, b, c, ids }) => {
    const reels = kyselyReels(trx);
    await reels.sync([entry(a), entry(b), entry(c)], []);
    const session = randomUUID();
    const [idA, idB, idC] = [ids[a] ?? "", ids[b] ?? "", ids[c] ?? ""];
    await watch(reels, userId, session, a, idA);
    await watch(reels, userId, session, b, idB);
    // Started but not watched through: its concept doesn't count.
    await reels.view(userId, session, {
      slug: c,
      version: VERSION,
      played: 5,
      reached: 5,
    });
    const source = async (active = true) =>
      (
        await trx
          .insertInto("source")
          .values({
            name: `reels-${randomUUID()}`,
            feed_url: `https://${randomUUID()}.example.test/feed.xml`,
            rights_profile: "metadata_only",
            active,
            topics: ["databases"],
          })
          .returning("id")
          .executeTakeFirstOrThrow()
      ).id;
    const [on, off, hidden] = [
      await source(),
      await source(false),
      await source(),
    ];
    await trx
      .insertInto("user_hidden_source")
      .values({ user_id: userId, source_id: hidden })
      .execute();
    const article = async (
      title: string,
      concepts: string[],
      sourceId = on,
      broken = false,
      published = new Date("2026-11-01T00:00:00Z"),
    ) => {
      const { id } = await trx
        .insertInto("content_item")
        .values({
          source_id: sourceId,
          guid: randomUUID(),
          canonical_url: `https://example.test/${randomUUID()}`,
          title,
          link_broken_at: broken ? new Date() : null,
          published_at: published,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("item_tagging")
        .values({
          content_item_id: id,
          difficulty: "intermediate",
          model: "m",
          prompt_version: 1,
        })
        .execute();
      if (concepts.length > 0)
        await trx
          .insertInto("item_concept")
          .values(
            concepts.map((concept_id) => ({ concept_id, content_item_id: id })),
          )
          .execute();
      return id;
    };
    await article("On A", [idA]);
    await article("On A and B", [idA, idB]);
    // Newer than "On A": of two on one concept, the newest first.
    await article(
      "On B, newer",
      [idB],
      on,
      false,
      new Date("2026-11-20T00:00:00Z"),
    );
    await article(
      "On A, oldest",
      [idA],
      on,
      false,
      new Date("2026-10-01T00:00:00Z"),
    );
    await article("On C only", [idC]);
    await article("Untagged", []);
    await article("Source off", [idA], off);
    await article("Source hidden", [idA], hidden);
    await article("Link broken", [idA], on, true);
    const finished = await article("Finished", [idA]);
    const unwanted = await article("Not wanted", [idA]);
    await trx
      .insertInto("user_article_finished")
      .values({
        user_id: userId,
        content_item_id: finished,
        method: "mark_done",
      })
      .execute();
    await trx
      .insertInto("item_feedback")
      .values({
        user_id: userId,
        content_item_id: unwanted,
        kind: "not_interested",
      })
      .execute();

    const got = await reels.related(userId, session, 3);
    // Three at most: the one on both concepts, then the newest.
    expect(got.map((r) => r.title)).toEqual([
      "On A and B",
      "On B, newer",
      "On A",
    ]);
    expect(got[0]).toMatchObject({
      sourceName: expect.stringMatching(/^reels-/),
    });
    expect(typeof got[0]?.itemId).toBe("string");
    // Another visit's watches don't count.
    expect(await reels.related(userId, randomUUID(), 3)).toEqual([]);
  });
});
