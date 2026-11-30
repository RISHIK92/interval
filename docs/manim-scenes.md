# Manim scenes

Scenes in `workers/manim/interval_manim/scenes/` for concepts whose explanation needs real
mathematical or geometric motion that the diagram engine (boxes, arrows, flow dots, meters)
cannot show: curves, distributions, rings, quorums, trees that change shape. Source of the
concept list: `interval/workers/jobs/seeds/concepts.yaml` (308 concepts, version 4).

Export: `python -m interval_manim export <Scene> --params '{...}' --out clip.json`
(run from `workers/manim` with `.venv`). Every scene is seeded (`seed`, default `"interval"`),
deterministic (same params, same bytes), uses only Interval tokens (ink, muted, data, go, live,
wrong, faint, well), has text of at least 22 pt (38 px at 1080 wide) and runs 6 to 15 s.

## Ranking (concepts each scene serves)

| # | Scene | Concepts | Status |
|---|-------|----------|--------|
| 1 | QuorumOverlap | 13: quorums, sloppy-quorums, leaderless-replication, read-your-writes, eventual-consistency, linearizability, replication, read-repair-and-anti-entropy, consensus, raft, paxos, leader-election, split-brain | built |
| 2 | QueueingCurve | 12: utilization-and-queueing, littles-law, latency-and-throughput, capacity-planning, autoscaling, backpressure, load-shedding, metastable-failures, thread-pools, connection-pooling, database-connection-limits, graceful-degradation | built |
| 3 | LatencyDistribution | 9: tail-latency, latency-numbers, slos-and-error-budgets, hedged-requests, metrics, availability-and-nines, timeouts, table-statistics, load-balancing | built |
| 4 | BackoffJitter | 8: retries-with-backoff, timeouts, cache-stampede, metastable-failures, circuit-breakers, rate-limiting, at-least-once-delivery, dead-letter-queues | built |
| 5 | BTreeSplit | 7: b-tree-index, indexes, clustered-index, composite-indexes, covering-indexes, buffer-pool, write-amplification | built |
| 6 | HashRing | 7: consistent-hashing, partitioning, sharding, hash-partitioning, rebalancing, hot-keys, load-balancing | built (earlier) |
| 7 | TokenBucket (refill sawtooth against bursts) | 6: token-bucket, rate-limiting, sliding-window-rate-limiting, rate-limiter-design, backpressure, load-shedding | candidate |
| 8 | LsmCompaction (sorted runs merging into levels) | 5: lsm-tree, sstables-and-compaction, write-amplification, write-ahead-log, vacuum-and-bloat | candidate |
| 9 | BloomFilter (bit array, k hashes, false positive) | 5: bloom-filters, lsm-tree, probabilistic-counting, web-crawler-design, cache-stampede | candidate |
| 10 | LamportClocks (event timelines with counters) | 5: lamport-clocks, vector-clocks, happens-before, hybrid-logical-clocks, clocks-and-ordering | candidate |
| 11 | MerkleTree (hash tree, diff by descending) | 3: merkle-trees, read-repair-and-anti-entropy, gossip-protocols | candidate |

Counts are concepts whose explanation the scene directly carries; many concepts appear under
two scenes (for example `metastable-failures`, `backpressure`, `load-shedding`). The
software-design topic (patterns, SOLID, OOP) is diagram or card material, not geometry.

## Params (defaults in brackets; every param is a string or number)

- **QuorumOverlap**: `n` [5] replicas (3-9), `r` [3] read quorum, `w` [3] write quorum, `seed`.
  The read set is the worst case (avoids written replicas), so `r + w <= n` shows a stale read.
- **QueueingCurve**: `service_ms` [20], `stops` ["0.5,0.8,0.9,0.95"] utilisations visited, `cap` [20]
  y axis top as a multiple of service time, `seed` (unused). Latency = service / (1 - utilisation).
- **LatencyDistribution**: `median_ms` [80], `spread` [0.4] log-normal sigma, `slow_pct` [4] percent
  of requests on a slow path, `slow_mult` [6], `samples` [600], `bins` [30], `seed`.
- **BackoffJitter**: `clients` [6] (2-8), `base_ms` [100], `retries` [5] (2-7), `jitter` [0.5]
  (wait x U(1-j, 1+j)), `seed`.
- **BTreeSplit**: `max_keys` [3] (2-4), `inserts` [10] (4-14), `seed` (key values, 10-99).
- **HashRing**: `nodes` [5], `keys` [12], `highlight` [2] (removed node), `seed`.

Clips are in `examples/assets/<kebab-name>.clip.json`. frame() looks a clip up by beat id or
scene name. A beat's duration is the narration length, so write scene narration to about the
clip duration (see each clip's `duration`).

## Preview

`workers/manim/preview/frames.ts` draws a clip through core `frame()`; `preview/render.py`
rasterises those display lists to PNG (a legibility check, not a pixel-exact renderer):

    cd workers/manim
    ../../node_modules/.bin/tsx preview/frames.ts ../../examples/assets/quorum-overlap.clip.json /tmp/q.json 5 9
    .venv/bin/python preview/render.py /tmp/q.json /tmp/q    # writes /tmp/q_0.png, /tmp/q_1.png

## Environment

    cd workers/manim
    uv venv .venv --python 3.12
    VIRTUAL_ENV=.venv uv pip install -e ../../manim-fork -e '.[dev]'
    .venv/bin/python -m pytest

`manim-fork` is an unpatched Manim v0.22.1 clone (not in git; see its `INTERVAL_PATCHES.md`).
