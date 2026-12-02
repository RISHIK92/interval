import type { ReelRelatedArticle } from "@interval/api-client";
import type { DB } from "@interval/db";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type {
  ReelCard,
  ReelQuestionEntry,
  ReelQuizCandidate,
  Reels,
} from "../ports";
import { visibleTo } from "./kysely-explore";
import { credit } from "./kysely-progress";
import { inTransaction, masteryFrom, rateReviews } from "./kysely-quizzes";

// ADR-0064: Reels' catalogue, views and answers. Questions live in reel_video's jsonb,
// written only by the sync from parsed, checked files (reel-catalogue.ts).

export function kyselyReels(db: Kysely<DB>): Reels {
  return {
    catalogue: async (userId, sessionId) => {
      const { rows } = await sql<{
        concept_id: string;
        slug: string;
        name: string;
        version: string;
        seconds: number;
        files: string[];
        due: boolean;
        probability: number | null;
        mastered: boolean;
        interest: boolean;
        watched_recently: boolean;
        prerequisites: string[];
      }>`
        select c.id as concept_id, c.slug, c.name, v.version, v.seconds, v.files,
               coalesce(r.due <= now(), false) as due,
               m.probability,
               coalesce(m.state = 'mastered', false) as mastered,
               (c.topic = any(coalesce(p.topics::text[], '{}'))
                 or c.id in (select concept_id from user_goal_concepts(${userId})))
                 as interest,
               exists (
                 select 1 from reel_view w
                 where w.user_id = ${userId} and w.concept_id = c.id
                   and w.session_id <> ${sessionId}::uuid
                   and w.qualified_at > now() - interval '7 days'
               ) as watched_recently,
               -- "from prerequisite_of to": from is learned first.
               array(
                 select e.from_id::text from concept_edge e
                 join reel_video pv on pv.concept_id = e.from_id
                 join concept pc on pc.id = e.from_id and pc.retired_at is null
                 left join concept_mastery pm
                   on pm.user_id = ${userId} and pm.concept_id = e.from_id
                 where e.to_id = c.id and e.type = 'prerequisite_of'
                   and pm.state is distinct from 'mastered'
                 order by e.from_id
               ) as prerequisites
        from reel_video v
        join concept c on c.id = v.concept_id and c.retired_at is null
        left join concept_mastery m on m.user_id = ${userId} and m.concept_id = c.id
        left join concept_review r on r.user_id = ${userId} and r.concept_id = c.id
        left join user_preferences p on p.user_id = ${userId}
        order by c.id
      `.execute(db);
      return rows.map((r): ReelCard => ({
        conceptId: r.concept_id,
        slug: r.slug,
        name: r.name,
        version: r.version,
        seconds: r.seconds,
        files: r.files,
        due: r.due,
        probability: r.probability,
        mastered: r.mastered,
        interest: r.interest,
        watchedRecently: r.watched_recently,
        prerequisites: r.prerequisites,
      }));
    },

    // Kept at their highest and never past the reel's length: a report sent twice, or
    // late, can't lower them, and a bad one can't pass the length. The version is the
    // one played: a sync mid-session doesn't refuse the reel already on screen.
    view: async (userId, sessionId, seen) => {
      const { rows } = await sql<{
        concept_id: string;
        seconds: number;
        played: number;
        reached: number;
        qualified: boolean;
        first: boolean;
      }>`
        with reel as (
          select v.concept_id, v.seconds from reel_video v
          join concept c on c.id = v.concept_id and c.retired_at is null
          where c.slug = ${seen.slug}
        ), saved as (
          insert into reel_view
            (user_id, session_id, concept_id, version, played_seconds,
             reached_seconds)
          select ${userId}, ${sessionId}::uuid, concept_id, ${seen.version},
                 least(${seen.played}::float8, seconds),
                 least(${seen.reached}::float8, seconds)
          from reel
          on conflict (user_id, session_id, concept_id) do update set
            version = excluded.version,
            played_seconds = greatest(reel_view.played_seconds,
                                      excluded.played_seconds),
            reached_seconds = greatest(reel_view.reached_seconds,
                                       excluded.reached_seconds),
            updated_at = now()
          -- xmax is 0 on a row this statement inserted, not on one it updated.
          returning concept_id, played_seconds, reached_seconds,
                    qualified_at is not null as qualified, xmax = 0 as first
        )
        select s.concept_id, r.seconds, s.played_seconds as played,
               s.reached_seconds as reached, s.qualified, s.first
        from saved s join reel r on r.concept_id = s.concept_id
      `.execute(db);
      const row = rows[0];
      return row === undefined
        ? null
        : {
            conceptId: row.concept_id,
            seconds: row.seconds,
            played: row.played,
            reached: row.reached,
            qualified: row.qualified,
            first: row.first,
          };
    },

    // The `not exists` reads the statement's snapshot, where this view isn't qualified
    // yet: only a first watch ever credits.
    qualify: async (userId, sessionId, conceptId) => {
      await sql`
        with qualified as (
          update reel_view set qualified_at = now(), updated_at = now()
          where user_id = ${userId} and session_id = ${sessionId}::uuid
            and concept_id = ${conceptId} and qualified_at is null
          returning concept_id
        ), added as (
          select q.concept_id as id from qualified q
          join concept c on c.id = q.concept_id and c.retired_at is null
          where not exists (
            select 1 from reel_view o
            where o.user_id = ${userId} and o.concept_id = q.concept_id
              and o.qualified_at is not null
          )
        )
        ${credit(userId, sql`select id from added`)}
      `.execute(db);
    },

    quizCard: (userId, sessionId, slot, slugs, pick) =>
      inTransaction(db, async (trx) => {
        const answered = await trx
          .selectFrom("reel_answer")
          .select("id")
          .where("user_id", "=", userId)
          .where("session_id", "=", sessionId)
          .where("slot", "=", slot)
          .executeTakeFirst();
        if (answered !== undefined) return null;
        const served = () =>
          quizQuestions(
            trx,
            userId,
            sql`q->>'key' = (select question_key from reel_quiz_card
              where user_id = ${userId} and session_id = ${sessionId}::uuid
                and slot = ${slot})`,
          );
        const [shown] = await served();
        if (shown !== undefined) return shown;
        const picked = pick(
          await quizQuestions(
            trx,
            userId,
            sql`c.slug = any(${slugs}::text[])
              and exists (
                select 1 from reel_view w
                where w.user_id = ${userId} and w.session_id = ${sessionId}::uuid
                  and w.concept_id = c.id and w.qualified_at is not null
              )
              and not exists (
                select 1 from reel_answer a
                where a.user_id = ${userId} and a.question_key = q->>'key'
                  and (a.correct or a.session_id = ${sessionId}::uuid)
              )`,
          ),
        );
        if (picked === null) return null;
        const kept = await sql`
          insert into reel_quiz_card (user_id, session_id, slot, question_key)
          values (${userId}, ${sessionId}::uuid, ${slot}, ${picked.key})
          on conflict do nothing
        `.execute(trx);
        // Served at once by another request: that one is the card's.
        if (Number(kept.numAffectedRows ?? 0) === 0)
          return (await served())[0] ?? null;
        return picked;
      }),

    answer: (userId, sessionId, slot, key, chosen) =>
      inTransaction(db, async (trx) => {
        // First, as a quiz's finish and a checkpoint take it before writing mastery:
        // the user's review cards and mastery rows are locked in one order.
        await sql`select pg_advisory_xact_lock(hashtext(${`concept_review:${userId}`}))`.execute(
          trx,
        );
        const { rows: found } = await sql<{
          concept_id: string;
          question: ReelQuestionEntry;
          viewed: boolean;
          served: boolean;
          right_before: boolean;
          answered_here: boolean;
        }>`
          select v.concept_id, q as question,
                 w.concept_id is not null as viewed,
                 exists (
                   select 1 from reel_quiz_card k
                   where k.user_id = ${userId} and k.session_id = ${sessionId}::uuid
                     and k.slot = ${slot} and k.question_key = ${key}
                 ) as served,
                 exists (
                   select 1 from reel_answer a
                   where a.user_id = ${userId} and a.question_key = ${key}
                     and a.correct
                 ) as right_before,
                 exists (
                   select 1 from reel_answer a
                   where a.user_id = ${userId} and a.question_key = ${key}
                     and a.session_id = ${sessionId}::uuid
                 ) as answered_here
          from reel_video v
          join concept c on c.id = v.concept_id and c.retired_at is null
          cross join jsonb_array_elements(v.questions) q
          left join reel_view w on w.user_id = ${userId}
            and w.session_id = ${sessionId}::uuid and w.concept_id = v.concept_id
          where q->>'key' = ${key}
        `.execute(trx);
        const row = found[0];
        if (row === undefined) return null;
        if (row.answered_here) return "repeat";
        const { question } = row;
        // A quiz card takes only the question it was served, never one answered right
        // (owner, 2026-12-01); a predict beat is answered inside a reel playing this
        // session.
        const answerable =
          question.kind === "quiz"
            ? row.served && !row.right_before
            : slot === null && row.viewed;
        if (!answerable || chosen >= question.options.length) return null;
        const correct = chosen === question.correct;
        const { rows: done } = await sql<{ correct: boolean }>`
          with done as (
            insert into reel_answer
              (user_id, session_id, slot, question_key, concept_id, chosen, correct)
            values (${userId}, ${sessionId}::uuid, ${slot}, ${key},
                    ${row.concept_id}, ${chosen}, ${correct})
            on conflict do nothing
            returning correct, (answered_at at time zone 'UTC')::date as day
          ),
          mastery as (${masteryFrom(
            userId,
            sql`select ${row.concept_id}::bigint as concept_id`,
          )})
          select correct from done
        `.execute(trx);
        if (done.length === 0) return "repeat";
        // ADR-0064 (provisional): every answer moves mastery, but the review card is
        // rated once a session per concept, on its first answer, so a run of predict
        // beats and a card in one sitting don't push its review out several times.
        const { rows: earlier } = await sql<{ n: number }>`
          select count(*)::int as n from reel_answer
          where user_id = ${userId} and session_id = ${sessionId}::uuid
            and concept_id = ${row.concept_id}
        `.execute(trx);
        if (earlier[0]?.n === 1)
          await rateReviews(
            trx,
            userId,
            [{ conceptId: row.concept_id, right: correct }],
            new Date(),
          );
        return {
          conceptId: row.concept_id,
          kind: question.kind,
          correct,
          correctOption: question.correct,
          explain: question.explain,
        };
      }),

    liveSlugs: async () =>
      (
        await db
          .selectFrom("concept")
          .select("slug")
          .where("retired_at", "is", null)
          .orderBy("slug")
          .execute()
      ).map((c) => c.slug),

    sync: (published, kept) =>
      inTransaction(db, async (trx) => {
        let upserted = 0;
        for (const entry of published) {
          const saved = await sql`
            insert into reel_video (concept_id, version, seconds, files, questions)
            select id, ${entry.version}, ${entry.seconds}, ${entry.files}::text[],
                   ${JSON.stringify(entry.questions)}::jsonb
            from concept where slug = ${entry.slug} and retired_at is null
            on conflict (concept_id) do update set
              version = excluded.version, seconds = excluded.seconds,
              files = excluded.files, questions = excluded.questions,
              synced_at = now()
          `.execute(trx);
          upserted += Number(saved.numAffectedRows ?? 0);
        }
        const keep = [...published.map((e) => e.slug), ...kept];
        const removed = await sql`
          delete from reel_video v using concept c
          where c.id = v.concept_id and not (c.slug = any(${keep}::text[]))
        `.execute(trx);
        return { upserted, removed: Number(removed.numAffectedRows ?? 0) };
      }),
    related: async (userId, sessionId, limit) => {
      const { rows } = await sql<{
        item_id: string;
        title: string;
        source_name: string;
        minutes: number | null;
      }>`
        with watched as (
          select concept_id from reel_view
          where user_id = ${userId} and session_id = ${sessionId}
            and qualified_at is not null
        )
        select ci.id as item_id, ci.title, s.name as source_name,
               item_minutes(ci.id) as minutes
        from content_item ci
        join source s on s.id = ci.source_id
        join item_concept ic on ic.content_item_id = ci.id
        where ic.concept_id in (select concept_id from watched)
          and ${visibleTo(userId)}
          and not exists (select 1 from user_article_finished f
                          where f.user_id = ${userId} and f.content_item_id = ci.id)
          and not exists (select 1 from item_feedback fb
                          where fb.user_id = ${userId} and fb.content_item_id = ci.id
                            and fb.kind = 'not_interested')
        group by ci.id, s.id
        order by count(*) desc, ci.published_at desc nulls last, ci.id desc
        limit ${limit}
      `.execute(db);
      return rows.map((r): ReelRelatedArticle => ({
        itemId: r.item_id,
        title: r.title,
        sourceName: r.source_name,
        minutes: r.minutes,
      }));
    },
  };
}

// Quiz questions (kind quiz) of live catalogue concepts that `filter` keeps (over `q`,
// the question, and `c`, its concept), with the user's signals; in key order.
async function quizQuestions(
  db: Kysely<DB>,
  userId: string,
  filter: RawBuilder<unknown>,
): Promise<ReelQuizCandidate[]> {
  const { rows } = await sql<{
    key: string;
    concept_id: string;
    slug: string;
    name: string;
    stem: string;
    options: string[];
    citation: string;
    due: boolean;
    probability: number | null;
  }>`
    select q->>'key' as key, c.id as concept_id, c.slug, c.name,
           q->>'stem' as stem,
           array(select jsonb_array_elements_text(q->'options')) as options,
           q->>'citation' as citation,
           coalesce(r.due <= now(), false) as due, m.probability
    from reel_video v
    join concept c on c.id = v.concept_id and c.retired_at is null
    cross join jsonb_array_elements(v.questions) q
    left join concept_mastery m on m.user_id = ${userId} and m.concept_id = c.id
    left join concept_review r on r.user_id = ${userId} and r.concept_id = c.id
    -- AI-3: a question is asked only with its source line (rows synced before it was
    -- kept have none until the next sync).
    where q->>'kind' = 'quiz' and q->>'citation' is not null and ${filter}
    order by key
  `.execute(db);
  return rows.map((r) => ({
    key: r.key,
    conceptId: r.concept_id,
    slug: r.slug,
    conceptName: r.name,
    stem: r.stem,
    options: r.options,
    citation: r.citation,
    due: r.due,
    probability: r.probability,
  }));
}
