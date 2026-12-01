"""golden-2 (2026-12-01): websockets failed after 5 repair rounds on two things code can fix:
an arrow label over 20 characters, and two arrows joining the same pair of shapes."""

from interval_generate.stages import normalize_spec


def _spec(arrows: list[dict], show: list[str]) -> dict:
    return {"beats": [{"id": "b", "visual": {"kind": "diagram", "diagram": {"title": "t", "shapes": [], "arrows": arrows},
                                             "steps": [{"at": 0, "show": show, "highlight": list(show), "describe": "d"}]}}]}


def test_long_arrow_label_is_cut_at_a_word_boundary() -> None:
    spec, changes = normalize_spec(_spec([{"from": "browser", "to": "srv", "label": "upgrade: websocket handshake"}], ["browser->srv"]))
    label = spec["beats"][0]["visual"]["diagram"]["arrows"][0]["label"]
    assert len(label) <= 20 and label == "upgrade: websocket"
    assert changes


def test_a_pair_joined_twice_keeps_one_arrow_and_steps_point_at_it() -> None:
    arrows = [{"from": "browser", "to": "srv"}, {"from": "srv", "to": "browser", "label": "frames"}]
    spec, changes = normalize_spec(_spec(arrows, ["browser->srv", "srv->browser"]))
    d = spec["beats"][0]["visual"]
    assert [(a["from"], a["to"]) for a in d["diagram"]["arrows"]] == [("browser", "srv")]
    assert d["diagram"]["arrows"][0]["label"] == "frames"  # the dropped arrow's label is kept
    assert d["steps"][0]["show"] == ["browser->srv"] and d["steps"][0]["highlight"] == ["browser->srv"]
    assert changes


def test_a_clean_spec_is_unchanged() -> None:
    spec = _spec([{"from": "a", "to": "b", "label": "ok"}], ["a->b"])
    _, changes = normalize_spec(spec)
    assert changes == []


def test_a_scenario_word_written_as_a_slot_becomes_a_word_placeholder() -> None:
    # websockets wrote {thing} for the scenario word {w:thing}: 13 identical errors.
    spec = {"slots": [{"id": "project"}], "scenarios": [{"domain": "general", "words": {"thing": "chat app"}}],
            "beats": [{"id": "b", "narration": "{project} needs a {thing} that talks first.", "visual": {"kind": "hook", "lines": [{"text": "a {thing}"}]}}]}
    out, changes = normalize_spec(spec)
    assert out["beats"][0]["narration"] == "{project} needs a {w:thing} that talks first."
    assert out["beats"][0]["visual"]["lines"][0]["text"] == "a {w:thing}"
    assert changes


def test_a_variable_written_as_a_slot_becomes_a_formula() -> None:
    # golden-3: quizzes wrote {keys}, {balance}, {allowed} for vars; validation rejected them.
    spec = {"vars": {"keys": 12, "rate": 2.5}, "derived": {"allowed": "keys*2"}, "slots": [], "scenarios": [],
            "beats": [{"id": "b", "narration": "A ring holds {keys} keys at {rate} per second."}],
            "quiz": [{"stem": "A limiter allows {allowed}. How many keys?", "options": ["{keys}", "1", "2", "3"]}]}
    out, changes = normalize_spec(spec)
    assert out["beats"][0]["narration"] == "A ring holds {=keys|int} keys at {=rate|1dp} per second."
    assert out["quiz"][0]["stem"] == "A limiter allows {=allowed|int}. How many keys?"
    assert out["quiz"][0]["options"][0] == "{=keys|int}"
    assert changes


def test_slot_values_carry_no_article() -> None:
    # race-conditions: slot `lock` defaulted to "a lock" and "A {lock} is placed" read "A a lock".
    spec = {"slots": [{"id": "lock", "kind": "tech", "default": "a lock", "options": ["mutex", "an advisory lock", "the redis lock"]}], "beats": []}
    out, changes = normalize_spec(spec)
    assert out["slots"][0]["default"] == "lock"
    assert out["slots"][0]["options"] == ["mutex", "advisory lock", "redis lock"]
    assert changes


def test_quiz_questions_are_normalized_before_their_length_is_checked() -> None:
    # dead-letter-queues: a stem passed the 110-char check, then {keys} -> {=keys|int} made it
    # longer and spec validation rejected the quiz. Checks must see the final text.
    from interval_generate import quiz as quizrules
    from interval_generate.stages import normalize_question
    spec = {"vars": {"keys": 3}, "slots": [], "scenarios": [], "beats": []}
    q = quizrules.Q(stem="x" * 100 + " {keys} y", options=["{keys}", "b", "c", "d"], correct=0, explain="e", beat="b", citation="c")
    normalize_question(spec, q)
    assert q.stem.endswith("{=keys|int} y") and q.options[0] == "{=keys|int}"
    assert len(q.stem) > quizrules.STEM_MAX  # so the size check now catches it
