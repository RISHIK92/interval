"""Publishing a ready video to the public media bucket (docs/publishing.md).

Keys mirror Interval's media storage (CACHE-4): the public path `media/...`, which CloudFront serves
at /media/* in AWS and Caddy on a VM. A video lives under media/videos/<concept>/<version>/, where the
version is a short hash of every published file, so those files never change (immutable caching). The
only mutable key is media/videos/<concept>/latest.json, written last. The pipeline sees `Storage` only.
"""
from __future__ import annotations

import hashlib
import json
import mimetypes
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from .gateway import load_env_var

PREFIX = "media/videos"
IMMUTABLE = "public, max-age=31536000, immutable"
POINTER_CACHE = "public, max-age=60"
CONTENT_TYPES = {".json": "application/json", ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".opus": "audio/ogg", ".webm": "video/webm"}


class PublishError(Exception):
    """The concept cannot be published (not ready, or a recorded file is missing)."""


class Storage(Protocol):
    bucket: str

    def put(self, key: str, data: bytes, content_type: str, cache_control: str) -> None: ...

    def exists(self, key: str) -> bool: ...


@dataclass
class MemoryStorage:
    """The fake for tests: keeps every object and the order of the writes."""
    bucket: str = "memory"
    objects: dict[str, dict[str, Any]] = field(default_factory=dict)
    puts: list[str] = field(default_factory=list)

    def put(self, key: str, data: bytes, content_type: str, cache_control: str) -> None:
        self.objects[key] = {"data": data, "content_type": content_type, "cache_control": cache_control}
        self.puts.append(key)

    def exists(self, key: str) -> bool:
        return key in self.objects


class S3Storage:
    """boto3 against S3, or SeaweedFS when MEDIA_S3_ENDPOINT is set (as workers/jobs media_files())."""

    def __init__(self, bucket: str, region: str, endpoint: str | None = None) -> None:
        import boto3  # imported here so tests and dry runs need no network client
        self.bucket = bucket
        self._client: Any = boto3.client("s3", region_name=region, endpoint_url=endpoint or None)

    def put(self, key: str, data: bytes, content_type: str, cache_control: str) -> None:
        self._client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type, CacheControl=cache_control)

    def exists(self, key: str) -> bool:
        try:
            self._client.head_object(Bucket=self.bucket, Key=key)
            return True
        except Exception as e:
            if type(e).__name__ == "ClientError" and str(getattr(e, "response", {}).get("Error", {}).get("Code")) in ("404", "NoSuchKey", "NotFound"):
                return False
            raise


def media_storage() -> S3Storage:
    """From MEDIA_BUCKET, MEDIA_S3_ENDPOINT, AWS_REGION and the AWS credentials (env or the monorepo .env)."""
    bucket = load_env_var("MEDIA_BUCKET")
    if not bucket:
        raise PublishError("MEDIA_BUCKET is not set (the public media bucket)")
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        load_env_var(name)  # puts it into the environment for boto3; never printed
    return S3Storage(bucket, load_env_var("AWS_REGION") or "us-east-1", load_env_var("MEDIA_S3_ENDPOINT"))


@dataclass(frozen=True)
class PubFile:
    rel: str
    data: bytes
    content_type: str


def _ctype(name: str) -> str:
    ext = Path(name).suffix.lower()
    return CONTENT_TYPES.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def version_of(files: list[PubFile]) -> str:
    """Short sha256 over every file's path and bytes (the manifest, which holds the version, is not part of it)."""
    h = hashlib.sha256()
    for f in sorted(files, key=lambda f: f.rel):
        h.update(f.rel.encode() + b"\0" + hashlib.sha256(f.data).digest())
    return h.hexdigest()[:12]


def _read(w: Any, recorded: str | None, what: str, fallback: Path | None = None) -> bytes:
    from . import stages
    for p in ([stages.resolve_path(w, recorded)] if recorded else []) + ([fallback] if fallback else []):
        if p.is_file():
            return p.read_bytes()
    raise PublishError(f"{what} is missing (recorded as {recorded!r})")


def collect(w: Any, manifest: dict[str, Any]) -> list[PubFile]:
    """The files to publish, read once (so the version always matches what is uploaded)."""
    from . import worker
    if manifest.get("status") != "ready":
        raise PublishError(f"status is {manifest.get('status')!r}, only ready videos are published")
    run = w.results
    out: list[PubFile] = [PubFile("spec.json", w.spec_path.read_bytes(), "application/json")]
    seen: set[str] = set()
    for _, rec in sorted((run.get("geometry") or {}).get("clips", {}).items()):
        data = _read(w, rec, f"clip {Path(rec).name}")
        name = Path(rec).name
        if name not in seen:
            seen.add(name)
            out.append(PubFile(f"clips/{name}", data, _ctype(name)))
    render = run.get("render") or {}
    voice = run.get("voice") or {}
    if render.get("has_audio") and voice.get("beats"):
        for b in voice["beats"]:
            name = f"{b['beat']}.{b.get('ext') or 'mp3'}"
            out.append(PubFile(f"audio/{name}", _read(w, b.get("audio"), f"audio of beat {b['beat']}", worker.STATE_DIR / "tts-cache" / f"{b['key']}.{b.get('ext') or 'mp3'}"), _ctype(name)))
        out.append(PubFile("timing.json", _read(w, voice.get("timing_path"), "timing.json", w.root / "timing.json"), "application/json"))
    out.append(PubFile(f"{w.concept}.mp4", _read(w, render.get("mp4"), "the MP4", w.root / f"{w.concept}.mp4"), "video/mp4"))
    return out


def public_manifest(w: Any, manifest: dict[str, Any], version: str, files: list[PubFile]) -> PubFile:
    """The subset a viewer may see: no ledger, costs, models or internal reasons."""
    licenses = {s.get("url"): s.get("license") for s in ((manifest.get("sources") or {}).get("kept_sources") or [])}
    voice = manifest.get("voice") or {}
    pub = {
        "concept": w.concept,
        "title": manifest.get("title") or w.concept,
        "version": version,
        "status": manifest["status"],
        "video_seconds": manifest.get("video_seconds"),
        "sources": [{"title": s.get("title"), "url": s.get("url"), "license": licenses.get(s.get("url"))} for s in w.spec().get("sources") or []],
        "quiz": bool(w.spec().get("quiz")),
        "voice": {"provider": voice["provider"], "voice": voice["voice"]} if voice.get("provider") else None,
        "files": sorted(f.rel for f in files),
    }
    return PubFile("manifest.json", (json.dumps(pub, indent=2) + "\n").encode(), "application/json")


def _table(st: Any) -> None:
    st.execute("create table if not exists video_published (concept text primary key, version text not null, bucket text, prefix text, published_at text)")


def published_version(concept: str, manifest: dict[str, Any], bucket: str) -> str | None:
    """The version last published to this bucket: the local manifest, else the SQLite table."""
    p = manifest.get("published") or {}
    if p.get("bucket") == bucket and p.get("version"):
        return str(p["version"])
    from . import worker
    st = worker.state()
    _table(st)
    r = st.execute("select version from video_published where concept=? and bucket=?", (concept, bucket)).fetchone()
    return r[0] if r else None


def _record(w: Any, concept: str, bucket: str, prefix: str, version: str, at: str) -> None:
    from . import worker
    path = w.root / "manifest.json"
    m = json.loads(path.read_text())  # re-read: the voice backfill rewrites this file
    m["published"] = {"bucket": bucket, "prefix": prefix, "version": version, "at": at, "public_path": "/" + prefix}
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(m, indent=2) + "\n")
    os.replace(tmp, path)
    st = worker.state()
    _table(st)
    st.execute("insert or replace into video_published values(?,?,?,?,?)", (concept, version, bucket, prefix, at))
    st.commit()


def publish(concept: str, store: Storage, dry_run: bool = False, root: Path | None = None) -> dict[str, Any]:
    """Upload what is missing, then the pointer. Returns {status, version, prefix, uploaded, files:[{key,bytes}]}."""
    from . import stages, worker
    mpath = (root / "manifest.json") if root else worker._manifest_path(concept)
    if not mpath.exists():
        raise PublishError(f"no manifest for {concept!r}")
    manifest = json.loads(mpath.read_text())
    w = stages.Work(concept, root=mpath.parent)
    files = collect(w, manifest)
    version = version_of(files)
    files.append(public_manifest(w, manifest, version, files))
    prefix = f"{PREFIX}/{concept}/{version}"
    listing = [{"key": f"{prefix}/{f.rel}", "bytes": len(f.data)} for f in files]
    res: dict[str, Any] = {"concept": concept, "version": version, "prefix": prefix, "files": listing, "uploaded": 0}
    done = published_version(concept, manifest, store.bucket) == version
    if dry_run:
        return res | {"status": "dry-run"}
    keys = [(f"{prefix}/{f.rel}", f) for f in files]
    missing = [(k, f) for k, f in keys if not store.exists(k)]
    if done and not missing:
        return res | {"status": "unchanged"}
    for k, f in missing:
        store.put(k, f.data, f.content_type, IMMUTABLE)
    at = worker.now().isoformat()
    # Last: a half-finished upload above never becomes latest.
    store.put(f"{PREFIX}/{concept}/latest.json", json.dumps({"version": version, "published_at": at}).encode(), "application/json", POINTER_CACHE)
    _record(w, concept, store.bucket, prefix, version, at)
    return res | {"status": "published", "uploaded": len(missing)}


def enabled() -> bool:
    return (load_env_var("VIDEO_PUBLISH") or "").strip() == "1"
