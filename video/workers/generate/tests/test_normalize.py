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
