-- migrate:up
-- ADR-0066 (owner, 2026-12-03): the feed's path card and the path reminder follow the
-- active path last worked on that still has a next step, so a finished path never
-- hides the others. One definition for the web (Paths.next) and the worker's reminder
-- (ARCH-2), as user_path_articles is. It mirrors the web's checkpoint rules
-- (apps/web/src/server/adapters/checkpoints.ts) over the user's own copy:
-- a section is going when it isn't skipped now and every section before it in the
-- user's order is passed or was ever skipped; a going section has a step while one of
-- its readings is still to complete (rights allowing, link working), or, its readings
-- done and not yet passed, while a live checkpoint question can be asked.
create function user_path_has_step(p_user text, p_path bigint)
returns boolean
language sql stable as $$
  with section as (
    select s.id,
      coalesce(
        (select u.ordinal from user_path_section u
         where u.user_id = p_user and u.section_id = s.id),
        s.ordinal
      ) as place,
      exists (
        select 1 from quiz_attempt a
        where a.user_id = p_user and a.path_section_id = s.id
          and a.checkpoint_passed
      ) as passed,
      exists (
        select 1 from user_path_section u
        where u.user_id = p_user and u.section_id = s.id
          and u.skipped_at is not null and u.unskipped_at is null
      ) as skipped,
      exists (
        select 1 from user_path_section u
        where u.user_id = p_user and u.section_id = s.id
          and u.skipped_at is not null
      ) as ever_skipped
    from path_section s
    where s.path_id = p_path
  ), going as (
    select cur.id, cur.passed from section cur
    where not cur.skipped
      and not exists (
        select 1 from section prev
        where prev.place < cur.place and not prev.passed and not prev.ever_skipped
      )
  )
  select exists (
    select 1 from going g
    where exists (
        select 1 from user_path_articles(p_user, g.id) ps
        join content_item ci on ci.id = ps.content_item_id
        join source so on so.id = ci.source_id
        where so.rights_profile in ('full_text_internal', 'full_text_display')
          and ci.duplicate_of is null and ci.link_broken_at is null
          and not exists (
            select 1 from user_article_finished f
            where f.user_id = p_user and f.content_item_id = ci.id
          )
      )
      or (not g.passed and (
        exists (
          select 1 from user_path_articles(p_user, g.id) ps
          join content_item ci on ci.id = ps.content_item_id
          join source so on so.id = ci.source_id
          join question q on q.content_item_id = ci.id and q.status = 'live'
            and q.kind = 'choice'
          where so.rights_profile in ('full_text_internal', 'full_text_display')
            and ci.duplicate_of is null
        )
        or exists (
          select 1 from path_section_concept pc
          join concept c on c.id = pc.concept_id and c.retired_at is null
          join question_concept qc on qc.concept_id = pc.concept_id
          join question q on q.id = qc.question_id and q.status = 'live'
            and q.kind = 'choice'
          join content_item ci on ci.id = q.content_item_id
          join source so on so.id = ci.source_id
          where pc.section_id = g.id
            and so.rights_profile in ('full_text_internal', 'full_text_display')
            and ci.duplicate_of is null
        )
      ))
  )
$$;

-- migrate:down
drop function user_path_has_step(text, bigint);
