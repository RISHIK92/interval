"""Publishing a ready video to the media bucket, against the in-memory fake (docs/publishing.md)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from interval_generate import publish, worker

ALL_FILES = {"spec.json", "clips/intro.clip.json", "audio/hook.mp3", "timing.json", "x.mp4", "manifest.json"}


@pytest.fixture
def video(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(worker, "STATE_DIR", tmp_path / "state")
    monkeypatch.setattr(worker, "DB_PATH", tmp_path / "state/explainers.db")
    root = tmp_path / "examples/generated/x"
    (root / "assets").mkdir(parents=True)
    (root / "spec.json").write_text(json.dumps({"concept": "x", "sources": [{"title": "Wikipedia: X", "url": "https://w/x"}], "quiz": {"questions": [1]}}))
    (root / "assets/intro.clip.json").write_text('{"clip": 1}')
    (root / "x.mp4").write_bytes(b"MP4DATA")
    (root / "timing.json").write_text('{"total": 1}')
    cache = tmp_path / "state/tts-cache"
    cache.mkdir(parents=True)
    (cache / "k1.mp3").write_bytes(b"AUDIO")
    stale = "/Users/gone/interval-video/examples/generated/x/assets/intro.clip.json"  # a moved folder
    run = {"geometry": {"clips": {"intro": stale, "scene-intro": stale}},
           "render": {"mp4": "/Users/gone/interval-video/examples/generated/x/x.mp4", "has_audio": True},
           "voice": {"timing_path": str(root / "timing.json"), "beats": [{"beat": "hook", "key": "k1", "ext": "mp3", "audio": "/Users/gone/state/tts-cache/k1.mp3"}]}}
    (root / "run.json").write_text(json.dumps(run))
    manifest = {"concept": "x", "title": "X", "status": "ready", "video_seconds": 12.5, "cost_usd": {"total": 9.99}, "status_reasons": ["secret reason"],
                "voice": {"provider": "deepgram", "voice": "orion", "cost_usd": 1}, "sources": {"kept_sources": [{"url": "https://w/x", "license": "CC BY-SA 4.0"}]}}
    (root / "manifest.json").write_text(json.dumps(manifest))
    (root / "ledger.jsonl").write_text("secret ledger")
    return root


def _manifest(root: Path, **kv: object) -> None:
    p = root / "manifest.json"
    p.write_text(json.dumps(json.loads(p.read_text()) | kv))


def test_layout_and_content_types(video: Path) -> None:
    store = publish.MemoryStorage()
    r = publish.publish("x", store, root=video)
    v = r["version"]
    assert len(v) == 12
    assert {k.removeprefix(f"media/videos/x/{v}/") for k in store.objects if "latest" not in k} == ALL_FILES
    ct = {k.rsplit("/", 1)[1]: o["content_type"] for k, o in store.objects.items()}
    assert ct["x.mp4"] == "video/mp4" and ct["hook.mp3"] == "audio/mpeg" and ct["spec.json"] == "application/json" and ct["latest.json"] == "application/json"
    assert store.objects[f"media/videos/x/{v}/x.mp4"]["data"] == b"MP4DATA"


def test_public_manifest_has_no_internals(video: Path) -> None:
    store = publish.MemoryStorage()
    r = publish.publish("x", store, root=video)
    raw = store.objects[f"{r['prefix']}/manifest.json"]["data"].decode()
    m = json.loads(raw)
    assert m["sources"] == [{"title": "Wikipedia: X", "url": "https://w/x", "license": "CC BY-SA 4.0"}]
    assert m["quiz"] is True and m["voice"] == {"provider": "deepgram", "voice": "orion"} and m["version"] == r["version"]
    assert "secret" not in raw and "cost" not in raw and "ledger" not in raw and "9.99" not in raw


def test_immutable_files_and_short_pointer(video: Path) -> None:
    store = publish.MemoryStorage()
    publish.publish("x", store, root=video)
    for k, o in store.objects.items():
        assert o["cache_control"] == ("public, max-age=60" if k.endswith("/latest.json") else "public, max-age=31536000, immutable")


def test_pointer_is_written_last_and_names_the_version(video: Path) -> None:
    store = publish.MemoryStorage()
    r = publish.publish("x", store, root=video)
    assert store.puts[-1] == "media/videos/x/latest.json" and store.puts.count("media/videos/x/latest.json") == 1
    p = json.loads(store.objects[store.puts[-1]]["data"])
    assert p["version"] == r["version"] and p["published_at"]


def test_failed_upload_never_moves_latest(video: Path) -> None:
    class Flaky(publish.MemoryStorage):
        def put(self, key: str, data: bytes, content_type: str, cache_control: str) -> None:
            if key.endswith(".mp4"):
                raise OSError("boom")
            super().put(key, data, content_type, cache_control)
    store = Flaky()
    with pytest.raises(OSError):
        publish.publish("x", store, root=video)
    assert "media/videos/x/latest.json" not in store.objects


def test_second_publish_uploads_nothing(video: Path) -> None:
    store = publish.MemoryStorage()
    first = publish.publish("x", store, root=video)
    n = len(store.puts)
    second = publish.publish("x", store, root=video)
    assert second["status"] == "unchanged" and second["uploaded"] == 0 and len(store.puts) == n
    m = json.loads((video / "manifest.json").read_text())["published"]
    assert m["version"] == first["version"] and m["public_path"] == "/" + first["prefix"] and m["bucket"] == "memory"


def test_a_changed_file_is_a_new_version_and_uploads_only_what_is_missing(video: Path) -> None:
    store = publish.MemoryStorage()
    a = publish.publish("x", store, root=video)
    (video / "x.mp4").write_bytes(b"NEW")
    b = publish.publish("x", store, root=video)
    assert b["version"] != a["version"] and b["status"] == "published"
    assert f"{a['prefix']}/x.mp4" in store.objects and store.objects[f"{b['prefix']}/x.mp4"]["data"] == b"NEW"
    assert json.loads(store.objects["media/videos/x/latest.json"]["data"])["version"] == b["version"]


def test_missing_key_is_reuploaded(video: Path) -> None:
    store = publish.MemoryStorage()
    r = publish.publish("x", store, root=video)
    del store.objects[f"{r['prefix']}/timing.json"]
    store.puts.clear()
    again = publish.publish("x", store, root=video)
    assert again["uploaded"] == 1 and store.puts[0].endswith("timing.json") and store.puts[-1].endswith("latest.json")


@pytest.mark.parametrize("status", ["needs_review", "failed", "unknown"])
def test_non_ready_is_refused(video: Path, status: str) -> None:
    _manifest(video, status=status)
    store = publish.MemoryStorage()
    with pytest.raises(publish.PublishError, match="only ready"):
        publish.publish("x", store, root=video)
    assert not store.puts


def test_stale_clip_path_resolves_and_missing_one_is_an_error(video: Path) -> None:
    store = publish.MemoryStorage()
    r = publish.publish("x", store, root=video)
    assert store.objects[f"{r['prefix']}/clips/intro.clip.json"]["data"] == b'{"clip": 1}'
    (video / "assets/intro.clip.json").unlink()
    with pytest.raises(publish.PublishError, match="clip"):
        publish.publish("x", publish.MemoryStorage(), root=video)


def test_dry_run_uploads_nothing_and_lists_sizes(video: Path) -> None:
    store = publish.MemoryStorage()
    r = publish.publish("x", store, dry_run=True, root=video)
    assert not store.puts and r["status"] == "dry-run"
    assert {f["key"].rsplit(f"{r['version']}/", 1)[1] for f in r["files"]} == ALL_FILES
    assert next(f["bytes"] for f in r["files"] if f["key"].endswith("x.mp4")) == 7
    assert "published" not in json.loads((video / "manifest.json").read_text())


def test_unvoiced_video_has_no_audio_files(video: Path) -> None:
    run = json.loads((video / "run.json").read_text())
    run["render"]["has_audio"] = False
    (video / "run.json").write_text(json.dumps(run))
    r = publish.publish("x", publish.MemoryStorage(), dry_run=True, root=video)
    assert not any("/audio/" in f["key"] or f["key"].endswith("timing.json") for f in r["files"])


def test_publish_records_in_the_local_manifest(video: Path) -> None:
    publish.publish("x", publish.MemoryStorage(), root=video)
    assert json.loads((video / "manifest.json").read_text())["published"]["version"]


def test_publish_off_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VIDEO_PUBLISH", raising=False)
    monkeypatch.setenv("INTERVAL_ENV_FILE", "/nonexistent")
    assert not publish.enabled()
    monkeypatch.setenv("VIDEO_PUBLISH", "1")
    assert publish.enabled()
