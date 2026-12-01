# Scorecard golden-1

20 concepts: 2 ready, 10 needs_review, 8 failed. Bar: **FAIL**. Wall time for the set: 1607s.

## The bar

| metric | value | bar | |
|---|---|---|---|
| ready_pct | 10.0 | >= 80.0 | FAIL |
| factual_errors_in_ready | 0 | 0 | pass |
| diagram_contradictions_in_ready | 0 | 0 | pass |
| text_collisions_or_offcanvas | 4 ['circuit-breakers', 'dns-resolution', 'http-request-lifecycle', 'race-conditions'] | 0 | FAIL |
| failed_pct | 40.0 | <= 5.0 | FAIL |
| cost_usd_per_video | 0.0098 (max 0.022409) | <= 0.02 | pass |
| wall_seconds_per_video | 219.92 (max 418.6) | <= 300 | pass |

Cost total $0.1968; per stage: claims $0.15168, sources $0.035558, review $0.005947, factcheck $0.002485, plan $0.000996, draft $0.0, repair $0.0. Model calls priced at 0 (Azure with no AZURE_PRICE_IN/OUT): 102.

## Top failure reasons

13x ING-N rights: beat X reproduces source wording closely (p=N)
5x factcheck (decisions) mean N (threshold N), N weak claim(s)
4x QA still has N overlap/offcanvas issue(s) after repair budget
4x rights paraphrase reverted: the rewritten spec failed validation/QA
4x spec still invalid after repair budget
2x diagram repair reverted: the redrawn spec failed validation/QA
1x diagram meaning: beat X scored N (none): A search starts at the root and follows one child per level, down to 
1x diagram meaning: beat X scored N (none)
1x on-screen consistency: beat X a still scored N after repair: count: group "auth ×N" (auth-pool) has N member s
1x on-screen consistency: beat X c still scored N after repair: count: group "auth ×N" (auth-pool) has N member s

## Per concept

| concept | status | factcheck mean/weak | diagram scores | QA issues | rights rw | repairs | video s | cost $ | wall s | critic B/m |
|---|---|---|---|---|---|---|---|---|---|---|
| b-tree-index | needs_review | 0.976/0 | walk:0.542 | - | 0 | 2 | 76.1 | 0.016232 | 174.0 | - |
| circuit-breakers | needs_review | 0.931/0 | mechanism:0.864 | {'unreadable': 12, 'line-through-text': 2} | 0 | 3 | 80.9 | 0.006196 | 240.5 | - |
| consistent-hashing | failed | None/0 | - | - | 0 | 3 | None | 0.000188 | 43.6 | - |
| cors | ready | 0.993/0 | opt-in:0.792, preflight:0.63 | - | 4 | 3 | 101.3 | 0.01661 | 296.6 | - |
| deadlocks | ready | 0.992/0 | diagram-deadlock:0.74, resolution:0.771, consistent-order:0.864 | - | 4 | 3 | 86.2 | 0.011326 | 341.2 | - |
| distributed-tracing | failed | None/0 | - | - | 0 | 3 | None | 0.005589 | 56.9 | - |
| dns-resolution | failed | 0.666/4 | walk:0.745, cache:0.75, prefetch:0.686 | {'unreadable': 8} | 0 | 3 | 81.3 | 0.016742 | 246.1 | - |
| http-caching-headers | failed | None/None | - | - | None | None | None | 0.0 | 76.7 | - |
| http-request-lifecycle | needs_review | 0.978/0 | diagram:0.616, failure:0.73 | {'unreadable': 8} | 0 | 3 | 93.5 | 0.016396 | 293.7 | - |
| idempotency-keys | needs_review | 0.741/5 | key-flow:0.797, expiry:0.652 | - | 1 | 2 | 78.1 | 0.021931 | 297.9 | - |
| isolation-levels | failed | None/None | - | - | None | None | None | 0.0 | 319.5 | - |
| jwt | needs_review | 0.822/3 | problem:0.92, token:0.87, verify:0.733 | - | 0 | 1 | 88 | 0.016518 | 225.0 | - |
| quorums | needs_review | 0.984/0 | problem:0.669, partition:0.003 | - | 3 | 2 | 78.5 | 0.006258 | 317.0 | - |
| race-conditions | needs_review | 0.91/2 | check-then-act:0.647, mutual-exclusion:0.866 | {'line-through-text': 2} | 0 | 3 | 99 | 0.016263 | 328.3 | - |
| rate-limiting | failed | None/0 | - | - | 0 | 3 | None | 0.000189 | 66.7 | - |
| slos-and-error-budgets | needs_review | 0.965/0 | consequence:0.842 | - | 1 | 1 | 84.6 | 0.022409 | 286.3 | - |
| sql-injection | needs_review | 0.962/0 | diagram:0.871, impact:0.823 | - | 5 | 3 | 95.4 | 0.006053 | 287.8 | - |
| tail-latency | failed | None/None | - | - | None | None | None | 0.000123 | 3.1 | - |
| tls-handshake | failed | None/0 | - | - | 0 | 3 | None | 0.005732 | 78.9 | - |
| websockets | needs_review | 0.908/1 | single-connection:0.817, handshake:0.609, the-push:0.715 | - | 3 | 3 | 99 | 0.012034 | 418.6 | - |

## Reasons and critic findings

**b-tree-index** (needs_review)

- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat walk scored 0.542 (none): A search starts at the root and follows one child per level, down to a leaf. Int
- diagram meaning: beat walk scored 0.542 (none)

**circuit-breakers** (needs_review)

- QA still has 14 overlap/offcanvas issue(s) after repair budget
- rights paraphrase reverted: the rewritten spec failed validation/QA
- ING-2 rights: beat consequence reproduces source wording closely (p=0.589)
- ING-2 rights: beat reliability reproduces source wording closely (p=0.723)
- ING-2 rights: beat recap reproduces source wording closely (p=0.584)
- check: blocker unreadable @reliability 66.8s: text "Wrapper" has contrast 2.2:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @mechanism 24.76s: text "caller 1" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 24.76s: text "caller 2" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 24.76s: text "caller 3" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 24.76s: text "caller 4" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 24.76s: text "caller 5" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 24.76s: text "caller 6" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker collision @mechanism 24.76s: arrow c1->br runs through the label of shape c2; copies of the repeated shape c are packed too tightly for arrows to reach them; place the arrows' source level with the middle of c, shrink c's size box, lower repeat.max, or use dir "row" with c directly below/above the source
- check: blocker collision @mechanism 24.76s: arrow c2->br runs through the label of shape c3; copies of the repeated shape c are packed too tightly for arrows to reach them; place the arrows' source level with the middle of c, shrink c's size box, lower repeat.max, or use dir "row" with c directly below/above the source
- check: blocker unreadable @mechanism 25.13s: text "caller 1" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 25.13s: text "caller 2" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 25.13s: text "caller 3" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 25.13s: text "caller 4" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @mechanism 25.13s: text "caller 5" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit

**consistent-hashing** (failed)

- spec still invalid after repair budget

**distributed-tracing** (failed)

- spec still invalid after repair budget

**dns-resolution** (failed)

- QA still has 8 overlap/offcanvas issue(s) after repair budget
- rights paraphrase reverted: the rewritten spec failed validation/QA
- on-screen consistency: beat walk a still scored 0.004 after repair: count: group "auth ×2" (auth-pool) has 4 member shapes drawn (auth1, auth2, tld, res); 4 a
- on-screen consistency: beat walk c still scored 0.009 after repair: count: group "auth ×2" (auth-pool) has 4 member shapes drawn (auth1, auth2, tld, res); 4 a
- on-screen consistency: beat prefetch a still scored 0.043 after repair: count: group "site ×40" (third-pool) has 9 member shapes drawn (third1, third2, third3, th
- on-screen consistency: beat prefetch c still scored 0.04 after repair: count: group "site ×40" (third-pool) has 9 member shapes drawn (third1, third2, third3, th
- factcheck (decisions) mean 0.666 (threshold 0.8), 4 weak claim(s)
- ING-2 rights: beat cache reproduces source wording closely (p=0.65)
- ING-2 rights: beat reverse reproduces source wording closely (p=0.708)
- on-screen consistency: beat walk a scored 0.004 (count: group "auth ×2" (auth-pool) has 4 member shapes drawn (auth1, auth2, tld, res); 4 a); beat walk c scored 0.009 (count: group "auth ×2" (auth-pool) has 4 member shapes drawn (auth1, auth2, tld, res); 4 a); beat prefetch a scored 0.043 (count: group "site ×40" (third-pool) has 9 member shapes drawn (third1, third2, third3, th); beat prefetch c scored 0.04 (count: group "site ×40" (third-pool) has 9 member shapes drawn (third1, third2, third3, th)
- render failed:  ReferenceError  collapseHops is not defined

- check: blocker unreadable @prefetch 56.73s: text "third" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 1" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 2" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 3" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 4" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 5" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 6" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @prefetch 56.73s: text "party 7" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker contradiction @walk 0.0s: on-screen consistency (score 0.004): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "auth ×2" (auth-pool) has 4 member shapes drawn (auth1, auth2, tld, res); 4 alive. Narration: "A resolver walks the tree: it asks a root server, which points t
- check: blocker contradiction @walk 0.0s: on-screen consistency (score 0.009): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "auth ×2" (auth-pool) has 4 member shapes drawn (auth1, auth2, tld, res); 4 alive. Narration: "A resolver walks the tree: it asks a root server, 
- check: blocker contradiction @prefetch 0.0s: on-screen consistency (score 0.043): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "site ×40" (third-pool) has 9 member shapes drawn (third1, third2, third3, third4, third5, third6, third7, third-more, res); 9 alive. Narration: "The cost land
- check: blocker contradiction @prefetch 0.0s: on-screen consistency (score 0.04): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "site ×40" (third-pool) has 9 member shapes drawn (third1, third2, third3, third4, third5, third6, third7, third-more, res); 9 alive. Narration: "

**http-caching-headers** (failed)

- no manifest: worker failed (rc=0) RuntimeError: resolve.ts failed: f8")));
                       ^

ZodError: [
  {
    "origin": "array",
    "code": "too_big",
    "maximum": 8,
    "inclusive": true,
    "path": [
      "sources"
    ],
    "message": "Too big: expected array to have <=8 items"
  }
]
    at <anonymous> (/Users/rishikchowdaryk

**http-request-lifecycle** (needs_review)

- QA still has 8 overlap/offcanvas issue(s) after repair budget
- rights paraphrase reverted: the rewritten spec failed validation/QA
- ING-2 rights: beat stages reproduces source wording closely (p=0.567)
- ING-2 rights: beat failure reproduces source wording closely (p=0.52)
- check: blocker unreadable @diagram 37.97s: text "storefront gateway" is drawn at 17px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @failure 62.66s: text "storefront gateway" is drawn at 17px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @diagram 37.97s: text "matchmaking gateway" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @failure 62.66s: text "matchmaking gateway" is drawn at 14px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @diagram 37.97s: text "banking gateway" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @failure 62.66s: text "banking gateway" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @diagram 37.97s: text "streaming gateway" is drawn at 17px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @failure 62.66s: text "streaming gateway" is drawn at 17px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit

**idempotency-keys** (needs_review)

- factcheck (decisions) mean 0.741 (threshold 0.8), 5 weak claim(s)

**isolation-levels** (failed)

- no manifest: worker failed (rc=0) RuntimeError: resolve.ts failed: karuturi/interval/video/node_modules/tsx/dist/register-nyXW-TH3.mjs:2:11092)
    at resolveDirectorySync (file:///Users/rishikchowdarykaruturi/interval/video/node_modules/tsx/dist/register-nyXW-TH3.mjs:2:12398)
    at resolveTsPathsSync (file:///Users/rishikchowdarykaruturi/interv

**jwt** (needs_review)

- factcheck (decisions) mean 0.822 (threshold 0.8), 3 weak claim(s)

**quorums** (needs_review)

- diagram meaning: beat partition still scored 0.003 (failure) after repair: Only 3 of 5 nodes still answer. A write needs 3 votes and 3 reads still overlap 
- on-screen consistency: beat partition a still scored 0.005 after repair: count: 5 "node" shapes drawn (2 alive, 3 dead, 0 hot)
- on-screen consistency: beat partition c still scored 0.034 after repair: count: 5 "node" shapes drawn (2 alive, 3 dead, 0 hot)
- ING-2 rights: beat hook reproduces source wording closely (p=0.503)
- diagram meaning: beat partition scored 0.003 (failure)
- on-screen consistency: beat partition a scored 0.005 (count: 5 "node" shapes drawn (2 alive, 3 dead, 0 hot)); beat partition c scored 0.034 (count: 5 "node" shapes drawn (2 alive, 3 dead, 0 hot))
- check: blocker contradiction @partition 0.0s: on-screen consistency (score 0.005): a number on screen contradicts the narration or another number. The fact most in conflict: count: 5 "node" shapes drawn (2 alive, 3 dead, 0 hot). Narration: "Only 3 of 5 nodes still answer. A write needs 3 votes and 3 reads still overlap it, but below 3 the write
- check: blocker contradiction @partition 0.0s: on-screen consistency (score 0.034): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: 5 "node" shapes drawn (2 alive, 3 dead, 0 hot). Narration: "Only 3 of 5 nodes still answer. A write needs 3 votes and 3 reads still overlap it, but bel

**race-conditions** (needs_review)

- QA still has 2 overlap/offcanvas issue(s) after repair budget
- rights paraphrase reverted: the rewritten spec failed validation/QA
- diagram repair reverted: the redrawn spec failed validation/QA
- on-screen consistency: beat check-then-act c scored 0.509: 
- factcheck (decisions) mean 0.91 (threshold 0.8), 2 weak claim(s)
- ING-2 rights: beat what-it-is reproduces source wording closely (p=0.614)
- ING-2 rights: beat heisenbug reproduces source wording closely (p=0.742)
- ING-2 rights: beat mutual-exclusion reproduces source wording closely (p=0.785)
- ING-2 rights: beat atomic reproduces source wording closely (p=0.993)
- on-screen consistency: beat check-then-act c scored 0.509
- check: blocker collision @check-then-act 35.38s: the outline of shape t1 runs through the label of shape t-pool; move shape t-pool one column away from it
- check: blocker collision @mutual-exclusion 68.65s: the outline of shape t1 runs through the label of shape t-pool; move shape t-pool one column away from it
- check: blocker contradiction @check-then-act 0.0s: on-screen consistency (score 0.509): a count drawn does not match the count stated in a label or in the narration. Narration: "The classic shape is check-then-act. One thread checks the value, another changes it in between, then the first acts on the stale answer.". Change the drawn labels, values o

**rate-limiting** (failed)

- spec still invalid after repair budget

**slos-and-error-budgets** (needs_review)

- on-screen consistency: beat budget-math a still scored 0.025 after repair: math line: "= 0% of requests allowed to fail"
- on-screen consistency: beat budget-in-time a still scored 0.139 after repair: math line: "× 0% bad share"
- on-screen consistency: beat budget-math a scored 0.025 (math line: "= 0% of requests allowed to fail"); beat budget-in-time a scored 0.139 (math line: "× 0% bad share")
- check: blocker contradiction @budget-math 0.0s: on-screen consistency (score 0.025): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "= 0% of requests allowed to fail". Narration: "Take 20M requests over 28 days at an SLO of 99.9%. The allowed bad share is 0%, so 20k requests may fail, and 20M
- check: blocker contradiction @budget-in-time 0.0s: on-screen consistency (score 0.139): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "× 0% bad share". Narration: "In time, 28 days is 40.3k minutes. Multiply by the bad share and the budget is 40.3 minutes of allowed noncompliance.". Change the 

**sql-injection** (needs_review)

- ING-2 rights: beat scale reproduces source wording closely (p=0.697)

**tail-latency** (failed)

- no manifest: worker skipped (rc=0) 1 relevant source(s) < 2

**tls-handshake** (failed)

- spec still invalid after repair budget

**websockets** (needs_review)

- on-screen consistency: beat the-push c still scored 0.59 after repair: status label under u1 ("client 1"): "50k open"
- factcheck (decisions) mean 0.908 (threshold 0.8), 1 weak claim(s)
- on-screen consistency: beat the-push c scored 0.59 (status label under u1 ("client 1"): "50k open")
- check: blocker contradiction @the-push 0.0s: on-screen consistency (score 0.59): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: status label under u1 ("client 1"): "50k open". Narration: "Now the server can push content without the client asking. Both sides send on the same connection, 

