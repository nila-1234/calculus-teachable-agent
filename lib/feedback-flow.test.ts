import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FeedbackEvent,
  FeedbackFlow,
  FeedbackTransition,
  INITIAL_FEEDBACK_FLOW,
  transitionFeedback,
} from "./feedback-flow";
import { ECF, FeedbackAction, getEcfFeedback, getTemplatedFeedback } from "./feedback-templates";

// rand 0 is always sampled; rand 0.99 never is.
const act = (action: FeedbackAction, correct: boolean, rand = 0, ecf = false): FeedbackEvent => ({
  type: "ACT",
  action,
  correct,
  rand,
  ecf,
});
const explain = (sufficient: boolean): FeedbackEvent => ({ type: "EXPLAIN", sufficient });

function run(events: FeedbackEvent[], start: FeedbackFlow = INITIAL_FEEDBACK_FLOW) {
  let result: FeedbackTransition = { next: start, effects: [] };
  for (const event of events) result = transitionFeedback(result.next, event);
  return result;
}

const ACTIONS: [FeedbackAction, string][] = [
  ["placement", "1"],
  ["pass", "2"],
  ["fail", "3"],
];

test("a: a sampled correct 1st attempt is probed, then moves on either way", () => {
  for (const [action, n] of ACTIONS) {
    const probed = run([act(action, true)]);
    assert.equal(probed.next.kind, "chat");
    assert.deepEqual(probed.effects, [{ type: "say", scenario: `${n}a`, feedback: "probe" }]);

    for (const sufficient of [true, false]) {
      const { next, effects } = run([act(action, true), explain(sufficient)]);
      assert.deepEqual(next, { kind: "resolved", how: "discussed", attempt: 1 });
      assert.deepEqual(effects, [
        { type: "say", scenario: `${n}a`, feedback: sufficient ? "sufficient" : "insufficient" },
      ]);
    }
  }
});

test("a: sampling rates are 10% for placement and PASS, 50% for FAIL", () => {
  const probed = (action: FeedbackAction, rand: number) =>
    run([act(action, true, rand)]).next.kind === "chat";
  assert.equal(probed("placement", 0.09), true);
  assert.equal(probed("placement", 0.1), false);
  assert.equal(probed("pass", 0.09), true);
  assert.equal(probed("pass", 0.1), false);
  assert.equal(probed("fail", 0.49), true);
  assert.equal(probed("fail", 0.5), false);
});

test("a: an unsampled correct 1st attempt moves on with no feedback", () => {
  const { next, effects } = run([act("placement", true, 0.99)]);
  assert.deepEqual(next, { kind: "resolved", how: "unprobed", attempt: 1 });
  assert.deepEqual(effects, []);
});

test("b: a wrong 1st attempt is always probed, then tried again either way", () => {
  for (const [action, n] of ACTIONS) {
    const probed = run([act(action, false, 0.99)]);
    assert.equal(probed.next.kind, "chat");
    assert.deepEqual(probed.effects, [{ type: "say", scenario: `${n}b`, feedback: "probe" }]);

    for (const sufficient of [true, false]) {
      const { next, effects } = run([act(action, false), explain(sufficient)]);
      assert.deepEqual(next, { kind: "dragging", attempt: 2 });
      assert.deepEqual(effects, [
        { type: "say", scenario: `${n}b`, feedback: sufficient ? "sufficient" : "insufficient" },
      ]);
    }
  }
});

// ---- ECF: an overlay on PASS / FAIL, from the answer key ----
// A step flagged as ECF is right given the error it carries forward, so FAIL is the wrong mark.
test("ECF: FAIL on a flagged step skips the probe; the professor reveals Pass and it stays open", () => {
  const { next, effects } = run([act("fail", false, 0, true)]);
  assert.deepEqual(next, { kind: "dragging", attempt: 2 });
  assert.deepEqual(effects, [{ type: "ecf", scenario: "3b" }]);
});

test("ECF repeats on every further FAIL, never the 3c reveal", () => {
  const { next, effects } = run([act("fail", false, 0, true), act("fail", false, 0, true)]);
  assert.deepEqual(next, { kind: "dragging", attempt: 3 });
  assert.deepEqual(effects, [{ type: "ecf", scenario: "3c" }]);
});

test("ECF: no additional feedback once the TA marks Pass", () => {
  const { next, effects } = run([act("fail", false, 0, true), act("pass", true, 0, true)]);
  assert.deepEqual(next, { kind: "resolved", how: "unprobed", attempt: 2 });
  assert.deepEqual(effects, []);
});

test("ECF does not apply to PASS: a correct Pass is sampled like any other", () => {
  assert.deepEqual(run([act("pass", true, 0.99, true)]).effects, []);
  assert.deepEqual(run([act("pass", true, 0, true)]).effects, [
    { type: "say", scenario: "2a", feedback: "probe" },
  ]);
  assert.deepEqual(run([act("pass", true, 0, true), explain(false)]).effects, [
    { type: "say", scenario: "2a", feedback: "insufficient" },
  ]);
});

test("ECF is ignored for criterion association", () => {
  assert.deepEqual(run([act("placement", true, 0.99, true)]).effects, []);
  assert.deepEqual(run([act("placement", false, 0, true), explain(true)]).effects, [
    { type: "say", scenario: "1b", feedback: "sufficient" },
  ]);
});

test("1c: a step no criterion applies to gets the fixed sentence instead of a reveal", () => {
  const noCriterion = (action: FeedbackAction): FeedbackEvent => ({
    type: "ACT",
    action,
    correct: false,
    rand: 0,
    noCriterion: true,
  });
  const wrong = noCriterion("placement");
  // The 1st attempt is probed as usual.
  assert.deepEqual(run([wrong]).effects, [{ type: "say", scenario: "1b", feedback: "probe" }]);
  const { next, effects } = run([wrong, explain(false), wrong]);
  assert.deepEqual(next, { kind: "dragging", attempt: 3 });
  assert.deepEqual(effects, [{ type: "say", scenario: "1c", feedback: "none_applies" }]);
  const fb = getTemplatedFeedback("1c", "none_applies", "derivative", { placedStep: 1, expectedStep: 2 });
  assert.equal(fb.complete, true);
  assert.equal(
    fb.text,
    "None of the available criteria applies to Step 1. Select ‘None applies’ and move on to the next step."
  );
  // noCriterion only matters for criterion association.
  assert.deepEqual(run([noCriterion("pass"), explain(false), noCriterion("pass")]).effects, [
    { type: "say", scenario: "2c", feedback: "insufficient_2nd" },
  ]);
});

test("the ECF message: code keeps the statement out and the fixed Pass sentence in", () => {
  const fb = getEcfFeedback({ placedStep: 3, expectedStep: 3 });
  assert.equal(fb.speaker, "professor");
  assert.ok(!fb.text.includes(ECF.statement));
  assert.ok(ECF.template.startsWith(ECF.statement));
  assert.match(fb.text, /Therefore, Step 3 should be marked Pass\.$/);
  assert.equal(fb.llmPlaceholders.length, 2);
  assert.ok(fb.llmPlaceholders.every((p) => !p.includes("[")));
});

test("correct on the 2nd attempt moves on with no feedback", () => {
  const { next, effects } = run([act("pass", false), explain(true), act("fail", true)]);
  assert.deepEqual(next, { kind: "resolved", how: "unprobed", attempt: 2 });
  assert.deepEqual(effects, []);
});

test("c: wrong on the 2nd attempt skips the probe, reveals, and stays open", () => {
  for (const [action, n] of ACTIONS) {
    const { next, effects } = run([act(action, false), explain(false), act(action, false)]);
    assert.deepEqual(next, { kind: "dragging", attempt: 3 });
    assert.deepEqual(effects, [{ type: "say", scenario: `${n}c`, feedback: "insufficient_2nd" }]);
  }
});

test("c repeats on every further wrong attempt until the TA gets it right", () => {
  const wrong = [act("placement", false), explain(false), act("placement", false)];
  const again = run([...wrong, act("placement", false)]);
  assert.deepEqual(again.next, { kind: "dragging", attempt: 4 });
  assert.deepEqual(again.effects, [{ type: "say", scenario: "1c", feedback: "insufficient_2nd" }]);

  const fixed = run([...wrong, act("placement", true)]);
  assert.deepEqual(fixed.next, { kind: "resolved", how: "unprobed", attempt: 3 });
  assert.deepEqual(fixed.effects, []);
});

test("events that don't apply are ignored", () => {
  const chat = run([act("placement", false)]).next;
  assert.deepEqual(transitionFeedback(chat, act("placement", true)), { next: chat, effects: [] });
  assert.deepEqual(transitionFeedback(INITIAL_FEEDBACK_FLOW, explain(true)), {
    next: INITIAL_FEEDBACK_FLOW,
    effects: [],
  });
  const done = run([act("placement", true, 0.99)]).next;
  assert.deepEqual(transitionFeedback(done, act("placement", false)), { next: done, effects: [] });
});

test("speakers: probe and sufficient are Prof for placement / PASS, the student for FAIL", () => {
  const ctx = { placedStep: 2, expectedStep: 2, studentName: "Bea" };
  const speaker = (scenario: "1a" | "2b" | "3a" | "3b" | "3c", type: "probe" | "sufficient" | "insufficient" | "insufficient_2nd") =>
    getTemplatedFeedback(scenario, type, "derivative", ctx).speaker;
  assert.equal(speaker("1a", "probe"), "professor");
  assert.equal(speaker("2b", "sufficient"), "professor");
  assert.equal(speaker("3a", "probe"), "student");
  assert.equal(speaker("3b", "sufficient"), "student");
  assert.equal(speaker("3b", "insufficient"), "professor");
  assert.equal(speaker("3c", "insufficient_2nd"), "professor");
});

test("every template has its own example for each scenario 5 criterion", () => {
  const ctx = { placedStep: 3, expectedStep: 3 };
  const own = getTemplatedFeedback("2a", "sufficient", "critical-value", ctx);
  assert.equal(own.exampleSource, "PDF");
  assert.match(own.example ?? "", /^Answer: “The student correctly sets the derivative/);
  const other = getTemplatedFeedback("2a", "sufficient", "derivative", ctx);
  assert.equal(other.exampleSource, "illustrative");
  assert.notEqual(other.example, own.example);
});

test("criterion association probes are filled by code for any criterion", () => {
  const fb = getTemplatedFeedback("1b", "probe", "solves-critical-price", {
    placedStep: 1,
    expectedStep: 3,
  });
  assert.equal(fb.complete, true);
  assert.equal(fb.text, "What about Step 1 makes you think the selected criterion applies?");
});

test("PASS probes name the step and the requirement; FAIL probes use the criterion's infinitive", () => {
  const ctx = { placedStep: 3, expectedStep: 3, studentName: "Charlie" };
  const pass = getTemplatedFeedback("2b", "probe", "critical-value", ctx);
  assert.equal(pass.complete, true);
  assert.equal(
    pass.text,
    "What in the student's work in Step 3 shows that the critical value of x was found correctly?"
  );
  const fail = getTemplatedFeedback("3a", "probe", "critical-value", ctx);
  assert.equal(fail.speaker, "student");
  assert.equal(fail.text, "Where did I go wrong when I tried to find the critical value?");
  // Another scenario's criterion has no phrase: the LLM writes it.
  const other = getTemplatedFeedback("3a", "probe", "solves-critical-price", ctx);
  assert.deepEqual(other.llmPlaceholders, ["mathematical action evaluated by the selected criterion"]);
  const otherPass = getTemplatedFeedback("2a", "probe", "solves-critical-price", ctx);
  assert.deepEqual(otherPass.llmPlaceholders, ["mathematical requirement evaluated by the selected criterion"]);
});

test("step numbers inside instructions are filled, leaving the instruction for the LLM", () => {
  const fb = getTemplatedFeedback("1b", "insufficient", "derivative", { placedStep: 4, expectedStep: null });
  assert.match(fb.text, /\[Explain the distinction between the mathematical action attempted in Step 4 and what the selected criterion evaluates, /);
  assert.ok(fb.llmPlaceholders.every((p) => !p.includes("[")));
  assert.equal(fb.complete, false);
});

test("the revised flow's disclosure: 1b hints, 2b / 3b state the mark, 3b names the action", () => {
  const ctx = { placedStep: 2, expectedStep: 2, studentName: "Bea" };
  for (const type of ["sufficient", "insufficient"] as const) {
    const fb = getTemplatedFeedback("1b", type, "derivative", ctx);
    assert.ok(!fb.text.includes("applicable criterion is"));
    assert.match(fb.text, /without explicitly naming it\.\] \[Prompt the learner to look for another criterion/);
    assert.match(getTemplatedFeedback("2b", type, "derivative", ctx).text, /Therefore, Step 2 should be marked Fail\.$/);
  }
  assert.match(getTemplatedFeedback("3b", "insufficient", "derivative", ctx).text, /Therefore, Step 2 should be marked Pass\.$/);
  const student = getTemplatedFeedback("3b", "sufficient", "derivative", ctx);
  assert.equal(student.speaker, "student");
  assert.match(student.text, /^Oh, so I did compute the derivative correctly! /);
  assert.match(student.text, /My work in Step 2 should be marked Pass\.$/);
});
