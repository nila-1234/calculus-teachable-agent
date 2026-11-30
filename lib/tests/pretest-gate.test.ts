import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePretestGate } from "./pretest-gate";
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

test("20+ pasted characters end the study, even if deleted afterwards", () => {
  const gate = evaluatePretestGate({
    answers: written(120),
    // Pasted 186, deleted it, then typed 7: still stopped (screener rule).
    fields: { "pretest:2.2": typed(7, { pastes: 1, pastedChars: 186 }) },
    minutes: 20,
  });
  assert.equal(gate.pass, false);
  assert.equal(gate.aiUse, true);
  assert.deepEqual(gate.aiFields, [{ qid: "pretest:2.2", insertedChars: 186, untypedChars: 0 }]);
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
