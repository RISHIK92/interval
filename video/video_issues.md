# Video issues: full review of all 26 published videos (2026-12-04)

Every published concept video was checked by hand. **Before** the fix, each was captured as a review kit:
- 3 frames per beat, taken at 25%, 60% and 95% of the beat;
- a speech-to-text transcript of the final MP4's audio (Deepgram nova-3), showing what a viewer actually hears;
- the spec text and the quiz.

Each issue was then fixed by hand: in the spec (`examples/generated/<concept>/spec.json`) for content, and in code when the same fault affected every video. Each video was then re-voiced and re-rendered, and a new **after** kit (frames and transcript) was built from the new MP4 and checked again.

The kits are at `/tmp/claude-1000/s/704001812722/scratchpad/review/{before,after}/<concept>/`. The original specs are backed up in `/tmp/claude-1000/s/704001812722/scratchpad/fix/generated.before/`.

Issue categories: **F** factual error · **M** math or units wrong or meaningless · **S** screen doesn't match the narration (wrong item, or the item appears at the wrong moment) · **V** visual defect (overlap, cramped layout, clipped text, empty box) · **N** narration awkward, legalese or filler · **A** audio/TTS mispronunciation · **Q** quiz problem.

---

## 1. Problems in every video, fixed in code

| # | Issue (seen in) | Cause | Fix | Test |
|---|---|---|---|---|
| G1 | **A** Numbers and units read wrongly: "50k" came out as "fifty k" (8+ videos), "800k ms" as "800k millimeters", "80 µs" as "mis"/"miz", "base64url" as "bits a s e six four URL", and "JWT" as "jot"/"AWT". | The narration sent to TTS was the on-screen text. | `voice.spoken()` rewrites only what the voice is given: `50k` → "50 thousand", `2.5M` → "2.5 million", `ms`/`µs`/`s` after a number → milliseconds/microseconds/seconds, `base64url` → "base64 URL", `JWT/JWS/JWE/JWK` → letters spelled out. Captions still show "50k". Word timings still map onto the displayed words. The TTS cache keys on the spoken text, so only changed lines are re-voiced. | `tests/test_voice.py::test_narration_is_sent_to_tts_in_spoken_form` (8 cases), `::test_the_tts_hears_the_spoken_form_and_the_cache_follows_it` |
| G2 | **V** The video ended while the last recap item was still typing in (e.g. jwt: "Revocation means a data store aga"). | The last beat lasted exactly as long as its audio, and its final item is cued near the last word. | The last beat now holds 1.5 s (`END_HOLD` in Python `voicing.build_timing`, `endHold` in TS `estimateTiming`/`timingFromWords`, kept identical). Time budgets include the hold. | `timing.test.ts` (3 cases), `personalize.test.ts` budget, `tests/test_voice.py::test_timing_has_the_core_shape…` |
| G3 | **N/V** Slots and words placed badly in sentences: "your app opens…" in lowercase at a line start (api-gateway, autoscaling, isolation-levels), "A order pipeline" (dead-letter-queues), "Put a API gateway" (api-gateway), "The the database" (deadlocks). | The template can't know which value a slot will take. | `fill()` (video-core `expr.ts`) capitalizes a slot that starts with an article when it opens a sentence; `a`/`an` follows the value; `the {db}` with db = "the database" is not doubled. Product names keep their own case ("nginx"). | `expr.test.ts` "fits a slot or word into its sentence" |
| G5 | **V** A visible gap after "Your" in captions ("Your  app"). Any word with a kerning pair ("Yo", "To", "We") was affected; the capital from G3 made it visible. | The engine places each caption word by summed advance widths, but the SVG renderer applied the font's kerning, so "Your" was drawn narrower than it was placed. | `DisplayListSvg` draws text with `font-kerning: none`, so drawn width = measured width. | `DisplayListSvg.test.tsx` "text: no kerning…" (fails without the fix) |
| G6 | **A** "DLQ" was read as "DL queue"; "dashboard.example" as "dashboard. Example". | as G1 | `spoken()`: DLQ spelled out; host names read with "dot" ("dashboard dot example"). Abbreviations such as "e.g." and "i.e." are left alone. | `tests/test_voice.py` (3 more cases) |
| G7 | **A** "Redis" was heard as "reddish" (caching). | Tried respelling it "Reddis": a TTS+STT probe showed that is *worse* ("readies"). Plain "Redis" is fine; only "a Redis" goes wrong. | Respelling reverted. Caching narration now says "Put {store} right in front". | live TTS→STT probe (≈$0.02) |
| G4 | A test read a live generated spec (`examples/generated/autoscaling`), so it broke whenever that video was fixed. | Test fixture depended on generated output. | It now uses a frozen copy at `packages/video-core/src/fixtures/autoscaling-screen-facts.spec.json`. | `qa.test.ts` |

Not yet fixed in code (listed for follow-up):
- **Manim scene problems:**
  - b-tree-index: the split animation overprints old and new key labels for a moment.
  - quorums: the QuorumOverlap "v2" label is drawn before its tile is filled, giving 1:1 contrast; layout QA flags this at the intro level.
  - tail-latency: the distribution scene shows its own mean/p99, not the spec's numbers, so the narration no longer states those numbers.
- **Diagram renderer:**
  - a second arrow between the same two shapes is merged into the first, so a reply arrow can't be drawn;
  - hedge-flow dots stop at the pool border;
  - many diagrams still sit in the top half of the frame. They were enlarged by hand per spec, but the layout solver doesn't yet scale a diagram to fill the frame.
- **The automated QA missed every layout defect a human saw:** labels over icons, cramped repeat pools, a box still empty at 95%. Worth adding checks for "element cued on the last 3 words" and "label overlaps an icon".

---

## 2. Issues per video and what was fixed

Status key: ✅ re-voiced, re-rendered and checked after the fix · ⏳ spec fixed, render pending

### jwt ✅
1. **F/S** The signature card said HMAC SHA-256, while the flow said "signed with a private key, verified with a public key". → Card changed to "Signs header and payload, e.g. RS256 with the server's private key."
2. **S** Narration named `iat`, but the 4th card shows `jti`. → Narration now says "iss, sub, exp and jti".
3. **M** "800k ms" / "4k ms" / "saved 796k ms". → New derived values in seconds: "800 s", "4 s", "saved 796 s", "13.3 min of database time saved".
4. **V** The revocation diagram's "api ×4" column was squashed, with labels "a■1" drawn over the icons. The replica count was driven by `claims` (number of claims), which is meaningless. → One "api servers" shape; the verify-flow pool now uses a fixed count of 6.
5. **N** Hook: "compact claims representation format for space constrained places" (RFC wording). → "A JWT is one compact, signed string that fits in an HTTP header."
6. **A** "signed or MACed" was read as "maced". → "signed so any change is detected". Card `at` values re-timed.
- After: the transcript reads "50,000 users… eight hundred seconds… four seconds… JWT… base 64 URL"; the recap finishes before the end; the revocation diagram is clean.

### api-gateway ⏳
1. **M** "240k of 240k served = 100%" contradicted the 12k refused just before. → The math now shows known traffic ÷ apps = per-app load, under the cap; removed `servedReqs`/`cappedShare`.
2. **N** "An environment holds a management server… Plans published…" (IBM doc wording). → Plain narration about partner apps, the gateway and the management server.
3. **F** An arrow ran from apps to the management server. → Replaced with a dashed management → gateway "config" arrow.
4. **V** The gateway label sat under the wrong shape. → Shapes moved apart; label shortened.
5. **N** The gateway beat repeated the previous beat word for word, with "a API gateway". → Rewritten.
6. **V** 11 cramped app icons, with "+19 more" wrapping. → Repeat max 12 → 8.
7. **M** The service count used `plans`. → New var `services`.
8. **N** "opens its partner APIs to partners". → "to outsiders".
9. **V** The Metrics card was empty at 95% (cued on the last word). → Re-timed.
10. **N** Recap was awkward. → Rewritten.
11. **Q** Q1's correct option was the longest. → New distractors.

### autoscaling ⏳
1. **Q** No quiz. → Wrote 4 questions: target count, max ceiling, min floor, schedule vs autoscaling.
2. **M** "50k on 2 servers = 12.5k each" was wrong. → Night load drives the idle count; the per-server load is computed.
3. **V/S** "6 running" with 4 drawn; servers outside an empty group box. → Two pools, "still running" and "terminated", with derived counts.
4. **A** "Min" was read as "Minute". → Written as "minimum"/"maximum".
5. **S** Cards in the order Min/Desired/Max while the narration said Min/Max/Desired; the footer never showed. → Reordered and re-timed.
6. **M** "size for peak: 8 servers" (that is the max cap). → `{=desired}`.
7. **S** Math lines appeared before they were spoken. → Re-timed.
8. **F/V** "Behind the front door" with no load balancer drawn; "6 runni" clipped; counts wrong. → Load balancer added; base pool plus a "launched" pool; labels match.
9. Structure: the fixed-schedule beat played after the recap. → Moved before it.
10. **V** Hook started lowercase. → G3.

### b-tree-index ⏳
1. **F** "A B-tree index breaks the table into fixed-size pages". → "is stored in fixed-size pages".
2. **F** "page of order 3" with max 3 keys (Knuth's order-3 holds 2). → "a page that holds at most 3 keys", in the narration and Q3.
3. **V** Split animation overprints labels. → Not fixable in the spec (Manim scene; follow-up).
4. **S/N** Range-scan cards didn't match the narration; RFC-like text. → Rewritten (equality and range); duplicate "Sorted output" card dropped.
5. **S/V** The height-math callout was still typing at the end; depth 3 was never shown. → Added a leaves ÷ fanout step; re-timed.
6. **M** `route = height+1` came from a hard-coded var; the social scenario wrongly said 4 levels. → `route` computed from leaves and fanout; `scanned = ceil(fullScan/pageRows)`.
7. **V** Table icon over the leaves pool; root was an unboxed note. → Re-laid out; root is a boxed node.
8. **Q** Q4 distractors could also use a B-tree. → `lower(col)`, `LIKE '%abc'`, `col + 1 = 11`.

### caching ⏳
1. **N/F** "The HTTP caching standard says… collapse requests" (RFC wording, and collapsing explained wrongly). → Plain hit/miss latency math.
2. **N** "may still be reusable if validation freshens it"; stale-if-error shown as the default. → Fresh/stale with revalidation; card corrected.
3. **N** Recap was ungrammatical. → Rewritten.
4. **S** Hit and miss cards appeared on the wrong words. → Re-timed.
5. **V** "hit rate = 180k / ÷ 200k" wrapped. → Size m.
6. **Q** Q1's key didn't answer the stem; Q3 wasn't covered by the video. → Fixed; Q3 is now a hit-rate calculation.
7. **Q** Predict concept label was wrong and the correct option was the longest. → Fixed.

### circuit-breakers ⏳ (most of it was wrong)
Root cause: the sources were Wikipedia's *electrical* circuit breaker, a residual-current device, and RFC 8084 (network congestion). The video talked about levers, solenoids, interrupting capacity and packet loss.
1. **Sources.** Replaced with Fowler's CircuitBreaker bliki and the resilience4j docs. The `{breaker}` options are now "resilience4j breaker", "Polly breaker", and similar. Envoy was left out because its "circuit breaking" is a connection cap, not an error-rate breaker.
2. **F/M** The hook said "fails 95%", while the math said 5%. → Uses `failBad`.
3. **F** "Once tripped, allows 4% of calls". An open breaker fails every call fast. → Closed → open logic, with the window, limit and open duration.
4. **F** The states beat described electrical ratings. → Closed/open with fail-fast; diagram enlarged.
5. **F** The predict beat asked about a "manual lever". → Asks about half-open.
6. **F** The recovery beat (levers, motor-charged springs). → Half-open trial calls; raised to core level.
7. **F** The backoff beat used RFC 8084 congestion text. → Retries with jitter.
8. **F** Recap. → Rewritten (count failures, fail fast, half-open).
9. **Q** Q2–Q4 tested electrical and RFC material. → Replaced: open fails fast, half-open, jitter.
10. **M** `retryLoad` → `rps*(1+retries)`.

### consistent-hashing ✅ (rendered; second review pending)
1. **N** The hook read like a definition, with "cache key entries". → "{project} keeps 150k cached entries… Add one more shard, how many keys move?"
2. **M** "about 42 records to move" (meaningless). → "about 25k keys; the rest stay put".
3. **V** "gone" and "takes 25k" labels landed next to the wrong shard; tiny shard column. → The HashRing scene now plays in server-leaves, replacing that diagram.
4. **S** The ring scene showed a node leaving one beat early, giving away the predict answer. → Moved to the beat where it is narrated.
5. **S** The Skew card didn't match the narration. → New text; Weight card re-timed.
6. **M** Adding a 7th shard moves n/7 ≈ 21k, not n/6. → `moved` uses slots+1; Q4 updated.

### cors ✅ (rendered; second review pending)
1. **F** "For methods that can have side effects, the browser sends OPTIONS first". A form POST is not preflighted. → "Requests a plain HTML form couldn't send (PUT, DELETE, JSON body)". Recap, checklist and Q2 updated to match.
2. **S** The allow-headers diagram showed a GET request, not the preflight reply. → api → page "preflight reply".
3. **N/Q** The predict beat was backwards ("does the browser skip the headers"), with a 53-character option. → "Does the real response still need CORS headers?"; short options.
4. **F** Wildcard "any site may request it". → "any site may read it"; added that * can't be used with credentials.
5. **Q** Q4 (image embeds) wasn't covered by the video. → Wildcard question. Q1 stem clarified.
6. **V** Empty card frame before its text appeared. → Re-timed.

### dead-letter-queues ✅ (rendered; second review pending)
1. **N** "A order pipeline". → "The order pipeline" (and G3).
2. **S/M** "a few such messages" while the screen showed 1k; "up to 3 times" contradicted "retried forever". → "1k bad messages × 3 tries = 3k deliveries that can never succeed".
3. **V** Producer on an odd diagonal; no message ever reached the DLQ. → Aligned; bad message flows to the DLQ.
4. **F/V** The invalid-message channel was fed by the handler (it should be the worker); crossing arrows; stray glyph. → Arrow from the worker; re-laid out.
5. **N** "Management of DLQs typically involves monitoring and alert systems". → Plain speech about alerting on DLQ depth.
6. **S** Recap didn't match its items. → Rewritten.
7. **Q** Predict answer was the longest option. → Shortened.

### deadlocks ⏳
1. **A/N** "The {db}" was spoken as "The the database". → "Now {db} has…" (and G3).
2. **S** Narration said row 1/row 2, the diagram showed row A/row B. → Labels changed to row 1/row 2.
3. **Q** Q2 named PostgreSQL, which the video never mentions. → "the database".
4. **F** "When you cannot check the order, retry" (deadlocks happen even with ordering). → "Even with careful ordering, deadlocks can still happen, so retry."
5. **N** Recap made detection sound like the developer's job. → "The database detects it and aborts one."
6. **V** The row 1 → row 2 arrow implied rows call each other; tiny note. → Dashed transactions → row 2 arrow.
7. **V** Diagrams only in the top 40% of the frame. → Spread out.

### distributed-tracing ⏳
1. **M/A** "zero point zero zero one one one one seconds"; the cost of the whole trace used the sampled span count. → 18 spans × 2 µs = 36 µs per request.
2. **F** "Keep 12 of the 18 spans": sampling keeps or drops whole traces. → "Record only N% of traces, kept or dropped whole."
3. **S** The "End to end" card never showed; the Trace card came late. → Reordered and re-timed.
4. **Q** Q1 had two correct answers; Q3 was tied to the wrong sampling claim. → Fixed.
5. **N** Filler "Before the next step". → Removed.
6. **V** The collector pulse ran the wrong way; labels under the dots; diagram squeezed. → Services → collector; spread out.

### dns-resolution ⏳
1. **F** The caching diagram had an authority → root arrow, and a cache hit still went to the authority. → Resolver/cache → root and → authority; a hit stops at the cache.
2. **S** The math callout was empty at 95%; the average was never spoken. → Spoken; re-timed.
3. **N** "initiates and sequences the queries that lead to a full resolution". → Plain walk-through of root → .com → example.com; three named name servers.
4. **S** The recap claimed "authority beats cache", which was never taught. → Rewritten.
5. **S** The Prefetch card was never narrated. → Now narrated.
6. **V** Tiny tree nodes, floating arrows, "QNAME www" jargon. → Proper nodes, spread out.
7. **V** Hook line read "your app needs an IP." → "The browser needs an IP."
8. **F** The negative-caching card (priority 3) was wrong. → NXDOMAIN/NODATA cached; failures cached briefly.

### horizontal-scaling ⏳
1. **Q** No quiz. → Wrote 4 questions.
2. **F/M** The plan ran servers at 100%, then said latency explodes near capacity. → 70% target, 5 servers.
3. **M** "300 extra connections" was a magic number. → `poolPerServer` × servers = 100 DB connections.
4. **F** "More connections means more waiting". → Queueing delay grows with utilisation; curve fixed (it ran off the chart).
5. **N/V** The hook repeated a later beat, and `circle: 7` was out of range. → New hook, circle 1.
6. Length 73 s, below the 80–120 s target. → Rewrites add a few seconds; still short (flagged, not padded).
7. **N/A** Filler "Consider this."; "Cloned" was heard as "Closed". → Fixed.

### http-caching-headers ⏳
1. **M/A** "eighty six thousand four hundred seconds", spoken twice. → "24 hours".
2. **M** "On 240k requests" went nowhere; the saving line was never spoken. → Rewritten math.
3. **S** Cards appeared on the wrong directive; max-age=0 never narrated. → Narration covers no-store, no-cache and max-age=0 in card order.
4. **Q** The predict beat was a giveaway (304 had just been explained). → Now asks about a 200 with a new ETag.
5. **V** The conditional diagram showed every label twice, a wrapped "If-None-Matc h", and was tiny. → Deduplicated, widened, ETag moved to the cache.
6. **F** Heuristic caching was overstated. → "guessed from Last-Modified"; Q4 rewritten.

### http-request-lifecycle ⏳
1. **M** "5× slower" left the slow hop's normal 25 ms out of the baseline (real ratio ≈ 3.8). → Fixed derived values: "about 4 times".
2. **V/S** The load meter was on all proxies. → Only the slow proxy.
3. **Q** Q3's key contradicted the predict beat; Q4 left out filters (115 vs 133 ms). → Fixed.
4. **Q** Predict question didn't match the narration; correct option was the longest. → Fixed.
5. **V** Filters stacked over their labels; upstream zig-zagged. → Filters in a row; upstream on the right.
6. **S** The response step came before it was mentioned. → Re-timed. "4 connections" appeared but was never spoken; it is now narrated.

### idempotency-keys ⏳ (owner-approved earlier)
1. **N** "A order request"; vague hook. → "Your order request times out, so the client resends it…"
2. **F** It never said that the retry gets the stored response back (the core of the pattern). → Added; a replay flow from server to client.
3. **F** Wrong definition of idempotent. → "same effect as sending it once"; "POST: once + once = twice".
4. **N** Awkward math narration. → Rewritten.
5. **Q** Predict/Q3: reusing a key with a different body. "Key mismatch" was wrong (the key matches, the body doesn't). → "Reject it with an error" (422).
6. **N** Awkward expiry and fetch sentences. → Rewritten.

### isolation-levels ⏳
1. **N/S** The hook repeated the acid beat and didn't match the on-screen story. → Read → commit → read again.
2. **F** "A higher level blocks more" is wrong for PostgreSQL, which uses snapshots and aborts. → "at the cost of blocking or aborted transactions"; `db` slot limited to PostgreSQL (the MySQL wording would have been false).
3. **N/S** The predict narration was ungrammatical and didn't match its options. → Fixed.
4. **F** "7 of 400 readers risk an abort" was invented; the "serial queue" shape was misleading. → "aborts conflicting transactions; your code must retry"; "conflict check" note.
5. **F/V** Read Committed showed two readers sharing one snapshot. → Two queries, each with its own snapshot.
6. **V** Wrong tag, stray mono font; late cards. → Fixed.

### latency-and-throughput ⏳
1. **M** 0.25 s was shown as "0.3 s", "1 ÷ 0.3 = 4.0" (actually 3.33), and the result of 32/s contradicted the hook's 2,000/s. → 4 ms → 250/s × 8 workers = 2,000/s.
2. **N** "messages delivered per unit of time" (wiki wording, and switched from requests to messages). → "requests finished each second".
3. **F/N** The Prometheus scrape was called "the rate". → "the rate your dashboard shows".
4. **V** Throughput collected in a "waiting work" queue (that is the backlog), clipped "waiting wo". → "done".
5. **N/V** The consequence beat was vague, with a tiny clipped diagram. → Slowest stage; peak ≠ average.
6. **F** SSD random read "16 µs". → 100 µs.
7. **S** The recap's speed-of-light item was never covered. → Removed.
8. **Q** No quiz. → Wrote 4 questions. Predict option over 50 characters. → Shortened.

### quorums ⏳
1. **Q/F** Q3 said 5 + 4 "exceeds" 9. → 5 + 5 over 9 nodes.
2. Structure: header numbers jumped (a cut beat). → Tuning beat rewritten and moved; numbering continuous.
3. **F** Stale reads were blamed on partitions (the real cause is R + W ≤ N). → Fixed.
4. **N** "6 stickers" used before stickers were introduced. → "contacts".
5. **V** "W + R = 3 + 3 = 6" wrapped. → Shortened.
6. **F/N** "When a partition occurs it activates…" (garbled). → The minority side must refuse writes: consistency kept, availability lost. Q4 rewritten.
7. **F** "No protocol guarantees progress" overgeneralised. → Recap rewritten.
- Open: the QuorumOverlap scene's contrast at the intro level (Manim; follow-up).

### race-conditions ⏳
1. **F/M** The math showed the *correct* serial result (40), and "over by −40". → Real lost update: both read 100, both write 70, expected 40.
2. **Q/F** Q2's key was 40 (the lost update gives 70). → Fixed.
3. **F** The mechanism label showed 40. → "70, not 40".
4. **F** The fix showed one withdrawal (70) under a lock. → With the lock, both apply: 40. "Put lock around" fixed.
5. **N** Problem beat in Wikipedia wording. → Rewritten.
6. **A** "TOCTOU" was spoken as "talk to". → Removed from speech.
7. **V** Tiny thread icons with overlapping labels. → Larger.
8. **V** "in 2,025". → Year format raw.
9. Hook title didn't fit; predict answer was the longest option. → Fixed.

### rate-limiting ⏳
1. **M** "about 38 per tenant" (used ÷ tenants). → Spare ÷ tenants ≈ 82.
2. **V** The callout was an empty hatched box. → Re-timed.
3. **F/M** "Data centers may wait 2,700 seconds before retrying" (nonsense). → Fixed window vs sliding window trade-off.
4. **Q** Q4 was trivial and tied to the bad claim. → Fixed-window edge burst.
5. **F/N** "prevents DoS"; SLA wording. → "blunts floods and scraping; keeps one tenant from starving others".
6. **N** "The limiter pattern is a counter limiting…". → A counter per client per window in a shared store.
7. **N** Backoff "predetermined factor until equilibrium". → Doubling wait plus jitter.
8. **Q** Predict answer was the longest and used legalese. → New options.
9. **V** "all in: 120". → "served: N".

### slos-and-error-budgets ⏳ (owner-approved earlier)
1. **M** 99.95% was shown and spoken as "100%". → `{=slisPct|raw}%` → "99.95%".
2. **M** "no more than 500 failures" (500 is the actual count; the allowance is 1,000). Screen said "1,000,000 × 0.001 = 500". → Uses `allowed`.
3. **N** Ungrammatical callout. → Reworded.
4. **M/V** "0.001 of traffic"; an empty meter diagram. → Budget math: 0.1% = 1,000; 500 of 1,000 spent.
5. **F** "Alert the moment the SLO is breached" is the anti-pattern. → Burn-rate alerting (fast burn pages, slow burn tickets).
6. **S** Recap repeated issue 5. → Fixed.
7. **S** The "slow is bad" beat never mentioned latency. → Latency SLO of 99% under 500 ms; p99 of 618 ms breaks it.
8. **Q** Predict and Q3 answers were the longest options. → Fixed.

### sql-injection ⏳
1. **V/N** "The your database executes it." → "It runs on {db}." Narration no longer frames the fix as "validation"; the fix is parameterization.
2. **F** The circled "payload" was `1=1`. → `' OR 1=1 --`.
3. **M** "240 rows per injected query" (meaningless). → "each injected query: all N rows".
4. **N** "letting attacker data become that command". → "when attacker data gets parsed as a command".
5. **V** Tiny diagram, floating label, tangled arrows. → Re-laid out larger.
6. **S** `where id = ?` vs earlier `name = 'susan'`. → `where name = ?`.
7. **S** Impact cards appeared on the wrong words. → Re-timed.
8. **Q** Q3 had a second plausible answer. → Replaced.

### tail-latency ⏳ (123 s, over 120: flagged, not rejected)
1. **N/F** The adaptive beat never said what an adaptive timeout is. → Fixed vs adaptive (from recent p95).
2. **S** Chart labels (p50 81, p99 618) didn't match the narration's numbers. → The scene can't take spec numbers, so the numbers were removed from the narration.
3. **S** Percentile lines appeared on the wrong words; the callout was half-typed. → Rewritten and re-timed.
4. **N** "this is the number that matters" had no clear referent. → "the tail, not the average".
5. **V** "slow" label collided with the pool header; hedge dots stop at the border. → Renderer follow-up.
6. **Q** Q3's stem rendered as "in their your app". → Template removed.
7. Average-lies now names the p99 objective.

### tls-handshake ⏳
1. **F** "A full TLS 1.3 handshake takes two round trips; resumption saves one". TLS 1.3 is 1 RTT, and only 0-RTT saves a trip. → TCP 1 RTT + TLS 1 RTT = 2 RTT before data; 0-RTT resumption skips the TLS trip. Recap and resumption text fixed.
2. **F** "session key with an asymmetric cipher" (TLS 1.3 uses an (EC)DHE key exchange). → Public-key exchange agrees a key; traffic is symmetric.
3. **V** Mechanism diagram was spaghetti: "ClientH/ello" wrap, X-crossing arrows, floating labels. → Stacked ladder notes.
4. **N** The cost beat never explained the cost. → The public-key work is the expensive part, once per handshake.
5. **Q** Predict options over 50 characters, and the correct one was the longest. → Shortened.
6. **N/V** Hook was garbled ("Every 500 page loads a second start…"); the circle was on the wrong line. → Rewritten.
7. **V** Resumption meter and labels floating; flow on the wrong arrow. → Routed via "PSK resume".
8. **S** Recap items were mistimed. → Re-timed.

### websockets ⏳
1. **M** "Ask every second for 60 seconds is 600 requests" (it is 60). → 1 ask/s: 60 per user, 300k a minute.
2. **N** "Open connections do not close, so the work is spread" (non sequitur). → Rewritten.
3. **F** "the device may fill up"; "the WebSocket interface has no backpressure" was too broad. → The browser's WebSocket API has no backpressure; memory fills.
4. **S/N** The framing card was never narrated; dangling modifier. → Rewritten; title "Shares the HTTP port".
5. **V** Handshake beat: one thin arrow and about 75% of the screen blank for 15 s. → Shapes enlarged; "101 Switching" plus a "one TCP connection" note.
6. **S** Up/down flows started late; arrows only pointed up. → Re-timed; "both ways".
7. **Q** Predict answer was the longest. → Fixed.

---

## 3. Verification

- **Before:** frames and transcript for all 26 videos (STT ≈ $0.18 in total).
- **Each fixed spec:** `validate` (schema, rules, every scenario × level) and `qa` (layout checks on every frame) pass. Quorums `qa` still fails at the intro level on the scene contrast described above (pre-existing).
- **Code:** the video-core suite (vitest) passes and `tsc` is clean; generate passes 139/139 (pytest).
- **After:** each video is re-voiced (only changed lines are paid for) and re-rendered. A new frame sheet and transcript are built from the new MP4, and a second reviewer checks them without seeing the first review's notes. Results are added below as they finish.

### Round 2: second review of the first five re-rendered videos
A separate reviewer compared the before and after kits for jwt, circuit-breakers, consistent-hashing, cors and dead-letter-queues. **Every first-round issue was confirmed fixed** (except jwt #3, which was partly fixed). The review also found these, now fixed in the specs and queued for re-render:
- **jwt:** the "saved" line and callout were cued on the last words, so they never showed (a regression from round 1). → The narration now speaks the saving ("That saves 13.3 minutes of database time") and the lines are re-timed. Claim cards now appear as each name is spoken. The priority-3 verify-cost beat is in seconds.
- **circuit-breakers:** the math lines wrapped, leaving a lone "closed" and "s". → Shorter lines. The open breaker was drawn greyed out ("dead") and a label was doubled. → Drawn "hot", labelled "open".
- **consistent-hashing:** **F** "the other 129k don't move" when a server *leaves* (correct: 150k − 25k = 125k). → New `stayLeave = keys − share`. The "÷ 7" line no longer wraps.
- **cors:** the allow-headers step label "methods OK" hid the key header, and its description said POST/GET. → "allows PUT, DELETE". In the priority-3 math, +50% should be +100%. → `share = extra/apiCalls`.
- **dead-letter-queues:** "× 3 retries" vs "3 tries" (3 retries would be 4 deliveries). → "× 3 tries". The dlq beat gave away the predict answer. → Cut. Quiz Q2 duplicated the predict beat. → Replaced with "Why put an alert on the DLQ's depth?". The doubled "source queue/main queue" label. → One label.
- Code: G5 (kerning) and G6 (DLQ, host names), above.

Skipped, with reason: the circuit-breakers "reopens on failure" branch (the diagram title already says it); the HashRing scene's "1 of 12 keys" subtitle (decided inside the Manim scene).

### Round 2: second review of api-gateway, autoscaling, b-tree-index, caching, deadlocks, distributed-tracing, dns-resolution, horizontal-scaling
First-round fixes were confirmed, except the PARTLY items listed below. New findings, all now fixed in the specs and queued for re-render:
- **api-gateway:** the math callout was still typing at the end. → Re-timed. "cap 8k: all served" right after "12k refused" read as a contradiction. → "under cap 8k: known apps served". The spike flow left from the wrong app. → Now starts at app 2; the confusing 35% meter is removed. The observability narration was still IBM-docs wording. → Rewritten. Q4 asked branding trivia. → Now asks which component records usage, success and failure metrics.
- **autoscaling:** **M** night ran at 83% busy with no spare. → `idle` keeps the spare: 4 servers at 6.3k. The "capacity at max" footer was never spoken. → Removed. Q2 repeated the predict beat, whose options gave the answer away. → Fixed. "scaling in" was heard as "scaling and". → Reworded. Crossed-out servers still showed meters. → Cleared.
- **b-tree-index:** the height callout still typing (PARTLY). → Re-timed. `pageRows` was used for both heap rows and index keys. → New var `leafKeys`. The depth formula is now exact to 5 levels. Predict and Q4 options rebalanced.
- **caching:** **A** "Redis" was heard as "reddish". → G7 below. "the misses load the origin" was heard as "the missus lulled the origin". → Reworded. **M** the average ignored that a miss also pays the cache lookup. → 6.5 ms, 6.9×. The predict narration had a red herring ("near its limit"). → Removed. Q2 duplicated Q1. → Now a latency calculation.
- **deadlocks:** "deadlock" was heard as "devoc" in the recap. → Recap reworded. Q3 said "deadlocks never arise", contradicting the retry beat. → Fixed. The tiny floating note is now just under the rows. Lock-request flows started at the database. → Fixed.
- **distributed-tracing:** **F** the sampler was drawn after the services (tail sampling) while the narration said sampling cuts the cost of creating and exporting spans. → Head sampling: the first service decides, and the decision travels in the header. The 10% is now visible in the flow rates. Header labels were hidden under flow dots. → Removed, and the diagram re-spaced.
- **dns-resolution:** "com servers" was heard as "comm servers". → "dot-com". "ms" sat alone on a line. → "15% fresh at 180 ms". The "www" host was drawn as a person. → Server icon. Late "rarely asked" label. → Re-timed. Q4's answer stood out by its grammatical form. → Fixed.
- **horizontal-scaling (failed review):** **M** the screen read "6k ÷ 2k × 70% = 5 servers" (that equals 2.1). → "at 70%: 1.4k per server; 6k ÷ 1.4k → 5 servers". The 100 connections were unexplained (PARTLY). → "Each server opens a pool of 20, so the database sees 100." The queueing curve flat-lined at the top. → Cap raised (95% now fits). A 70% marker needs the validator to allow the scene's `stops` param: follow-up. Recap cues spread out.

Code: G7, see section 1.

### Round 2: second review of http-caching-headers, http-request-lifecycle, idempotency-keys, isolation-levels, quorums, latency-and-throughput, race-conditions, rate-limiting
First-round fixes were confirmed, except a few PARTLY items. New findings, now fixed in the specs and queued for re-render:
- **http-caching-headers (failed review):** **A** "max-age=0 has" was heard as "max age equals zero hectares". → "With max-age=0, the copy is stale at once, which has a similar effect." **F** The header was shown as `max-age=86,400`; the comma makes it invalid. → `|raw`: `max-age=86400`. The ETag note floated unattached. → Under the cache, with a cache → ETag → If-None-Match chain.
- **http-request-lifecycle:** the return flow showed only in the last 1.5 s. → Starts on "response". "the proxy's filters" with no proxy drawn. → Rewritten. Q1/Q2 cited RFC/Envoy text not in the video. → Now cite the narration. Q4 said "hops", the video says "proxies". → Fixed.
- **idempotency-keys:** the callout "worst case, one action per key" contradicted itself. → "worst case: every resend acts". "here after" was heard as "hereafter". → Reworded. "the draft suggests 422" referred to something never introduced. → "e.g. 422 Unprocessable Content". The server never visibly checked the key store. → "key found" flow. The recap left out the core idea. → Added "A retry gets the stored result".
- **isolation-levels:** the first word "Three" was clipped. → "There are three classic cases." The callout said "blocks", the wording fixed in round 1. → "prevents". The two queries were drawn as two people. → Labelled "tx A: query 1/2". Labels collided. → Moved. The recap left out Serializable aborts. → Added.
- **quorums:** **A** "read" was read as past tense ("red"). → "read request". The tuning beat exists only at the deep level, by design, so it is not missing.
- **latency-and-throughput:** the header no longer matched the beat. → "Bottleneck and window". A misleading window → network arrow. → Removed. "4 | ms" split across lines (the wrapper treats a non-breaking space as a space). → Question rephrased.
- **race-conditions:** a card was still typing at the end and never narrated. → Narrated and re-timed. Math lines wrapped. → Shortened. The predict answer was the longest option. → Rebalanced. **Q** Every quiz answer was in position A (hand-written quizzes skipped the generator's shuffle). → Now 2/1/3/0.
- **rate-limiting:** **F** "a sliding window is exact" (only a sliding-window log is). → "sliding-window log". The per-tenant 82 was never on screen. → New line "÷ 4 ≈ 82 each". Q3 repeated the predict beat and still said "equilibrium". → Replaced with a jitter question.

Code:
- **G8** `fill()` capitalizes only a slot that starts a sentence with more text after it. A label that is just the slot ("a shared cache") stays lowercase (test added).
- **G9** `spoken()` no longer reads "us" after a number as microseconds ("3 us" may be the word "us") (test added).

### Round 2: second review of slos-and-error-budgets, sql-injection, tail-latency, tls-handshake, websockets
First-round fixes were confirmed, except a few PARTLY items. New findings, now fixed in the specs and queued for re-render:
- **slos-and-error-budgets:** the latency beat never said the SLO was missed, and mixed up two budgets. → "p99 is well above that, so the latency SLO is missed." The "SLI = good / valid" line wrapped. → Size m. Q2 repeated the predict beat, and its answer was the longest option. → Now a burn-rate question.
- **sql-injection:** **122 s, over 120.** → The `second-order` beat is now deep-level only (≈112 s). The attack label lacked the leading quote. → `' OR 1=1 --`. The hook payload wrapped through its circle. → Size l. The math never reached a result. → "each one dumps all 4k rows: 200× a normal query". "12 × 4k leaked" was rejected because it counts the same rows twelve times. The Q3 stem blamed concatenation alone. → The stem now includes the payload. Predict and Q4 rebalanced.
- **tail-latency (failed review):** **129.5 s**, and the distribution chart (mean 105, p99 618, 600 requests) contradicted the neighbouring narration (96 ms, 480 ms). → The `distribution` beat is now deep-level only (≈116 s at core). At deep level the clash remains until the Manim scene takes spec numbers (follow-up).
- **tls-handshake:** "0-RTT resume: 1 RTT" read as a contradiction. → "TCP only, 1 RTT". The colon was voiced as a sentence break. → Reworded. The predict narration gave the answer away. → Neutral question. A meter floated with no label. → Removed. The hook said "connections" but the screen said "sessions". → Both "connections". The mechanism was still not a ladder (PARTLY). → Rebuilt: client → ClientHello → server, server → "ServerHello, Cert, Verify, Fin" → client, then client Finished. TLS 1.3's server Finished is included.
- **websockets:** **M** WebSockets carried 50k msg/s, 10× the polling load they were meant to beat. → Sized by open connections, with messages only when there is news: 1k msg/s vs 5k polls/s, 4 servers (gaming 10k vs 20k; social 8k vs 80k). The hub pool said "×26" before the math computed it (a spoiler). → "hubs". Crowded "both ways" labels. → One label. The recap left out polling. → "Polling wastes requests" added. To stay ≤120 s, `strategies` is now deep-level only, and Q4 was replaced by a server-count question.

Renderer-only issues listed, not fixable in a spec: labels on pool headers, one-way arrowheads, hedge dots stopping at the pool border, and floating rate labels.

### Round 3: final check of the 21 videos re-rendered after round 2
Four fresh reviewers read every after sheet and transcript against every fix in this file. **Verdict: all 21 ship-with-nits, none blocking.** Every round-2 fix was confirmed, except these PARTLY items, which are now nits:
- autoscaling: empty meter outlines under crossed-out servers;
- api-gateway: an unlabeled gateway meter in reject-limit;
- dns-resolution: "rarely asked" shows only in the last 0.5 s;
- horizontal-scaling: the queueing curve still flat-lines from 95–100%.

Acted on in round 3:
- **Pronunciation probes** (real TTS → STT, ≈$0.02):
  - "cors: dashboard. Example": the cached audio was voiced from "dashboard dot example". Deepgram's transcript formatting turns "dot" back into ".", so the voice is correct.
  - "idempotent" at the start of a sentence was garbled once ("Agubitant") and fine on retry; TTS varies between runs. → idempotency-keys now says "A request is idempotent when…", so the word is no longer sentence-initial. Re-render queued.
  - Redis: G7 above. Caching re-render queued.
- **Quiz answer positions:** five quizzes had 3–4 keys in the same slot (autoscaling, caching, latency-and-throughput, tail-latency, tls-handshake). → Each now uses all four positions. Quizzes are served from the spec, so no re-render is needed.

Nits left for follow-up (not blocking):
- **Wraps that leave one word alone on a line:**
  - autoscaling "size for peak: 6 servers"
  - b-tree "= 5,000 pages touched"
  - consistent-hashing "slot = hash(key) mod 6"
  - http-caching-headers "160 ms origin vs 6 ms hit"
  - autoscaling, b-tree-index: unexplained meter bars
- **Cues a little late or empty card frames:**
  - circuit-breakers "Call ratio"
  - cors OPTIONS arrow
  - caching "Cache miss" and "Stale" boxes
  - rate-limiting "Sliding-window log"
  - isolation-levels phenomena callout
- **Filler "Before the next step" left in predict narration:** api-gateway, dead-letter-queues, idempotency-keys.
- **Quiz questions that repeat the predict beat:** race-conditions Q3, idempotency-keys Q3.
- **Content gaps:**
  - jwt recap teaches "HTTP-only cookie", which isn't covered earlier;
  - distributed-tracing hook says 6 services, but 3 are drawn;
  - "collector" vs "trace store";
  - quorums "must wait / can't serve / stops answering" wording;
  - latency recap "ns to hundreds of µs";
  - rate-limiting tenants beat reuses `used`;
  - deadlocks: dashed "wants" arrows have no label.
- **Renderer** (section 1):
  - pool-header labels;
  - one-way arrowheads;
  - merged reply arrows;
  - small diagrams;
  - meters on dead shapes.

### Round 3: final check of the last five (slos-and-error-budgets, sql-injection, tail-latency, tls-handshake, websockets)
**All five ship-with-nits, none blocking.** Every round-2 fix was confirmed. Lengths: 113.7 / 109.3 / 116.7 / 105.6 / 105.2 s, all ≤120.
- Acted on: **websockets** said "5,000 users divided by 2,000 is three" (2.5, rounded up). → "5k users at 2k each round up to 3"; the line reads "→ 3 servers (rounded up)". Re-render queued.
- The review kit could leave a stale frame sheet behind when a video got shorter. Fixed: the kit now deletes old sheets first.
- **Nits left:**
  - **tls-handshake ladder:** "client Finished" has no arrow from the client; there is a stray app → server flow; the notes are off-centre; the diagram is small.
  - **Wording consistency:** "sessions" vs "connections" in tls resumption.
  - **Quiz citations** that quote RFC text not in the video (tls Q3/Q4).
  - **Quiz Q2 repeats the predict beat:** sql-injection.
  - **Card cues early:** tail-latency "why" cards.
  - **Wraps:**
    - slos "0.1%";
    - sql "'susan'";
    - the slos hook ellipse cuts through its text.

### After-check results (final)
- **26/26 re-voiced and re-rendered.** Every video passed three rounds of review: (1) full review → fixes; (2) a separate reviewer compared before and after kits → more fixes; (3) a final reviewer checked the result. **All 26 are ship or ship-with-nits; none is blocking.**
- **Lengths:** average 104 s, none over 120 (sql-injection went from 122 to 109 s, tail-latency from 123 to 117 s). horizontal-scaling is 78 s, under the 80 s target: flagged, not padded.
- **Last fixes, checked by transcript:**
  - caching: "Put Redis right in front";
  - websockets: "5k users at 2k each round up to three";
  - idempotency-keys: "a POST becomes idempotent". A TTS probe showed "makes a POST idempotent" is spoken as "item potent" 3 out of 3 times, and the new wording was clean 2 out of 2.
- **Manifests:** all 26 `ready`. The owner approvals for dns-resolution, idempotency-keys and slos-and-error-budgets are kept.
- **Tests:** video-core 147/147 + `tsc`; video-render-web 9/9 + `tsc`; generate 144/144.
- **Not done yet:** publishing the new versions to S3 (`interval_generate.publish`). Waiting on the owner.
- **Spend:** TTS re-voicing $2.57 (`tts_spend`, 56 voicings; only changed lines were paid for) plus about $0.55 of transcripts for the review kits and probes, about $3.1 in all. No model-call spend (fixes were made by hand). Voice spend to date: $3.73 of the $50 cap.
