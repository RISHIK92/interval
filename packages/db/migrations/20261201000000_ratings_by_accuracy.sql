-- migrate:up
-- ADR-0065 (owner, 2026-12-01): a game's score is each player's accuracy against the
-- opponent's, anywhere from 0 to 1, no longer only a win, a draw or a loss.
alter table rating_history drop constraint rating_history_score_check,
  add constraint rating_history_score_check check (score between 0 and 1);
alter table battle_rating_history drop constraint battle_rating_history_score_check,
  add constraint battle_rating_history_score_check check (score between 0 and 1);
alter table hld_rating_history drop constraint hld_rating_history_score_check,
  add constraint hld_rating_history_score_check check (score between 0 and 1);

-- The scenarios a system design player's design met, of the spec's, which rate an HLD
-- 1v1 by accuracy. Null for a match scored before this: rated by place, as then.
alter table hld_match_player
  add column scenarios_passed smallint check (scenarios_passed >= 0),
  add column scenarios_total smallint check (scenarios_total > 0),
  add constraint hld_match_player_scenarios_check
    check (
      (scenarios_passed is null) = (scenarios_total is null)
      and scenarios_passed <= scenarios_total
    );

-- migrate:down
-- Only on a database with no accuracy-rated game yet: a score between 0 and 1 fails
-- the old checks.
alter table hld_match_player drop constraint hld_match_player_scenarios_check,
  drop column scenarios_total,
  drop column scenarios_passed;
alter table hld_rating_history drop constraint hld_rating_history_score_check,
  add constraint hld_rating_history_score_check check (score in (0, 0.5, 1));
alter table battle_rating_history drop constraint battle_rating_history_score_check,
  add constraint battle_rating_history_score_check check (score in (0, 0.5, 1));
alter table rating_history drop constraint rating_history_score_check,
  add constraint rating_history_score_check check (score in (0, 0.5, 1));
