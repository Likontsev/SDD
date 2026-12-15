# Business Processes (BPMN) in Specifications

Every spec carries a `## Business Processes (BPMN)` section, right after `## Diagrams`. It shows the business side of the module: who takes part, what work each role or system does, where work is handed over, what the process waits for, and how it ends, including the unhappy endings. The models are BPMN 2.0, drawn with the project's `bpmn` MCP server and committed next to the spec.

This reference is the canonical source for the BPMN requirements in `SDD`; if the two ever diverge, this file wins. Technical views (context, sequence, state, data flow) stay in `diagrams.md`.

## Sources of the practice

- **BPMN 2.0** (OMG, also ISO/IEC 19510:2013) - the standard notation for business processes: pools and lanes for participants, activities, events, gateways, sequence flows inside a pool, message flows between pools.
- **BPMN Method and Style** (Bruce Silver) - modelling discipline that makes a diagram readable without its author: the meaning must be visible in the picture, labels follow fixed patterns, end states are named, processes are decomposed top-down into levels.
- **Seven Process Modeling Guidelines, 7PMG** (Mendling, Reijers, van der Aalst, 2010) - empirically grounded rules: as few elements as possible, few routing paths per element, one start and one end per process, structured split/join pairs, avoid OR gateways, verb-object activity labels, decompose large models.
- **Process architecture / process levels** (for example the APQC Process Classification Framework) - processes form a hierarchy from the landscape to end-to-end processes to detailed sub-processes; each diagram stays at one level.
- **Requirements traceability** - every activity that the system performs maps to code and to an acceptance criterion, so a reviewer can follow a business step to the line of code that implements it.

## BPMN versus the other diagrams

| Question | Where it is answered |
|---|---|
| Which roles and external parties take part, who does which step, where work is handed over, what the process waits for (approvals, messages, deadlines), how the business outcome is reached or lost | BPMN, this file |
| Which services call which, over what protocol, in what order | `sequenceDiagram`, `diagrams.md` |
| Which states one entity goes through | `stateDiagram-v2`, `diagrams.md` |
| How one rule or priority is evaluated inside the code | decision `flowchart`, `diagrams.md` |

The two layers meet at system activities: a `serviceTask` in a BPMN model names the component that performs it, and the key ones have a sequence diagram in `## Diagrams`. Do not redraw the same thing at both levels.

## What a spec must contain

The section is mandatory in every spec.

1. **Index.** A table at the top of the section:

   | Process | Trigger (start event) | Outcomes (end events) | Participants | Files |
   |---|---|---|---|---|

2. **Every business process the module automates, changes or takes part in**, one model per end-to-end process: from the business trigger (a request arrives, a date comes, a payment fails) to every business outcome. Exception handling that is a process of its own (a dispute, a manual review queue) gets its own model.
3. **Levels.** If a process does not fit the size limit below, draw a level-1 overview with collapsed sub-processes and a separate level-2 model for each of them. Cross-module processes and the process landscape live in a project-wide `docs/bpmn/` and are linked from `docs/architecture.md`; module specs link to them instead of redrawing.
4. **Per process**, a `###` heading with:
   - one or two sentences: what the process achieves, its scope, what to look at;
   - links to the `.bpmn` and `.json` files;
   - a traceability table for the elements that matter to the implementation (tasks, gateways, timers, error boundaries):

     | BPMN id | Element | Lane | Implemented by | Acceptance criterion |
     |---|---|---|---|---|
     | `issue_refund` | serviceTask "Issue refund" | billing-service | `billing/refunds.py: issue_refund()` | AC-3 |

5. **No business process?** A module with no business process of its own (an internal library, a build tool, a pure infrastructure change) keeps the section with one line: `None: <why>`. Do not invent a process to fill it. A reviewer accepts "none" only with a reason that holds.

A delta spec models only the processes that change, as the target ("to-be") version, and says in the caption what is new.

## Rules for each model

1. **One process, one level, one trigger.** Each non-empty pool has exactly one start event and at least one end event.
2. **Small.** Aim for at most 15-20 flow nodes (tasks, events, gateways) per diagram. Bigger than that: collapse a part into a sub-process and model it separately.
3. **Pools for independent participants, lanes for roles.** A customer, partner or external system is its own pool, often a black-box pool with no internal process. Roles and internal systems inside one organisation are lanes of one pool. Sequence flows never cross pools; communication between pools is a message flow.
4. **Labels with fixed patterns.** Activities are verb plus object ("Review request"). Gateways are a question ("Approved?") and every outgoing flow carries the answer. Start events say what happened ("Refund requested"); end events name the end state ("Refunded", "Rejected", "Escalated"). Two to four words, in the domain language of the project (Russian is fine).
5. **The most specific task type.** `userTask` for people working in the system, `manualTask` for work outside it, `serviceTask` for automated steps, `sendTask` / `receiveTask` for messages, `businessRuleTask` for rule evaluation, `scriptTask` for scripts. Plain `task` only when nothing else fits.
6. **The unhappy paths are part of the model.** Deadlines and SLAs are timer boundary events with ISO 8601 durations (`PT24H`); failures of system steps are error boundary events with a handler; rejections and cancellations reach their own named end events. A model with only the happy path is incomplete.
7. **Structured and simple.** Splits and joins come in pairs. Avoid inclusive (OR) gateways unless the logic really is "one or more of"; prefer exclusive or parallel.
8. **Real names and stable ids.** Lanes use the role names of the access model; system lanes and `serviceTask` labels use the names of services and jobs in the code. Element ids are meaningful snake_case (`review_request`, not `task1`); they stay stable across edits because the traceability table refers to them, and task descriptions in `tasks/todo.md` and test names may cite them too.
9. **No secrets, no personal data.** Placeholders only.
10. **As-is from reality, to-be marked as such.** For an existing process, model what the code and the people actually do. If they disagree with the spec, model reality and write the discrepancy under the model; then fix one or the other.

## How to draw: the `bpmn` MCP server

Draw every model with the project's `bpmn` MCP server. Do not hand-write BPMN XML and do not replace the model with a Mermaid flowchart.

1. Before the first model in a conversation, call `mcp__bpmn__bpmn_format_guide` (`include_examples: true` for pools, gateways, boundary events or loops). It is the authority on the JSON format; this file does not repeat it.
2. Write the process JSON and call `mcp__bpmn__bpmn_render` with an **absolute** `output_path` inside the repository: `<repo>/docs/bpmn/<spec-slug>/<process-id>` (no extension). A relative path lands in the server's default folder (`~/Documents/BPMN`), outside version control. Pass a human `title`. Use `open_in_browser: true` only when the user wants to look at the model.
3. The tool writes three files: `<process-id>.bpmn` (BPMN 2.0 XML with layout), `<process-id>.json` (the sidecar the next edit starts from) and `<process-id>.html` (an offline bpmn-js viewer and editor). Validation errors come back as tool errors: fix the JSON and render again. Read `warnings` and `naming_advice` in the result and fix them.
4. To change a model, load it with `mcp__bpmn__bpmn_import` (the `.json` sidecar; the `.bpmn` only if someone edited it in a modeler), change the JSON and send the **whole** process to `bpmn_render` with the same `output_path`. Keep unchanged ids. Layout is recomputed on every render.
5. If the `bpmn` server is not connected, stop and tell the user. Record the missing models under Open Questions; never silently fall back to another notation.

What the server supports: all task types, start/intermediate/end events with message, timer, signal, conditional, error, escalation, terminate, compensation and link definitions, exclusive/inclusive/parallel gateways, embedded sub-processes (expanded or collapsed), timer and error boundary events, pools, flat lanes, message flows, text annotations, loop and multi-instance markers. Not supported: call activities, event sub-processes, transactions, nested lanes. Model around them: a collapsed embedded sub-process plus its own level-2 model instead of a call activity; a text annotation for the data an activity needs.

Example of a verified process (two pools, lanes, an SLA timer, an error handler, rejection path):

```json
{"process": [
  {"type": "pool", "id": "customer", "process_id": "customer_process", "label": "Customer", "process": [],
   "message_flows": [{"id": "request_msg", "source_ref": "customer", "target_ref": "refund_requested", "label": "Refund request"}]},
  {"type": "pool", "id": "shop", "process_id": "refund_process", "label": "Shop",
   "lanes": [{"id": "support", "label": "Support"}, {"id": "billing", "label": "billing-service"}],
   "process": [
     {"type": "startEvent", "id": "refund_requested", "label": "Refund requested", "eventDefinition": "messageEventDefinition", "lane_id": "support"},
     {"type": "userTask", "id": "review_request", "label": "Review request", "lane_id": "support",
      "boundary_events": [{"type": "boundaryEvent", "id": "review_sla", "label": "24 h", "eventDefinition": "timerEventDefinition",
        "cancel_activity": false, "timer": {"type": "duration", "value": "PT24H"},
        "path": [{"type": "sendTask", "id": "escalate", "label": "Escalate to lead", "lane_id": "support"},
                 {"type": "endEvent", "id": "escalated", "label": "Escalated", "lane_id": "support"}]}]},
     {"type": "exclusiveGateway", "id": "approved_gw", "label": "Approved?", "has_join": false, "lane_id": "support",
      "branches": [
        {"condition": "Yes", "path": [
          {"type": "serviceTask", "id": "issue_refund", "label": "Issue refund", "lane_id": "billing",
           "boundary_events": [{"type": "boundaryEvent", "id": "refund_failed", "label": "Payment API error",
             "eventDefinition": "errorEventDefinition", "cancel_activity": true,
             "path": [{"type": "userTask", "id": "refund_manually", "label": "Refund manually", "lane_id": "support"}],
             "next": "notify_refunded"}]},
          {"type": "sendTask", "id": "notify_refunded", "label": "Notify customer", "lane_id": "billing"},
          {"type": "endEvent", "id": "refunded", "label": "Refunded", "lane_id": "billing"}]},
        {"condition": "No", "path": [
          {"type": "sendTask", "id": "notify_rejected", "label": "Send rejection", "lane_id": "support"},
          {"type": "endEvent", "id": "rejected", "label": "Rejected", "lane_id": "support"}]}]}],
   "message_flows": [
     {"id": "refund_msg", "source_ref": "notify_refunded", "target_ref": "customer", "label": "Refund notice"},
     {"id": "reject_msg", "source_ref": "notify_rejected", "target_ref": "customer", "label": "Rejection"}]}
]}
```

And how it appears in the spec (links are relative to the spec file; here the spec sits at the repository root):

```markdown
## Business Processes (BPMN)

| Process | Trigger | Outcomes | Participants | Files |
|---|---|---|---|---|
| Refund request | Refund requested | Refunded, Rejected, Escalated | Customer; Support, billing-service | [bpmn](docs/bpmn/refunds/refund.bpmn), [json](docs/bpmn/refunds/refund.json) |

### Refund request
Support reviews a customer's refund request within 24 hours; billing-service pays it out, and a payment API
failure falls back to a manual refund. Look at the two exception paths: the SLA escalation and the manual refund.
```

## Where the files live

- `docs/bpmn/<spec-slug>/<process-id>.bpmn` and `.json` are committed, next to the code they describe. Commit both from the same render: never edit one without re-rendering the other.
- `.html` is a generated, self-contained viewer of about 0.7 MB per process. Do not commit it: add `docs/bpmn/**/*.html` to `.gitignore` and regenerate it with `bpmn_render` from the `.json` when someone wants to look. The `.bpmn` also opens in Camunda Modeler or bpmn.io.
- Cross-module processes and the landscape: `docs/bpmn/` at the project level, linked from `docs/architecture.md`.

## Keeping the models alive

- A change to a business step, role, rule, deadline, notification or exception path updates the affected models in the same change, rendered through the MCP server so `.bpmn` and `.json` stay in step. If someone edited the `.bpmn` in a modeler, import it and re-render so the `.json` matches.
- A delta spec carries the to-be models of the change under its own `docs/bpmn/<delta-slug>/`; when the delta ships, the original models are re-rendered to the new state and the delta copies are removed.
- An out-of-date model is a defect: fix it or delete it.

## Optional: SOP for the people in the process

If a process has `userTask` or `manualTask` steps, you may also prepare a standard operating procedure (SOP) for the staff who perform them with the `sdd:SOP` skill: it writes `docs/sop/<process-id>.md` from the model's `.json` and the process owner's answers, and its `sop-check` script keeps the SOP in step with the model. The SOP is optional and is not part of the spec: the BPMN section is complete without it, and the `SDD` phases never call the skill.

## Review checklist

- [ ] The section exists; every business process the module touches has a model, or the section says `None: <reason>` and the reason holds.
- [ ] Each model: one trigger, named end states, at most about 20 flow nodes, one level of abstraction.
- [ ] Pools for independent participants, lanes for roles; message flows between pools only.
- [ ] Labels follow the patterns (verb-object activities, question gateways with labelled answers, named end events); task types are specific.
- [ ] Deadlines, failures of system steps and rejections are modelled with their own paths and end events.
- [ ] Lanes and system tasks use real role and service names; the traceability table links system tasks to code and acceptance criteria.
- [ ] `.bpmn` and `.json` are both committed and agree (same element ids), `.html` is not committed.
- [ ] The models match the code in the diff.
- [ ] No secrets or personal data.
