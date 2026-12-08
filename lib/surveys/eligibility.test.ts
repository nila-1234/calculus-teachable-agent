import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AI_CHECK_ITEM,
  ALGEBRA_CHECK_OPTIONS,
  POWER_RULE_OPTIONS,
  CEILING_Q5_CORRECT,
  applyCeilingCheck,
  evaluateEligibility,
} from "./eligibility";
import { EMPTY_TYPING, TYPING_SUFFIX } from "./types";

// Someone who should be eligible on everything except the AI-use check.
const base = {
  "highest-math": "Calculus I",
  "calculus-courses": "1",
  algebra_check: ALGEBRA_CHECK_OPTIONS[1],
  power_rule_check: POWER_RULE_OPTIONS[2],
  [AI_CHECK_ITEM]: "It tells you how fast the function is changing at a point — the slope.",
};
const withTyping = (patch: Partial<typeof EMPTY_TYPING>) => ({
  ...base,
  [`${AI_CHECK_ITEM}${TYPING_SUFFIX}`]: JSON.stringify({ ...EMPTY_TYPING, ...patch }),
});

test("a typed answer is eligible", () => {
  const r = evaluateEligibility(withTyping({ keystrokes: 80, firstFocusAt: 1 }));
  assert.equal(r.eligible, true, r.reasons.join("; "));
});

test("a pasted answer is screened out", () => {
  const r = evaluateEligibility(withTyping({ pastedChars: 72, pasteCount: 1, keystrokes: 2 }));
  assert.equal(r.eligible, false);
  assert.ok(r.failedItems.includes(AI_CHECK_ITEM));
  assert.match(r.reasons.join(" "), /72 characters pasted in/);
});

test("dropping text in counts like pasting", () => {
  const r = evaluateEligibility(withTyping({ droppedChars: 60 }));
  assert.equal(r.eligible, false);
});

test("pasting a single word or symbol is allowed", () => {
  const r = evaluateEligibility(withTyping({ pastedChars: 5, pasteCount: 1, keystrokes: 70 }));
  assert.equal(r.eligible, true, r.reasons.join("; "));
});

test("answers without the AI-check question (older runs) are unaffected", () => {
  const { [AI_CHECK_ITEM]: _removed, ...older } = base;
  void _removed;
  assert.equal(evaluateEligibility(older).eligible, true);
});

test("text that appeared without being typed is screened out", () => {
  // 71 characters in the box, 3 keys pressed, nothing pasted: inserted by a script or extension.
  const r = evaluateEligibility(withTyping({ keystrokes: 3, firstFocusAt: 1 }));
  assert.equal(r.eligible, false);
  assert.match(r.reasons.join(" "), /more characters than were typed/);
});

test("keypad symbols and phone-keyboard input count as typed", () => {
  const keypad = evaluateEligibility(withTyping({ keystrokes: 60, keypadChars: 12, firstFocusAt: 1 }));
  assert.equal(keypad.eligible, true, keypad.reasons.join("; "));
  // A phone keyboard may report no key presses, only typed input.
  const phone = evaluateEligibility(withTyping({ keystrokes: 0, typedChars: 75, firstFocusAt: 1 }));
  assert.equal(phone.eligible, true, phone.reasons.join("; "));
});

test("AI-style wording is screened out, even when typed", () => {
  const typed = { keystrokes: 400, firstFocusAt: 1 };
  for (const [answer, marker] of [
    ["Let \\(x\\) be the width, so \\(A = x(60-2x)\\).", "LaTeX"],
    ["A'(x) = 60 - 4x = 0, so $x = 15$.", "LaTeX"],
    ["**Step 1:** set up the constraint 2x + y = 60.", "markdown bold"],
    ["### Solution\n2x + y = 60", "markdown heading"],
    ["Certainly! Here's the step-by-step solution.", "chatbot phrasing"],
  ] as const) {
    const r = evaluateEligibility({
      ...withTyping(typed),
      [AI_CHECK_ITEM]: answer,
    });
    assert.equal(r.eligible, false, answer);
    assert.match(r.reasons.join(" "), new RegExp(marker), answer);
  }
});

test("ordinary typed math is not mistaken for AI wording", () => {
  const r = evaluateEligibility({
    ...withTyping({ keystrokes: 200, keypadChars: 8, firstFocusAt: 1 }),
    [AI_CHECK_ITEM]:
      "2x + y = 60 so y = 60 - 2x. A(x) = x(60-2x) = 60x - 2x^2. A'(x) = 60 - 4x = 0 -> x = 15, y = 30. A'' = -4 < 0 so max. Area = 450 m^2 ($ not needed)",
  });
  assert.equal(r.eligible, true, r.reasons.join("; "));
});

test("a Q5 answer with no attempt counts as blank and is screened out", () => {
  for (const answer of ["()", "-", " ? ", "...", "sqrt()", "pi*()"]) {
    const r = evaluateEligibility({
      ...withTyping({ keystrokes: 3, keypadChars: 6, firstFocusAt: 1 }),
      [AI_CHECK_ITEM]: answer,
    });
    assert.equal(r.eligible, false, answer);
    assert.match(r.reasons.join(" "), /left blank/, answer);
  }
  // A real (if short) attempt is not blank.
  const r = evaluateEligibility({
    ...withTyping({ keystrokes: 6, firstFocusAt: 1 }),
    [AI_CHECK_ITEM]: "x = 15",
  });
  assert.equal(r.eligible, true, r.reasons.join("; "));
});

test("over the ceiling: not screened out by self-report alone; needs the Q5 check", () => {
  const r = evaluateEligibility({
    ...withTyping({ keystrokes: 80, firstFocusAt: 1 }),
    "highest-math": "Calculus III or higher",
    "calculus-courses": "3 or more",
  });
  assert.equal(r.eligible, true, r.reasons.join("; "));
  assert.equal(r.needsCeilingCheck, true);
  assert.deepEqual(r.ceilingHits, ["Calculus III or higher", "3 or more"]);
});

test("over the ceiling: Q5 fully correct (5/5) screens out; anything less is admitted", () => {
  const r = evaluateEligibility({
    ...withTyping({ keystrokes: 80, firstFocusAt: 1 }),
    "highest-math": "Calculus II",
  });
  const perfect = applyCeilingCheck(r, { status: "graded", points: 5, maxPoints: 5 });
  assert.equal(perfect.eligible, false);
  assert.deepEqual(perfect.failedItems, [CEILING_Q5_CORRECT]);
  const partial = applyCeilingCheck(r, { status: "graded", points: 4, maxPoints: 5 });
  assert.equal(partial.eligible, true);
  assert.equal(partial.needsCeilingCheck, false);
});

test("over the ceiling: a grading failure admits them", () => {
  const r = evaluateEligibility({
    ...withTyping({ keystrokes: 80, firstFocusAt: 1 }),
    "highest-math": "Calculus II",
  });
  const out = applyCeilingCheck(r, { status: "error", error: "timeout" });
  assert.equal(out.eligible, true);
});

test("over the ceiling but failing another check: screened out, no grading needed", () => {
  const r = evaluateEligibility({
    ...withTyping({ keystrokes: 80, firstFocusAt: 1 }),
    "highest-math": "Calculus II",
    algebra_check: "wrong",
  });
  assert.equal(r.eligible, false);
  assert.equal(r.needsCeilingCheck, false);
  assert.deepEqual(r.failedItems, ["algebra_check"]);
});

// ── The outside-the-page paste rule (2026-12-04) ──────────────────────────────
// Records from the current screener carry outsidePasteCount; the tests above
// use records without it and so cover the old 20-character rule.
const now = (patch: Partial<typeof EMPTY_TYPING>) =>
  withTyping({ outsidePasteCount: 0, outsidePastedChars: 0, firstFocusAt: 1, ...patch });

test("pasting the problem statement or own text into Q5 is fine", () => {
  const r = evaluateEligibility(now({ keystrokes: 20, pastedChars: 60, pasteCount: 2 }));
  assert.equal(r.eligible, true, r.reasons.join("; "));
});

test("an outside paste of 4+ characters into Q5 screens out", () => {
  const r = evaluateEligibility(
    now({ keystrokes: 70, pastedChars: 5, pasteCount: 1, outsidePasteCount: 1, outsidePastedChars: 5 })
  );
  assert.equal(r.eligible, false);
  assert.match(r.reasons.join(" "), /5 characters pasted from outside the page/);
});

test("Q5: more than 3 untyped characters screen out", () => {
  const len = base[AI_CHECK_ITEM].length;
  assert.equal(evaluateEligibility(now({ keystrokes: len - 4 })).eligible, false);
  assert.equal(evaluateEligibility(now({ keystrokes: len - 3 })).eligible, true);
});
