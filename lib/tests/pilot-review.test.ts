import { test } from "node:test";
import assert from "node:assert/strict";
import type { LogDoc } from "./report";
import { dropExcluded, EXCLUSIONS, exclusionFor } from "./exclusions";
import { buildAiPerformance } from "./ai-performance";
import { buildChatAnalysis } from "./chat-analysis";

const ev = (subject_id: string, event: string, scenario_id: string, data: Record<string, unknown> = {}, timestamp = "2026-11-24T10:00:00.000Z") =>
  ({ event, subject_id, scenario_id, timestamp, data }) as LogDoc;

/** Every step of a full run, so the subject counts as a completer. */
const fullRun = (id: string, arm: string) => [
  ev(id, "screening_completed", "screening"),
  ev(id, "survey_completed", "pre"),
  ev(id, "test_completed", "pretest"),
  ev(id, "condition_assigned", "instruction", { condition: arm }),
  ev(id, arm === "lesson" ? "lesson_completed" : "grade_lines_completed", "x"),
  ev(id, "test_completed", "posttest"),
  ev(id, "survey_completed", "post"),
];

test("excluded participants are dropped from the analysis, nobody else", () => {
  const excluded = EXCLUSIONS[0].id;
  const docs = [ev(excluded, "form_assigned", "screening"), ev("KEEP", "form_assigned", "screening")];
  assert.deepEqual(dropExcluded(docs).map((d) => d.subject_id), ["KEEP"]);
  assert.equal(exclusionFor(excluded)?.category, EXCLUSIONS[0].category);
  assert.equal(exclusionFor("KEEP"), null);
});

test("AI evidence counts only pasted text that stayed in the answer", () => {
  const ks = (id: string, qid: string, step: string, data: Record<string, unknown>) =>
    ev(id, "keystroke_log", step, { qid, ...data });
  const docs = [
    ...fullRun("P", "agent"),
    // Kept: 120 pasted characters, final answer far longer than what was typed.
    ks("P", "pretest:2.2", "pretest", { keypresses: 5, pastes: 1, pasted_chars: 120, text: "x".repeat(118) }),
    // Deleted again: 186 pasted, but a 7-character typed answer is all that's left.
    ks("P", "question:1:explanation", "5", { keypresses: 30, pastes: 2, pasted_chars: 186, text: "y - x 2" }),
    // Chat reply missing its last key (tracker bug): tolerated, not a flag.
    ks("P", "discussion:Prof:crit#1", "5", { keypresses: 1, pastes: 0, text: "ok" }),
    // Chat reply with far more characters than keys and no paste: counted.
    ks("P", "discussion:Prof:crit#2", "5", { keypresses: 2, pastes: 0, text: "the derivative is here" }),
  ];
  const [row] = buildAiPerformance(docs, []);
  assert.equal(row.testAnswersWithPaste, 1);
  assert.equal(row.testPastedChars, 120);
  assert.equal(row.pastedThenDeleted, 1);
  assert.equal(row.chatShortFlags, 1);
  assert.equal(row.totalPastedChars, 306);
});

test("chat analysis: wrong moves, first-try rate, judgments, replies and next-move credit", () => {
  const t = (s: number) => new Date(Date.UTC(2026, 10, 24, 10, 0, s)).toISOString();
  const base = { answer_id: "a", criterion_id: "derivative" };
  const act = (correct: boolean, s: number) =>
    ev("A", "grade_lines_placement_feedback_transition", "5", { ...base, event: { type: "ACT", action: "placement", correct } }, t(s));
  const msg = (role: string, text: string, s: number, extra: Record<string, unknown> = {}) =>
    ev("A", "grade_lines_feedback_message", "5", { ...base, kind: "placement", role, text, ...extra }, t(s));
  const docs = [
    ...fullRun("A", "agent"),
    ev("A", "grade_lines_criterion_graded", "5", { ...base, criterion_label: "Computes the derivative" }, t(0)),
    act(false, 1),
    msg("professor", "Why step 1?", 2, { feedback_type: "probe", filled_by: "code" }),
    msg("user", "because it differentiates", 12),
    ev("A", "grade_lines_feedback_diagnosis", "5", { ...base, kind: "placement", sufficient: false }, t(13)),
    msg("professor", "Look again at step 2.", 14, { feedback_type: "insufficient", filled_by: "llm" }),
    act(true, 30),
  ];
  const chat = buildChatAnalysis(docs);
  const [c] = chat.struggle;
  assert.equal(c.label, "Computes the derivative");
  assert.deepEqual([c.moves, c.wrong, c.firstTryRight, c.threads, c.insufficient, c.judged], [2, 1, 0, 1, 1, 1]);
  const [e] = chat.engagement;
  assert.deepEqual([e.typedReplies, e.quickReplies, e.medianReplyChars, e.medianReplySeconds], [1, 0, 25, 10]);
  // Both AI lines preceded the (right) second move.
  const probe = chat.feedback.find((f) => f.type === "probe")!;
  const insufficient = chat.feedback.find((f) => f.type === "insufficient")!;
  assert.deepEqual([probe.source, probe.followedByMove, probe.nextRight], ["template", 1, 1]);
  assert.deepEqual([insufficient.source, insufficient.followedByMove, insufficient.nextRight], ["model", 1, 1]);
});

test("one extra character is tolerated (tracker misses the last key); two is a flag", async () => {
  const { buildAiCheck } = await import("./ai-check");
  const box = (qid: string, keypresses: number, text: string) =>
    ev("S", "keystroke_log", "5", { qid, keypresses, pastes: 0, text });
  const check = buildAiCheck([
    box("discussion:Prof:crit", 1, "ok"), // 2 chars, 1 key: the glitch
    box("discussion:Prof:crit#1", 7, "because"), // exact
    box("pretest:2.2", 3, "hello"), // 5 chars, 3 keys: flagged
  ]);
  assert.deepEqual(check.flagged.map((a) => a.qid), ["pretest:2.2"]);
});

test("explanation reply types follow the keyword rules (first match wins)", async () => {
  const { replyType } = await import("./chat-analysis");
  assert.equal(replyType("I'm not sure."), "didnt-know");
  assert.equal(replyType("Honestly, I was simply guessing."), "didnt-know");
  assert.equal(replyType("All the other answers were wrong. I just took a gamble."), "didnt-know");
  // Trusting the AI student wins over "not sure" when both appear.
  assert.equal(replyType("I'm not entirely sure. I assume they answered correctly."), "assumed-correct");
  assert.equal(replyType("It is the correct answer."), "assumed-correct");
  assert.equal(replyType("I made a mistake and placed it in the wrong section."), "owned-mistake");
  assert.equal(replyType("It correctly assesses the critical value of x"), "reasoning");
  assert.equal(replyType("I thought this was the derivative,"), "reasoning");
});
