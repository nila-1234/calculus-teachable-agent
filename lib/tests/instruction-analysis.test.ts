import { test } from "node:test";
import assert from "node:assert/strict";
import type { LogDoc } from "./report";
import { buildFlowSummary } from "./flow";
import { buildChatAnalysis } from "./chat-analysis";
import { buildStep1Analysis } from "./question-analysis";
import { buildInstructionAnalysis, chatKey } from "./instruction-analysis";

let s = 0;
const ev = (subject_id: string, event: string, scenario_id: string, data: Record<string, unknown> = {}) =>
  ({ event, subject_id, scenario_id, timestamp: new Date(Date.UTC(2026, 11, 6, 10, 0, s++)).toISOString(), data }) as LogDoc;

const start = (id: string, arm: string) => [
  ev(id, "screening_completed", "screening"),
  ev(id, "survey_completed", "pre"),
  ev(id, "test_completed", "pretest"),
  ev(id, "condition_assigned", "instruction", { condition: arm }),
];
const end = (id: string) => [ev(id, "test_completed", "posttest"), ev(id, "survey_completed", "post")];

const Q_CHOICE = "7d167047-33bf-4fff-84ac-3a8441efecfd"; // lesson 1, choice, no hints
const Q_SHORT = "f87cc85a-96fa-449c-bbae-c429a0d18562"; // lesson 1, short answer, 2 hints

const g = (event: string, data: Record<string, unknown>) =>
  ev("A", event, "5", { answer_id: "answer-a", criterion_id: "derivative", ...data });

const docs: LogDoc[] = [
  // Agent: rubric wrong on first submit (included the graph check), then right.
  ...start("A", "agent"),
  ev("A", "rubric_submitted", "5", {
    decisions: { derivative: "include", "graph-check": "include" },
    is_perfect: false,
  }),
  ev("A", "rubric_submitted", "5", { decisions: { derivative: "include", "graph-check": "exclude" }, is_perfect: true }),
  // Step 3: first placement wrong, questioned, explanation insufficient, then answer shown.
  g("grade_lines_criterion_graded", { criterion_label: "Correctly computes the derivative", answer_title: "Alex" }),
  g("grade_lines_placement_feedback_transition", { event: { type: "ACT", correct: false } }),
  g("grade_lines_feedback_message", { kind: "placement", role: "assistant", text: "Why there?", feedback_type: "probe" }),
  g("grade_lines_feedback_message", { kind: "placement", role: "user", text: "it looked right" }),
  g("grade_lines_feedback_diagnosis", { kind: "placement", sufficient: false }),
  g("grade_lines_feedback_message", { kind: "placement", role: "assistant", text: "It goes on step 2.", feedback_type: "insufficient_2nd" }),
  ev("A", "grade_lines_completed", "5"),
  ...end("A"),
  // Control: choice right first try; short answer wrong, hint, then right.
  ...start("L", "lesson"),
  ev("L", "lesson_started", "lesson-1"),
  ev("L", "lesson_item_attempted", "lesson-1", { item_id: Q_CHOICE, kind: "choice", response: "c1", is_correct: true, attempt: 1 }),
  ev("L", "lesson_item_attempted", "lesson-1", { item_id: Q_SHORT, kind: "short", response: "12", is_correct: false, attempt: 1 }),
  ev("L", "lesson_hint_shown", "lesson-1", { item_id: Q_SHORT, hint_index: 1 }),
  ev("L", "lesson_item_attempted", "lesson-1", { item_id: Q_SHORT, kind: "short", response: "20", is_correct: true, attempt: 2 }),
  ev("L", "lesson_completed", "lesson-1", { seconds: 300 }),
  ...end("L"),
];

const build = () => {
  const chat = buildChatAnalysis(docs);
  return buildInstructionAnalysis({
    docs,
    flow: buildFlowSummary(docs),
    step1: buildStep1Analysis(docs),
    chat,
    chatCodes: { [chatKey(chat.explanations[0])]: "off-topic" },
  });
};

test("agent: rubric criteria decided right on the first submit", () => {
  const { rubric } = build().agent;
  assert.equal(rubric.submitsPerPerson, 2);
  assert.equal(rubric.perfectFirst, 0);
  assert.equal(rubric.rows.find((r) => r.criterionId === "derivative")?.rightFirst, 1);
  assert.equal(rubric.rows.find((r) => r.criterionId === "graph-check")?.rightFirst, 0);
});

test("agent: hard spots per AI student × criterion, and coded chat explanations", () => {
  const a = build().agent;
  assert.deepEqual(
    a.hardSpots.map((h) => [h.answer, h.criterionId, h.decision, h.n, h.wrongFirst, h.questioned, h.insufficient, h.revealed, h.helped]),
    [["Alex", "derivative", "placement", 1, 1, 1, 1, 1, 1]]
  );
  const alex = a.aiStudents.find((x) => x.answer === "Alex")!;
  assert.deepEqual([alex.failsCriteria, alex.decisions, alex.rightFirst, alex.questioned], [0, 1, 0, 1]);
  assert.equal(alex.hardest[0].criterionId, "derivative");
  assert.equal(a.aiStudents.find((x) => x.answer === "Charlie")!.decisions, 0);
  assert.equal(a.chatExplanations.length, 1);
  assert.equal(a.chatExplanations[0].reply, "it looked right");
  assert.equal(a.chatExplanations[0].category, "off-topic");
});

test("control: per question accuracy, tries, hints and answers; hint helped", () => {
  const c = build().control;
  assert.equal(c.participants, 1);
  const choice = c.questions.find((q) => q.itemId === Q_CHOICE)!;
  const short = c.questions.find((q) => q.itemId === Q_SHORT)!;
  assert.deepEqual([choice.kind, choice.rightFirst, choice.hintShare], ["choice", 1, null]);
  assert.deepEqual([short.kind, short.rightFirst, short.meanTries, short.hintShare], ["short", 0, 2, 1]);
  assert.deepEqual(short.topWrong, { response: "12", correct: false, n: 1 });
  assert.equal(c.rightFirst, 0.5);
  assert.equal(c.hintShare, 1);
  assert.equal(c.rightAfterHint, 1);
});

test("at a glance: both arms side by side", () => {
  const { glance } = build();
  assert.equal(glance.agent.rightFirst, 0);
  assert.equal(glance.agent.helpUsed, 1);
  assert.equal(glance.control.rightFirst, 0.5);
});
