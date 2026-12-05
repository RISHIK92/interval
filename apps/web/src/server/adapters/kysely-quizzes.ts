import type { DB } from "@interval/db";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  CHECKPOINT_SIZE,
  QUIZ_SECONDS,
  SPRINT_SECONDS,
  type CheckpointAt,
  type CheckpointInfo,
  type EstimateReveal,
  type QuizFinish,
  type QuizQuestion,
  type Quizzes,
  type Streak,
} from "../ports";
import {
  dailyPoints,
  estimateScore,
  missed,
  points,
  total,
} from "@interval/scoring";
import { fsrsState, rate } from "../reviews";
import { dailyStreak } from "../streak";
import {
  chapterQuestions,
  checkpointQuestions,
  readingsDone,
  sectionOpen,
  sectionPassed,
  skipped,
} from "./checkpoints";

// The last answer in flight when the clock runs out still counts (Q-P2-14).
const GRACE = sql.raw(`interval '5 seconds'`);
const DURATION = sql.raw(`interval '${String(QUIZ_SECONDS)} seconds'`);
const SPRINT_DURATION = sql.raw(`interval '${String(SPRINT_SECONDS)} seconds'`);
const RIGHT = 0.3;
const WRONG = 0.7;
const PRACTICED = 0.5;
const MASTERED = 0.85;

// Q-P3-04: a sprint never asks what the player was served in the last 7 days, this
// sprint included.
const notServedThisWeek = (userId: string) => sql`
  q.id not in (
    select qa.question_id from quiz_answer qa
    join quiz_attempt a on a.id = qa.attempt_id
    where a.user_id = ${userId} and qa.served_at > now() - interval '7 days'
  )`;

// Live questions in articles their source's rights allow (Q-1, ING-2), as `q` and `ci`.
// ADR-0058: a question's home is its article (question.content_item_id).
// Multiple choice only: an estimate is answered with a number (P3-W13-S03). Live
// matches draw from the same (P3-W15-S03, kysely-matches.ts).
export const LIVE = sql`
  question q
  join content_item ci on ci.id = q.content_item_id and q.kind = 'choice'
  join source s on s.id = ci.source_id
   and s.rights_profile in ('full_text_internal', 'full_text_display')
`;

// P3-W13-S04, S03b: live estimates, as `q`: hand-written ones (their home is their
// source page) and those in articles their source's rights allow (ING-2) whose link
// works, since the article is all their reveal can cite (AI-3).
const LIVE_ESTIMATE = sql`(
  select q.* from question q
  where q.kind = 'estimate' and (
    q.source_url is not null
    or exists (
      select 1 from content_item ci
      join source s on s.id = ci.source_id
       and s.rights_profile in ('full_text_internal', 'full_text_display')
      where ci.id = q.content_item_id and ci.link_broken_at is null
    )
  )
) q`;

// ADR-0058 (its open question's default): an article's quiz asks up to 5 questions,
// the old quiz's length, sampled from all of the article's own.
const ARTICLE_QUIZ_SIZE = 5;

// P3-W13-S05 (§6.3, Q-P3-06; owner, 2026-11-01): the daily challenge runs the UTC
// day's set on one 2-minute clock (its points: @interval/scoring's dailyPoints).
const TODAY = sql`(now() at time zone 'utc')::date`;
const DAILY_DURATION = sql.raw(`interval '120 seconds'`);
// A daily attempt that counts as played: finished, or past its clock and grace.
const DAILY_OVER = sql`(finished_at is not null or ends_at + ${GRACE} < now())`;
// The day's questions rounds may still serve (ING-2, Q-1): a question that left the
// bank, or whose source's rights no longer allow it, since the pick is passed over.
const dailyServable = (day: RawBuilder<unknown>) => sql`
  select d.question_id, d.position from daily_challenge_question d
  where d.day = ${day} and (
    exists (select 1 from ${LIVE} where q.id = d.question_id and q.status = 'live')
    or exists (
      select 1 from ${LIVE_ESTIMATE} where q.id = d.question_id and q.status = 'live'
    )
  )`;

// Q-P2-15: a right answer moves p by 0.3(1 - p); a wrong one leaves 0.7p. `done` is the answer statement's own row (none for a repeat).
const moved = (p: RawBuilder<unknown>) => sql`
  case when (select correct from done)
    then ${p} + ${RIGHT}::float8 * (1 - ${p})
    else ${WRONG}::float8 * ${p}
  end`;

// Practiced at 0.5; mastered at 0.85 with right answers on two UTC days (owner,
// 2026-10-28: any quiz's answers count; ADR-0064: a reel's too). The statement can't
// see the answer it is recording, so its day (`done`'s: today for a sprint answer, the
// match's day for a live match answer applied later) joins the days when it is right.
// shortcut: the days come from the statement's snapshot, so a right answer on another
// UTC day committing at the same moment is missed; only across midnight, and the next
// right answer counts it. Lock the user's answers if that ever matters.
const stateOf = (
  p: RawBuilder<unknown>,
  conceptId: RawBuilder<unknown>,
  userId: string,
) => sql`
  (case
    when ${p} >= ${MASTERED}::float8 and (
      select count(distinct day) from (
        select (qa.answered_at at time zone 'UTC')::date as day
        from quiz_answer qa
        join quiz_attempt a on a.id = qa.attempt_id and a.user_id = ${userId}
        join question_concept qc
          on qc.question_id = qa.question_id and qc.concept_id = ${conceptId}
        where qa.correct
        union
        -- ADR-0064: a reel's quiz card or predict beat is practice too.
        select (ra.answered_at at time zone 'UTC')::date
        from reel_answer ra
        where ra.user_id = ${userId} and ra.concept_id = ${conceptId} and ra.correct
        union
        select (select day from done) where (select correct from done)
      ) days
    ) >= 2 then 'mastered'
    when ${p} >= ${PRACTICED}::float8 then 'practiced'
    else 'explored'
  end)::learner_state`;

// PER-2, Q-P2-15: an answer's evidence moves each live concept `concepts` selects (one
// `concept_id` column), from the statement's `done` (the answer's correctness and UTC
// day; none for a repeat). In concept order, so answers at once lock shared rows in one
// order. Sprint answers, live match answers (P3-W15-S05) and reel answers (ADR-0064)
// all use it.
export const masteryFrom = (
  userId: string,
  concepts: RawBuilder<unknown>,
) => sql`
  insert into concept_mastery
    (user_id, concept_id, probability, state, evidence_count)
  select ${userId}, t.concept_id, ${moved(sql`0`)},
         ${stateOf(moved(sql`0`), sql`t.concept_id`, userId)}, 1
  from (${concepts}) t
  join concept c on c.id = t.concept_id and c.retired_at is null
  where exists (select 1 from done)
  order by t.concept_id
  on conflict (user_id, concept_id) do update set
    probability = ${moved(sql`concept_mastery.probability`)},
    state = ${stateOf(
      moved(sql`concept_mastery.probability`),
      sql`excluded.concept_id`,
      userId,
    )},
    evidence_count = concept_mastery.evidence_count + 1,
    updated_at = now()`;

// The concepts a bank question tests, for masteryFrom.
const testedBy = (questionId: string) =>
  sql`select concept_id from question_concept where question_id = ${questionId}`;

// Kysely can't nest transactions: inside one (as the tests run), use it.
export const inTransaction = <T>(
  db: Kysely<DB>,
  body: (trx: Kysely<DB>) => Promise<T>,
): Promise<T> => (db.isTransaction ? body(db) : db.transaction().execute(body));

// P2-W9-S04 (PER-2, Q-P2-16): each live concept the attempt's answered questions test
// gets one FSRS rating: Good when all its answers were right, Again when any was
// wrong.
async function rateConcepts(
  trx: Kysely<DB>,
  userId: string,
  attemptId: string,
  now: Date,
): Promise<void> {
  const results = await trx
    .selectFrom("quiz_answer as qa")
    .innerJoin("question_concept as qc", "qc.question_id", "qa.question_id")
    .innerJoin("concept as c", "c.id", "qc.concept_id")
    .select([
      "qc.concept_id",
      sql<boolean>`bool_and(qa.correct)`.as("all_right"),
    ])
    .where("qa.attempt_id", "=", attemptId)
    // An estimate's answer has no right or wrong (P3-W13-S04): never a rating.
    .where("qa.correct", "is not", null)
    .where("c.retired_at", "is", null)
    .groupBy("qc.concept_id")
    .orderBy("qc.concept_id")
    .execute();
  await rateReviews(
    trx,
    userId,
    results.map((r) => ({ conceptId: r.concept_id, right: r.all_right })),
    now,
  );
}

// One FSRS rating per concept given (Good when right, Again when not): a quiz's
// (rateConcepts) or a reel answer's (ADR-0064). Cards are locked in concept order, like
// mastery's rows.
export async function rateReviews(
  trx: Kysely<DB>,
  userId: string,
  ratings: { conceptId: string; right: boolean }[],
  now: Date,
): Promise<void> {
  if (ratings.length === 0) return;
  // Two of the user's ratings at once (two quizzes finishing, a reel answer) would both
  // read "no card" for a new concept: one at a time per user, for this transaction.
  await sql`select pg_advisory_xact_lock(hashtext(${`concept_review:${userId}`}))`.execute(
    trx,
  );
  const existing = await trx
    .selectFrom("concept_review")
    .selectAll()
    .where("user_id", "=", userId)
    .where(
      "concept_id",
      "in",
      ratings.map((r) => r.conceptId),
    )
    .orderBy("concept_id")
    .forUpdate()
    .execute();
  const byConcept = new Map(existing.map((r) => [r.concept_id, r]));
  for (const { conceptId: concept_id, right } of ratings) {
    const was = byConcept.get(concept_id);
    const next = rate(
      was === undefined
        ? null
        : {
            due: was.due,
            stability: was.stability,
            difficulty: was.difficulty,
            scheduledDays: was.scheduled_days,
            learningSteps: was.learning_steps,
            reps: was.reps,
            lapses: was.lapses,
            state: fsrsState(was.state),
            lastReview: was.last_review,
          },
      right,
      now,
    );
    const row = {
      due: next.due,
      stability: next.stability,
      difficulty: next.difficulty,
      scheduled_days: next.scheduledDays,
      learning_steps: next.learningSteps,
      reps: next.reps,
      lapses: next.lapses,
      state: next.state,
      last_review: next.lastReview,
    };
    await trx
      .insertInto("concept_review")
      .values({ user_id: userId, concept_id, ...row })
      .onConflict((oc) =>
        oc.columns(["user_id", "concept_id"]).doUpdateSet(row),
      )
      .execute();
  }
}

// P2-W10-S04 (§5F, Q-P2-26), after the ratings: a passed checkpoint raises each of
// its section's (or, P2-W11-S06, its book chapter's) live concepts to at least
// practiced (a mastered one stays mastered); the concepts of its wrong answers,
// passed or not, are due for review now.
async function settleCheckpoint(
  trx: Kysely<DB>,
  userId: string,
  attemptId: string,
  now: Date,
): Promise<void> {
  const attempt = await trx
    .selectFrom("quiz_attempt as a")
    .select([
      "a.path_section_id",
      "a.book_chapter_id",
      "a.pass_mark",
      sql<number>`(select count(*)::int from quiz_answer qa
        where qa.attempt_id = a.id and qa.correct)`.as("correct"),
    ])
    .where("a.id", "=", attemptId)
    .executeTakeFirstOrThrow();
  // Not a checkpoint. (pass_mark isn't null then: greatest() skips the null size.)
  if (
    (attempt.path_section_id === null && attempt.book_chapter_id === null) ||
    attempt.pass_mark === null
  )
    return;
  const concepts =
    attempt.path_section_id !== null
      ? sql`select concept_id from path_section_concept
          where section_id = ${attempt.path_section_id}`
      : sql`select concept_id from book_chapter_concept
          where chapter_id = ${attempt.book_chapter_id}`;
  const passed = attempt.correct >= attempt.pass_mark;
  await trx
    .updateTable("quiz_attempt")
    .set({ checkpoint_passed: passed })
    .where("id", "=", attemptId)
    .execute();
  // ADR-0066: a checkpoint taken, passed or not, marks its path as the one last
  // worked on, which the feed's path card follows. At its finish, never later: one
  // left behind and closed days on mustn't overtake a path read since.
  if (attempt.path_section_id !== null)
    await sql`
      update user_path up set updated_at = greatest(up.updated_at, ${now}::timestamptz)
      from path_section s
      where s.id = ${attempt.path_section_id} and up.path_id = s.path_id
        and up.user_id = ${userId} and up.status = 'active'
    `.execute(trx);
  if (passed)
    // In concept order, like the answers' mastery rows (PER-2).
    await sql`
      insert into concept_mastery
        (user_id, concept_id, probability, state, evidence_count)
      select ${userId}, pc.concept_id, ${PRACTICED}::float8, 'practiced', 1
      from (${concepts}) pc
      join concept c on c.id = pc.concept_id and c.retired_at is null
      order by pc.concept_id
      on conflict (user_id, concept_id) do update set
        probability = greatest(concept_mastery.probability, ${PRACTICED}::float8),
        state = case when concept_mastery.state = 'mastered'
          then 'mastered'::learner_state else 'practiced'::learner_state end,
        evidence_count = concept_mastery.evidence_count + 1,
        updated_at = now()
    `.execute(trx);
  // The cards were just made or rated (rateConcepts), so each missed concept has one.
  await sql`
    update concept_review set due = ${now}
    where user_id = ${userId} and concept_id in (
      select qc.concept_id from quiz_answer qa
      join question_concept qc on qc.question_id = qa.question_id
      join concept c on c.id = qc.concept_id and c.retired_at is null
      where qa.attempt_id = ${attemptId} and not qa.correct
    )
  `.execute(trx);
}

// Where an attempt's checkpoint belongs; null when it isn't one.
function checkpointAt(row: {
  path_section_id: string | null;
  path_id: string | null;
  book_chapter_id: string | null;
  book_id: string | null;
}): CheckpointAt | null {
  if (row.path_section_id !== null && row.path_id !== null)
    return {
      kind: "path",
      pathId: row.path_id,
      sectionId: row.path_section_id,
    };
  if (row.book_chapter_id !== null && row.book_id !== null)
    return {
      kind: "book",
      bookId: row.book_id,
      chapterId: row.book_chapter_id,
    };
  return null;
}

type Open = {
  question_id: string;
  stem: string;
  ai_drafted: boolean;
  kind: "choice" | "estimate";
  options: string[] | null;
  unit: string | null;
  served_at: Date;
  over: boolean;
};

// The concepts due for review with a live question its rights allow (ING-2), most
// overdue first: one session's worth (Q-P2-17).
const REVIEW_SIZE = 10;
// A review left this long since its last question is over (suggested default,
// 2026-10-28): what was answered is rated, and the next review takes the due list
// as it is then.
const REVIEW_IDLE = sql.raw(`interval '30 minutes'`);
const dueConcepts = (userId: string) => sql<{
  id: string;
  name: string;
  days_since: number | null;
}>`
  select c.id, c.name,
    floor(extract(epoch from now() - r.last_review) / 86400)::int as days_since
  from concept_review r
  join concept c on c.id = r.concept_id and c.retired_at is null
  where r.user_id = ${userId} and r.due <= now()
    and exists (
      select 1 from ${LIVE}
      join question_concept qc on qc.question_id = q.id
      where q.status = 'live' and qc.concept_id = r.concept_id
    )
  order by r.due, c.id
  limit ${REVIEW_SIZE}
`;

export function kyselyQuizzes(db: Kysely<DB>): Quizzes {
  // §6.1: a sprint's (and the daily challenge's) misses go back to reading, at the
  // articles their questions came from (ADR-0058), while their rights allow them
  // (ING-2) and links work.
  const missedArticles = (attemptId: string, from: Kysely<DB> = db) =>
    from
      .selectFrom("quiz_answer as qa")
      .innerJoin("question as q", "q.id", "qa.question_id")
      .innerJoin("content_item as ci", "ci.id", "q.content_item_id")
      .innerJoin("source as s", "s.id", "ci.source_id")
      .select([
        "ci.id as item_id",
        "ci.title",
        sql<boolean>`coalesce(ci.frameable, false)`.as("frameable"),
      ])
      .distinct()
      .where("qa.attempt_id", "=", attemptId)
      .where("qa.correct", "=", false)
      .where("ci.link_broken_at", "is", null)
      .where("s.rights_profile", "in", [
        "full_text_internal",
        "full_text_display",
      ])
      .orderBy("ci.id")
      .execute();

  // Q-P2-16: a card is made by a quiz answer, so a quiz left behind (the tab closed
  // before the finish) is closed and rated: a sprint at its clock's end, a review at
  // its last activity once it has been idle for REVIEW_IDLE.
  // A finished attempt's counts, and for a checkpoint whether it passed.
  const summary = async (
    userId: string,
    attemptId: string,
    firstTime: boolean,
  ): Promise<QuizFinish | null> => {
    const row = await db
      .selectFrom("quiz_attempt as a")
      .leftJoin("path_section as s", "s.id", "a.path_section_id")
      .leftJoin("book_chapter as bc", "bc.id", "a.book_chapter_id")
      .leftJoin("quiz_answer as qa", (join) =>
        join
          .onRef("qa.attempt_id", "=", "a.id")
          .on("qa.answered_at", "is not", null),
      )
      .select([
        "a.sprint",
        "a.estimation",
        sql<boolean>`a.daily_day is not null`.as("daily"),
        "a.path_section_id",
        "a.book_chapter_id",
        "a.checkpoint_passed",
        "s.path_id",
        "bc.book_id",
        sql<number>`count(qa.question_id)::int`.as("answered"),
        // An estimate counts as correct at full points (P3-W13-S04).
        sql<number>`count(*) filter (where qa.correct or qa.score = 1)::int`.as(
          "correct",
        ),
        sql<number>`count(*) filter (where qa.correct)::int`.as(
          "choices_right",
        ),
        sql<number[]>`array_remove(array_agg(qa.score), null)`.as("scores"),
      ])
      .where("a.id", "=", attemptId)
      .where("a.user_id", "=", userId)
      .groupBy(["a.id", "s.path_id", "bc.book_id"])
      .executeTakeFirst();
    if (row === undefined) return null;
    const at = checkpointAt(row);
    // P3-W18-S03: what its results page sends back to reading (Read again).
    const articles =
      row.sprint || row.daily ? await missedArticles(attemptId) : [];
    const estimates =
      row.estimation || row.daily
        ? (await reveals(userId, attemptId).execute()).map(asReveal)
        : [];
    const missedItems = new Set([
      ...articles.map((m) => m.item_id),
      ...estimates.flatMap((e) =>
        e.source?.kind === "article" && missed(e.score)
          ? [e.source.itemId]
          : [],
      ),
    ]);
    return {
      missed: [...missedItems].map((itemId) => ({ itemId })),
      answered: row.answered,
      correct: row.correct,
      firstTime,
      checkpoint:
        at === null || row.checkpoint_passed === null
          ? null
          : { at, passed: row.checkpoint_passed },
      sprint: row.sprint,
      estimation: row.estimation ? { points: total(row.scores) } : null,
      daily: row.daily
        ? { points: dailyPoints(row.choices_right, row.scores) }
        : null,
    };
  };

  // Q-P3-07: the UTC days the player finished a daily challenge; one past its clock
  // and grace counts though nothing has closed it yet (a tab closed mid-game). A
  // shared card's (P3-W13-S06) is as of its own day.
  const streak = async (userId: string, asOf?: string): Promise<Streak> => {
    const day = asOf === undefined ? TODAY : sql`${asOf}::date`;
    const { rows } = await sql<{ day: string; today: string }>`
      select daily_day::text as day, ${day}::text as today from quiz_attempt
      where user_id = ${userId} and daily_day <= ${day} and ${DAILY_OVER}
    `.execute(db);
    const today = rows[0]?.today;
    return today === undefined
      ? { days: 0, freezes: 0 }
      : dailyStreak(
          rows.map((r) => r.day),
          today,
        );
  };

  const closeStale = async (
    userId: string,
  ): Promise<(QuizFinish & { attemptId: string })[]> => {
    // greatest() skips nulls: a review's last activity is its newest serve or answer,
    // or its start.
    const { rows: stale } = await sql<{ id: string; ended: Date }>`
      select a.id, coalesce(a.ends_at, last.at) as ended
      from quiz_attempt a
      cross join lateral (
        select greatest(a.started_at, max(qa.served_at), max(qa.answered_at)) as at
        from quiz_answer qa where qa.attempt_id = a.id
      ) last
      where a.user_id = ${userId} and a.finished_at is null
        and case when a.review then last.at + ${REVIEW_IDLE}
                 else a.ends_at + ${GRACE} end < now()
    `.execute(db);
    const done: (QuizFinish & { attemptId: string })[] = [];
    for (const { id, ended } of stale) {
      const closed = await inTransaction(db, async (trx) => {
        const row = await trx
          .updateTable("quiz_attempt")
          .set({ finished_at: ended })
          .where("id", "=", id)
          .where("finished_at", "is", null)
          .returning("finished_at")
          .executeTakeFirst();
        if (row?.finished_at == null) return false;
        await rateConcepts(trx, userId, id, row.finished_at);
        await settleCheckpoint(trx, userId, id, row.finished_at);
        return true;
      });
      // Another request closed it first: that one reports it.
      const counts = closed ? await summary(userId, id, true) : null;
      if (counts !== null) done.push({ ...counts, attemptId: id });
    }
    return done;
  };

  // The attempt's open (served, unanswered) question, with whether the clock is out.
  const open = async (attemptId: string): Promise<Open | undefined> => {
    const { rows } = await sql<Open>`
      select qa.question_id, q.stem, q.generator_model is not null as ai_drafted,
             q.kind, q.options, q.unit, qa.served_at,
             (coalesce(now() > a.ends_at + ${GRACE}, false)
               or a.finished_at is not null) as over
      from quiz_answer qa
      join quiz_attempt a on a.id = qa.attempt_id
      join question q on q.id = qa.question_id
      where qa.attempt_id = ${attemptId} and qa.answered_at is null
    `.execute(db);
    return rows[0];
  };
  // question_shape: a choice has options, an estimate a unit.
  const asQuestion = (row: Open): QuizQuestion => {
    const base = {
      questionId: row.question_id,
      stem: row.stem,
      servedAt: row.served_at,
      aiDrafted: row.ai_drafted,
    };
    if (row.kind === "estimate" && row.unit !== null)
      return { ...base, kind: "estimate", unit: row.unit };
    if (row.kind === "choice" && row.options !== null)
      return { ...base, kind: "choice", options: row.options };
    throw new Error(`question ${row.question_id} breaks question_shape`);
  };

  // P3-W13-S04, S03b: an attempt's answered estimates with the real answer and its
  // source (AI-3): a hand-written question's page, or its article while its rights
  // allow it and its link works (ING-2, as the sprint's misses; ADR-0058).
  const reveals = (userId: string, attemptId: string) =>
    db
      .selectFrom("quiz_answer as qa")
      .innerJoin("quiz_attempt as a", "a.id", "qa.attempt_id")
      .innerJoin("question as q", "q.id", "qa.question_id")
      .leftJoin("content_item as ci", (join) =>
        join
          .onRef("ci.id", "=", "q.content_item_id")
          .on("ci.link_broken_at", "is", null),
      )
      .leftJoin("source as s", (join) =>
        join
          .onRef("s.id", "=", "ci.source_id")
          .on("s.rights_profile", "in", [
            "full_text_internal",
            "full_text_display",
          ]),
      )
      .select([
        "q.id as question_id",
        "q.stem",
        sql<boolean>`q.generator_model is not null`.as("ai_drafted"),
        "qa.guess",
        "q.answer",
        "q.unit",
        "qa.score",
        "q.citation",
        "q.source_title",
        "q.source_url",
        "ci.title as article_title",
        "ci.id as item_id",
        sql<boolean>`coalesce(ci.frameable, false)`.as("frameable"),
        sql<boolean>`s.id is not null`.as("allowed"),
        sql<boolean>`exists (
          select 1 from question_flag f
          where f.user_id = ${userId} and f.question_id = q.id
        )`.as("flagged"),
      ])
      .where("qa.attempt_id", "=", attemptId)
      .where("a.user_id", "=", userId)
      .where("q.kind", "=", "estimate")
      .where("qa.guess", "is not", null)
      .$narrowType<{
        guess: number;
        answer: number;
        unit: string;
        score: number;
      }>();
  const asReveal = (
    row: Awaited<ReturnType<ReturnType<typeof reveals>["execute"]>>[number],
  ): EstimateReveal => ({
    questionId: row.question_id,
    stem: row.stem,
    aiDrafted: row.ai_drafted,
    guess: row.guess,
    answer: row.answer,
    unit: row.unit,
    score: row.score,
    source:
      row.source_url !== null && row.source_title !== null
        ? {
            kind: "page",
            url: row.source_url,
            title: row.source_title,
            citation: row.citation,
          }
        : row.allowed && row.item_id !== null && row.article_title !== null
          ? {
              kind: "article",
              itemId: row.item_id,
              articleTitle: row.article_title,
              frameable: row.frameable,
            }
          : null,
  });

  const checkpointInfo = async (
    attemptId: string,
    at: CheckpointAt,
    taken: { size: number; passMark: number; passed: boolean },
  ): Promise<CheckpointInfo> => {
    const { rows: missed } = await sql<{ name: string }>`
      select distinct c.name from quiz_answer qa
      join question_concept qc on qc.question_id = qa.question_id
      join concept c on c.id = qc.concept_id and c.retired_at is null
      where qa.attempt_id = ${attemptId} and not qa.correct
      order by c.name
    `.execute(db);
    if (at.kind === "book") {
      const chapter = await db
        .selectFrom("book_chapter as bc")
        .select([
          "bc.title",
          sql<string[]>`array(
            select c.name from book_chapter_concept k
            join concept c on c.id = k.concept_id and c.retired_at is null
            where k.chapter_id = bc.id order by c.name)`.as("concepts"),
        ])
        .where("bc.id", "=", at.chapterId)
        .executeTakeFirstOrThrow();
      return {
        at,
        title: chapter.title,
        concepts: chapter.concepts,
        ...taken,
        next: null,
        missed: missed.map((m) => m.name),
      };
    }
    const names = (section: RawBuilder<unknown>) => sql<string[]>`array(
      select c.name from path_section_concept pc
      join concept c on c.id = pc.concept_id
      where pc.section_id = ${section} order by c.name)`;
    const row = await db
      .selectFrom("path_section as s")
      .select([
        names(sql`s.id`).as("concepts"),
        sql<string[] | null>`(
          select ${names(sql`n.id`)} from path_section n
          where n.path_id = s.path_id and n.ordinal > s.ordinal
          order by n.ordinal limit 1)`.as("next"),
      ])
      .where("s.id", "=", at.sectionId)
      .executeTakeFirstOrThrow();
    return {
      at,
      title: row.concepts.join(", "),
      concepts: row.concepts,
      ...taken,
      next: row.next,
      missed: missed.map((m) => m.name),
    };
  };

  // P3-W13-S02, S04: one running sprint, and one running estimation round, per user
  // (an index); a double tap, or a start while one runs, meets it. Callers close
  // games past their clock first.
  const startGame = async (userId: string, estimation: boolean) => {
    const running = () =>
      db
        .selectFrom("quiz_attempt")
        .select(["id", sql<Date>`ends_at`.as("ends_at")])
        .where("user_id", "=", userId)
        .where("sprint", "=", true)
        .where("estimation", "=", estimation)
        .where("finished_at", "is", null)
        .executeTakeFirst();
    const was = await running();
    if (was !== undefined)
      return { attemptId: was.id, endsAt: was.ends_at, firstTime: false };
    const { rows } = await sql<{ id: string; ends_at: Date }>`
      insert into quiz_attempt (user_id, sprint, estimation, ends_at)
      select ${userId}, true, ${estimation},
        now() + ${estimation ? DURATION : SPRINT_DURATION}
      where exists (
        select 1 from ${estimation ? LIVE_ESTIMATE : LIVE}
        where q.status = 'live' and ${notServedThisWeek(userId)}
      )
      on conflict (user_id, estimation) where sprint and finished_at is null
      do nothing
      returning id, ends_at
    `.execute(db);
    const made = rows[0];
    if (made !== undefined)
      return { attemptId: made.id, endsAt: made.ends_at, firstTime: true };
    const won = await running();
    return won === undefined
      ? null
      : { attemptId: won.id, endsAt: won.ends_at, firstTime: false };
  };

  return {
    closeStale,

    // P3-W15-S05 (PER-2, ARCH-2): the worker recorded the answers; the rules are here.
    applyMatchEvidence: (userId) =>
      inTransaction(db, async (trx) => {
        // Locked, skipping one another page load already has: each applies once.
        const { rows: pending } = await sql<{
          id: string;
          outcome: "finished" | "abandoned";
          won: boolean | null;
          abandoned: boolean;
        }>`
          select a.id, m.outcome, m.winner_id = ${userId} as won,
                 coalesce(p.abandoned, false) as abandoned
          from quiz_attempt a
          join game_match m on m.id = a.match_id
          left join game_match_player p
            on p.match_id = a.match_id and p.user_id = a.user_id
          where a.user_id = ${userId} and a.match_id is not null
            and a.evidence_applied_at is null
          order by a.id
          for update of a skip locked
        `.execute(trx);
        const misses = new Map<string, { itemId: string }[]>();
        for (const attempt of pending) {
          misses.set(
            attempt.id,
            (await missedArticles(attempt.id, trx)).map((m) => ({
              itemId: m.item_id,
            })),
          );
          const { rows: answers } = await sql<{
            question_id: string;
            correct: boolean;
            day: string;
          }>`
            select question_id, correct,
                   (answered_at at time zone 'UTC')::date::text as day
            from quiz_answer
            where attempt_id = ${attempt.id} and correct is not null
            order by question_id
          `.execute(trx);
          for (const answer of answers)
            // As a sprint answer counts (the `answer` statement): the question's counts
            // and the evidence for each concept it tests.
            await sql`
              with done as (
                select ${answer.correct}::boolean as correct, ${answer.day}::date as day
              ),
              counted as (
                update question
                set answer_count = answer_count + 1,
                    correct_count = correct_count + ${answer.correct ? 1 : 0}
                where id = ${answer.question_id}
              ),
              mastery as (${masteryFrom(userId, testedBy(answer.question_id))})
              select 1
            `.execute(trx);
          // Rated now: a review since the match (a sprint) must not be moved back.
          await rateConcepts(trx, userId, attempt.id, new Date());
          await trx
            .updateTable("quiz_attempt")
            .set({ evidence_applied_at: sql<Date>`now()` })
            .where("id", "=", attempt.id)
            .execute();
        }
        return pending.map(({ id, outcome, won, abandoned }) => ({
          outcome,
          won: won === true,
          abandoned,
          missed: misses.get(id) ?? [],
        }));
      }),

    start: async (userId, itemId) => {
      const running = await db
        .selectFrom("quiz_attempt")
        // A sprint (content_item_id set) always has an end.
        .select(["id", sql<Date>`ends_at`.as("ends_at")])
        .where("user_id", "=", userId)
        .where("content_item_id", "=", itemId)
        .where("finished_at", "is", null)
        .where(sql<boolean>`ends_at > now()`)
        .orderBy("started_at", "desc")
        .executeTakeFirst();
      if (running !== undefined)
        return {
          attemptId: running.id,
          endsAt: running.ends_at,
          firstTime: false,
        };
      const { rows } = await sql<{ id: string; ends_at: Date }>`
        insert into quiz_attempt (user_id, content_item_id, ends_at)
        select ${userId}, ${itemId}, now() + ${DURATION}
        where exists (
          select 1 from ${LIVE}
          where q.status = 'live' and q.content_item_id = ${itemId}
        )
        returning id, ends_at
      `.execute(db);
      const row = rows[0];
      return row === undefined
        ? null
        : { attemptId: row.id, endsAt: row.ends_at, firstTime: true };
    },

    next: async (userId, attemptId) => {
      const attempt = await db
        .selectFrom("quiz_attempt")
        .select([
          "review",
          "sprint",
          "estimation",
          sql<boolean>`daily_day is not null`.as("daily"),
          "path_section_id",
          "book_chapter_id",
          "checkpoint_size",
          sql<boolean>`coalesce(now() > ends_at, false)
            or finished_at is not null`.as("ended"),
        ])
        .where("id", "=", attemptId)
        .where("user_id", "=", userId)
        .executeTakeFirst();
      if (attempt === undefined) return null;
      const current = await open(attemptId);
      if (current !== undefined)
        return current.over ? "over" : asQuestion(current);
      if (attempt.ended) return "over";
      const section = attempt.path_section_id;
      const chapter = attempt.book_chapter_id;
      if (section !== null || chapter !== null) {
        // P2-W10-S04: up to its size; the section's own readings' questions first,
        // then its concepts' at random (a book chapter: its own, P2-W11-S06).
        // Questions the user's last checkpoint on it asked come after all the rest
        // (own or not), so a retry isn't the same quiz.
        const same =
          section !== null
            ? sql`path_section_id = ${section}`
            : sql`book_chapter_id = ${chapter}`;
        const candidates =
          section !== null
            ? checkpointQuestions(userId, sql`${section}`)
            : chapterQuestions(sql`${chapter}`);
        await sql`
          with last as (
            select qa.question_id from quiz_answer qa
            where qa.attempt_id = (
              select id from quiz_attempt
              where user_id = ${userId} and ${same}
                and id <> ${attemptId} and finished_at is not null
              order by started_at desc
              limit 1
            )
          ),
          pick as (
            select id from (${candidates}) cq
            where id not in (
              select question_id from quiz_answer where attempt_id = ${attemptId}
            )
            order by id in (select question_id from last), tier, ro, qo, random()
            limit 1
          )
          insert into quiz_answer (attempt_id, question_id)
          select ${attemptId}, id from pick
          where (select count(*) from quiz_answer where attempt_id = ${attemptId})
            < ${attempt.checkpoint_size}
          on conflict do nothing
        `.execute(db);
        const served = await open(attemptId);
        return served === undefined || served.over
          ? "over"
          : asQuestion(served);
      }
      if (attempt.daily) {
        // P3-W13-S05: the day's set in its order, the same for everyone.
        await sql`
          insert into quiz_answer (attempt_id, question_id)
          select ${attemptId}, s.question_id
          from (${dailyServable(sql`(
            select daily_day from quiz_attempt where id = ${attemptId}
          )`)}) s
          where s.question_id not in (
            select question_id from quiz_answer where attempt_id = ${attemptId}
          )
          order by s.position
          limit 1
          on conflict do nothing
        `.execute(db);
        const served = await open(attemptId);
        return served === undefined || served.over
          ? "over"
          : asQuestion(served);
      }
      if (attempt.sprint) {
        // P3-W13-S02, Q-P3-04 (owner, 2026-10-31): a question on a concept the player
        // has explored or better, then on their goals' concepts, then any (a guest or a
        // new account has neither); nearest their level (none set: no preference;
        // a question without a difficulty counts as one step off); never one they
        // were served in the last 7 days.
        // shortcut: order by random() over the whole bank, as Test 60s's; sample past
        // a few thousand questions.
        await sql`
          with goals as materialized (
            select concept_id from user_goal_concepts(${userId})
          ),
          pick as (
            select q.id
            from ${attempt.estimation ? LIVE_ESTIMATE : LIVE}
            left join user_preferences p on p.user_id = ${userId}
            cross join lateral (
              select coalesce(min(case
                when cm.concept_id is not null then 0
                when g.concept_id is not null then 1
              end), 2) as tier
              from question_concept qc
              join concept c on c.id = qc.concept_id and c.retired_at is null
              left join concept_mastery cm
                on cm.user_id = ${userId} and cm.concept_id = qc.concept_id
              left join goals g on g.concept_id = qc.concept_id
              where qc.question_id = q.id
            ) t
            where q.status = 'live' and ${notServedThisWeek(userId)}
            order by t.tier,
              coalesce(abs(
                array_position(enum_range(null::difficulty), q.difficulty)
                - array_position(enum_range(null::difficulty), p.level)), 1),
              random()
            limit 1
          )
          insert into quiz_answer (attempt_id, question_id)
          select ${attemptId}, id from pick
          on conflict do nothing
        `.execute(db);
        const served = await open(attemptId);
        return served === undefined || served.over
          ? "over"
          : asQuestion(served);
      }
      if (attempt.review) {
        // Q-P2-17: the session's first concept no served question tests yet, with a
        // live question on it at random; a concept with none left is passed over.
        await sql`
          with covered as (
            select qc.concept_id from quiz_answer qa
            join question_concept qc on qc.question_id = qa.question_id
            where qa.attempt_id = ${attemptId}
          ),
          pick as (
            select q.id
            from ${LIVE}
            join question_concept qc on qc.question_id = q.id
            join quiz_attempt_concept ac on ac.concept_id = qc.concept_id
            join concept c on c.id = ac.concept_id and c.retired_at is null
            where ac.attempt_id = ${attemptId}
              and q.status = 'live'
              and ac.concept_id not in (select concept_id from covered)
            order by ac.ordinal, random()
            limit 1
          )
          insert into quiz_answer (attempt_id, question_id)
          select ${attemptId}, id from pick
          on conflict do nothing
        `.execute(db);
        const served = await open(attemptId);
        return served === undefined || served.over
          ? "over"
          : asQuestion(served);
      }
      // ADR-0058: up to ARTICLE_QUIZ_SIZE questions. A sample of the article's own,
      // drawn by a hash of the attempt and question so every request of the attempt
      // sees the same sample (another attempt draws another), asked in the article's
      // order; then (an article with fewer) live questions on the same (live)
      // concepts at random; never one already served in this attempt. A second
      // request racing this one serves nothing (one open question per attempt).
      // shortcut: order by random() over every related question; fine for a few
      // thousand questions, sample (tablesample or a precomputed list) past that.
      await sql`
        with a as (select * from quiz_attempt where id = ${attemptId}),
        own as (
          select q.id, q.article_ordinal,
                 md5(a.id::text || ':' || q.id::text) as draw
          from ${LIVE}, a
          where q.status = 'live' and q.content_item_id = a.content_item_id
        ),
        sampled as (
          select id, 0 as tier, article_ordinal as ao, 0::float8 as r from own
          order by draw
          limit ${ARTICLE_QUIZ_SIZE}
        ),
        concepts as (
          select distinct qc.concept_id from question_concept qc
          join concept c on c.id = qc.concept_id and c.retired_at is null
          where qc.question_id in (select id from own)
        ),
        related as (
          select q.id, 1, 0, random()
          from ${LIVE}
          where q.status = 'live'
            and q.id not in (select id from own)
            and exists (
              select 1 from question_concept qc
              where qc.question_id = q.id
                and qc.concept_id in (select concept_id from concepts)
            )
        ),
        pick as (
          select id from (select * from sampled union all select * from related) c
          where id not in (
            select question_id from quiz_answer where attempt_id = ${attemptId}
          )
          order by tier, ao, r
          limit 1
        )
        insert into quiz_answer (attempt_id, question_id)
        select ${attemptId}, id from pick
        where (select count(*) from quiz_answer where attempt_id = ${attemptId})
          < ${ARTICLE_QUIZ_SIZE}
        on conflict do nothing
      `.execute(db);
      const served = await open(attemptId);
      return served === undefined || served.over ? "over" : asQuestion(served);
    },

    answer: async (userId, attemptId, questionId, chosen) => {
      // One statement: the answer and its question's counts together, and only for
      // the first answer (LOAD-5: a resubmission updates nothing).
      const { rows } = await sql<{
        correct: boolean;
        key: number;
        served_at: Date;
        answered_at: Date;
      }>`
        with done as (
          update quiz_answer qa
          set chosen = ${chosen}, correct = (q.correct = ${chosen}),
              answered_at = now()
          from question q, quiz_attempt a
          where qa.attempt_id = ${attemptId} and qa.question_id = ${questionId}
            and qa.answered_at is null
            and q.id = qa.question_id and q.kind = 'choice'
            and a.id = qa.attempt_id and a.user_id = ${userId}
            and coalesce(now() <= a.ends_at + ${GRACE}, true)
            -- Not locked: an answer committing while its quiz's finish is rating can
            -- count toward mastery but not the rating. Only a racing double submit;
            -- the page finishes after the last answer's redirect.
            and a.finished_at is null
          returning qa.correct, q.correct as key, qa.served_at, qa.answered_at,
                    (qa.answered_at at time zone 'UTC')::date as day
        ),
        counted as (
          update question
          set answer_count = answer_count + 1,
              correct_count = correct_count + (select count(*) from done where correct)
          where id = ${questionId} and exists (select 1 from done)
        ),
        -- PER-2, Q-P2-15: quiz evidence moves each live concept the question tests
        -- strongly. p is moved from the locked row (do update), so two answers at once
        -- both count; in id order, so they lock shared rows in one order.
        mastery as (${masteryFrom(userId, testedBy(questionId))})
        select * from done
      `.execute(db);
      const first = rows[0];
      if (first !== undefined)
        return {
          correct: first.correct,
          correctOption: first.key,
          servedAt: first.served_at,
          answeredAt: first.answered_at,
          firstTime: true,
        };
      const stored = await db
        .selectFrom("quiz_answer as qa")
        .innerJoin("quiz_attempt as a", "a.id", "qa.attempt_id")
        .innerJoin("question as q", "q.id", "qa.question_id")
        .select([
          "qa.correct",
          "qa.served_at",
          "qa.answered_at",
          "q.correct as key",
        ])
        .where("qa.attempt_id", "=", attemptId)
        .where("qa.question_id", "=", questionId)
        .where("a.user_id", "=", userId)
        // Quizzes serve multiple choice only, which always has a key.
        .where("q.kind", "=", "choice")
        .$narrowType<{ key: number }>()
        .executeTakeFirst();
      if (stored === undefined) return null;
      if (stored.correct === null || stored.answered_at === null) return "late";
      return {
        correct: stored.correct,
        correctOption: stored.key,
        servedAt: stored.served_at,
        answeredAt: stored.answered_at,
        firstTime: false,
      };
    },

    answerEstimate: async (userId, attemptId, questionId, guess) => {
      const served = await db
        .selectFrom("quiz_answer as qa")
        .innerJoin("quiz_attempt as a", "a.id", "qa.attempt_id")
        .innerJoin("question as q", "q.id", "qa.question_id")
        .select([
          "q.answer",
          "q.unit",
          "qa.score",
          "qa.served_at",
          "qa.answered_at",
        ])
        .where("qa.attempt_id", "=", attemptId)
        .where("qa.question_id", "=", questionId)
        .where("a.user_id", "=", userId)
        .where("q.kind", "=", "estimate")
        .$narrowType<{ answer: number; unit: string }>()
        .executeTakeFirst();
      if (served === undefined) return null;
      const result = (score: number, answeredAt: Date, firstTime: boolean) => ({
        answer: served.answer,
        unit: served.unit,
        score,
        servedAt: served.served_at,
        answeredAt,
        firstTime,
      });
      if (served.score !== null && served.answered_at !== null)
        return result(served.score, served.answered_at, false);
      // C-27's one implementation; the update only takes the first answer, in time
      // (LOAD-5). No mastery, rating or answer counts: a game score only (owner,
      // 2026-10-31).
      const score = estimateScore(guess, served.answer);
      const { rows } = await sql<{ answered_at: Date }>`
        update quiz_answer qa
        set guess = ${guess}, score = ${score}, answered_at = now()
        from quiz_attempt a
        where qa.attempt_id = ${attemptId} and qa.question_id = ${questionId}
          and qa.answered_at is null
          and a.id = qa.attempt_id and a.user_id = ${userId}
          and coalesce(now() <= a.ends_at + ${GRACE}, true)
          and a.finished_at is null
        returning qa.answered_at
      `.execute(db);
      const done = rows[0];
      if (done !== undefined) return result(score, done.answered_at, true);
      // A racing resubmission won, or the clock ran out.
      const stored = await db
        .selectFrom("quiz_answer")
        .select(["score", "answered_at"])
        .where("attempt_id", "=", attemptId)
        .where("question_id", "=", questionId)
        .where("attempt_id", "in", (eb) =>
          eb
            .selectFrom("quiz_attempt")
            .select("id")
            .where("user_id", "=", userId),
        )
        .executeTakeFirstOrThrow();
      return stored.score === null || stored.answered_at === null
        ? "late"
        : result(stored.score, stored.answered_at, false);
    },

    finish: async (userId, attemptId) => {
      // The finish and its ratings together: a quiz finished is rated exactly once.
      const finished = await inTransaction(db, async (trx) => {
        const done = await trx
          .updateTable("quiz_attempt")
          .set({ finished_at: sql<Date>`now()` })
          .where("id", "=", attemptId)
          .where("user_id", "=", userId)
          .where("finished_at", "is", null)
          .returning(["id", "finished_at"])
          .executeTakeFirst();
        if (done?.finished_at != null) {
          await rateConcepts(trx, userId, attemptId, done.finished_at);
          await settleCheckpoint(trx, userId, attemptId, done.finished_at);
        }
        return done;
      });
      return summary(userId, attemptId, finished !== undefined);
    },

    offered: async (itemIds) => {
      if (itemIds.length === 0) return new Set();
      const { rows } = await sql<{ item: string }>`
        select distinct q.content_item_id as item
        from ${LIVE}
        where q.status = 'live' and q.content_item_id = any(${itemIds}::bigint[])
      `.execute(db);
      return new Set(rows.map((r) => r.item));
    },

    attempt: async (userId, attemptId) => {
      const row = await db
        .selectFrom("quiz_attempt as a")
        .leftJoin("content_item as ci", "ci.id", "a.content_item_id")
        .select([
          "a.review",
          "a.sprint",
          "a.estimation",
          sql<boolean>`a.daily_day is not null`.as("daily"),
          "a.share_id",
          "a.content_item_id",
          "a.started_at",
          "a.ends_at",
          "a.finished_at",
          "a.path_section_id",
          "a.book_chapter_id",
          sql<string | null>`(select s.path_id from path_section s
            where s.id = a.path_section_id)`.as("path_id"),
          sql<string | null>`(select bc.book_id from book_chapter bc
            where bc.id = a.book_chapter_id)`.as("book_id"),
          "a.checkpoint_size",
          "a.pass_mark",
          "a.checkpoint_passed",
          sql<string>`coalesce(ci.title, case
            when a.daily_day is not null then 'Daily challenge'
            when a.estimation then 'Estimation'
            when a.sprint then '2-minute sprint'
            else 'Review' end)`.as("title"),
          sql<number | null>`case when a.ends_at is not null
            then greatest(0, ceil(extract(epoch from a.ends_at - now())))::int end`.as(
            "seconds_left",
          ),
          sql<number>`(select count(*)::int from quiz_answer qa
            where qa.attempt_id = a.id and qa.answered_at is not null)`.as(
            "answered",
          ),
          // An estimate counts as correct at full points (P3-W13-S04).
          sql<number>`(select count(*)::int from quiz_answer qa
            where qa.attempt_id = a.id and (qa.correct or qa.score = 1))`.as(
            "correct",
          ),
          sql<number>`(select count(*)::int from quiz_answer qa
            where qa.attempt_id = a.id and qa.correct)`.as("choices_right"),
          sql<number | null>`(select avg(extract(epoch from
              qa.answered_at - qa.served_at) * 1000)::float8
            from quiz_answer qa
            where qa.attempt_id = a.id and qa.answered_at is not null)`.as(
            "avg_ms",
          ),
        ])
        .where("a.id", "=", attemptId)
        .where("a.user_id", "=", userId)
        .executeTakeFirst();
      if (row === undefined) return null;
      // The live concepts its answered questions test, with the user's state.
      const concepts = await db
        .selectFrom("quiz_answer as qa")
        .innerJoin("question_concept as qc", "qc.question_id", "qa.question_id")
        .innerJoin("concept as c", "c.id", "qc.concept_id")
        .leftJoin("concept_mastery as cm", (join) =>
          join
            .onRef("cm.concept_id", "=", "c.id")
            .on("cm.user_id", "=", userId),
        )
        .select(["c.name", "cm.state"])
        .distinct()
        .where("qa.attempt_id", "=", attemptId)
        // Estimates are no evidence (P3-W13-S04): their concepts' states don't move.
        .where("qa.correct", "is not", null)
        .where("c.retired_at", "is", null)
        .orderBy("c.name")
        .execute();
      const missed =
        row.sprint || row.daily ? await missedArticles(attemptId) : [];
      const estimates =
        row.estimation || row.daily
          ? (
              await reveals(userId, attemptId)
                .orderBy("qa.answered_at")
                .execute()
            ).map(asReveal)
          : null;
      const at = checkpointAt(row);
      const checkpoint =
        at === null || row.checkpoint_size === null || row.pass_mark === null
          ? null
          : await checkpointInfo(attemptId, at, {
              size: row.checkpoint_size,
              passMark: row.pass_mark,
              passed: row.checkpoint_passed === true,
            });
      return {
        review: row.review,
        sprint: row.sprint,
        estimation:
          estimates === null || row.daily
            ? null
            : {
                points: total(estimates.map((e) => e.score)),
                answers: estimates,
              },
        daily:
          estimates === null || !row.daily
            ? null
            : {
                points: dailyPoints(
                  row.choices_right,
                  estimates.map((e) => e.score),
                ),
                answers: estimates,
                streak: await streak(userId),
                shareId: row.share_id,
              },
        itemId: row.content_item_id,
        title: checkpoint === null ? row.title : checkpoint.title,
        startedAt: row.started_at,
        endsAt: row.ends_at,
        secondsLeft: row.seconds_left,
        finishedAt: row.finished_at,
        answered: row.answered,
        correct: row.correct,
        avgMs: row.avg_ms === null ? null : Math.round(row.avg_ms),
        concepts: concepts.map((c) => ({ name: c.name, state: c.state })),
        checkpoint,
        missed: missed.map((m) => ({
          itemId: m.item_id,
          articleTitle: m.title,
          frameable: m.frameable,
        })),
      };
    },

    startCheckpoint: async (userId, sectionId) => {
      const section = await db
        .selectFrom("path_section")
        .select("path_id")
        .where("id", "=", sectionId)
        .executeTakeFirst();
      if (section === undefined) return null;
      const running = () =>
        db
          .selectFrom("quiz_attempt")
          .select("id")
          .where("user_id", "=", userId)
          .where("path_section_id", "=", sectionId)
          .where("finished_at", "is", null)
          .executeTakeFirst();
      const was = await running();
      if (was !== undefined)
        return { attemptId: was.id, pathId: section.path_id, firstTime: false };
      // A double tap racing this one inserts nothing (one running checkpoint per user
      // and section, an index): it then meets the one that won.
      const { rows } = await sql<{ id: string }>`
        insert into quiz_attempt
          (user_id, path_section_id, checkpoint_size, ends_at)
        select ${userId}, s.id,
               least(${CHECKPOINT_SIZE},
                 (select count(*) from (${checkpointQuestions(userId, sql`s.id`)}) cq)),
               now() + ${DURATION}
        from path_section s
        join path p on p.id = s.path_id and p.status = 'live'
        join user_path up on up.path_id = p.id
          and up.user_id = ${userId} and up.status = 'active'
        where s.id = ${sectionId}
          and ${sectionOpen(userId, sql`s.id`)}
          and ${readingsDone(userId, sql`s.id`)}
          and not ${sectionPassed(userId, sql`s.id`)}
          and not ${skipped(userId, sql`s.id`)}
          and exists (${checkpointQuestions(userId, sql`s.id`)})
        on conflict (user_id, path_section_id)
          where path_section_id is not null and finished_at is null
        do nothing
        returning id
      `.execute(db);
      const made = rows[0];
      if (made !== undefined)
        return { attemptId: made.id, pathId: section.path_id, firstTime: true };
      const won = await running();
      return won === undefined
        ? null
        : { attemptId: won.id, pathId: section.path_id, firstTime: false };
    },

    startSprint: (userId) => startGame(userId, false),
    startEstimation: (userId) => startGame(userId, true),

    // One attempt a day (an index): a double tap, or a start after it's over, meets
    // the day's attempt (LOAD-5). Callers close games past their clock first.
    startDaily: async (userId) => {
      const theirs = () =>
        db
          .selectFrom("quiz_attempt")
          .select(["id", sql<Date>`ends_at`.as("ends_at")])
          .where("user_id", "=", userId)
          .where(sql<boolean>`daily_day = ${TODAY}`)
          .executeTakeFirst();
      const was = await theirs();
      if (was !== undefined)
        return { attemptId: was.id, endsAt: was.ends_at, firstTime: false };
      const { rows } = await sql<{ id: string; ends_at: Date }>`
        insert into quiz_attempt (user_id, daily_day, ends_at)
        select ${userId}, ${TODAY}, now() + ${DAILY_DURATION}
        where exists (${dailyServable(TODAY)})
        on conflict (user_id, daily_day) where daily_day is not null do nothing
        returning id, ends_at
      `.execute(db);
      const made = rows[0];
      if (made !== undefined)
        return { attemptId: made.id, endsAt: made.ends_at, firstTime: true };
      const won = await theirs();
      return won === undefined
        ? null
        : { attemptId: won.id, endsAt: won.ends_at, firstTime: false };
    },

    dailyStatus: async (userId) => {
      const { rows } = await sql<{
        id: string | null;
        finished: boolean;
        servable: boolean;
        choices_right: number;
        scores: number[];
      }>`
        select a.id, a.finished_at is not null as finished,
               exists (${dailyServable(TODAY)}) as servable,
               (select count(*)::int from quiz_answer qa
                 where qa.attempt_id = a.id and qa.correct) as choices_right,
               array(select qa.score from quiz_answer qa
                 where qa.attempt_id = a.id and qa.score is not null) as scores
        from (select 1) one
        left join quiz_attempt a
          on a.user_id = ${userId} and a.daily_day = ${TODAY}
      `.execute(db);
      const row = rows[0];
      if (row === undefined) throw new Error("dailyStatus reads one row");
      return {
        today:
          row.id !== null
            ? {
                attemptId: row.id,
                finished: row.finished,
                points: dailyPoints(row.choices_right, row.scores),
              }
            : row.servable
              ? "open"
              : "none",
        streak: await streak(userId),
      };
    },

    // Only kinds' outcomes leave here: no stem, choice or source (§6.3).
    dailyShare: async (shareId) => {
      const { rows } = await sql<{
        user_id: string;
        day: string;
        choices_right: number;
        scores: number[];
        outcomes: { correct: boolean | null; score: number | null }[];
      }>`
        select a.user_id, a.daily_day::text as day,
               (select count(*)::int from quiz_answer qa
                 where qa.attempt_id = a.id and qa.correct) as choices_right,
               array(select qa.score from quiz_answer qa
                 where qa.attempt_id = a.id and qa.score is not null) as scores,
               (select coalesce(json_agg(json_build_object(
                         'correct', qa.correct, 'score', qa.score)
                       order by d.position), '[]')
                 from daily_challenge_question d
                 left join quiz_answer qa
                   on qa.attempt_id = a.id and qa.question_id = d.question_id
                 where d.day = a.daily_day) as outcomes
        from quiz_attempt a
        where a.share_id = ${shareId} and a.daily_day is not null and ${DAILY_OVER}
      `.execute(db);
      const row = rows[0];
      return row === undefined
        ? null
        : {
            day: row.day,
            points: dailyPoints(row.choices_right, row.scores),
            streak: await streak(row.user_id, row.day),
            dots: row.outcomes.map(({ correct, score }) =>
              correct === true ? 1 : score === null ? 0 : points(score) / 100,
            ),
          };
    },

    // P2-W11-S06 (Q-P2-35): the same insert-or-meet-the-winner as a section's, for a
    // ready chapter checkpoint of the user's own ready book. Its chapters don't lock
    // (owner, 2026-10-29), and a passed one can be taken again.
    startBookCheckpoint: async (userId, chapterId) => {
      const chapter = await db
        .selectFrom("book_chapter as bc")
        .innerJoin("book as b", "b.id", "bc.book_id")
        .select("bc.book_id")
        .where("bc.id", "=", chapterId)
        .where("b.user_id", "=", userId)
        .where("b.status", "=", "ready")
        .executeTakeFirst();
      if (chapter === undefined) return null;
      const running = () =>
        db
          .selectFrom("quiz_attempt")
          .select("id")
          .where("user_id", "=", userId)
          .where("book_chapter_id", "=", chapterId)
          .where("finished_at", "is", null)
          .executeTakeFirst();
      const was = await running();
      if (was !== undefined)
        return { attemptId: was.id, bookId: chapter.book_id, firstTime: false };
      const { rows } = await sql<{ id: string }>`
        insert into quiz_attempt
          (user_id, book_chapter_id, checkpoint_size, ends_at)
        select ${userId}, k.chapter_id,
               least(${CHECKPOINT_SIZE},
                 (select count(*) from (${chapterQuestions(sql`k.chapter_id`)}) cq)),
               now() + ${DURATION}
        from book_chapter_checkpoint k
        where k.chapter_id = ${chapterId} and k.status = 'ready'
          and exists (${chapterQuestions(sql`k.chapter_id`)})
        on conflict (user_id, book_chapter_id)
          where book_chapter_id is not null and finished_at is null
        do nothing
        returning id
      `.execute(db);
      const made = rows[0];
      if (made !== undefined)
        return { attemptId: made.id, bookId: chapter.book_id, firstTime: true };
      const won = await running();
      return won === undefined
        ? null
        : { attemptId: won.id, bookId: chapter.book_id, firstTime: false };
    },

    dueReviews: async (userId) => {
      const { rows } = await dueConcepts(userId).execute(db);
      return rows.map((r) => ({
        conceptId: r.id,
        name: r.name,
        daysSince: r.days_since,
      }));
    },

    startReview: async (userId) => {
      return inTransaction(db, async (trx) => {
        // One running review per user: a double tap, or coming back, continues it.
        const running = await trx
          .selectFrom("quiz_attempt as a")
          .select([
            "a.id",
            sql<number>`(select count(*)::int from quiz_attempt_concept ac
              where ac.attempt_id = a.id)`.as("concepts"),
          ])
          .where("a.user_id", "=", userId)
          .where("a.review", "=", true)
          .where("a.finished_at", "is", null)
          .orderBy("a.started_at", "desc")
          .executeTakeFirst();
        if (running !== undefined)
          return {
            attemptId: running.id,
            concepts: running.concepts,
            firstTime: false,
          };
        const { rows: due } = await dueConcepts(userId).execute(trx);
        if (due.length === 0) return null;
        // A double tap racing this one inserts nothing (one open review per user,
        // an index): it then meets the one that won.
        const { rows: made } = await sql<{ id: string }>`
          insert into quiz_attempt (user_id, review) values (${userId}, true)
          on conflict (user_id) where review and finished_at is null do nothing
          returning id
        `.execute(trx);
        const attempt = made[0];
        if (attempt === undefined) {
          const won = await trx
            .selectFrom("quiz_attempt")
            .select("id")
            .where("user_id", "=", userId)
            .where("review", "=", true)
            .where("finished_at", "is", null)
            .executeTakeFirstOrThrow();
          return { attemptId: won.id, concepts: due.length, firstTime: false };
        }
        await trx
          .insertInto("quiz_attempt_concept")
          .values(
            due.map((c, ordinal) => ({
              attempt_id: attempt.id,
              concept_id: c.id,
              ordinal,
            })),
          )
          .execute();
        return { attemptId: attempt.id, concepts: due.length, firstTime: true };
      });
    },

    // One statement: the flag, the question leaving quizzes (a live one becomes
    // flagged) and its spot check (Q-2: everything flagged), only for a question the
    // user answered in their own attempt, once per user.
    flag: async (userId, attemptId, questionId, reason) => {
      const { rows } = await sql<{ question_id: string }>`
        with answered as (
          select 1 from quiz_answer qa
          join quiz_attempt a on a.id = qa.attempt_id and a.user_id = ${userId}
          where qa.attempt_id = ${attemptId} and qa.question_id = ${questionId}
            and qa.answered_at is not null
        ),
        flagged as (
          insert into question_flag (user_id, question_id, reason)
          select ${userId}, ${questionId}, ${reason}::flag_reason
          where exists (select 1 from answered)
          on conflict (user_id, question_id) do nothing
          returning question_id
        ),
        -- A book chapter's question (P2-W11-S06) is its owner's alone: the flag is
        -- kept as their feedback, but no one else may review it, and it stays in
        -- their checkpoint.
        marked as (
          update question set status = 'flagged'
          where id = ${questionId} and status = 'live' and book_chapter_id is null
            and exists (select 1 from flagged)
        ),
        -- A question in this week's sample is now there because it was flagged;
        -- one retired meanwhile has nothing left to check.
        queued as (
          insert into question_review (question_id, reason)
          select ${questionId}, 'flagged'
          where exists (select 1 from flagged)
            and exists (
              select 1 from question
              where id = ${questionId} and status in ('live', 'flagged')
                and book_chapter_id is null
            )
          on conflict (question_id) where decision is null
          do update set reason = 'flagged'
        )
        select question_id from flagged
      `.execute(db);
      return rows.length > 0;
    },

    answered: async (userId, attemptId, questionId) => {
      const reveal = await reveals(userId, attemptId)
        .where("qa.question_id", "=", questionId)
        .executeTakeFirst();
      if (reveal !== undefined)
        return {
          kind: "estimate",
          flagged: reveal.flagged,
          ...asReveal(reveal),
        };
      const row = await db
        .selectFrom("quiz_answer as qa")
        .innerJoin("quiz_attempt as a", "a.id", "qa.attempt_id")
        .innerJoin("question as q", "q.id", "qa.question_id")
        .select([
          "q.stem",
          sql<boolean>`q.generator_model is not null`.as("ai_drafted"),
          "q.options",
          "qa.chosen",
          "q.correct as key",
          "qa.correct",
          sql<boolean>`exists (
            select 1 from question_flag f
            where f.user_id = ${userId} and f.question_id = q.id
          )`.as("flagged"),
        ])
        .where("qa.attempt_id", "=", attemptId)
        .where("qa.question_id", "=", questionId)
        .where("a.user_id", "=", userId)
        .where("q.kind", "=", "choice")
        .$narrowType<{ options: string[]; key: number }>()
        .executeTakeFirst();
      if (row === undefined || row.chosen === null || row.correct === null)
        return null;
      return {
        kind: "choice",
        stem: row.stem,
        options: row.options,
        chosen: row.chosen,
        correctOption: row.key,
        correct: row.correct,
        flagged: row.flagged,
        aiDrafted: row.ai_drafted,
      };
    },
  };
}
