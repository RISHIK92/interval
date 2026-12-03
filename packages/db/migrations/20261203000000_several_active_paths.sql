-- migrate:up
-- ADR-0066 (owner, 2026-12-03): a user follows any number of active paths at once, so
-- starting one no longer pauses another. The feed's path card follows the active path
-- the user last worked on (user_path.updated_at), which the app now moves.
drop index user_path_one_active;

-- migrate:down
-- One active path per user again: the one last worked on stays active (ties: the
-- latest path), the others are paused, as a start used to pause them.
update user_path up set status = 'paused', updated_at = now()
where up.status = 'active'
  and exists (
    select 1 from user_path later
    where later.user_id = up.user_id and later.status = 'active'
      and (later.updated_at, later.path_id) > (up.updated_at, up.path_id)
  );
create unique index user_path_one_active on user_path (user_id)
  where status = 'active';
