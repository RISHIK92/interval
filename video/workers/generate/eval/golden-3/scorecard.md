# Scorecard golden-3

20 concepts: 7 ready, 9 needs_review, 4 failed. Bar: **FAIL**. Wall time for the set: 3121s.

## The bar

| metric | value | bar | |
|---|---|---|---|
| ready_pct | 35.0 | >= 80.0 | FAIL |
| factual_errors_in_ready | 0 | 0 | pass |
| diagram_contradictions_in_ready | 0 | 0 | pass |
| text_collisions_or_offcanvas | 1 ['tls-handshake'] | 0 | FAIL |
| failed_pct | 20.0 | <= 5.0 | FAIL |
| cost_usd_per_video | 0.0011 (max 0.016472) | <= 0.02 | pass |
| wall_seconds_per_video | 463.435 (max 1476.2) | <= 300 | FAIL |

Cost total $0.0228; per stage: sources $0.011536, claims $0.01046, review $0.000409, plan $0.000214, factcheck $0.000127, quiz $4.2e-05, draft $0.0, repair $0.0. Model calls priced at 0 (Azure with no AZURE_PRICE_IN/OUT): 298.

Quiz (4 questions each): 3 of 20 without 4 valid questions ['consistent-hashing', 'race-conditions', 'rate-limiting']; 1x quiz: spec validation rejected it: fill: unknown slot 'keys' in "A consistent hashing ring; 1x quiz: spec validation rejected it: fill: unknown slot 'balance' in "A balance holds {balan; 1x quiz: spec validation rejected it: fill: unknown slot 'allowed' in "A limiter allows {allo

## Top failure reasons

4x factcheck (decisions) mean N (threshold N), N weak claim(s)
3x no manifest: worker skipped (rc=N) N relevant source(s) < N
2x diagram repair reverted: the redrawn spec failed validation/QA
2x diagram meaning: beat X scored N (none)
1x diagram meaning: beat X still scored N (topology) after repair: Because keys are sorted, one index serves equa
1x diagram meaning: beat X scored N (topology)
1x quiz: spec validation rejected it: fill: unknown slot 'keys' in "A consistent hashing ring has N nodes holding
1x diagram meaning: beat X scored N (missing): The client side is called a DNS resolver. It initiates and sequenc
1x diagram meaning: beat X scored N (topology): Caching reduces the query load on DNS servers. Each result comes 
1x diagram meaning: beat X scored N (missing); beat X scored N (topology)

## Per concept

| concept | status | factcheck mean/weak | diagram scores | QA issues | rights rw | repairs | video s | cost $ | wall s | critic B/m |
|---|---|---|---|---|---|---|---|---|---|---|
| b-tree-index | needs_review | 0.829/1 | lookup:0.85, ranges:0.4 | - | 0 | 5 | 89.1 | 0.0 | 391.7 | - |
| circuit-breakers | failed | None/None | - | - | None | None | None | 0.0 | 5.3 | - |
| consistent-hashing | needs_review | 0.917/0 | node-leaves:0.75 | - | 0 | 2 | 75.4 | 0.0 | 329.9 | - |
| cors | ready | 0.893/0 | preflight:0.85, allow-headers:0.8 | - | 0 | 1 | 99.7 | 0.0 | 677.8 | - |
| deadlocks | ready | 0.926/0 | diagram:0.85, resolved:0.7, consistent-order:0.6 | - | 2 | 2 | 99 | 0.0 | 510.4 | - |
| distributed-tracing | ready | 0.896/0 | propagation:0.75, sampling:0.7 | - | 1 | 2 | 81.3 | 0.005616 | 327.4 | - |
| dns-resolution | needs_review | 0.929/0 | resolve:0.55, delegation:0.6, cache:0.5 | - | 3 | 1 | 113 | 0.0 | 1476.2 | - |
| http-caching-headers | needs_review | 0.9/1 | caching-recap:0.75, max-age:0.85, etag:0.8 | - | 0 | 2 | 88.6 | 0.0 | 488.4 | - |
| http-request-lifecycle | ready | 0.993/0 | chain:0.834, round-trip:0.864, failure:0.866 | - | 0 | 1 | 78.7 | 0.016472 | 251.6 | - |
| idempotency-keys | failed | None/None | - | - | None | None | None | 0.0 | 7.4 | - |
| isolation-levels | needs_review | 0.921/0 | levels-diagram:0.6 | - | 0 | 2 | 96.4 | 0.0 | 326.8 | - |
| jwt | failed | None/0 | - | - | 0 | 5 | None | 0.000321 | 252.3 | - |
| quorums | ready | 0.957/0 | - | - | 0 | 1 | 90.9 | 0.000379 | 213.3 | - |
| race-conditions | needs_review | 0.896/0 | toctou:0.75, lock-fix:0.7 | - | 1 | 2 | 89.1 | 0.0 | 534.6 | - |
| rate-limiting | needs_review | 0.775/4 | counter:0.6 | - | 0 | 4 | 72 | 0.0 | 619.7 | - |
| slos-and-error-budgets | needs_review | 0.918/0 | budget:0.55 | - | 1 | 2 | 86.9 | 0.0 | 908.4 | - |
| sql-injection | ready | 0.914/0 | the-attack:0.75, fix:0.7 | - | 0 | 2 | 103.4 | 0.0 | 437.5 | - |
| tail-latency | failed | None/None | - | - | None | None | None | 0.0 | 5.4 | - |
| tls-handshake | needs_review | 0.818/1 | handshake:0.55 | {'unreadable': 1} | 0 | 5 | 89.8 | 0.0 | 1099.2 | - |
| websockets | ready | 0.917/0 | handshake:0.85, two-way:0.8, servers:0.8, buffer:0.85 | - | 0 | 1 | 88.1 | 0.0 | 405.4 | - |

## Reasons and critic findings

**b-tree-index** (needs_review)

- diagram meaning: beat ranges still scored 0.4 (topology) after repair: Because keys are sorted, one index serves equality and range queries, including 
- factcheck (decisions) mean 0.829 (threshold 0.8), 1 weak claim(s)
- diagram meaning: beat ranges scored 0.4 (topology)

**circuit-breakers** (failed)

- no manifest: worker skipped (rc=0) 1 relevant source(s) < 2

**consistent-hashing** (needs_review)

- quiz: spec validation rejected it: fill: unknown slot 'keys' in "A consistent hashing ring has 8 nodes holding {keys} keys. One node fails; how many keys m

**dns-resolution** (needs_review)

- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat resolve scored 0.55 (missing): The client side is called a DNS resolver. It initiates and sequences the queries
- diagram meaning: beat cache scored 0.5 (topology): Caching reduces the query load on DNS servers. Each result comes with a time to 
- diagram meaning: beat resolve scored 0.55 (missing); beat cache scored 0.5 (topology)

**http-caching-headers** (needs_review)

- factcheck (decisions) mean 0.9 (threshold 0.8), 1 weak claim(s)

**idempotency-keys** (failed)

- no manifest: worker skipped (rc=0) 1 relevant source(s) < 2

**isolation-levels** (needs_review)

- on-screen consistency: beat cost a still scored 0.2 after repair: math line: "level 2 of 1"
- on-screen consistency: beat cost a scored 0.2 (math line: "level 2 of 1")
- check: blocker contradiction @cost 0.0s: on-screen consistency (score 0.2): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "level 2 of 1". Narration: "A higher level reduces concurrency effects but needs more resources and makes blocking more likely. Lower levels let more users in at o

**jwt** (failed)

- spec still invalid after repair budget

**race-conditions** (needs_review)

- quiz: spec validation rejected it: fill: unknown slot 'balance' in "A balance holds {balance}; two threads each withdraw {debit}. What can the final balanc

**rate-limiting** (needs_review)

- quiz: spec validation rejected it: fill: unknown slot 'allowed' in "A limiter allows {allowed} requests per {window} s per address. What happens on call {=
- factcheck (decisions) mean 0.775 (threshold 0.8), 4 weak claim(s)

**slos-and-error-budgets** (needs_review)

- diagram meaning: beat budget still scored 0.55 (none) after repair: The error budget is what is left: 0.001 of traffic, or 1,000 requests here. It i
- on-screen consistency: beat sli a still scored 0.1 after repair: math line: "= 100%"
- on-screen consistency: beat slo a still scored 0.1 after repair: math line: "= 500 requests"
- diagram meaning: beat budget scored 0.55 (none)
- on-screen consistency: beat sli a scored 0.1 (math line: "= 100%"); beat slo a scored 0.1 (math line: "= 500 requests")
- check: blocker contradiction @sli 0.0s: on-screen consistency (score 0.1): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "= 100%". Narration: "Start with the measurement. An availability SLI is the ratio of successful responses to total valid requests: 999,500 over 1,000,000 is 100%.
- check: blocker contradiction @slo 0.0s: on-screen consistency (score 0.1): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "= 500 requests". Narration: "Now set the target. An SLO is a target value for that indicator over a duration such as four weeks. Say 1,000,000 requests may includ

**tail-latency** (failed)

- no manifest: worker skipped (rc=0) 1 relevant source(s) < 2

**tls-handshake** (needs_review)

- QA still has 1 overlap/offcanvas issue(s) after repair budget
- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat handshake scored 0.55 (none): The client sends a list of cipher suites. The server answers with its certificat
- factcheck (decisions) mean 0.818 (threshold 0.8), 1 weak claim(s)
- diagram meaning: beat handshake scored 0.55 (none)
- check: blocker unreadable @handshake 46.09s: text "cipher suites" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)

