import json
from pathlib import Path

import pytest

from interval_video_spec import schema_dir, validate_explainer

EXAMPLES = Path(__file__).resolve().parents[3] / "examples"
EXAMPLE_FILES = sorted(EXAMPLES.glob("*.json")) if EXAMPLES.is_dir() else []


def test_schema_files_exist():
    if not (schema_dir() / "explainer.schema.json").exists():
        pytest.skip("run `npm run schema` in packages/core first")


@pytest.mark.skipif(not EXAMPLE_FILES, reason="no example specs in examples/ yet")
@pytest.mark.parametrize("path", EXAMPLE_FILES, ids=lambda p: p.name)
def test_example_validates(path: Path):
    if not (schema_dir() / "explainer.schema.json").exists():
        pytest.skip("run `npm run schema` in packages/core first")
    data = json.loads(path.read_text(encoding="utf-8"))
    assert validate_explainer(data) == []


def test_invalid_sample_fails():
    if not (schema_dir() / "explainer.schema.json").exists():
        pytest.skip("run `npm run schema` in packages/core first")
    errors = validate_explainer({"version": 1, "concept": ""})
    assert errors, "a clearly invalid explainer must produce errors"
    assert any("version" in e for e in errors)
