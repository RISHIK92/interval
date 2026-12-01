# Publishing videos

`./worker publish --concept X | --ready [--dry-run]` uploads ready videos to the public media bucket.
Only `ready` videos are published (an owner-approved `needs_review` video is ready). `--dry-run` lists the keys and sizes and uploads nothing.

## Key layout

Keys are public paths, as in `workers/jobs` (`media/...`), under a prefix distinct from `media/explainers/`:

```
media/videos/<concept>/<version>/spec.json
media/videos/<concept>/<version>/<concept>.mp4
media/videos/<concept>/<version>/manifest.json   public subset: concept, title, version, status, video_seconds, sources (title, url, license), quiz, voice (provider, voice), files
media/videos/<concept>/<version>/clips/*.clip.json   Manim clips, when the video has them
media/videos/<concept>/<version>/audio/<beat>.mp3    when voiced
media/videos/<concept>/<version>/timing.json         when voiced
media/videos/<concept>/latest.json                   {version, published_at}
```

## Versioning and caching

`<version>` is the first 12 hex characters of a sha256 over every published file (path and bytes), so a change to any file is a new version. Files under `<version>/` never change: `Cache-Control: public, max-age=31536000, immutable`. `latest.json` is the only mutable key (`public, max-age=60`) and is written last, so a half-finished upload never becomes latest.
Publishing is idempotent: it uploads only missing keys, and an unchanged concept logs `unchanged` and uploads nothing. The result is recorded in `manifest.json` (`published: {bucket, prefix, version, at, public_path}`, kept across re-renders) and in the SQLite table `video_published`.

## Settings

- `MEDIA_BUCKET`, `MEDIA_S3_ENDPOINT` (unset in AWS), `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`: from the environment or the monorepo `.env`. Locally the walk stack's SeaweedFS (for example `http://127.0.0.1:58333`, bucket `interval-media`).
- `VIDEO_PUBLISH=1`: `worker daily` publishes each video that ends `ready`. Default off.

## Serving

The bucket is the same one Interval serves at `/media/*`. In AWS, CloudFront's `/media/*` behaviour serves it. On a VM, Caddy serves `/media/*` from the VM's SeaweedFS (`MEDIA_S3_ENDPOINT`). A video is `/media/videos/<concept>/latest.json` to find the version, then `/media/videos/<concept>/<version>/<concept>.mp4`.
