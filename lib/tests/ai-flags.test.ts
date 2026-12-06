import { test } from "node:test";
import assert from "node:assert/strict";
import type { LogDoc } from "./report";
import { instructionFlags, isAiFlag, keystrokeAnswers, sectionOf } from "./ai-check";
import { buildAiPerformance } from "./ai-performance";

const ks = (subject_id: string, step: string, qid: string, data: Record<string, unknown>) =>
  ({ event: "keystroke_log", subject_id, scenario_id: step, timestamp: "2026-12-06T10:00:00.000Z", data: { qid, ...data } }) as LogDoc;

/** New logs carry outside_pastes / typed_chars (from Dec 4). */
const newLog = (extra: Record<string, unknown>) => ({ outside_pastes: 0, outside_pasted_chars: 0, typed_chars: 0, ...extra });

test("instruction steps are recognised", () => {
  assert.equal(sectionOf("5"), "instruction");
  assert.equal(sectionOf("lesson-1"), "instruction");
  assert.equal(sectionOf("pretest"), "pretest");
});

test("new answers are flagged only for pasting from outside the page", () => {
  const [fromPage, outside, untyped] = keystrokeAnswers([
    ks("A", "5", "question:1:explanation", newLog({ keypresses: 10, pastes: 1, pasted_chars: 60, text: "x".repeat(70) })),
    ks("A", "5", "question:2:explanation", newLog({ keypresses: 10, pastes: 1, pasted_chars: 40, outside_pastes: 1, outside_pasted_chars: 40, text: "y".repeat(50) })),
    ks("A", "5", "discussion:Prof:crit#1", newLog({ keypresses: 2, text: "an answer that wasn't typed" })),
  ]);
  assert.equal(isAiFlag(fromPage), false, "pasting the problem statement is fine");
  assert.equal(isAiFlag(outside), true);
  assert.equal(isAiFlag(untyped), false, "untyped text alone isn't an AI-use flag on the dashboard");
});

test("the section lists completers' instruction answers only, excluded people only on request", () => {
  const answers = keystrokeAnswers([
    ks("A", "5", "q:1", newLog({ pastes: 1, pasted_chars: 40, outside_pastes: 1, outside_pasted_chars: 40, text: "z".repeat(40) })),
    ks("A", "posttest", "posttest:2.2", newLog({ pastes: 1, pasted_chars: 40, outside_pastes: 1, outside_pasted_chars: 40, text: "z".repeat(40) })),
    ks("X", "5", "q:1", newLog({ pastes: 1, pasted_chars: 40, outside_pastes: 1, outside_pasted_chars: 40, text: "z".repeat(40) })),
  ]);
  const scope = { completers: new Set(["A", "X"]), stopped: new Set<string>(), excludedIds: new Set(["X"]) };
  assert.deepEqual(instructionFlags(answers, scope).map((a) => `${a.subjectId} ${a.step}`), ["A 5"]);
  assert.deepEqual(
    instructionFlags(answers, { ...scope, excludedIds: new Set() }).map((a) => a.subjectId),
    ["A", "X"]
  );
});

test("AI use vs performance counts only outside pastes as evidence (new answers)", () => {
  const ev = (event: string, scenario_id: string, data: Record<string, unknown> = {}) =>
    ({ event, subject_id: "P", scenario_id, timestamp: "2026-12-06T09:00:00.000Z", data }) as LogDoc;
  const docs = [
    ev("screening_completed", "screening"),
    ev("survey_completed", "pre"),
    ev("test_completed", "pretest"),
    ev("condition_assigned", "instruction", { condition: "agent" }),
    ev("grade_lines_completed", "5"),
    ev("test_completed", "posttest"),
    ev("survey_completed", "post"),
    // Pasted 80 characters of the problem statement into a test answer: allowed.
    ks("P", "pretest", "pretest:2.2", newLog({ keypresses: 20, pastes: 1, pasted_chars: 80, text: "x".repeat(100) })),
    // Pasted 50 characters from outside into another, and kept them.
    ks("P", "posttest", "posttest:3.2", newLog({ keypresses: 10, pastes: 1, pasted_chars: 50, outside_pastes: 1, outside_pasted_chars: 50, text: "y".repeat(60) })),
  ];
  const [row] = buildAiPerformance(docs, []);
  assert.equal(row.testAnswersWithPaste, 1);
  assert.equal(row.testPastedChars, 50);
  assert.equal(row.totalPastedChars, 50);
  assert.equal(row.pastedThenDeleted, 0);
});
