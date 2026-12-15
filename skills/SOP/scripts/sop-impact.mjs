// sop-impact: what changed between the model snapshot stored in process.json and the current model,
// and which SOP sections, facts and questions the changes touch.
// Contract: spec/SPEC-sop-sync.md, section "Скрипт `sop-impact`"; snapshot format: skills/SOP/references/process-spec.md.
// Report lines name ids, field and part names, types, section numbers, fact and question ids and statuses only:
// labels and texts of the model and process.json are untrusted data and never reach the output.

// SOP sections a change touches. Element kinds (task, gateway, boundary, start, end, data) apply to an added
// or removed element and to its label and type; the other keys are snapshot fields and parts.
export const SECTIONS = {
  task: [8, 12],
  lane: [5, 8, 12],
  previous: [8],
  container: [8],
  gateway: [8, 9],
  boundary: [10],
  timer: [10, 12],
  start: [6],
  end: [11],
  data_inputs: [7, 8],
  data_outputs: [8, 11],
  data: [7, 8],
  branches: [8, 9],
  event: [10],
  attached_to: [10],
  cancel_activity: [10],
  next: [10],
  pool: [1],
  lanes: [5],
  participants: [5],
  message_in: [7],
  message_out: [11],
};

// Sections a level 1 SOP does not have (sop-template.md, "Уровни документирования").
const NOT_ON_LEVEL_1 = new Set([3, 4, 6, 10, 12, 13, 14]);

// Drops the sections the documentation level has no place for. With nothing left the change is still
// reviewed in section 8, the operations of the process.
export function filterLevel(sections, level) {
  const kept = level === 1 ? sections.filter((section) => !NOT_ON_LEVEL_1.has(section)) : [...sections];
  return kept.length ? kept : [8];
}
