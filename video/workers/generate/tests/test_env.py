"""golden-4 (2026-12-01): `VIDEO_TTS_PROVIDER=none  # comment` was read with its comment and
every video failed at the voice step. The monorepo's with-env.sh strips ' #' comments; so do we."""

from pathlib import Path

import pytest

from interval_generate import gateway


def test_inline_comments_are_stripped_like_with_env_sh(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    env = tmp_path / ".env"
    env.write_text("A=none  # a note\nB='quoted # kept'\nC=x#y\n")
    monkeypatch.setenv("INTERVAL_ENV_FILE", str(env))
    for k in "ABC":
        monkeypatch.delenv(k, raising=False)
    assert gateway.load_env_var("A") == "none"
    assert gateway.load_env_var("B") == "quoted # kept"
    assert gateway.load_env_var("C") == "x#y"


def test_a_bad_tts_setting_stops_the_worker_before_any_work(monkeypatch: pytest.MonkeyPatch) -> None:
    from interval_generate import worker
    monkeypatch.setenv("VIDEO_TTS_PROVIDER", "bogus")
    monkeypatch.setattr(worker, "pg_read", lambda *a, **k: pytest.fail("worked before checking settings"))
    assert worker.daily(limit=1, dry=False, max_usd=1.0) == worker.CONFIG_EXIT


def test_the_fallback_never_points_back_at_azure(monkeypatch: pytest.MonkeyPatch) -> None:
    # Owner, 2026-12-04: PATHS_MODEL moved to Azure; the writer's fallback (which read it)
    # must still be OpenRouter, or a failing Azure falls back to Azure.
    monkeypatch.delenv("FALLBACK_MODEL", raising=False)
    monkeypatch.setenv("PATHS_MODEL", "azure:DeepSeek-V4.1-Flash-1017")
    assert not gateway.model_for("FALLBACK_MODEL").startswith("azure:")
    monkeypatch.setenv("PATHS_MODEL", "deepseek/deepseek-v4.1-flash")
    assert gateway.model_for("FALLBACK_MODEL") == "deepseek/deepseek-v4.1-flash"
