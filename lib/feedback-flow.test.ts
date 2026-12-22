import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FeedbackEvent,
  FeedbackFlow,
  FeedbackTransition,
  INITIAL_FEEDBACK_FLOW,
  transitionFeedback,
} from "./feedback-flow";
import { FeedbackAction, getTemplatedFeedback } from "./feedback-templates";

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
const ECF_SAY = (scenario: string, feedback: string) => ({ type: "say", scenario, feedback, ecf: "merge" });

test("ECF: an unsampled correct mark still gets a standalone professor message", () => {
  for (const [action, n] of [["pass", "2"], ["fail", "3"]] as const) {
    const { next, effects } = run([act(action, true, 0.99, true)]);
    assert.deepEqual(next, { kind: "resolved", how: "unprobed", attempt: 1 });
    assert.deepEqual(effects, [{ type: "ecf", scenario: `${n}a`, mode: "standalone" }]);
  }
});

test("ECF: a correct later attempt gets the standalone message too", () => {
  const { next, effects } = run([act("fail", false, 0, true), explain(true), act("pass", true, 0, true)]);
  assert.deepEqual(next, { kind: "resolved", how: "unprobed", attempt: 2 });
  assert.deepEqual(effects, [{ type: "ecf", scenario: "2a", mode: "standalone" }]);
});

test("ECF never adds a probe: probes are unchanged, ECF comes with the feedback after", () => {
  const probed = run([act("fail", false, 0, true)]);
  assert.deepEqual(probed.effects, [{ type: "say", scenario: "3b", feedback: "probe" }]);
  assert.equal(probed.next.kind === "chat" && probed.next.ecf, true);
});

test("ECF merges into the professor's feedback, and follows the student's as a separate message", () => {
  // 2a / 2b feedback is the professor's: merged.
  assert.deepEqual(run([act("pass", true, 0, true), explain(true)]).effects, [ECF_SAY("2a", "sufficient")]);
  assert.deepEqual(run([act("pass", false, 0, true), explain(false)]).effects, [ECF_SAY("2b", "insufficient")]);
  // 3b sufficient is the student's: the professor adds ECF after it.
  assert.deepEqual(run([act("fail", false, 0, true), explain(true)]).effects, [
    { type: "say", scenario: "3b", feedback: "sufficient" },
    { type: "ecf", scenario: "3b", mode: "append" },
  ]);
  // 3b insufficient is the professor's: merged.
  assert.deepEqual(run([act("fail", false, 0, true), explain(false)]).effects, [ECF_SAY("3b", "insufficient")]);
});

test("ECF on a repeated wrong mark merges into the c reveal", () => {
  const { next, effects } = run([act("fail", false, 0, true), explain(false), act("fail", false, 0, true)]);
  assert.deepEqual(next, { kind: "dragging", attempt: 3 });
  assert.deepEqual(effects, [ECF_SAY("3c", "insufficient_2nd")]);
});

test("ECF is ignored for criterion association", () => {
  assert.deepEqual(run([act("placement", true, 0.99, true)]).effects, []);
  assert.deepEqual(run([act("placement", false, 0, true), explain(true)]).effects, [
    { type: "say", scenario: "1b", feedback: "sufficient" },
  ]);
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
  assert.match(own.example ?? "", /^Answer: “Because Alex correctly sets the derivative/);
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

test("PASS probes name the step; FAIL probes use the criterion's infinitive", () => {
  const ctx = { placedStep: 3, expectedStep: 3, studentName: "Charlie" };
  const pass = getTemplatedFeedback("2b", "probe", "critical-value", ctx);
  assert.equal(pass.complete, true);
  assert.equal(pass.text, "What in the student's work in Step 3 shows that the criterion is satisfied?");
  const fail = getTemplatedFeedback("3a", "probe", "critical-value", ctx);
  assert.equal(fail.speaker, "student");
  assert.equal(fail.text, "Where did I go wrong when I tried to find the critical value?");
  // Another scenario's criterion has no phrase: the LLM writes it.
  const other = getTemplatedFeedback("3a", "probe", "solves-critical-price", ctx);
  assert.deepEqual(other.llmPlaceholders, ["mathematical action evaluated by the criterion"]);
});

test("step numbers inside instructions are filled, leaving the instruction for the LLM", () => {
  const fb = getTemplatedFeedback("1b", "insufficient", "derivative", { placedStep: 4, expectedStep: null });
  assert.match(fb.text, /\[Highlight the mismatch between the mathematical action attempted in Step 4 and what the selected criterion evaluates\.\]/);
  assert.ok(fb.llmPlaceholders.every((p) => !p.includes("[")));
  assert.equal(fb.complete, false);
});
