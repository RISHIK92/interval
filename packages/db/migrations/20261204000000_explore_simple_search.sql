-- migrate:up
-- ADR-0046 search: the same fields as content_item.search_vector (title, author, the
-- stored excerpt; never content_item_private_text, ING-2), kept unstemmed. A partial
-- word longer than its English stem ("connecti" from "connection", stem "connect")
-- matches only an unstemmed word as a prefix.
alter table content_item add column search_simple tsvector generated always as (
  setweight(to_tsvector('simple', title), 'A')
  || setweight(to_tsvector('simple', coalesce(author, '')), 'B')
  || setweight(to_tsvector('simple', coalesce(excerpt, '')), 'C')
) stored;
create index content_item_search_simple on content_item using gin (search_simple);

-- migrate:down
alter table content_item drop column search_simple;
