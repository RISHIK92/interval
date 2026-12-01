-- migrate:up
-- ADR-0064: Reels, a vertical feed of concept videos played live from their published
-- spec and audio, with a quiz card closing each window of 4 to 6.

-- The catalogue: each concept's current published, ready video (`reels:sync` reads the
-- media bucket's latest.json and manifest.json). `files` are the published names
-- relative to the version's folder; `questions` the spec's quiz items and its
-- pause-and-predict beats, each with its stable key ({key, kind, stem, options,
-- correct, explain, beat}).
create table reel_video (
  concept_id bigint primary key references concept (id),
  version text not null check (version ~ '^[0-9a-f]{12}$'),
  seconds double precision not null check (seconds > 0),
  files text[] not null,
  questions jsonb not null check (jsonb_typeof(questions) = 'array'),
  synced_at timestamptz not null default now()
);

-- What a viewer watched of a reel in one session (one visit to Reels): seconds played,
-- each moment once, and the furthest second reached, both only ever raised. Qualified:
-- watched (60% played, 80% reached; owner, 2026-12-01), set once.
create table reel_view (
  user_id text not null references app_user (id) on delete cascade,
  session_id uuid not null,
  concept_id bigint not null references concept (id),
  version text not null check (version ~ '^[0-9a-f]{12}$'),
  played_seconds double precision not null check (played_seconds >= 0),
  reached_seconds double precision not null check (reached_seconds >= 0),
  qualified_at timestamptz,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, session_id, concept_id)
);

-- The question a session's quiz card (its slot) was served, once: a reload asks the
-- same, and only that question can be answered at that card.
create table reel_quiz_card (
  user_id text not null references app_user (id) on delete cascade,
  session_id uuid not null,
  slot smallint not null check (slot >= 0),
  question_key text not null,
  served_at timestamptz not null default now(),
  primary key (user_id, session_id, slot)
);

-- Owner, 2026-12-01: a quiz card's answer (its slot, the card's index in the session)
-- or a pause-and-predict beat's (no slot). Practice for its concept; one answer per
-- question and session, and one per quiz card.
create table reel_answer (
  id bigint generated always as identity primary key,
  user_id text not null references app_user (id) on delete cascade,
  session_id uuid not null,
  slot smallint check (slot >= 0),
  question_key text not null,
  concept_id bigint not null references concept (id),
  chosen smallint not null check (chosen between 0 and 3),
  correct boolean not null,
  answered_at timestamptz not null default now(),
  unique (user_id, session_id, question_key)
);
create unique index reel_answer_slot on reel_answer (user_id, session_id, slot)
  where slot is not null;
-- Never a question the user answered right (owner, 2026-12-01).
create index reel_answer_right on reel_answer (user_id, question_key) where correct;

-- migrate:down
drop table reel_answer;
drop table reel_quiz_card;
drop table reel_view;
drop table reel_video;
