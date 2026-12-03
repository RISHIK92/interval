"""Opt-in pushes in Postgres (P4-W24-S01b; owner, 2026-11-11): who wants them, what
applies now (today's daily unplayed, a path quiet for two days, an unopened feed entry),
and the day's one claim. ADR-0058: paths and feeds are articles."""

from datetime import UTC, date, datetime, timedelta

import psycopg

from interval_jobs.adapters.postgres import PostgresReminders
from interval_jobs.ports import PushCandidate, PushNotice

from .test_db_guards import a_user

NOW = datetime(2026, 11, 11, 12, 30, tzinfo=UTC)
# A day no real set uses: the table is shared with the daily challenge's own tests.
FAR = date(2099, 1, 1)


def _source(conn: psycopg.Connection, name: str) -> int:
    row = conn.execute(
        "insert into source (name, feed_url, rights_profile) "
        "values (%s, %s, 'full_text_internal') returning id",
        (f"src-{name}", f"https://{name}.test/feed"),
    ).fetchone()
    assert row is not None
    return int(row[0])


def _article(conn: psycopg.Connection, source: int, name: str) -> int:
    item = conn.execute(
        "insert into content_item (source_id, guid, canonical_url, title) "
        "values (%s, %s, %s, %s) returning id",
        (source, name, f"https://x.test/{name}", f"Article {name}"),
    ).fetchone()
    assert item is not None
    return int(item[0])


def _finish(conn: psycopg.Connection, user: str, item: int, at: datetime) -> None:
    conn.execute(
        "insert into user_article_finished (user_id, content_item_id, method, "
        "finished_at) values (%s, %s, 'mark_done', %s)",
        (user, item, at),
    )


def _wants(conn: psycopg.Connection, user: str) -> None:
    conn.execute(
        "insert into push_preference (user_id, digest, path_reminder, daily_challenge,"
        " hour, time_zone) values (%s, true, true, false, 9, 'Asia/Kolkata')",
        (user,),
    )


def test_candidates_have_a_kind_on_and_a_plan_with_push(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm1")
    a_user(conn, "rm2")
    _wants(conn, "rm1")
    conn.execute(
        "insert into push_preference (user_id, time_zone) values ('rm2', 'UTC')"
    )
    store = PostgresReminders(conn)
    mine = [c for c in store.candidates() if c.user_id in ("rm1", "rm2")]
    assert mine == [PushCandidate("rm1", "Asia/Kolkata", 9, False, True, True)]
    conn.execute(
        "delete from plan_capability "
        "where plan_id = 'beta' and capability = 'push.notify'"
    )
    assert not [c for c in store.candidates() if c.user_id == "rm1"]


def test_the_daily_is_open_until_an_attempt_on_it(conn: psycopg.Connection) -> None:
    a_user(conn, "rm3")
    store = PostgresReminders(conn)
    assert not store.daily_open("rm3", FAR)  # no set that day
    conn.execute(
        "insert into daily_challenge (day) values (%s) on conflict do nothing", (FAR,)
    )
    assert store.daily_open("rm3", FAR)
    conn.execute(
        "insert into quiz_attempt (user_id, daily_day, started_at, ends_at) "
        "values ('rm3', %s, now(), now() + interval '2 minutes')",
        (FAR,),
    )
    assert not store.daily_open("rm3", FAR)


def test_a_path_quiet_for_two_days_names_its_next_reading(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm4")
    source = _source(conn, "rmpath")
    first = _article(conn, source, "one")
    second = _article(conn, source, "two")
    swapped = _article(conn, source, "swap")
    path = conn.execute(
        "insert into path (name, why, status, model, prompt_version) "
        "values ('Raft', 'why', 'live', 'm', 1) returning id"
    ).fetchone()
    assert path is not None
    section = conn.execute(
        "insert into path_section (path_id, ordinal) values (%s, 0) returning id",
        (path[0],),
    ).fetchone()
    assert section is not None
    conn.execute(
        "insert into path_session (section_id, ordinal, content_item_id) "
        "values (%s, 0, %s), (%s, 1, %s)",
        (section[0], first, section[0], second),
    )
    conn.execute(
        "insert into user_path (user_id, path_id, status, started_at, updated_at) "
        "values ('rm4', %s, 'active', %s, %s)",
        (path[0], NOW - timedelta(days=5), NOW - timedelta(days=5)),
    )
    _finish(conn, "rm4", first, NOW - timedelta(days=1))
    store = PostgresReminders(conn)
    assert store.path_due("rm4", NOW) is None  # a reading yesterday
    later = NOW + timedelta(days=1, minutes=1)
    assert store.path_due("rm4", later) == PushNotice(
        "path_reminder", "Next on Raft", "Article two", f"/paths/{path[0]}"
    )
    # The user's own swap is what they'd read next.
    conn.execute(
        "insert into user_path_session (user_id, section_id, ordinal, content_item_id) "
        "values ('rm4', %s, 1, %s)",
        (section[0], swapped),
    )
    due = store.path_due("rm4", later)
    assert due is not None and due.body == "Article swap"
    conn.execute("update user_path set status = 'paused' where user_id = 'rm4'")
    assert store.path_due("rm4", later) is None


def test_with_several_active_paths_the_reminder_names_the_last_worked_on(
    conn: psycopg.Connection,
) -> None:
    # ADR-0066: several paths may be active; the reminder follows the feed's card.
    a_user(conn, "rm9")
    source = _source(conn, "rmmany")
    for name, idle in (("Raft", 4), ("Caching", 3), ("Queues", 5)):
        item = _article(conn, source, f"many-{name}")
        path = conn.execute(
            "insert into path (name, why, status, model, prompt_version) "
            "values (%s, 'why', 'live', 'm', 1) returning id",
            (name,),
        ).fetchone()
        assert path is not None
        section = conn.execute(
            "insert into path_section (path_id, ordinal) values (%s, 0) returning id",
            (path[0],),
        ).fetchone()
        assert section is not None
        conn.execute(
            "insert into path_session (section_id, ordinal, content_item_id) "
            "values (%s, 0, %s)",
            (section[0], item),
        )
        conn.execute(
            "insert into user_path (user_id, path_id, status, started_at, updated_at) "
            "values ('rm9', %s, 'active', %s, %s)",
            (path[0], NOW - timedelta(days=9), NOW - timedelta(days=idle)),
        )
    due = PostgresReminders(conn).path_due("rm9", NOW)
    assert due is not None and due.title == "Next on Caching"


def test_a_finished_last_worked_on_path_leaves_the_reminder_to_another(
    conn: psycopg.Connection,
) -> None:
    # ADR-0066 (owner, 2026-12-03): the latest active path that still has a step, as
    # the feed's card picks it (user_path_has_step).
    a_user(conn, "rm10")
    source = _source(conn, "rmdone")
    for name, idle, done in (("Raft", 3, True), ("Caching", 4, False)):
        item = _article(conn, source, f"done-{name}")
        path = conn.execute(
            "insert into path (name, why, status, model, prompt_version) "
            "values (%s, 'why', 'live', 'm', 1) returning id",
            (name,),
        ).fetchone()
        assert path is not None
        section = conn.execute(
            "insert into path_section (path_id, ordinal) values (%s, 0) returning id",
            (path[0],),
        ).fetchone()
        assert section is not None
        conn.execute(
            "insert into path_session (section_id, ordinal, content_item_id) "
            "values (%s, 0, %s)",
            (section[0], item),
        )
        conn.execute(
            "insert into user_path (user_id, path_id, status, started_at, updated_at) "
            "values ('rm10', %s, 'active', %s, %s)",
            (path[0], NOW - timedelta(days=9), NOW - timedelta(days=idle)),
        )
        if done:
            _finish(conn, "rm10", item, NOW - timedelta(days=idle))
    due = PostgresReminders(conn).path_due("rm10", NOW)
    assert due is not None and due.title == "Next on Caching"


def test_the_digest_counts_what_isnt_opened_or_finished(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm5")
    conn.execute(
        "insert into user_preferences (user_id, goals, topics, level) "
        "values ('rm5', '{stay-sharp}', '{backend}', 'beginner')"
    )
    source = _source(conn, "rmfeed")
    items = [_article(conn, source, n) for n in ("a", "b", "c")]
    for rank, item in enumerate(items):
        conn.execute(
            "insert into user_feed_entry (user_id, content_item_id, rank,"
            " top_signal) values ('rm5', %s, %s, 'topic')",
            (item, rank + 1),
        )
    store = PostgresReminders(conn)
    assert store.digest("rm5") == PushNotice(
        "digest", "Your break is ready", "3 new: Article a", "/"
    )
    conn.execute(
        "insert into user_article_opened (user_id, content_item_id) values ('rm5', %s)",
        (items[0],),
    )
    _finish(conn, "rm5", items[1], NOW)
    due = store.digest("rm5")
    assert due is not None and due.body == "New: Article c"


def test_one_claim_a_day(conn: psycopg.Connection) -> None:
    a_user(conn, "rm6")
    store = PostgresReminders(conn)
    day = date(2026, 11, 11)
    assert not store.sent_on("rm6", day)
    assert store.claim("rm6", day, "digest")
    assert not store.claim("rm6", day, "daily_challenge")
    assert store.sent_on("rm6", day)
    assert store.claim("rm6", day + timedelta(days=1), "digest")


def test_the_digest_never_names_a_broken_link(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm7")
    conn.execute(
        "insert into user_preferences (user_id, goals, topics, level) "
        "values ('rm7', '{stay-sharp}', '{backend}', 'beginner')"
    )
    source = _source(conn, "rmgate")
    broken_item = _article(conn, source, "broken")
    item = _article(conn, source, "ok")
    for rank, i in enumerate([broken_item, item]):
        conn.execute(
            "insert into user_feed_entry (user_id, content_item_id, rank,"
            " top_signal) values ('rm7', %s, %s, 'topic')",
            (i, rank + 1),
        )
    conn.execute(
        "update content_item set link_broken_at = now() where id = %s", (broken_item,)
    )
    store = PostgresReminders(conn)
    assert store.digest("rm7") == PushNotice(
        "digest", "Your break is ready", "New: Article ok", "/"
    )


def test_a_path_reminder_follows_the_users_order_and_skips(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm8")
    source = _source(conn, "rmorder")
    a = _article(conn, source, "first")
    b = _article(conn, source, "second")
    path = conn.execute(
        "insert into path (name, why, status, model, prompt_version) "
        "values ('Order', 'why', 'live', 'm', 1) returning id"
    ).fetchone()
    assert path is not None
    sections: list[int] = []
    for ordinal, item in enumerate((a, b)):
        row = conn.execute(
            "insert into path_section (path_id, ordinal) values (%s, %s) returning id",
            (path[0], ordinal),
        ).fetchone()
        assert row is not None
        sections.append(int(row[0]))
        conn.execute(
            "insert into path_session (section_id, ordinal, content_item_id) "
            "values (%s, 0, %s)",
            (row[0], item),
        )
    conn.execute(
        "insert into user_path (user_id, path_id, status, started_at, updated_at) "
        "values ('rm8', %s, 'active', %s, %s)",
        (path[0], NOW - timedelta(days=5), NOW - timedelta(days=5)),
    )
    store = PostgresReminders(conn)
    due = store.path_due("rm8", NOW)
    assert due is not None and due.body == "Article first"
    # The user moved the second section first: it's next.
    conn.execute(
        "insert into user_path_section (user_id, path_id, section_id, ordinal) "
        "values ('rm8', %s, %s, 1), ('rm8', %s, %s, 0)",
        (path[0], sections[0], path[0], sections[1]),
    )
    due = store.path_due("rm8", NOW)
    assert due is not None and due.body == "Article second"
    # Skipped: never named.
    conn.execute(
        "update user_path_section set skipped_at = now() "
        "where user_id = 'rm8' and section_id = %s",
        (sections[1],),
    )
    due = store.path_due("rm8", NOW)
    assert due is not None and due.body == "Article first"


def _path_of(conn: psycopg.Connection, user: str, items: list[int]) -> tuple[int, int]:
    """A live path of one section with these readings in order, active for the user and
    quiet for five days; returns (path id, section id)."""
    path = conn.execute(
        "insert into path (name, why, status, model, prompt_version) "
        "values ('Rights', 'why', 'live', 'm', 1) returning id"
    ).fetchone()
    assert path is not None
    section = conn.execute(
        "insert into path_section (path_id, ordinal) values (%s, 0) returning id",
        (path[0],),
    ).fetchone()
    assert section is not None
    for ordinal, item in enumerate(items):
        conn.execute(
            "insert into path_session (section_id, ordinal, content_item_id) "
            "values (%s, %s, %s)",
            (section[0], ordinal, item),
        )
    conn.execute(
        "insert into user_path (user_id, path_id, status, started_at, updated_at) "
        "values (%s, %s, 'active', %s, %s)",
        (user, path[0], NOW - timedelta(days=5), NOW - timedelta(days=5)),
    )
    return int(path[0]), int(section[0])


# ING-2 (drift audit 2026-11-11): a reminder names only what the web would show now.
def test_a_reading_its_rights_no_longer_allow_is_never_named(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm9")
    off = _source(conn, "rmoff")
    ok = _source(conn, "rmon")
    off_item = _article(conn, off, "off")
    dup_item = _article(conn, ok, "dup")
    broken_item = _article(conn, ok, "broken")
    kept = _article(conn, ok, "kept")
    _path_of(conn, "rm9", [off_item, dup_item, broken_item, kept])
    conn.execute(
        "update source set rights_profile = 'metadata_only' where id = %s", (off,)
    )
    conn.execute(
        "update content_item set duplicate_of = %s where id = %s",
        (off_item, dup_item),
    )
    conn.execute(
        "update content_item set link_broken_at = now() where id = %s", (broken_item,)
    )
    due = PostgresReminders(conn).path_due("rm9", NOW)
    assert due is not None and due.body == "Article kept"


def test_a_swap_counts_only_while_its_rights_allow_it(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm10")
    ok = _source(conn, "rmswapok")
    other = _source(conn, "rmswapdup")
    approved = _article(conn, ok, "approved")
    swapped = _article(conn, other, "swapped")
    _, section = _path_of(conn, "rm10", [approved])
    conn.execute(
        "insert into user_path_session (user_id, section_id, ordinal, content_item_id) "
        "values ('rm10', %s, 0, %s)",
        (section, swapped),
    )
    store = PostgresReminders(conn)
    due = store.path_due("rm10", NOW)
    assert due is not None and due.body == "Article swapped"
    # The swap's article is found to be a duplicate: the approved reading comes back,
    # as on the web.
    conn.execute(
        "update content_item set duplicate_of = %s where id = %s",
        (approved, swapped),
    )
    due = store.path_due("rm10", NOW)
    assert due is not None and due.body == "Article approved"


def test_a_finish_counts_as_activity_even_once_its_rights_change(
    conn: psycopg.Connection,
) -> None:
    a_user(conn, "rm11")
    ok = _source(conn, "rmactive")
    done = _article(conn, ok, "done")
    next_one = _article(conn, ok, "next")
    _path_of(conn, "rm11", [done, next_one])
    _finish(conn, "rm11", done, NOW - timedelta(days=1))
    # Read yesterday; it has since been found a duplicate of another: the reading
    # leaves the path, but it was still read yesterday.
    original = _article(conn, ok, "original")
    conn.execute(
        "update content_item set duplicate_of = %s where id = %s", (original, done)
    )
    assert PostgresReminders(conn).path_due("rm11", NOW) is None


# P5-W32 (Q-P5-12, Q-P5-19): a registered window's reminder, due 15 minutes before, to
# those with the kind on and push on their plan; claimed once.
def test_window_reminders_are_claimed_once_when_due(conn: psycopg.Connection) -> None:
    for user in ("rw1", "rw2", "rw3"):
        a_user(conn, user)
    conn.execute(
        "insert into push_preference (user_id, battle_window, time_zone) values"
        " ('rw1', true, 'UTC'), ('rw2', false, 'UTC'), ('rw3', true, 'UTC')"
    )
    window = NOW + timedelta(minutes=10)
    conn.execute(
        "insert into battle_window_registration (window_at, user_id, remind_at)"
        " values (%(w)s, 'rw1', %(r)s), (%(w)s, 'rw2', %(r)s),"
        " (%(later)s, 'rw3', %(later_r)s)",
        {
            "w": window,
            "r": window - timedelta(minutes=15),
            "later": window + timedelta(days=1),
            "later_r": window + timedelta(days=1) - timedelta(minutes=15),
        },
    )
    store = PostgresReminders(conn)
    assert [u for u in store.claim_windows(NOW) if u.startswith("rw")] == ["rw1"]
    assert [u for u in store.claim_windows(NOW) if u.startswith("rw")] == []
