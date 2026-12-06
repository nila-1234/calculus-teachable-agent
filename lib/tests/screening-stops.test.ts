import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScreeningOutcomes } from "./screening-outcomes";
import type { LogDoc } from "./report";

let t = 0;
const ev = (subject: string, event: string, scenario: string, data: Record<string, unknown> = {}): LogDoc =>
  ({
    subject_id: subject,
    event,
    scenario_id: scenario,
    timestamp: new Date(Date.UTC(2026, 11, 5, 12, 0, t++)).toISOString(),
    data,
  }) as LogDoc;
const eligible = (s: string) => ev(s, "screening_completed", "screening", { eligible: true, failed_items: [], reasons: [] });
const pretestDone = (s: string) => ev(s, "test_completed", "pretest", {});

const docs: LogDoc[] = [
  // Screened out at the screener for an outside paste in Q5 (and LaTeX).
  ev("out", "screening_completed", "screening", {
    eligible: false,
    failed_items: ["q1a"],
    reasons: ["q1a: 134 characters pasted from outside the page; AI-style formatting (LaTeX) (possible AI use)"],
  }),
  // Stopped at the pre-test for AI use.
  eligible("ai"),
  pretestDone("ai"),
  ev("ai", "pretest_gate", "pretest", {
    passed: false,
    ai_use: true,
    low_effort: false,
    too_advanced: false,
    reasons: ["pretest:3.2: 126 characters pasted from outside the page"],
    ai_fields: [{ qid: "pretest:3.2", insertedChars: 126, outsidePastes: 1, outsidePastedChars: 126, untypedChars: 0 }],
    minutes: 5.2,
    written_avg_chars: 90,
  }),
  // Stopped for already knowing the material.
  eligible("pro"),
  pretestDone("pro"),
  ev("pro", "pretest_gate", "pretest", {
    passed: false,
    ai_use: false,
    low_effort: false,
    too_advanced: true,
    reasons: ["already knows the material: 20/21 (95%) on the pre-test"],
    ai_fields: [],
    score_points: 20,
    score_max: 21,
  }),
  // Passed the pre-test, then left during instruction and came back.
  eligible("left"),
  pretestDone("left"),
  ev("left", "pretest_gate", "pretest", { passed: true, ai_use: false, low_effort: false, too_advanced: false }),
  ev("left", "condition_assigned", "instruction", { condition: "agent" }),
  ev("left", "sitting_broken", "study", { detected: "new tab", reasons: ["left the study and came back (new tab)"] }),
  // Passed everything.
  eligible("ok"),
  pretestDone("ok"),
  ev("ok", "pretest_gate", "pretest", { passed: true }),
];

test("stops after the screener are counted by kind, with their details", () => {
  const o = buildScreeningOutcomes(docs);
  assert.equal(o.eligible, 4);
  assert.equal(o.stopped, 3);
  assert.deepEqual(
    Object.fromEntries(o.byStop.map((b) => [b.kind, b.n])),
    { "ai-use": 1, "low-effort": 0, "too-advanced": 1, "left-and-returned": 1 }
  );
  const by = (id: string) => o.people.find((p) => p.subjectId === id)!;
  assert.deepEqual(by("ai").stop?.aiFields[0], {
    qid: "pretest:3.2",
    outsidePastedChars: 126,
    insertedChars: 126,
    untypedChars: 0,
  });
  assert.equal(by("ai").stop?.stage, "Pre-test done");
  assert.deepEqual([by("pro").stop?.scorePoints, by("pro").stop?.scoreMax], [20, 21]);
  assert.equal(by("left").stop?.stage, "Instruction started");
  assert.equal(by("left").stop?.detected, "new tab");
  assert.equal(by("ok").stop, null);
});

test("the screener's exact Q5 AI flags are kept", () => {
  const o = buildScreeningOutcomes(docs);
  assert.deepEqual(o.people.find((p) => p.subjectId === "out")!.q5AiFlags, [
    "134 characters pasted from outside the page",
    "AI-style formatting (LaTeX)",
  ]);
});
