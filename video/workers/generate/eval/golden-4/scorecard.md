# Scorecard golden-4

12 concepts: 4 ready, 5 needs_review, 3 failed. Bar: **FAIL**. Wall time for the set: 1946s.

## The bar

| metric | value | bar | |
|---|---|---|---|
| ready_pct | 33.3 | >= 80.0 | FAIL |
| factual_errors_in_ready | 0 | 0 | pass |
| diagram_contradictions_in_ready | 0 | 0 | pass |
| text_collisions_or_offcanvas | 1 ['race-conditions'] | 0 | FAIL |
| failed_pct | 25.0 | <= 5.0 | FAIL |
| cost_usd_per_video | 0.0008 (max 0.00162) | <= 0.02 | pass |
| wall_seconds_per_video | 472.5167 (max 895.2) | <= 300 | FAIL |

Cost total $0.009; per stage: review $0.004162, factcheck $0.002048, sources $0.001664, plan $0.000735, quiz $0.000201, draft $0.0, repair $0.0. Model calls priced at 0 (Azure with no AZURE_PRICE_IN/OUT): 76.

Quiz (4 questions each): 0 of 12 without 4 valid questions 

## Top failure reasons

5x factcheck (decisions) mean N (threshold N), N weak claim(s)
2x no manifest: worker skipped (rc=N) N relevant source(s) < N
1x diagram meaning: beat X still scored N (none) after repair: Congestion leads to packet loss. With no circuit b
1x on-screen consistency: beat X a still scored N after repair: count: N "client" shapes drawn (N alive, N dead, 
1x on-screen consistency: beat X c still scored N after repair: count: N "client" shapes drawn (N alive, N dead, 
1x diagram meaning: beat X scored N (none)
1x on-screen consistency: beat X a scored N (count: N "client" shapes drawn (N alive, N dead, N hot)); beat X c s
1x spec still invalid after repair budget
1x QA still has N overlap/offcanvas issue(s) after repair budget

## Per concept

| concept | status | factcheck mean/weak | diagram scores | QA issues | rights rw | repairs | video s | cost $ | wall s | critic B/m |
|---|---|---|---|---|---|---|---|---|---|---|
| b-tree-index | needs_review | 0.943/1 | tree-shape:0.773 | - | 0 | 2 | 83.4 | 0.000719 | 341.8 | - |
| circuit-breakers | needs_review | 0.817/3 | spread:0.1, states:0.786 | - | 1 | 3 | 83.5 | 0.001299 | 895.2 | - |
| consistent-hashing | ready | 0.99/0 | server-leaves:0.769 | - | 0 | 0 | 86.1 | 0.000578 | 376.3 | - |
| dns-resolution | needs_review | 0.776/4 | tree:0.747, resolvers:0.893, caching:0.821 | - | 1 | 4 | 87.6 | 0.00162 | 883.2 | - |
| http-caching-headers | ready | 0.996/0 | conditional:0.853 | - | 1 | 2 | 82.8 | 0.001111 | 549.5 | - |
| idempotency-keys | failed | None/None | - | - | None | None | None | 8.9e-05 | 7.5 | - |
| isolation-levels | ready | 0.997/0 | read-committed:0.827, repeat-serial:0.808 | - | 0 | 0 | 89.5 | 0.001024 | 494.9 | - |
| jwt | failed | None/0 | - | - | 0 | 5 | None | 0.000321 | 137.3 | - |
| race-conditions | needs_review | 0.881/3 | mechanism:0.697, fix:0.871 | {'unreadable': 7} | 0 | 5 | 102.3 | 0.000612 | 682.2 | - |
| rate-limiting | ready | 0.95/0 | counter:0.736 | - | 1 | 2 | 90.8 | 0.000766 | 663.1 | - |
| tail-latency | failed | None/None | - | - | None | None | None | 0.000123 | 3.7 | - |
| tls-handshake | needs_review | 0.841/2 | mechanism:0.729, resumption:0.867 | - | 0 | 3 | 88.7 | 0.00076 | 635.5 | - |

## Reasons and critic findings

**b-tree-index** (needs_review)

- factcheck (decisions) mean 0.943 (threshold 0.8), 1 weak claim(s)

**circuit-breakers** (needs_review)

- diagram meaning: beat spread still scored 0.1 (none) after repair: Congestion leads to packet loss. With no circuit breaker, 6 clients each fire 5 
- on-screen consistency: beat spread a still scored 0.123 after repair: count: 4 "client" shapes drawn (4 alive, 0 dead, 0 hot)
- on-screen consistency: beat spread c still scored 0.051 after repair: count: 4 "client" shapes drawn (4 alive, 0 dead, 0 hot)
- factcheck (decisions) mean 0.817 (threshold 0.8), 3 weak claim(s)
- diagram meaning: beat spread scored 0.1 (none)
- on-screen consistency: beat spread a scored 0.123 (count: 4 "client" shapes drawn (4 alive, 0 dead, 0 hot)); beat spread c scored 0.051 (count: 4 "client" shapes drawn (4 alive, 0 dead, 0 hot))
- check: blocker contradiction @spread 0.0s: on-screen consistency (score 0.123): a number on screen contradicts the narration or another number. The fact most in conflict: count: 4 "client" shapes drawn (4 alive, 0 dead, 0 hot). Narration: "Congestion leads to packet loss. With no circuit breaker, 6 clients each fire 5 retries, so 3k calls a 
- check: blocker contradiction @spread 0.0s: on-screen consistency (score 0.051): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: 4 "client" shapes drawn (4 alive, 0 dead, 0 hot). Narration: "Congestion leads to packet loss. With no circuit breaker, 6 clients each fire 5 retries, 

**dns-resolution** (needs_review)

- factcheck (decisions) mean 0.776 (threshold 0.8), 4 weak claim(s)

**idempotency-keys** (failed)

- no manifest: worker skipped (rc=0) 1 relevant source(s) < 2

**jwt** (failed)

- spec still invalid after repair budget

**race-conditions** (needs_review)

- QA still has 7 overlap/offcanvas issue(s) after repair budget
- factcheck (decisions) mean 0.881 (threshold 0.8), 3 weak claim(s)
- check: blocker unreadable @fix 81.21s: text "balance + a lock" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @fix 81.21s: text "one at a time" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @fix 82.33s: text "order total + a lock" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @fix 81.21s: text "inventory + a lock" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @fix 82.33s: text "account balance + a lock" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @fix 82.33s: text "post count + a lock" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @fix 82.33s: text "upload quota + a lock" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)

**tail-latency** (failed)

- no manifest: worker skipped (rc=0) 1 relevant source(s) < 2

**tls-handshake** (needs_review)

- factcheck (decisions) mean 0.841 (threshold 0.8), 2 weak claim(s)

