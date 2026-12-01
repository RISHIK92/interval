"""Validate explainer/learner JSON against the schemas generated from packages/video-core/src/spec.ts.

The zod schema is the only definition. `npm run schema` in packages/core writes the
JSON Schema files; this package only loads them and runs Draft 2020-12 validation.
"""

import json
import os
from functools import lru_cache
from pathlib import Path

from jsonschema import Draft202012Validator

# Default: <monorepo>/packages/video-core/schema (ADR-0064). Override with
# INTERVAL_SCHEMA_DIR.
_DEFAULT_SCHEMA_DIR = (
    Path(__file__).resolve().parents[5] / "packages" / "video-core" / "schema"
)


def schema_dir() -> Path:
    override = os.environ.get("INTERVAL_SCHEMA_DIR")
    return Path(override) if override else _DEFAULT_SCHEMA_DIR


@lru_cache(maxsize=None)
def _validator(name: str) -> Draft202012Validator:
    schema = json.loads((schema_dir() / f"{name}.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def _errors(name: str, data: dict) -> list[str]:
    out = []
    for err in sorted(_validator(name).iter_errors(data), key=lambda e: list(e.absolute_path)):
        path = "/".join(str(p) for p in err.absolute_path) or "(root)"
        out.append(f"{path}: {err.message}")
    return out


def validate_explainer(data: dict) -> list[str]:
    """Return error messages for an explainer draft; an empty list means valid."""
    return _errors("explainer", data)


def validate_learner(data: dict) -> list[str]:
    """Return error messages for a learner profile; an empty list means valid."""
    return _errors("learner", data)
