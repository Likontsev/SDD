---
name: SDD
description: Creates specs before coding and gates every change behind a mandatory code review before merge. Use when starting a new project, feature, or significant change and no specification exists yet. Use when drafting a PRD or requirements document with objectives and scope, or when requirements are unclear, ambiguous, or only exist as a vague idea. Use when a single requirement spans several independently testable capabilities and needs decomposing into a capability map of modules before specifying. Use when evolving a shipped spec — scoping a V1, deferring ideas to a V2 backlog, or writing a follow-up spec for a change to an existing feature.
---

# Spec-Driven Development

## Overview

Write a structured specification before writing any code. The spec is the shared source of truth between you and the human engineer — it defines what we're building, why, and how we'll know it's done. Code without a spec is guessing.

## When to Use

- Starting a new project or feature
- Requirements are ambiguous or incomplete
- The change touches multiple files or modules
- You're about to make an architectural decision
- The task would take more than 30 minutes to implement

**When NOT to use:** Single-line fixes, typo corrections, or changes where requirements are unambiguous and self-contained.

## The Gated Workflow

Spec-driven development has five phases, preceded by a scope check (Phase 0) that activates only when one request bundles several independently testable capabilities. Do not advance to the next phase until the current one is validated. Phase 5 (Review) is mandatory: no change is merged without it.

```
SPECIFY ──→ PLAN ──→ TASKS ──→ IMPLEMENT ──→ REVIEW ──→ merge
   │          │        │          │            │
   ▼          ▼        ▼          ▼            ▼
 Human      Human    Human      Human     Independent code review
 reviews    reviews  reviews    reviews   + Definition of Done
                                          + human approves the merge
```

### Phase 0: Scope Check

Most requests describe one capability. If this one does, skip this phase and go straight to Specify — Phase 0 exists for the exception, not the rule, and it puts no hierarchy on single-capability features.

**Detection.** Decompose before specifying when a single requirement bundles several independently testable capabilities:

- The requirement names distinct capabilities with their own consumers or data (e.g. identity, billing, notifications, reporting)
- Acceptance criteria cluster into groups that could ship and be verified separately
- One capability could be cut or replaced without rewriting the others' requirements

**Propose a capability map before writing any spec.** Small and reviewable — a module table plus a build order, not a project plan:

```markdown
# Capability Map: [Initiative Name]

| Module id | Responsibility | Depends on |
|---|---|---|
| identity | Accounts, sessions, SSO | — |
| billing | Plans, invoices, payments | identity |
| notifications | Email and webhook fan-out | identity |
| reporting | Usage dashboards | billing, notifications |

Build order: identity → billing, notifications → reporting
```

- **Stable module ids.** Kebab-case, chosen once, never renamed mid-initiative. Specs, plans, and downstream commands select work by these ids instead of guessing which spec is active.
- **Dependency direction, no cycles.** Arrows point one way. If two modules each need the other, they are one module.
- **Interfaces live at the boundary.** The map records that `billing` depends on `identity`; the contract between them belongs in the provider module's spec (see `api-and-interface-design` for designing it).

**Draw the map.** Next to the table, a Mermaid `flowchart` of the modules and their dependency arrows, grouped by build phase, so direction and cycles are visible at a glance (see `references/diagrams.md`, "Module dependencies").

**The map is gated like every phase.** The human reviews module boundaries, dependency direction, and build order before any module spec is written. Getting the map wrong is expensive; reviewing ten lines is not.

**Then recurse per module.** Run Specify → Plan → Tasks → Implement for each module in dependency order. Each module gets its own spec, scoped to that module's objective, boundaries, and success criteria. Save the approved map as `spec/capability-map.md` and each module's spec alongside it in `spec/`, named by module id (`spec/SPEC-identity.md`, `spec/SPEC-billing.md`) — `/build` already accepts specs under `spec/`, and the root stays uncluttered — the map, not filename guessing, is the index of what exists.

### Phase 1: Specify

Start with a high-level vision. Ask the human clarifying questions until requirements are concrete.

**Surface assumptions immediately.** Before writing any spec content, list what you're assuming:

```
ASSUMPTIONS I'M MAKING:
1. This is a web application (not native mobile)
2. Authentication uses session-based cookies (not JWT)
3. The database is PostgreSQL (based on existing Prisma schema)
4. We're targeting modern browsers only (no IE11)
→ Correct me now or I'll proceed with these.
```

Don't silently fill in ambiguous requirements. The spec's entire purpose is to surface misunderstandings *before* code gets written — assumptions are the most dangerous form of misunderstanding.

**Write a spec document covering these eight core areas:**

1. **Objective** — What are we building and why? Who is the user? What does success look like?

2. **Commands** — Full executable commands with flags, not just tool names.
   ```
   Build: npm run build
   Test: npm test -- --coverage
   Lint: npm run lint -- --fix
   Dev: npm run dev
   ```

3. **Project Structure** — Where source code lives, where tests go, where docs belong.
   ```
   src/           → Application source code
   src/components → React components
   src/lib        → Shared utilities
   tests/         → Unit and integration tests
   e2e/           → End-to-end tests
   docs/          → Documentation
   ```

4. **Code Style** — One real code snippet showing your style beats three paragraphs describing it. Include naming conventions, formatting rules, and examples of good output.

5. **Testing Strategy** — What framework, where tests live, coverage expectations, which test levels for which concerns.

6. **Boundaries** — Three-tier system:
   - **Always do:** Run tests before commits, follow naming conventions, validate inputs
   - **Ask first:** Database schema changes, adding dependencies, changing CI config
   - **Never do:** Commit secrets, edit vendor directories, remove failing tests without approval

7. **Diagrams** — A set of small diagrams-as-code (Mermaid by default) that show what the module consists of, how it works and what it talks to: context, containers or deployment, components, data model, one sequence diagram per key scenario including failure paths, state machines for anything with a lifecycle, decision flows for non-trivial rules, and data flow with trust boundaries wherever untrusted input, secrets, personal data or money are involved. Many small diagrams (about 5-12 elements each, one question per diagram, one level of abstraction, every element and arrow labelled with real names from the code) beat one big one. Follow `C:/Users/Administrator/.claude/skills/sdd/skills/SDD/references/diagrams.md` (C4 model, arc42 views, ISO/IEC/IEEE 42010, UML sequence and state diagrams, DFD with trust boundaries); it is the canonical source for which views are required and how to draw them. A project-wide overview (`docs/architecture.md`) holds cross-module views; module specs link to it.

8. **Business Processes (BPMN)** - BPMN 2.0 models of every business process the module automates, changes or takes part in: who takes part (pools for independent participants, lanes for roles and systems), what each does, where work is handed over, what the process waits for, and every business outcome, including deadlines (timer events), failures of system steps (error boundary events) and rejections. One model per end-to-end process, at most about 15-20 flow nodes, decomposed into levels when bigger; labels follow fixed patterns (verb-object activities, question gateways, named end states); a traceability table links system tasks to code and acceptance criteria. Draw every model with the project's `bpmn` MCP server (`mcp__bpmn__bpmn_format_guide`, then `mcp__bpmn__bpmn_render` with an absolute `output_path` under `docs/bpmn/<spec-slug>/`; edits through `mcp__bpmn__bpmn_import`), commit the `.bpmn` and `.json` files, never hand-written XML or a Mermaid substitute; if the server is not connected, stop and tell the user. The section is mandatory: a module with no business process says `None: <why>`. Follow `${CLAUDE_PLUGIN_ROOT}/skills/SDD/references/bpmn.md` (BPMN 2.0 / ISO/IEC 19510, BPMN Method and Style, 7PMG); it is the canonical source for which processes to model and how.

**Spec template:**

```markdown
# Spec: [Project/Feature Name] — V[N]

## Objective
[What we're building and why. User stories or acceptance criteria.]

## Tech Stack
[Framework, language, key dependencies with versions]

## Commands
[Build, test, lint, dev — full commands]

## Project Structure
[Directory layout with descriptions]

## Code Style
[Example snippet + key conventions]

## Testing Strategy
[Framework, test locations, coverage requirements, test levels]

## Boundaries
- Always: [...]
- Ask first: [...]
- Never: [...]

## Success Criteria
[How we'll know this is done — specific, testable conditions]

## Diagrams
[Short index of views, then one `###` per diagram: a Mermaid block and a one- or two-sentence caption.
Context (always); containers/deployment; components; data model (erDiagram); one sequence diagram per
key scenario incl. failures; state machines; decision flows; data flow with trust boundaries.
See references/diagrams.md for which views are required and the drawing rules.]

## Business Processes (BPMN)
[Index table: process | trigger | outcomes | participants | files. Then one `###` per process: a one- or
two-sentence caption, links to docs/bpmn/<spec-slug>/<process-id>.bpmn and .json (drawn with the `bpmn`
MCP server), and a traceability table: BPMN id | element | lane | implemented by | acceptance criterion.
Or one line "None: <why>" when the module has no business process. See references/bpmn.md.]

## Out of Scope (Deferred)
[Ideas explicitly excluded from this version — the V2 backlog. One line each: what, and why it's deferred.]

## Open Questions
[Anything unresolved that needs human input]
```

**External spec tools:** This workflow is format-agnostic. If the project
already uses OpenSpec or another specification system, keep that system's
artifact format and storage conventions instead of creating a duplicate
`SPEC.md`. This skill owns the clarification, content, and approval gates; the
external tool owns how the approved spec is represented.

**Reframe instructions as success criteria.** When receiving vague requirements, translate them into concrete conditions:

```
REQUIREMENT: "Make the dashboard faster"

REFRAMED SUCCESS CRITERIA:
- Dashboard LCP < 2.5s on 4G connection
- Initial data load completes in < 500ms
- No layout shift during load (CLS < 0.1)
→ Are these the right targets?
```

This lets you loop, retry, and problem-solve toward a clear goal rather than guessing what "faster" means.

**Stop after writing the spec (CRITICAL).** Once the spec is saved:

1. Summarize it and list any Open Questions.
2. Ask the human to approve it or request changes.
3. **STOP YOUR TURN IMMEDIATELY.** Do NOT start Phase 2, invoke `SDD-planning-and-task-breakdown`, or write code in this turn. Planning starts only after the human approves the spec in a later turn.

### Phase 2: Plan

With the validated spec, generate a technical implementation plan:

1. Identify the major components and their dependencies
2. Determine the implementation order (what must be built first)
3. Note risks and mitigation strategies
4. Identify what can be built in parallel vs. what must be sequential
5. Define verification checkpoints between phases

> Follow `SDD-planning-and-task-breakdown` for the dependency-graph mapping and vertical-slicing mechanics behind these steps; it is the canonical source. The bullets above are a lightweight summary; if they ever diverge, `SDD-planning-and-task-breakdown` takes precedence.
>
> **Output convention:** Save the plan to `tasks/plan.md` and record the task list in the task list target defined by `SDD-planning-and-task-breakdown` (default `tasks/todo.md`; projects may designate an external tracker instead). Create `tasks/` if it does not exist. Downstream commands (`/build`, etc.) expect these defaults.

The plan should be reviewable: the human should be able to read it and say "yes, that's the right approach" or "no, change X."

### Phase 3: Tasks

Break the plan into discrete, implementable tasks:

- Each task should be completable in a single focused session
- Each task has explicit acceptance criteria
- Each task includes a verification step (test, build, manual check)
- Tasks are ordered by dependency, not by perceived importance
- No task should require changing more than ~5 files

> Follow `SDD-planning-and-task-breakdown` for the full task-sizing and dependency-ordering mechanics; it is the canonical source. The template below is a lightweight inline form; if they ever diverge, `SDD-planning-and-task-breakdown` takes precedence.

**Task template:**
```markdown
- [ ] Task: [Description]
  - Acceptance: [What must be true when done]
  - Verify: [How to confirm — test command, build, manual check]
  - Files: [Which files will be touched]
```

### Phase 4: Implement

Execute tasks one at a time following `${CLAUDE_PLUGIN_ROOT}/skills/SDD-incremental-implementation/SKILL.md` (`SDD-incremental-implementation`) and `${CLAUDE_PLUGIN_ROOT}/skills/SDD-test-driven-development/SKILL.md` (`SDD-test-driven-development`). Use `${CLAUDE_PLUGIN_ROOT}/skills/SDD-context-engineering/SKILL.md` (`SDD-context-engineering`) to load the right spec sections and source files at each step rather than flooding the agent with the entire spec.

A task is checked off only when its acceptance criteria are met **and** the Correctness and Quality sections of the Definition of Done (`${CLAUDE_PLUGIN_ROOT}/skills/SDD/references/definition-of-done.md`) hold. Implementation is not finished when the code works: every change goes through Phase 5 before it is merged.

### Phase 5: Review (mandatory)

Every change is reviewed before it is merged: each pull request, each delta spec's implementation, and each plan checkpoint that ends a module or feature. There are no exceptions for "small" or "obvious" changes — a small change gets a short review, not no review.

1. **Load `SDD-code-review-and-quality`** (`${CLAUDE_PLUGIN_ROOT}/skills/SDD-code-review-and-quality/SKILL.md`) and follow its five-axis review and severity labels (Critical / required / Optional / Nit / FYI).
2. **Pin the reviewed code.** The checkout is clean and on the commit that will be merged (`git status --short` is empty; if a PR already exists, `git rev-parse HEAD` matches its head). Name that ref in the review.
3. **The author does not review alone.** Hand the review to a fresh subagent (or another model) that gets the diff, the spec sections and task acceptance criteria the change implements, and the test commands — not the implementer's own conclusions about why it is correct. If subagents are unavailable, do a separate review pass yourself and say explicitly that the review was not independent.
4. **Security axis.** If the change touches untrusted input, auth, secrets, data handling, dependencies, or deployment, run the security part through the `security-audit` skill when it is installed; `${CLAUDE_PLUGIN_ROOT}/skills/SDD/references/security-checklist.md` supplements it.
5. **Act on findings.** Fix every Critical and required finding, re-run the tests, and re-review the parts that changed. Optional and Nit findings are either fixed or recorded under Out of Scope (Deferred) — never silently dropped.
6. **Definition of Done.** Confirm the full checklist in `${CLAUDE_PLUGIN_ROOT}/skills/SDD/references/definition-of-done.md` for the change (per feature: Integration and Documentation too).
7. **Record and hand over.** Put a short review summary in the PR description: reviewed ref, who reviewed (subagent / model / self), findings by severity and what happened to each, tests run. Then the human decides on the merge. Never merge on your own.

The review gate is part of the spec workflow, not an optional add-on: a change whose review is missing is not done, however green its tests are.

## Keeping the Spec Alive

The spec is a living document, not a one-time artifact:

- **Update when decisions change** — If you discover the data model needs to change, update the spec first, then implement.
- **Update when scope changes** — Features added or cut should be reflected in the spec.
- **Commit the spec** — The spec belongs in version control alongside the code.
- **Reference the spec in PRs** — Link back to the spec section that each PR implements.
- **Keep the diagrams true** — A change to behaviour, data, deployment or permissions updates the affected diagrams in the same change; a wrong diagram is a defect, fix it or delete it (see `references/diagrams.md`).
- **Keep the process models true** - A change to a business step, role, rule, deadline, notification or exception path re-renders the affected BPMN models through the `bpmn` MCP server in the same change, so `.bpmn` and `.json` stay in step (see `references/bpmn.md`).

## Spec Evolution: V1 Scoping and Follow-Up Changes

A spec describes one version of the work. New ideas and post-ship changes don't expand it — they queue behind it.

### Scope each version explicitly

Label the spec with the version it describes, in the title (`# Spec: Invoice Pipeline — V1`). When a shipped delta is folded back in, bump the version — the label always states which version of the system the spec describes, and makes "that's a V2 idea" an objective call rather than a judgment made mid-build.

During Specify, ideas that won't make this version go under **Out of Scope (Deferred)** — captured, not lost. This makes the V1 boundary enforceable: during implementation, anything not in the spec's requirements is out, even if it's written in the same file under Deferred. When an idea arrives mid-build, park it in the Deferred list and keep going; re-scoping happens between versions, not during one.

### Follow-up changes get a delta spec

Once a spec has shipped, a new requirement — swapping the storage engine, replacing a manual step with OCR, promoting a deferred V2 item — gets its own small spec rather than a hand-edit of the shipped one. A delta spec covers only what changes:

```markdown
# Spec Delta: [Change Name]

Status: proposed

## Objective
[The change and why. Which deferred item or new requirement this implements.]

## Current Behavior
[What exists today — link the relevant section of the original spec.]

## New Behavior
[What will be true after the change.]

## Success Criteria
[Specific, testable conditions — including what must NOT change.]

## Boundaries
[Only deltas from the original spec's boundaries; everything else inherits.]

## Diagrams
[Only the views the change affects, with what is new marked; see references/diagrams.md.]

## Business Processes (BPMN)
[To-be models of only the processes the change affects, under docs/bpmn/<delta-slug>/, with what is new
said in the caption; or "None: <why>". See references/bpmn.md.]
```

Save it alongside the original (e.g. `SPEC-postgres-migration.md` next to `SPEC.md`) and run it through the same gated workflow: human review, then plan, tasks, implement. Downstream commands know this convention — `/build auto` accepts a root-level `SPEC-<change>.md` as the spec for a follow-up change and treats it as a planning artifact in its clean-baseline check. Keep one change per delta spec — that keeps each plan/build cycle small and reviewable.

After the change ships, fold the outcome into the original spec (per Keeping the Spec Alive) so it stays the source of truth for what exists, and mark the delta implemented by changing its `Status:` line to `Status: implemented`. The original spec always describes the current system; delta specs describe transitions.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "This is simple, I don't need a spec" | Simple tasks don't need *long* specs, but they still need acceptance criteria. A two-line spec is fine. |
| "I'll write the spec after I code it" | That's documentation, not specification. The spec's value is in forcing clarity *before* code. |
| "The spec will slow us down" | A 15-minute spec prevents hours of rework. Waterfall in 15 minutes beats debugging in 15 hours. |
| "Requirements will change anyway" | That's why the spec is a living document. An outdated spec is still better than no spec. |
| "The user knows what they want" | Even clear requests have implicit assumptions. The spec surfaces those assumptions. |
| "This idea is good, I'll fold it into the current spec" | Mid-build scope growth is how V1 slips. Park it under Out of Scope (Deferred) — captured without expanding the current cycle. |
| "The feature already has a spec, I'll just edit it for the change" | A shipped spec describes what exists. A delta spec keeps the change reviewable on its own; the original gets updated after the change ships, not before. |
| "The change is small, it doesn't need a review" | Small changes get short reviews, not none. The review gate is what makes "done" mean the same thing every time. |
| "I wrote it, so I already know it's correct" | The author has the same blind spots in review as in writing. An independent reviewer that sees only the diff and the spec catches what the author can't. |
| "It's one big feature; splitting it is overhead" | If acceptance criteria cluster into independently testable groups, a monolithic spec forces every downstream task to reason over the whole contract. A ten-line capability map is the cheap alternative. |
| "I'll decompose during planning" | Planning slices tasks within a spec. By then the oversized artifact already exists — module boundaries and dependency direction must be decided before the spec is written, not after. |
| "The text explains it, diagrams are decoration" | Readers grasp structure and flow from a picture far faster than from prose, and drawing a sequence diagram exposes missing failure paths and unclear ownership before code exists. Small labelled diagrams are part of the spec, not an extra. |
| "One big architecture diagram is enough" | A diagram with 40 boxes answers no question well. One question per diagram, about 5-12 elements, one level of abstraction (C4, arc42). |
| "The sequence diagrams already show the process" | Sequence diagrams show which service calls which. BPMN shows who does the work, where it is handed over, what it waits for and how the business outcome is reached or lost - the questions a process owner and a tester ask. |
| "This is a technical module, BPMN does not apply" | Then the section says `None: <why>` in one line. A module that a person, a deadline or an approval passes through has a business process, even if nobody drew it yet. |
| "I'll sketch the process in Mermaid, it's quicker" | Process models are drawn with the `bpmn` MCP server, so they are real BPMN 2.0 that a process owner can open in a modeler and the next edit can import. If the server is down, stop and say so. |

## Red Flags

- Starting to write code without any written requirements
- Asking "should I just start building?" before clarifying what "done" means
- Implementing features not mentioned in any spec or task list
- Making architectural decisions without documenting them
- Skipping the spec because "it's obvious what to build"
- V1 requirements growing mid-implementation as new ideas get written straight into the spec
- Changing a shipped feature with no spec for the change because "the feature already has one"
- Writing the spec and starting the plan or code in the same turn
- One spec whose requirements span several independently testable capabilities
- Module boundaries or build order decided implicitly during implementation because no capability map was approved up front
- Opening or merging a pull request with no Phase 5 review, or with the review done only by the agent that wrote the code
- Critical or required review findings left open at merge time, or Optional findings dropped instead of deferred
- Declaring a task done on green tests alone, without the Definition of Done
- A spec without a `## Diagrams` section, or with one giant diagram instead of several focused ones
- Diagrams drawn from memory that disagree with the code, or not updated when behaviour, data or deployment changed
- Untrusted input, secrets, personal data or money crossing a boundary with no data flow diagram showing where the checks are
- A spec without a `## Business Processes (BPMN)` section, or with "None" and no reason
- A process model with only the happy path: no timer for a deadline, no handler for a failing system step, no end event for rejection
- BPMN written by hand as XML, drawn as a Mermaid flowchart, or rendered to `~/Documents/BPMN` instead of the repository
- A `.bpmn` committed without its `.json` sidecar, or the two out of step

## Verification

Before proceeding to implementation, confirm:

- [ ] The spec covers all eight core areas (a full spec; a delta spec covers only the areas the change affects — at minimum objective, success criteria, and boundary deltas — and inherits the rest from the original)
- [ ] The `## Diagrams` section has every applicable view from `references/diagrams.md` (context always; sequence diagrams for key scenarios including failures; state, data model, deployment and trust-boundary views where they apply), each small, titled, captioned and labelled with real names
- [ ] The `## Business Processes (BPMN)` section models every business process the module touches, drawn with the `bpmn` MCP server, with `.bpmn` and `.json` under `docs/bpmn/<spec-slug>/`, exception paths and a traceability table (or `None: <why>`), per `references/bpmn.md`
- [ ] The human has reviewed and approved the spec
- [ ] The turn ended after saving the spec; approval came in a later turn
- [ ] Success criteria are specific and testable
- [ ] Boundaries (Always/Ask First/Never) are defined
- [ ] The spec is saved to a file in the repository
- [ ] Ideas cut from this version are captured under Out of Scope (Deferred), not silently dropped or silently included
- [ ] If this is a change to a shipped spec, it is a delta spec referencing the original, not a rewrite of it
- [ ] If the request bundles several independently testable capabilities, a capability map (module ids, dependency direction, build order) was approved before any module spec was written
- [ ] Every module spec traces to a module id in the approved map

Before a change is merged, confirm:

- [ ] `SDD-code-review-and-quality` was applied to the exact ref being merged
- [ ] The review was done by a fresh subagent or another model, or the PR says it was not independent
- [ ] Every Critical and required finding is fixed and re-reviewed; Optional and Nit findings are fixed or deferred
- [ ] The security axis went through `security-audit` where the change touches security-relevant code
- [ ] The Definition of Done holds
- [ ] The review summary is in the PR description and the human approved the merge
