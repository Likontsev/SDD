# Diagrams in Specifications

Every spec carries a `## Diagrams` section: a set of small, focused diagrams that let a human see what the module consists of, how it works, and what it talks to, without reading the whole text. Many small diagrams beat one big one.

This reference collects established industry practice. It is the canonical source for the diagram requirements in `SDD`; if the two ever diverge, this file wins.

These are the technical views. The business view - roles, handoffs, waiting, deadlines and business outcomes - is BPMN, in the spec's next section `## Business Processes (BPMN)`, drawn with the `bpmn` MCP server; see `bpmn.md`. A decision `flowchart` here explains one rule inside the code; it does not replace a BPMN model of the process around it.

## Sources of the practice

- **C4 model** (Simon Brown, c4model.com) - hierarchical views of software architecture: System Context, Container, Component, Code. Each level zooms into one element of the level above. Diagrams are notation-independent but always have a title, a key, and labelled elements and relationships.
- **arc42** (Gernot Starke, Peter Hruschka, arc42.org) - the template for architecture documentation. Its three core views map directly onto spec diagrams: *building block view* (static structure), *runtime view* (scenarios), *deployment view* (infrastructure).
- **ISO/IEC/IEEE 42010** (Architecture description) - architecture is described through *views*, each governed by a *viewpoint* that addresses the concerns of specific stakeholders. One diagram answers one question for one audience.
- **4+1 view model** (Philippe Kruchten) - logical, process, development and physical views, tied together by scenarios. Scenarios (sequence diagrams) are the "+1" that validates the other views.
- **UML 2** - the shared vocabulary for sequence diagrams (interactions over time) and state machine diagrams (lifecycle of one entity).
- **Data flow diagrams with trust boundaries** - the basis of threat modelling (Microsoft STRIDE, OWASP Threat Modeling). Show where data crosses a trust boundary; every crossing is a place to validate input and check authorisation.
- **Architecture Decision Records** (Michael Nygard) - a decision is recorded with its context and consequences; a diagram of the options and the chosen path makes the trade-off visible.
- **Diagrams as code** - Mermaid, PlantUML, Structurizr DSL. Diagrams live in the repository next to the spec, are reviewed in pull requests and change together with the code.

## What a spec must contain

The set depends on what the module is. Pick every view that applies; a module that has a lifecycle gets a state diagram, a module that crosses a trust boundary gets a data flow diagram, and so on.

| View | Question it answers | Notation | Required when |
|---|---|---|---|
| **Context** (C4 level 1) | Who uses the module and which external systems does it touch? | `flowchart` | Always, one per module |
| **Container / deployment** (C4 level 2, arc42 deployment view) | Which processes, services, databases, queues and hosts are involved, and how do they connect? | `flowchart` with subgraphs per host or network | The module adds or changes a service, a store, a network or a host |
| **Component** (C4 level 3, arc42 building block view) | What are the parts inside the module and their responsibilities? | `flowchart` | The module has more than two internal parts |
| **Data model** | Which tables or entities exist and how are they related? | `erDiagram` | The module adds or changes persistent data |
| **Runtime / scenario** (arc42 runtime view, UML sequence) | What happens step by step in each key scenario, including error and fallback paths? | `sequenceDiagram` | Always: one per key scenario (happy path plus the important failures) |
| **State machine** (UML state) | What states can an entity be in and what moves it between them? | `stateDiagram-v2` | Any entity with a status or lifecycle |
| **Decision / flow** | How is a choice made (rules, priorities, fallbacks)? | `flowchart` with diamond nodes | Any non-trivial rule, priority order or fallback |
| **Data flow with trust boundaries** (DFD) | Where does untrusted input enter, where do secrets and personal data travel, where are the checks? | `flowchart` with subgraphs as trust zones | The module handles untrusted input, authentication, personal data, secrets or money |
| **Access / roles** | Which role may do what? | `flowchart` or a table plus diagram | The module adds or changes permissions |
| **Module dependencies** | Which modules does this one depend on and which depend on it? | `flowchart` | Capability maps (Phase 0) and any module with cross-module contracts |

A delta spec draws only the views that change, and marks what is new (for example with a `classDef` style or a note "new in this change").

## Rules for each diagram

1. **One question per diagram.** If a diagram needs two titles, it is two diagrams.
2. **Small.** Aim for 5-12 elements, never more than about 15 (the C4 guidance: if it does not fit, zoom in at the next level or split by scenario). Split by host, by scenario or by sub-component rather than shrinking the text.
3. **One level of abstraction.** Do not mix hosts with functions, or services with SQL tables, in one picture.
4. **Title and caption.** A `###` heading names the view; one or two sentences under the diagram say what it shows, the scope, and what to look at.
5. **Label every element and every arrow.** An unlabelled arrow is ambiguous. Arrows carry the verb or the protocol: "HTTPS POST /hook", "reads", "writes in the same transaction", "every minute".
6. **Show direction and kind of interaction.** Solid arrow for a synchronous call, dotted for asynchronous or eventual, thick for the main path. Say which is which in the caption when it matters.
7. **Draw the failure paths.** Fallbacks, retries, timeouts and "what if the dependency is down" are where specs and code most often disagree.
8. **Key or legend** whenever colours, line styles or shapes carry meaning.
9. **Real names.** Use the names from the code: services, tables, commands, roles, events. A reader must be able to search the code for every label.
10. **No secrets, no personal data.** Placeholders only: `pk_...`, "caller number", `example.test`.
11. **Verified against the code.** For an existing module, draw from the code, not from memory. If the code and the spec disagree, draw the code and write the discrepancy under the diagram; then fix one or the other.

## Notation: Mermaid by default

Mermaid renders on GitHub, GitLab and most Markdown viewers, needs no build step and keeps diagrams reviewable as text. Use PlantUML or Structurizr DSL only if the project already does.

Diagram type by view:

- `flowchart LR` or `flowchart TD` - context, containers, components, decisions, data flow; `subgraph` for hosts, networks and trust zones.
- `sequenceDiagram` - scenarios; use `alt`, `opt`, `loop`, `par` for branches, optional steps, retries and parallel work; `Note over` for invariants.
- `stateDiagram-v2` - lifecycles; label transitions with the event or command that causes them.
- `erDiagram` - tables and relationships with cardinality.

Syntax that survives rendering:

- Node ids are ASCII without spaces; text goes in quotes: `api["api (HTTP)"]`.
- Quote any label that contains spaces, brackets, colons, slashes or non-ASCII letters.
- Avoid bare `;`, `#`, `|`, `{`, `}` inside labels; quote the label instead.
- Sequence participants: `participant api as api (HTTP)` - no quotes, Mermaid takes the rest of the line after `as` literally and would draw the quotes; state names keep them: `state "Waiting for approval" as pending`.
- Arrow labels: `a -->|"HTTPS POST /hook"| b`.
- Keep line breaks inside a label to `<br/>`.

Minimal examples:

````markdown
### Context
```mermaid
flowchart LR
  visitor["Site visitor"] -->|"opens page"| site["Client site with widget.js"]
  site -->|"HTTPS: get number"| api["api"]
  api -->|"lease, 30 min"| pg[("Postgres")]
  operator["Telecom operator"] -->|"SIP call"| pbx["Asterisk"]
```
The widget asks `api` for a number; calls arrive from the operator at Asterisk.

### Delivery states
```mermaid
stateDiagram-v2
  state "Pending" as pending
  state "Delivered" as delivered
  state "Failed" as failed
  [*] --> pending
  pending --> delivered: "2xx from receiver"
  pending --> pending: "error, retry with backoff"
  pending --> failed: "retries exhausted"
```
A delivery retries until the receiver answers 2xx or the retry budget runs out.
````

## Where diagrams live

- In the spec, in a `## Diagrams` section near the end (after Success Criteria, followed by `## Business Processes (BPMN)` and then Out of Scope), with a short index of the views at its top.
- A project-wide overview (`docs/architecture.md` or equivalent) holds the cross-module views: deployment of all hosts, the main end-to-end flows, the module dependency graph. Module specs link to it instead of redrawing it.
- The capability map (Phase 0) includes the module dependency graph.

## Keeping diagrams alive

- A change to behaviour, data, deployment or permissions updates the affected diagrams in the same change. Reviewers check the diagrams against the diff.
- A delta spec carries its own diagrams of the change; when the delta ships, the original spec's diagrams are updated (per "Keeping the Spec Alive").
- An out-of-date diagram is a defect: fix it or delete it. A wrong diagram is worse than none.

## Review checklist

- [ ] Every applicable view from the table is present.
- [ ] Each diagram answers one question, has a title and a caption, and stays under about 15 elements.
- [ ] Elements and arrows are labelled with real names from the code.
- [ ] Failure, retry and fallback paths are drawn for every key scenario.
- [ ] Trust boundaries are shown wherever untrusted input, secrets, personal data or money cross them.
- [ ] Diagrams match the code (or the discrepancy is written under the diagram).
- [ ] No secrets or personal data; the Mermaid renders.
