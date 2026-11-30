# Scorecard smoke

4 concepts: 0 ready, 1 needs_review, 3 failed. Bar: **FAIL**. Wall time for the set: 423s.

## The bar

| metric | value | bar | |
|---|---|---|---|
| ready_pct | 0.0 | >= 80.0 | FAIL |
| factual_errors_in_ready | 0 | 0 | pass |
| diagram_contradictions_in_ready | 0 | 0 | pass |
| text_collisions_or_offcanvas | 1 ['distributed-tracing'] | 0 | FAIL |
| failed_pct | 75.0 | <= 5.0 | FAIL |
| cost_usd_per_video | 0.0129 (max 0.040235) | <= 0.02 | pass |
| wall_seconds_per_video | 166.075 (max 412.0) | <= 300 | pass |

Cost total $0.0517; per stage: claims $0.03132, sources $0.016893, critic $0.003101, plan $0.000172, review $0.000169, factcheck $9.1e-05, draft $0.0, repair $0.0. Model calls priced at 0 (Azure with no AZURE_PRICE_IN/OUT): 17.

## Top failure reasons

2x ING-N rights: beat X reproduces source wording closely (p=N)
2x spec still invalid after repair budget
1x QA still has N overlap/offcanvas issue(s) after repair budget
1x rights paraphrase reverted: the rewritten spec failed validation/QA
1x diagram repair reverted: the redrawn spec failed validation/QA
1x diagram meaning: beat X scored N (topology): OpenTelemetry builds a trace as one span per hop, all sharing a s
1x frame critic: beat X at Ns, contradiction: Every service has a red hatched bar, the style used for dead compon
1x frame critic: beat X at Ns, contradiction: The narration describes each span linking to its parent across ever
1x frame critic: beat X at Ns, contradiction: Service N and service N are crossed out and marked 'broken', yet so
1x frame critic: beat X at Ns, contradiction: Services N and N are crossed out as broken, yet solid arrows from t

## Per concept

| concept | status | factcheck mean/weak | diagram scores | QA issues | rights rw | repairs | video s | cost $ | wall s | critic B/m |
|---|---|---|---|---|---|---|---|---|---|---|
| distributed-tracing | needs_review | 0.755/5 | trace-diagram:0.235, propagation:0.611 | {'line-through-text': 2} | 0 | 3 | 93.8 | 0.040235 | 412.0 | 4/3 |
| http-request-lifecycle | failed | None/0 | - | - | 0 | 3 | None | 0.005615 | 101.0 | - |
| jwt | failed | None/0 | - | - | 0 | 2 | None | 0.005896 | 140.7 | - |
| quorums | failed | None/None | - | - | None | None | None | 0.0 | 10.6 | - |

## Reasons and critic findings

**distributed-tracing** (needs_review)

- QA still has 2 overlap/offcanvas issue(s) after repair budget
- rights paraphrase reverted: the rewritten spec failed validation/QA
- diagram repair reverted: the redrawn spec failed validation/QA
- diagram meaning: beat trace-diagram scored 0.235 (topology): OpenTelemetry builds a trace as one span per hop, all sharing a span context. Co
- frame critic: beat trace-diagram at 41.02s, contradiction: Every service has a red hatched bar, the style used for dead components, yet the client sends live requests to all five services, so the picture implies they are down while they are serving traffic.
- frame critic: beat trace-diagram at 41.02s, contradiction: The narration describes each span linking to its parent across every service boundary, but the diagram shows only the client fanning out directly to each service, with no service-to-service hops drawn.
- frame critic: beat propagation at 61.78s, contradiction: Service 4 and service 5 are crossed out and marked 'broken', yet solid request arrows from the client still terminate on them and in-flight dots sit between them, as if they were serving traffic.
- frame critic: beat propagation at 64.04s, contradiction: Services 4 and 5 are crossed out as broken, yet solid arrows from the client still run into them and travelling dots sit between them, so the diagram shows traffic being served by dead nodes.
- factcheck (decisions) mean 0.755 (threshold 0.8), 5 weak claim(s)
- ING-2 rights: beat propagation reproduces source wording closely (p=0.78)
- ING-2 rights: beat sampling reproduces source wording closely (p=0.765)
- diagram meaning: beat trace-diagram scored 0.235 (topology)
- critic: blocker contradiction @trace-diagram 41.02s: Every service has a red hatched bar, the style used for dead components, yet the client sends live requests to all five services, so the picture implies they are down while they are serving traffic.
- critic: blocker contradiction @trace-diagram 41.02s: The narration describes each span linking to its parent across every service boundary, but the diagram shows only the client fanning out directly to each service, with no service-to-service hops drawn.
- critic: minor collision @trace-diagram 41.02s: A dashed traceparent line from service 2 runs through the faint 'context' label near the middle left of the diagram.
- critic: minor contradiction @propagation 54.37s: The diagram shows only the client fanning out directly to services 1-5, with no service-to-service hops, so it never shows context being passed along. That does not illustrate the narration or the title 'Every service must propagate'.
- critic: blocker contradiction @propagation 61.78s: Service 4 and service 5 are crossed out and marked 'broken', yet solid request arrows from the client still terminate on them and in-flight dots sit between them, as if they were serving traffic.
- critic: minor collision @propagation 61.78s: The red X strokes run through the 'service 4' and 'service 5' name labels, making those labels harder to read.
- critic: blocker contradiction @propagation 64.04s: Services 4 and 5 are crossed out as broken, yet solid arrows from the client still run into them and travelling dots sit between them, so the diagram shows traffic being served by dead nodes.

**http-request-lifecycle** (failed)

- spec still invalid after repair budget

**jwt** (failed)

- spec still invalid after repair budget

**quorums** (failed)

- no manifest: worker failed (rc=0) AttributeError: 'str' object has no attribute 'get'

