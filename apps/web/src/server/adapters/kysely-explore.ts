import type { DB, Topic } from "@interval/db";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type Explore,
  type ExploreResult,
  isTopic,
  type SavedMostItem,
  type SpaceStats,
  TOPICS,
} from "../ports";

// ADR-0046: Explore, in Postgres (ADR-0011). Titles, names and the user's own notes
// only: never content_item_private_text (ING-2).

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Q-WD-03 (recommended, pending the owner): an item shows only once this many people
// saved it in the last 7 days.
const MIN_SAVERS = 5;
const SAVED_MOST_LIMIT = 5;

// An item the page may show this user: its link works, its source is on and not one
// the user hid, and it isn't a duplicate. `ci` and `s` must be in scope.
export const visibleTo = (userId: string) => sql`
  ci.link_broken_at is null and s.active and ci.duplicate_of is null
  and not exists (select 1 from user_hidden_source h
                  where h.user_id = ${userId} and h.source_id = s.id)`;

// An item's topics: its source's, and its concepts'. `ci` and `s` must be in scope.
const inTopics = (topics: readonly string[]) => sql`(
  s.topics && ${topics}::text[]
  or exists (select 1 from item_concept ic join concept c on c.id = ic.concept_id
             where ic.content_item_id = ci.id and c.topic = any(${topics}::text[])))`;

// The card's picture: the source's first topic Interval knows (as the feed views).
const sourceTopic = sql<string | null>`(select t.v from unnest(s.topics)
  with ordinality t(v, i) where t.v = any(enum_range(null::topic)::text[])
  order by t.i limit 1)`;

const topicOf = (value: string | null): Topic | null =>
  value !== null && isTopic(value) ? value : null;

// A search's words: letters and digits only, so to_tsquery never meets its own syntax
// and an odd query can't make it throw. At most MAX_WORDS of them: a question pasted
// into the box still makes a small query.
const MAX_WORDS = 8;
const PREFIX_FROM = 3;
function searchWords(query: string): string[] {
  return (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(
    0,
    MAX_WORDS,
  );
}

// One word's query. A word of 3 or more characters matches as a prefix ("kube",
// Kubernetes), both stemmed and unstemmed: a partial word longer than its English stem
// ("connecti", stem "connect") matches only an unstemmed word. An English stop word
// ("the", "how") matches nothing, in either form: unstemmed, "the" would find every
// "theory" and "there".
function wordQuery(word: string) {
  const term = word.length >= PREFIX_FROM ? `${word}:*` : word;
  return sql`(case when numnode(to_tsquery('english', ${term})) = 0
                then to_tsquery('english', ${term})
                else to_tsquery('english', ${term}) || to_tsquery('simple', ${term})
              end)`;
}

// Both forms of a name or note, matched as they're read (small tables).
const bothForms = (text: RawBuilder<unknown>) =>
  sql`(to_tsvector('english', ${text}) || to_tsvector('simple', ${text}))`;

export function kyselyExplore(db: Kysely<DB>): Explore {
  return {
    search: async (userId, query, limit) => {
      const words = searchWords(query);
      if (words.length === 0) return [];
      const queries = words.map(wordQuery);
      // Each kind of match scores; an item's score is their sum. Any word matches; an
      // item whose own words hold every one ranks first. Source, concept and
      // technology matches weigh less than the item's own words, and count once per
      // item however many concepts or technologies match. ADR-0058: every hit is the
      // whole article; section titles are no longer something a card shows.
      const { rows } = await sql<{
        item_id: string;
        article_title: string;
        source_name: string;
        author: string | null;
        minutes: number | null;
        saved: boolean;
        note: string | null;
      }>`
        with q as (select ${sql.join(queries, sql` || `)} as q,
                          ${sql.join(queries, sql` && `)} as every,
                          to_tsvector('english', ${words.join(" ")}) as asked),
        visible as (
          select ci.id, ci.search_vector, ci.search_simple, s.name
          from content_item ci join source s on s.id = ci.source_id
          where ${visibleTo(userId)}
        ),
        live_concept as (
          select c.id,
                 -- Named in full: every word of the concept's name, or of one of
                 -- its aliases, is in the query ("distributed tracing"), not just
                 -- some of them.
                 exists (select 1 from unnest(array[c.name] || c.aliases) n(v)
                         where numnode(plainto_tsquery('english', n.v)) > 0
                           and q.asked @@ plainto_tsquery('english', n.v)) as whole
          from concept c, q
          where c.retired_at is null and c.merged_into is null
            and ${bothForms(sql`c.name || ' ' || array_to_string(c.aliases, ' ')`)}
                @@ q.q
        ),
        hits as (
          select v.id as item_id,
                 greatest(ts_rank(v.search_vector, q.q), ts_rank(v.search_simple, q.q))
                 + case when v.search_vector @@ q.every
                          or v.search_simple @@ q.every then 1 else 0 end as score
          from visible v, q
          where v.search_vector @@ q.q or v.search_simple @@ q.q
          union all
          select v.id, 0.5 * ts_rank(${bothForms(sql`v.name`)}, q.q)
          from visible v, q where ${bothForms(sql`v.name`)} @@ q.q
          union all
          -- A concept the query names in full counts for about as much as a title
          -- holding some of the query's words.
          select ic.content_item_id,
                 max(case when c.whole then 0.5 else 0.05 end)
          from live_concept c join item_concept ic on ic.concept_id = c.id
          group by ic.content_item_id
          union all
          select ic.content_item_id, 0.03
          from technology t, q, technology_concept tc, item_concept ic
          where t.retired_at is null and tc.technology_id = t.id
            and ic.concept_id = tc.concept_id
            and ${bothForms(sql`t.name`)} @@ q.q
          group by ic.content_item_id
          union all
          select n.content_item_id, ts_rank(${bothForms(sql`n.body`)}, q.q)
          from user_note n, q
          where n.user_id = ${userId} and ${bothForms(sql`n.body`)} @@ q.q
        ),
        ranked as (
          select h.item_id, sum(h.score) as score
          from hits h join visible v on v.id = h.item_id
          group by h.item_id
          order by sum(h.score) desc, h.item_id desc
          limit ${limit}
        )
        select r.item_id, ci.title as article_title,
               s.name as source_name, ci.author,
               item_minutes(ci.id) as minutes,
               exists (select 1 from user_save us
                       where us.user_id = ${userId}
                         and us.content_item_id = ci.id) as saved,
               (select n.body from user_note n, q
                where n.user_id = ${userId} and n.content_item_id = ci.id
                  and ${bothForms(sql`n.body`)} @@ q.q
                order by n.updated_at desc limit 1) as note
        from ranked r
        join content_item ci on ci.id = r.item_id
        join source s on s.id = ci.source_id
        order by r.score desc, r.item_id desc
      `.execute(db);
      return rows.map((r): ExploreResult => ({
        itemId: r.item_id,
        articleTitle: r.article_title,
        sourceName: r.source_name,
        author: r.author,
        minutes: r.minutes,
        saved: r.saved,
        note: r.note,
      }));
    },

    spaces: async (userId, now) => {
      const since = new Date(now.getTime() - WEEK_MS);
      const { rows } = await sql<{
        topic: string;
        learners: number;
        fresh: number;
      }>`
        select t.topic,
          (select count(*) from user_preferences p
           where t.topic = any(p.topics::text[]))::integer as learners,
          (select count(*) from content_item ci join source s on s.id = ci.source_id
           where ${visibleTo(userId)} and ci.fetched_at > ${since}
             and (t.topic = any(s.topics)
                  or exists (select 1 from item_concept ic
                             join concept c on c.id = ic.concept_id
                             where ic.content_item_id = ci.id and c.topic = t.topic))
             -- ADR-0058: opened is the article's.
             and not exists (select 1 from user_article_opened o
                             where o.user_id = ${userId}
                               and o.content_item_id = ci.id))::integer as fresh
        from unnest(${[...TOPICS]}::text[]) as t(topic)
      `.execute(db);
      return rows
        .filter((r) => isTopic(r.topic))
        .map((r): SpaceStats => ({
          topic: r.topic as Topic, // filtered just above
          learners: r.learners,
          fresh: r.fresh,
        }));
    },

    gap: async (userId) => {
      const row = await sql<{
        concept_id: string;
        concept: string;
        topic: string;
        known: string[];
        item_id: string;
        minutes: number;
      }>`
        with mastered as (
          select concept_id from concept_mastery
          where user_id = ${userId} and state = 'mastered'
        ),
        live as (
          select id, name, topic from concept
          where retired_at is null and merged_into is null
        ),
        candidate as (
          select c.id, c.name, c.topic,
                 array_agg(distinct k.name order by k.name) as known
          from live c
          join concept_edge e on e.from_id = c.id or e.to_id = c.id
          join live k on k.id = case when e.from_id = c.id then e.to_id else e.from_id end
          join mastered mk on mk.concept_id = k.id
          where c.id not in (select concept_id from mastered)
            and not exists (select 1 from explore_gap_dismissal d
                            where d.user_id = ${userId} and d.concept_id = c.id)
          group by c.id, c.name, c.topic
          having count(distinct k.id) >= 2
        ),
        -- ADR-0058: the concept's shortest article with a known length; a link to
        -- the publisher's page needs no full-text rights (ING-2).
        shortest as (
          select distinct on (cand.id) cand.id, cand.name, cand.topic, cand.known,
                 ci.id as content_item_id, item_minutes(ci.id) as minutes
          from candidate cand
          join item_concept ic on ic.concept_id = cand.id
          join content_item ci on ci.id = ic.content_item_id
          join source s on s.id = ci.source_id
          where ${visibleTo(userId)} and item_minutes(ci.id) is not null
          order by cand.id, item_minutes(ci.id), ci.id
        )
        select id as concept_id, name as concept, topic, known,
               content_item_id as item_id, minutes
        from shortest
        order by minutes, id
        limit 1
      `
        .execute(db)
        .then((r) => r.rows[0]);
      if (row === undefined) return null;
      const [first, second] = row.known;
      // The query keeps only concepts with two mastered neighbours.
      if (first === undefined || second === undefined) return null;
      return {
        conceptId: row.concept_id,
        concept: row.concept,
        topic: topicOf(row.topic),
        known: [first, second],
        itemId: row.item_id,
        minutes: row.minutes,
      };
    },

    dismissGap: async (userId, conceptId) => {
      // A stale or forged id that names no concept stores nothing.
      await sql`
        insert into explore_gap_dismissal (user_id, concept_id)
        select ${userId}, c.id from concept c where c.id = ${conceptId}
        on conflict (user_id, concept_id) do nothing
      `.execute(db);
    },

    savedMost: async (userId, tab, followed, now) => {
      const since = new Date(now.getTime() - WEEK_MS);
      // ADR-0067: one meaning of "added this week" for the New tab and the fallback,
      // so the two never disagree. The publication date, or, when the feed gave none,
      // when Interval fetched it: an undated item is still new the week it arrived. A
      // date in the future (a feed's error) isn't this week.
      const added = sql`coalesce(ci.published_at, ci.fetched_at)`;
      const addedThisWeek = sql`${added} > ${since} and ${added} <= ${now}`;
      // Completed (ADR-0058) or hidden by this user: left out; the tab's scope holds.
      const shown = sql`${visibleTo(userId)}
        and not exists (select 1 from user_article_finished f
                        where f.user_id = ${userId} and f.content_item_id = ci.id)
        and not exists (select 1 from item_feedback fb
                        where fb.user_id = ${userId} and fb.content_item_id = ci.id
                          and fb.kind = 'not_interested')
        and ${tab === "spaces" ? inTopics(followed) : sql`true`}
        and ${tab === "new" ? addedThisWeek : sql`true`}`;
      const columns = sql`ci.id as item_id, ci.title, s.name as source_name,
        item_minutes(ci.id) as minutes, ${sourceTopic} as topic`;
      type Row = {
        item_id: string;
        title: string;
        source_name: string;
        minutes: number | null;
        topic: string | null;
      };
      const toItem = (r: Row): SavedMostItem => ({
        itemId: r.item_id,
        title: r.title,
        sourceName: r.source_name,
        minutes: r.minutes,
        topic: topicOf(r.topic),
      });
      const saved = await sql<Row>`
        select ${columns}
        from user_save us
        join content_item ci on ci.id = us.content_item_id
        join source s on s.id = ci.source_id
        where us.saved_at > ${since} and ${shown}
        group by ci.id, s.id
        having count(distinct us.user_id) >= ${MIN_SAVERS}
        order by count(distinct us.user_id) desc, max(us.saved_at) desc, ci.id desc
        limit ${SAVED_MOST_LIMIT}
      `.execute(db);
      if (saved.rows.length > 0)
        return { basis: "saved_most", items: saved.rows.map(toItem) };
      // ADR-0067 (owner, 2026-12-04; proposed): with only a few users nothing reaches
      // 5 savers, so the card shows the week's newest items instead, under a heading
      // that says so and never claims they were saved most.
      const newest = await sql<Row>`
        select ${columns}
        from content_item ci
        join source s on s.id = ci.source_id
        where ${addedThisWeek} and ${shown}
        order by ${added} desc, ci.id desc
        limit ${SAVED_MOST_LIMIT}
      `.execute(db);
      return { basis: "newest", items: newest.rows.map(toItem) };
    },
  };
}
