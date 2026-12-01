from pathlib import Path

from interval_generate import stages


def _work(tmp_path: Path) -> stages.Work:
    return stages.Work("x", root=tmp_path)


def test_model_hears_only_unsolved_layout_problems(tmp_path):
    w = _work(tmp_path)
    w.layout_unsolved = [{"beat": "b", "kind": "density", "message": "too many shapes for one diagram: split the beat"}]
    qa = {"ok": False, "issues": [
        {"beat": "b", "t": 1.0, "kind": "line-through-text", "message": "move shape gw2 one column right"},
        {"beat": "b", "t": 2.0, "kind": "blank-visual", "message": "the visual area is still empty"},
        {"beat": "b", "t": 3.0, "kind": "unreadable", "message": 'text "Wrapper" has contrast 2.2:1 against the background'},
    ]}
    msgs = [i["message"] for i in stages.qa_issues(w, qa)]
    assert "move shape gw2 one column right" not in msgs
    assert "too many shapes for one diagram: split the beat" in msgs
    assert any("visual area" in m for m in msgs) and any("contrast" in m for m in msgs)


def test_unlisted_layout_issue_is_never_dropped(tmp_path):
    w = _work(tmp_path)
    qa = {"ok": False, "issues": [{"beat": "b", "t": 1.0, "kind": "overlap", "message": "labels overlap"}]}
    assert [i["message"] for i in stages.qa_issues(w, qa)] == ["labels overlap"]


def test_solve_layout_records_changes_in_run_json(tmp_path, monkeypatch):
    w = _work(tmp_path)
    monkeypatch.setattr(stages, "_node", lambda *a, **k: {"changes": [{"beat": "b", "strategy": "off-canvas", "reason": "r"}], "unsolved": []})
    stages.solve_layout(w, "draft")
    stages.solve_layout(w, "repair-rights")
    log = w.results["layout_solver"]
    assert [r["stage"] for r in log] == ["draft", "repair-rights"] and log[0]["changes"][0]["strategy"] == "off-canvas"
    assert '"layout_solver"' in (tmp_path / "run.json").read_text()
