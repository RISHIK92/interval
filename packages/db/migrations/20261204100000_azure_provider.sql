-- migrate:up
-- ADR-0062 (conflict 6): Azure AI Foundry is an LLM provider; its calls are recorded
-- like any other (free credits, so cost 0, tokens still counted).
alter type ai_provider add value 'azure';

-- migrate:down
-- Postgres can't drop an enum value; rebuild the type without it (no Azure rows may
-- remain).
delete from ai_usage where provider = 'azure';
alter type ai_provider rename to ai_provider_old;
create type ai_provider as enum ('openrouter', 'voyage', 'groq', 'google');
alter table ai_usage alter column provider type ai_provider
  using provider::text::ai_provider;
drop type ai_provider_old;
