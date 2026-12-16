import { test } from "node:test";
import assert from "node:assert/strict";
import { applyScoreCeiling, evaluatePretestGate } from "./pretest-gate";
import type { FieldTyping } from "@/lib/keystroke-store";
import type { TestAnswers } from "./types";

/** A box that was typed in full: one key per character. */
const typed = (chars: number, extra: Partial<FieldTyping> = {}): FieldTyping => ({
  keypresses: chars,
  pastes: 0,
  drops: 0,
  pastedChars: 0,
  droppedChars: 0,
  keypadChars: 0,
  chars,
  ...extra,
});

const written = (n: number): TestAnswers => ({
  "2.1": { choiceId: "C", explanation: "x".repeat(n) },
  "2.2": { text: "y".repeat(n) },
  "3.2": { text: "z".repeat(n) },
});

test("a typed, thoughtful pre-test passes", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    fields: { "pretest:2.2": typed(120), "pretest:3.2": typed(120), "pretest:1b": typed(6) },
    minutes: 18,
  });
  assert.equal(gate.pass, true);
  assert.deepEqual(gate.reasons, []);
});

test("low effort alone is fine: fast but written, or short but slow", () => {
  assert.equal(evaluatePretestGate({ answers: written(60), fields: {}, minutes: 3 }).pass, true);
  assert.equal(evaluatePretestGate({ answers: written(10), fields: {}, minutes: 12 }).pass, true);
});

test("fast AND short explanations ends the study (the pilot's minimal-effort run)", () => {
  const gate = evaluatePretestGate({ answers: written(18), fields: {}, minutes: 0.9 });
  assert.equal(gate.pass, false);
  assert.equal(gate.lowEffort, true);
  assert.equal(gate.aiUse, false);
  assert.match(gate.reasons[0], /minimal effort: 0\.9 minutes/);
});

test("the effort rule needs a start time; an unknown time never stops anyone", () => {
  assert.equal(evaluatePretestGate({ answers: written(0), fields: {}, minutes: null }).pass, true);
});

test("the effort average counts only the three written explanations", () => {
  const answers: TestAnswers = { ...written(30), "1b": { text: "" }, "2.3": { matches: {} } };
  assert.equal(evaluatePretestGate({ answers, fields: {}, minutes: 1 }).lowEffort, false);
  assert.equal(evaluatePretestGate({ answers: written(29), fields: {}, minutes: 1 }).lowEffort, true);
});

test("old counts: 20+ pasted characters end the study, even if deleted afterwards", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    // Pasted 186, deleted it, then typed 7: still stopped (screener rule).
    fields: { "pretest:2.2": typed(7, { pastes: 1, pastedChars: 186 }) },
    minutes: 20,
  });
  assert.equal(gate.pass, false);
  assert.equal(gate.aiUse, true);
  assert.deepEqual(gate.aiFields, [
    { qid: "pretest:2.2", insertedChars: 186, outsidePastes: 1, outsidePastedChars: 186, untypedChars: 0 },
  ]);
});

test("a short paste (under 20 characters) is fine", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    fields: { "pretest:1b": typed(25, { keypresses: 6, pastes: 1, pastedChars: 19 }) },
    minutes: 20,
  });
  assert.equal(gate.pass, true);
});

test("dropped text counts like pasted text", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    fields: { "pretest:3.2": typed(150, { keypresses: 120, drops: 1, droppedChars: 30 }) },
    minutes: 20,
  });
  assert.equal(gate.aiUse, true);
});

test("20+ characters that weren't typed, pasted or keypad-entered end the study", () => {
  const untyped = { "pretest:3.2": typed(140, { keypresses: 120 }) }; // 20 unexplained
  assert.equal(evaluatePretestGate({ answers: written(120), fields: untyped, minutes: 20 }).aiUse, true);
  const nearly = { "pretest:3.2": typed(139, { keypresses: 120 }) }; // 19
  assert.equal(evaluatePretestGate({ answers: written(120), fields: nearly, minutes: 20 }).aiUse, false);
  const keypad = { "pretest:1b": typed(30, { keypresses: 5, keypadChars: 25 }) };
  assert.equal(evaluatePretestGate({ answers: written(120), fields: keypad, minutes: 20 }).aiUse, false);
});

// ── The outside-the-page paste rule (2026-12-04) ──────────────────────────────
// Counts from the current tracker carry outsidePastes; the rules above are the
// old 20-character rule, still used for counts saved before the change.

/** Typed in full, recorded by the current tracker. */
const typedNow = (chars: number, extra: Partial<FieldTyping> = {}): FieldTyping =>
  typed(chars, { outsidePastes: 0, outsidePastedChars: 0, typedChars: 0, ...extra });

test("pasting from the page (problem statement, own answer) is fine, at any length", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    fields: { "pretest:3.2": typedNow(260, { keypresses: 60, pastes: 2, pastedChars: 200 }) },
    minutes: 20,
  });
  assert.equal(gate.pass, true, gate.reasons.join("; "));
});

test("a paste of 4+ characters from outside the page ends the study, even if deleted", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    fields: {
      "pretest:2.2": typedNow(7, { pastes: 1, pastedChars: 4, outsidePastes: 1, outsidePastedChars: 4 }),
    },
    minutes: 20,
  });
  assert.equal(gate.aiUse, true);
  assert.match(gate.reasons[0], /4 characters pasted from outside the page/);
  assert.deepEqual(gate.aiFields[0], {
    qid: "pretest:2.2",
    insertedChars: 4,
    outsidePastes: 1,
    outsidePastedChars: 4,
    untypedChars: 0,
  });
});

test("a tiny outside paste (3 characters or fewer) is not counted as outside", () => {
  // The tracker doesn't count pastes of ≤3 characters as outside pastes.
  const gate = evaluatePretestGate({
    answers: written(120),
    fields: { "pretest:1b": typedNow(9, { keypresses: 6, pastes: 1, pastedChars: 3 }) },
    minutes: 20,
  });
  assert.equal(gate.pass, true);
});

test("more than 3 untyped characters end the study; phone typing and autocorrect count as typed", () => {
  const four = { "pretest:3.2": typedNow(124, { keypresses: 120 }) };
  assert.equal(evaluatePretestGate({ answers: written(120), fields: four, minutes: 20 }).aiUse, true);
  const three = { "pretest:3.2": typedNow(123, { keypresses: 120 }) };
  assert.equal(evaluatePretestGate({ answers: written(120), fields: three, minutes: 20 }).aiUse, false);
  const phone = { "pretest:3.2": typedNow(130, { keypresses: 10, typedChars: 130 }) };
  assert.equal(evaluatePretestGate({ answers: written(120), fields: phone, minutes: 20 }).aiUse, false);
});

// ── The score check (2026-12-04) ──────────────────────────────────────────────
const passed = () => evaluatePretestGate({ answers: written(120), fields: {}, minutes: 20 });

test("90% or more on the pre-test ends the study; just under continues", () => {
  const at90 = applyScoreCeiling(passed(), { status: "graded", points: 18, maxPoints: 20, attempts: 1 });
  assert.equal(at90.pass, false);
  assert.equal(at90.tooAdvanced, true);
  assert.match(at90.reasons.join(" "), /18\/20 \(90%\)/);
  const under = applyScoreCeiling(passed(), { status: "graded", points: 17.9, maxPoints: 20, attempts: 1 });
  assert.equal(under.pass, true);
  assert.equal(under.tooAdvanced, false);
});

test("if grading failed, the participant is let through", () => {
  const out = applyScoreCeiling(passed(), { status: "error", error: "grading timed out" });
  assert.equal(out.pass, true);
  assert.equal(out.tooAdvanced, false);
});

test("the score check never overrides an AI-use or effort stop", () => {
  const stopped = evaluatePretestGate({ answers: written(18), fields: {}, minutes: 0.9 });
  const out = applyScoreCeiling(stopped, null);
  assert.equal(out.pass, false);
  assert.equal(out.lowEffort, true);
  assert.equal(out.tooAdvanced, false);
});

test("AI-style wording in a written answer ends the study, even if typed", () => {
  const answers = written(120);
  answers["2.2"] = { text: "**Step 1:** the derivative is \\(A'(x) = 60 - 4x\\), so $x = 15$." };
  const gate = evaluatePretestGate({ answers, fields: {}, minutes: 18 });
  assert.equal(gate.pass, false);
  assert.equal(gate.aiUse, true);
  assert.deepEqual(gate.aiWording, [{ qid: "Q2.2", markers: ["LaTeX", "markdown bold"] }]);
  assert.match(gate.reasons[0], /Q2\.2: AI-style wording/);
});

test("prices and plain math are not AI-style wording", () => {
  const answers = written(120);
  answers["3.2"] = { text: "Revenue is $45 per unit and $900 in total, since R'(p) = 0 at p = 30 and x^2 > 0." };
  const gate = evaluatePretestGate({ answers, fields: {}, minutes: 18 });
  assert.equal(gate.pass, true);
  assert.deepEqual(gate.aiWording, []);
});
