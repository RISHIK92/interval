"""golden-4 (owner, 2026-12-01): re-run only what a previous run did not get ready."""

import json
from pathlib import Path

from interval_generate import eval as ev


def test_select_concepts_by_status_from_an_earlier_run(tmp_path: Path) -> None:
    for slug, status in [("a", "ready"), ("b", "needs_review"), ("c", "failed"), ("d", "skipped")]:
        (tmp_path / "concepts" / slug).mkdir(parents=True)
        (tmp_path / "concepts" / slug / "worker.json").write_text(json.dumps({"log": {"status": status}}))
    assert ev.select_from(tmp_path, {"needs_review", "failed", "skipped"}) == ["b", "c", "d"]
