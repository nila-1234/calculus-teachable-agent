import { test } from "node:test";
import assert from "node:assert/strict";
import type { LogDoc } from "./report";
import { buildPosttestEffort } from "./posttest-effort";

const at = (min: number) => new Date(Date.UTC(2026, 11, 7, 10, 0) + min * 60000).toISOString();
const ev = (id: string, event: string, scenario_id: string, data: Record<string, unknown> = {}, min = 0) =>
  ({ event, subject_id: id, scenario_id, session_id: id, timestamp: at(min), data }) as LogDoc;

/** A full run whose post-test page lasts `postMin` minutes, with written answers of the given lengths. */
const run = (id: string, postMin: number, chars: [number, number, number]) => [
  ev(id, "screening_completed", "screening"),
  ev(id, "survey_completed", "pre"),
  ev(id, "test_completed", "pretest", { answers: { "1b": { text: "x" } } }),
  ev(id, "condition_assigned", "instruction", { condition: "lesson" }),
  ev(id, "lesson_completed", "lesson-2"),
  ev(id, "step_entered", "posttest", { path: "/test/posttest" }, 10),
  ev(id, "step_entered", "post", { path: "/survey/post" }, 10 + postMin),
  ev(id, "test_completed", "posttest", {
    answers: {
      "2.1": { explanation: "a".repeat(chars[0]) },
      "2.2": { text: "b".repeat(chars[1]) },
      "3.2": { text: "c".repeat(chars[2]) },
    },
  }, 10 + postMin),
  ev(id, "survey_completed", "post", {}, 12 + postMin),
];

test("post-test effort: flagged only when fast AND explanations are short", () => {
  const docs = [
    ...run("RUSHED", 3, [10, 5, 0]), // 3 min, avg 5 chars → flagged
    ...run("FAST_BUT_WRITTEN", 3, [60, 40, 50]), // fast, but explanations written
    ...run("SLOW_SHORT", 12, [5, 5, 5]), // short, but took time
    ...run("STOPPED", 2, [0, 0, 0]),
  ];
  const r = buildPosttestEffort(docs, new Set(["STOPPED"]));
  assert.deepEqual(r.flagged.map((f) => f.subjectId), ["RUSHED"]);
  assert.equal(r.flagged[0].minutes, 3);
  assert.equal(r.flagged[0].avgChars, 5);
  assert.equal(r.checked, 3);
  assert.deepEqual([r.maxMinutes, r.minAvgChars], [5, 30]);
});
