import { test } from "node:test";
import assert from "node:assert/strict";
import type { GradedSubmission, LogDoc } from "./report";
import { EXCLUSIONS } from "./exclusions";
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

test("AI use after the pre-test: instruction or post-test, by the AI-use flags rule", () => {
  const at = (min: number) => new Date(Date.UTC(2026, 11, 6, 10, min)).toISOString();
  const ev = (id: string, event: string, scenario_id: string, data: Record<string, unknown> = {}, t = at(0)) =>
    ({ event, subject_id: id, scenario_id, timestamp: t, data }) as LogDoc;
  const enter = (id: string, path: string, min: number) => ev(id, "step_entered", "x", { path }, at(min));
  /** A full run: pre-survey 0–2, pre-test 2–10, instruction 10–30, post-test 30–40, post-survey 40–42. */
  const run = (id: string, arm: string, instruction = 20) => [
    ev(id, "screening_completed", "screening"),
    enter(id, "/survey/pre", 0),
    ev(id, "survey_completed", "pre"),
    enter(id, "/test/pretest", 2),
    ev(id, "test_completed", "pretest"),
    ev(id, "condition_assigned", "instruction", { condition: arm }),
    enter(id, arm === "lesson" ? "/lesson/1" : "/scenarios", 10),
    ev(id, arm === "lesson" ? "lesson_completed" : "grade_lines_completed", "x"),
    enter(id, "/test/posttest", 10 + instruction),
    ev(id, "test_completed", "posttest"),
    enter(id, "/survey/post", 20 + instruction),
    ev(id, "survey_completed", "post", {}, at(22 + instruction)),
  ];
  const outside = newLog({ pastes: 1, pasted_chars: 40, outside_pastes: 1, outside_pasted_chars: 40, typed_chars: 40, keypresses: 40, text: "z" });
  const excluded = EXCLUSIONS[0].id;
  const docs = [
    // Instruction only; the outside paste was deleted again (still flagged, as in AI-use flags).
    ...run("INSTR", "agent"),
    ks("INSTR", "5", "question:1:explanation", outside),
    // Post-test only.
    ...run("POST", "lesson"),
    ks("POST", "posttest", "posttest:3.2", outside),
    // Pre-test only: not listed (the gate handles it), and not in the baseline either way.
    ...run("PRE", "agent", 30),
    ks("PRE", "pretest", "pretest:2.2", outside),
    // Stopped: left out even though they pasted.
    ...run("STOP", "agent"),
    ks("STOP", "5", "q:1", outside),
    // Excluded: shown, marked.
    ...run(excluded, "agent"),
    ks(excluded, "5", "q:1", outside),
    ks(excluded, "posttest", "posttest:1", outside),
    // Clean agent completer.
    ...run("CLEAN", "agent", 10),
  ];
  // CLEAN gains 4 points; PRE has no grades, so it isn't in the average.
  const grade = (subjectId: string, testId: string, totalPoints: number) =>
    ({ submission: { subjectId, testId }, result: { totalPoints, totalMaxPoints: 21 } }) as unknown as GradedSubmission;
  const graded = [grade("CLEAN", "pretest", 5), grade("CLEAN", "posttest", 9)];
  const { rows, baseline } = buildAiPerformance(docs, graded, new Set(["STOP"]));
  assert.deepEqual(rows.map((r) => r.subjectId), [excluded, "INSTR", "POST"].sort());
  const byId = new Map(rows.map((r) => [r.subjectId, r]));
  assert.deepEqual(byId.get("INSTR")!.where.map((w) => w.section), ["instruction"]);
  assert.equal(byId.get("INSTR")!.where[0].oldRule, false, "new logs are flagged by the outside-paste rule");
  assert.deepEqual(byId.get("POST")!.where.map((w) => w.section), ["posttest"]);
  assert.deepEqual(byId.get(excluded)!.where.map((w) => w.section), ["instruction", "posttest"]);
  assert.equal(byId.get(excluded)!.excluded, EXCLUSIONS[0].category);
  assert.deepEqual(byId.get("INSTR")!.minutes, { pretest: 8, instruction: 20, posttest: 10, total: 42 });
  // Baseline: agent completers without AI use after the pre-test — CLEAN (10 min) and PRE (30 min).
  assert.equal(baseline.agent.n, 2);
  assert.equal(baseline.agent.instruction, 20);
  assert.deepEqual([baseline.agent.gain, baseline.agent.scored], [4, 1]);
  assert.equal(baseline.lesson, undefined, "the only control completer used AI");
});
