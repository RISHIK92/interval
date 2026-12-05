-- migrate:up
-- ADR-0068 (PROPOSED; owner, 2026-12-05): the live sprint runs 2 minutes and plays up
-- to 60 questions, not 30.
alter table game_match_question
  drop constraint game_match_question_round_check,
  add constraint game_match_question_round_check check (round between 1 and 60);

-- migrate:down
delete from game_match
where id in (select match_id from game_match_question where round > 30);
alter table game_match_question
  drop constraint game_match_question_round_check,
  add constraint game_match_question_round_check check (round between 1 and 30);
