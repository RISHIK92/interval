# Scorecard golden-2

20 concepts: 7 ready, 12 needs_review, 1 failed. Bar: **FAIL**. Wall time for the set: 3360s.

## The bar

| metric | value | bar | |
|---|---|---|---|
| ready_pct | 35.0 | >= 80.0 | FAIL |
| factual_errors_in_ready | 0 | 0 | pass |
| diagram_contradictions_in_ready | 0 | 0 | pass |
| text_collisions_or_offcanvas | 2 ['isolation-levels', 'tail-latency'] | 0 | FAIL |
| failed_pct | 5.0 | <= 5.0 | pass |
| cost_usd_per_video | 0.0123 (max 0.022029) | <= 0.02 | pass |
| wall_seconds_per_video | 476.66 (max 710.0) | <= 300 | FAIL |

Cost total $0.2469; per stage: claims $0.19343, sources $0.041604, review $0.007047, factcheck $0.003599, plan $0.001216, draft $0.0, repair $0.0. Model calls priced at 0 (Azure with no AZURE_PRICE_IN/OUT): 111.

## Top failure reasons

6x factcheck (decisions) mean N (threshold N), N weak claim(s)
4x diagram repair reverted: the redrawn spec failed validation/QA
4x diagram meaning: beat X scored N (none)
2x QA still has N overlap/offcanvas issue(s) after repair budget
1x on-screen consistency: beat X a still scored N after repair: count: group "leaves ×N" (leaf-pool) has N member
1x on-screen consistency: beat X c still scored N after repair: count: group "leaves ×N" (leaf-pool) has N member
1x on-screen consistency: beat X a still scored N after repair: count: group "leaves ×N" (lv-pool) has N member s
1x on-screen consistency: beat X c still scored N after repair: count: group "leaves ×N" (lv-pool) has N member s
1x on-screen consistency: beat X a scored N (count: group "leaves ×N" (leaf-pool) has N member shapes drawn (leaf
1x on-screen consistency: beat X a still scored N after repair: count: group "nodes ×N" (n-pool) has N member sha

## Per concept

| concept | status | factcheck mean/weak | diagram scores | QA issues | rights rw | repairs | video s | cost $ | wall s | critic B/m |
|---|---|---|---|---|---|---|---|---|---|---|
| b-tree-index | needs_review | 0.968/0 | structure:0.672, range:0.734 | - | 0 | 1 | 73.6 | 0.016795 | 351.8 | - |
| circuit-breakers | ready | 0.981/0 | diagram:0.748 | - | 0 | 1 | 81.3 | 0.021815 | 538.0 | - |
| consistent-hashing | needs_review | 0.992/0 | diagram:0.672 | - | 0 | 3 | 91.3 | 0.006047 | 329.6 | - |
| cors | needs_review | 0.937/1 | acao:0.769, preflight:0.499 | - | 0 | 2 | 81.7 | 0.006063 | 620.0 | - |
| deadlocks | ready | 0.992/0 | waits-for:0.909, detect:0.738, prevent:0.829 | - | 0 | 2 | 72 | 0.011346 | 286.6 | - |
| distributed-tracing | needs_review | 0.996/0 | the-problem:0.585, context-propagation:0.463, failure:0.16 | - | 0 | 4 | 90.1 | 0.01646 | 452.7 | - |
| dns-resolution | needs_review | 0.648/5 | mechanism:0.744, latency:0.621 | - | 1 | 3 | 72.7 | 0.016774 | 710.0 | - |
| http-caching-headers | ready | 0.988/0 | lifecycle:0.781, validate:0.772, savings:0.791 | - | 1 | 3 | 88.6 | 0.01151 | 604.2 | - |
| http-request-lifecycle | ready | 0.999/0 | diagram:0.745, failures:0.855 | - | 2 | 2 | 95.8 | 0.022029 | 556.0 | - |
| idempotency-keys | ready | 0.991/0 | concept:0.775, repeat:0.869 | - | 0 | 1 | 87.6 | 0.016501 | 288.3 | - |
| isolation-levels | needs_review | 0.942/1 | read-committed:0.818, repeatable-read:0.917 | {'unreadable': 2} | 0 | 5 | 99.7 | 0.011104 | 296.0 | - |
| jwt | needs_review | 0.937/1 | three-parts:0.669, signing:0.719, tradeoff:0.962 | - | 0 | 1 | 99.3 | 0.011691 | 514.4 | - |
| quorums | needs_review | 0.953/0 | choose:0.437 | - | 0 | 2 | 82.2 | 0.011143 | 506.5 | - |
| race-conditions | needs_review | 0.989/0 | shared-state-diagram:0.419, the-fix:0.828 | - | 0 | 1 | 84.6 | 0.000463 | 477.9 | - |
| rate-limiting | needs_review | 0.993/0 | counter-diagram:0.548, fairness:0.77 | - | 2 | 2 | 89.8 | 0.006001 | 576.6 | - |
| slos-and-error-budgets | ready | 0.997/0 | budget:0.664 | - | 0 | 2 | 83.9 | 0.021819 | 677.1 | - |
| sql-injection | ready | 0.989/0 | mechanism:0.681, fix:0.831 | - | 0 | 2 | 105.1 | 0.005773 | 531.5 | - |
| tail-latency | needs_review | 0.797/3 | fan-out:0.37 | {'unreadable': 4} | 0 | 5 | 87.9 | 0.021701 | 481.7 | - |
| tls-handshake | needs_review | 0.843/1 | message-flow:0.677 | - | 0 | 2 | 51.5 | 0.011562 | 620.6 | - |
| websockets | failed | None/0 | - | - | 0 | 5 | None | 0.000299 | 113.7 | - |

## Reasons and critic findings

**b-tree-index** (needs_review)

- on-screen consistency: beat structure a still scored 0.007 after repair: count: group "leaves ×6" (leaf-pool) has 7 member shapes drawn (leaf1, leaf2, leaf3, leaf4
- on-screen consistency: beat structure c still scored 0.007 after repair: count: group "leaves ×6" (leaf-pool) has 7 member shapes drawn (leaf1, leaf2, leaf3, leaf4
- on-screen consistency: beat range a still scored 0.022 after repair: count: group "leaves ×6" (lv-pool) has 9 member shapes drawn (lv1, lv2, lv3, lv4, lv5, lv6
- on-screen consistency: beat range c still scored 0.013 after repair: count: group "leaves ×6" (lv-pool) has 9 member shapes drawn (lv1, lv2, lv3, lv4, lv5, lv6
- on-screen consistency: beat structure a scored 0.007 (count: group "leaves ×6" (leaf-pool) has 7 member shapes drawn (leaf1, leaf2, leaf3, leaf4); beat structure c scored 0.007 (count: group "leaves ×6" (leaf-pool) has 7 member shapes drawn (leaf1, leaf2, leaf3, leaf4); beat range a scored 0.022 (count: group "leaves ×6" (lv-pool) has 9 member shapes drawn (lv1, lv2, lv3, lv4, lv5, lv6); beat range c scored 0.013 (count: group "leaves ×6" (lv-pool) has 9 member shapes drawn (lv1, lv2, lv3, lv4, lv5, lv6)
- check: blocker contradiction @structure 0.0s: on-screen consistency (score 0.007): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "leaves ×6" (leaf-pool) has 7 member shapes drawn (leaf1, leaf2, leaf3, leaf4, leaf5, leaf6, mid); 7 alive. Narration: "A B-tree index splits the table into fi
- check: blocker contradiction @structure 0.0s: on-screen consistency (score 0.007): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "leaves ×6" (leaf-pool) has 7 member shapes drawn (leaf1, leaf2, leaf3, leaf4, leaf5, leaf6, mid); 7 alive. Narration: "A B-tree index splits the
- check: blocker contradiction @range 0.0s: on-screen consistency (score 0.022): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "leaves ×6" (lv-pool) has 9 member shapes drawn (lv1, lv2, lv3, lv4, lv5, lv6, mid, eq, rg); 9 alive. Narration: "Leaves keep their keys sorted and are often l
- check: blocker contradiction @range 0.0s: on-screen consistency (score 0.013): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "leaves ×6" (lv-pool) has 9 member shapes drawn (lv1, lv2, lv3, lv4, lv5, lv6, mid, eq, rg); 9 alive. Narration: "Leaves keep their keys sorted a

**consistent-hashing** (needs_review)

- on-screen consistency: beat diagram a still scored 0.574 after repair: count: group "nodes ×8" (n-pool) has 7 member shapes drawn (n1, n2, n3, n4, n-more, keys, 
- on-screen consistency: beat diagram c still scored 0.331 after repair: count: group "nodes ×8" (n-pool) has 7 member shapes drawn (n1, n2, n3, n4, n-more, keys, 
- on-screen consistency: beat diagram a scored 0.574 (count: group "nodes ×8" (n-pool) has 7 member shapes drawn (n1, n2, n3, n4, n-more, keys, ); beat diagram c scored 0.331 (count: group "nodes ×8" (n-pool) has 7 member shapes drawn (n1, n2, n3, n4, n-more, keys, )
- check: blocker contradiction @diagram 0.0s: on-screen consistency (score 0.574): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "nodes ×8" (n-pool) has 7 member shapes drawn (n1, n2, n3, n4, n-more, keys, store); 7 alive. Narration: "Here is the ring in software. Keys hash onto the circ
- check: blocker contradiction @diagram 0.0s: on-screen consistency (score 0.331): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "nodes ×8" (n-pool) has 7 member shapes drawn (n1, n2, n3, n4, n-more, keys, store); 7 alive. Narration: "Here is the ring in software. Keys hash

**cors** (needs_review)

- diagram meaning: beat preflight still scored 0.499 (topology) after repair: The browser sends an OPTIONS preflight announcing the method and headers it will
- factcheck (decisions) mean 0.937 (threshold 0.8), 1 weak claim(s)
- diagram meaning: beat preflight scored 0.499 (topology)

**distributed-tracing** (needs_review)

- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat the-problem scored 0.585 (none): Spans come from different processes, services, VMs and data centers. Without som
- diagram meaning: beat context-propagation scored 0.463 (none): Context propagation is the core concept. Each hop adds trace context headers, us
- diagram meaning: beat failure scored 0.16 (failure): So every hop must propagate the context. Miss one and the spans after it cannot 
- on-screen consistency: beat context-propagation a scored 0.045: count: group "services ×6" (svc-pool) has 8 member shapes drawn (svc1, svc2, svc3, svc4, s
- on-screen consistency: beat context-propagation c scored 0.074: count: group "services ×6" (svc-pool) has 8 member shapes drawn (svc1, svc2, svc3, svc4, s
- diagram meaning: beat the-problem scored 0.585 (none); beat context-propagation scored 0.463 (none); beat failure scored 0.16 (failure)
- on-screen consistency: beat context-propagation a scored 0.045 (count: group "services ×6" (svc-pool) has 8 member shapes drawn (svc1, svc2, svc3, svc4, s); beat context-propagation c scored 0.074 (count: group "services ×6" (svc-pool) has 8 member shapes drawn (svc1, svc2, svc3, svc4, s)
- check: blocker contradiction @context-propagation 0.0s: on-screen consistency (score 0.045): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "services ×6" (svc-pool) has 8 member shapes drawn (svc1, svc2, svc3, svc4, svc5, svc6, c, col); 8 alive. Narration: "Context propagation is the core concept. 
- check: blocker contradiction @context-propagation 0.0s: on-screen consistency (score 0.074): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "services ×6" (svc-pool) has 8 member shapes drawn (svc1, svc2, svc3, svc4, svc5, svc6, c, col); 8 alive. Narration: "Context propagation is the 

**dns-resolution** (needs_review)

- factcheck (decisions) mean 0.648 (threshold 0.8), 5 weak claim(s)

**isolation-levels** (needs_review)

- QA still has 2 overlap/offcanvas issue(s) after repair budget
- factcheck (decisions) mean 0.942 (threshold 0.8), 1 weak claim(s)
- check: blocker unreadable @repeatable-read 43.13s: text "commit a row" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)
- check: blocker unreadable @repeatable-read 43.13s: text "SELECT again" has contrast 2.6:1 against the background (at least 3:1); use the ink or muted colour role for it (live, data and family colours are too pale on this background)

**jwt** (needs_review)

- factcheck (decisions) mean 0.937 (threshold 0.8), 1 weak claim(s)

**quorums** (needs_review)

- diagram meaning: beat choose still scored 0.437 (none) after repair: Replication puts the value on 5 nodes. With R 3 and W 3 you overlap by 1. Push W
- on-screen consistency: beat choose a still scored 0.495 after repair: count: group "replicas ×5" (n-pool) has 4 member shapes drawn (n1, n-more, cl, c2); 4 aliv
- on-screen consistency: beat choose c still scored 0.268 after repair: count: group "replicas ×5" (n-pool) has 4 member shapes drawn (n1, n-more, cl, c2); 4 aliv
- ambiguous predict: model picked C (p=0.57), spec answer is B
- diagram meaning: beat choose scored 0.437 (none)
- on-screen consistency: beat choose a scored 0.495 (count: group "replicas ×5" (n-pool) has 4 member shapes drawn (n1, n-more, cl, c2); 4 aliv); beat choose c scored 0.268 (count: group "replicas ×5" (n-pool) has 4 member shapes drawn (n1, n-more, cl, c2); 4 aliv)
- check: blocker contradiction @choose 0.0s: on-screen consistency (score 0.495): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "replicas ×5" (n-pool) has 4 member shapes drawn (n1, n-more, cl, c2); 4 alive. Narration: "Replication puts the value on 5 nodes. With R 3 and W 3 you overlap
- check: blocker contradiction @choose 0.0s: on-screen consistency (score 0.268): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "replicas ×5" (n-pool) has 4 member shapes drawn (n1, n-more, cl, c2); 4 alive. Narration: "Replication puts the value on 5 nodes. With R 3 and W

**race-conditions** (needs_review)

- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat shared-state-diagram scored 0.419 (none): Problems often occur when one thread does a check-then-act and another changes t
- on-screen consistency: beat hook a scored 0.278: line: "Got 3"
- on-screen consistency: beat lost-update a scored 0.152: math line: "= 3, not 3"
- on-screen consistency: beat shared-state-diagram a scored 0.539: status label under st ("shared counter"): "3 after writes"
- diagram meaning: beat shared-state-diagram scored 0.419 (none)
- on-screen consistency: beat hook a scored 0.278 (line: "Got 3"); beat lost-update a scored 0.152 (math line: "= 3, not 3"); beat shared-state-diagram a scored 0.539 (status label under st ("shared counter"): "3 after writes")
- check: blocker contradiction @hook 0.0s: on-screen consistency (score 0.278): a number on screen contradicts the narration or another number. The fact most in conflict: line: "Got 3". Narration: "Two threads each add one to a shared counter that starts at 1. Run it twice and you can get 3 instead of 3.". Change the drawn labels, values or 
- check: blocker contradiction @lost-update 0.0s: on-screen consistency (score 0.152): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "= 3, not 3". Narration: "Each thread reads 1, adds one, and writes back. If both read before either writes, the second write erases the first: 1 increment is lo
- check: blocker contradiction @shared-state-diagram 0.0s: on-screen consistency (score 0.539): a number on screen contradicts the narration or another number. The fact most in conflict: status label under st ("shared counter"): "3 after writes". Narration: "Problems often occur when one thread does a check-then-act and another changes the value in between.

**rate-limiting** (needs_review)

- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat counter-diagram scored 0.548 (none): Each address gets a key. The server runs INCR on that key and sets an expiry of 
- on-screen consistency: beat counter-diagram a scored 0.424: count: group "clients ×6" (c-pool) has 7 member shapes drawn (c1, c2, c3, c4, c5, c6, api)
- on-screen consistency: beat counter-diagram c scored 0.244: count: group "clients ×6" (c-pool) has 7 member shapes drawn (c1, c2, c3, c4, c5, c6, api)
- on-screen consistency: beat fairness c scored 0.32: count: group "tenants ×4" (t-pool) has 3 member shapes drawn (t1, t-more, lim); 3 alive
- diagram meaning: beat counter-diagram scored 0.548 (none)
- on-screen consistency: beat counter-diagram a scored 0.424 (count: group "clients ×6" (c-pool) has 7 member shapes drawn (c1, c2, c3, c4, c5, c6, api)); beat counter-diagram c scored 0.244 (count: group "clients ×6" (c-pool) has 7 member shapes drawn (c1, c2, c3, c4, c5, c6, api)); beat fairness c scored 0.32 (count: group "tenants ×4" (t-pool) has 3 member shapes drawn (t1, t-more, lim); 3 alive)
- check: blocker contradiction @counter-diagram 0.0s: on-screen consistency (score 0.424): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "clients ×6" (c-pool) has 7 member shapes drawn (c1, c2, c3, c4, c5, c6, api); 7 alive. Narration: "Each address gets a key. The server runs INCR on that key a
- check: blocker contradiction @counter-diagram 0.0s: on-screen consistency (score 0.244): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "clients ×6" (c-pool) has 7 member shapes drawn (c1, c2, c3, c4, c5, c6, api); 7 alive. Narration: "Each address gets a key. The server runs INCR
- check: blocker contradiction @fairness 0.0s: on-screen consistency (score 0.32): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "tenants ×4" (t-pool) has 3 member shapes drawn (t1, t-more, lim); 3 alive. Narration: "In a data center the limiter controls each tenant's share 

**tail-latency** (needs_review)

- QA still has 4 overlap/offcanvas issue(s) after repair budget
- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat fan-out scored 0.37 (none): When work fans out across services, the tail of one component becomes the experi
- on-screen consistency: beat fan-out-math a scored 0.206: math line: "≈ -1880.0 in 100 slow"
- on-screen consistency: beat fan-out a scored 0.406: count: group "services ×20" (s-pool) has 9 member shapes drawn (s1, s2, s3, s4, s5, s6, s7
- on-screen consistency: beat fan-out c scored 0.311: count: group "services ×20" (s-pool) has 9 member shapes drawn (s1, s2, s3, s4, s5, s6, s7
- factcheck (decisions) mean 0.797 (threshold 0.8), 3 weak claim(s)
- diagram meaning: beat fan-out scored 0.37 (none)
- on-screen consistency: beat fan-out-math a scored 0.206 (math line: "≈ -1880.0 in 100 slow"); beat fan-out a scored 0.406 (count: group "services ×20" (s-pool) has 9 member shapes drawn (s1, s2, s3, s4, s5, s6, s7); beat fan-out c scored 0.311 (count: group "services ×20" (s-pool) has 9 member shapes drawn (s1, s2, s3, s4, s5, s6, s7)
- check: blocker unreadable @fan-out 43.01s: text "waiting on s3" is drawn at 19px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @fan-out 41.74s: text "payment" is drawn at 17px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @fan-out 42.11s: text "feed load" is drawn at 17px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker unreadable @fan-out 42.11s: text "video start" is drawn at 15px, under the 20px minimum for a phone; shorten it, split the idea in two, or give its shape more room so it is not shrunk to fit
- check: blocker contradiction @fan-out-math 0.0s: on-screen consistency (score 0.206): a number on screen contradicts the narration or another number. The fact most in conflict: math line: "≈ -1880.0 in 100 slow". Narration: "Each call has a 1 in 100 chance of being slow. Fan out to 20 calls and about -1880.0 in 100 of user requests wait on a slow 
- check: blocker contradiction @fan-out 0.0s: on-screen consistency (score 0.406): a number on screen contradicts the narration or another number. The fact most in conflict: count: group "services ×20" (s-pool) has 9 member shapes drawn (s1, s2, s3, s4, s5, s6, s7, s-more, lb); 9 alive. Narration: "When work fans out across services, the tail o
- check: blocker contradiction @fan-out 0.0s: on-screen consistency (score 0.311): a count drawn does not match the count stated in a label or in the narration. The fact most in conflict: count: group "services ×20" (s-pool) has 9 member shapes drawn (s1, s2, s3, s4, s5, s6, s7, s-more, lb); 9 alive. Narration: "When work fans out across servic

**tls-handshake** (needs_review)

- factcheck (decisions) mean 0.843 (threshold 0.8), 1 weak claim(s)

**websockets** (failed)

- spec still invalid after repair budget

