// Decision tree for discussion mode 3 in /grade-lines: the templated feedback flow from the
// "Calculus TA Chat Flow" (see Diagrams/feedback_flow.mmd). One tree serves all three TA
// actions — associating a criterion with a step, marking it PASS, marking it FAIL — and the
// action only changes the wording (scenario 1x / 2x / 3x in lib/feedback-templates.ts).
//
// ECF (an error carried forward) is not a branch but an overlay on PASS / FAIL: when the answer
// key flags the step as ECF, Prof. Phoenix always addresses it, once per grading action —
// merged into the professor's own feedback (statement first), as a separate professor message
// after the student's feedback, or on its own when there is no ordinary feedback (an unsampled
// correct mark, or a correct later attempt). It never adds a probe.
//
// Mode 2 keeps the older "Are you sure?" tree in lib/placement-flow.ts; it is left untouched
// so the pilot logs can still be replayed (lib/tests/flow.ts).
//
// Every branch is decided here from facts the caller already has: whether the action was
// correct (from grading), whether the step is ECF (from the key), the attempt count, a random
// number for sampling, and — after the TA explains — the LLM's verdict on that explanation:
// sufficient or not. The LLM never picks a branch beyond that verdict.
import {
  ECF,
  correctScenario,
  feedbackScenario,
  shouldSampleFeedback,
  templateSpeaker,
  type FeedbackAction,
  type FeedbackScenario,
  type FeedbackType,
} from "./feedback-templates";

export type FeedbackFlow =
  // The TA can drag (or mark). `attempt` is the number the next action will count as.
  // Same shape as PlacementFlow's "dragging", so the panel can treat both flows alike.
  | { kind: "dragging"; attempt: number }
  // Locked while the TA explains their reasoning in reply to the probe.
  | {
      kind: "chat";
      node: "explain";
      scenario: FeedbackScenario;
      attempt: number;
      correct: boolean;
      ecf: boolean;
    }
  // The criterion's placement (or mark) is final. "discussed": a sampled correct 1st attempt
  // that was probed. "unprobed": correct, but not sampled or not the 1st attempt.
  | { kind: "resolved"; how: "discussed" | "unprobed"; attempt: number };

export type FeedbackEvent =
  // The TA placed the criterion or marked the step. `rand` in [0, 1) decides sampling. `ecf`:
  // the answer key says this step carries forward an earlier error (PASS / FAIL only).
  | { type: "ACT"; action: FeedbackAction; correct: boolean; rand: number; ecf?: boolean }
  // The LLM's verdict on the TA's explanation.
  | { type: "EXPLAIN"; sufficient: boolean };

export type FeedbackEffect =
  // Say this template, filled for the current criterion (by code, or by the LLM when it has
  // gaps code can't fill). `ecf: "merge"`: the professor's message opens with the ECF statement.
  | { type: "say"; scenario: FeedbackScenario; feedback: FeedbackType; ecf?: "merge" }
  // A professor message about the error carried forward: on its own ("standalone", when no
  // ordinary feedback is shown) or after the student's feedback ("append").
  | { type: "ecf"; scenario: FeedbackScenario; mode: "standalone" | "append" };

export type FeedbackTransition = { next: FeedbackFlow; effects: FeedbackEffect[] };

export const INITIAL_FEEDBACK_FLOW: FeedbackFlow = { kind: "dragging", attempt: 1 };

const ecfApplies = (scenario: FeedbackScenario, ecf: boolean | undefined) =>
  ecf === true && ECF.appliesTo.includes(scenario);

// Ordinary feedback (never a probe), with the ECF overlay when it applies.
function feedbackEffects(
  scenario: FeedbackScenario,
  feedback: FeedbackType,
  ecf: boolean | undefined
): FeedbackEffect[] {
  if (!ecfApplies(scenario, ecf)) return [{ type: "say", scenario, feedback }];
  return templateSpeaker(scenario, feedback) === ECF.speaker
    ? [{ type: "say", scenario, feedback, ecf: "merge" }]
    : [
        { type: "say", scenario, feedback },
        { type: "ecf", scenario, mode: "append" },
      ];
}

// No ordinary feedback: only the ECF message, if any.
const standaloneEcf = (scenario: FeedbackScenario, ecf: boolean | undefined): FeedbackEffect[] =>
  ecfApplies(scenario, ecf) ? [{ type: "ecf", scenario, mode: "standalone" }] : [];

// Pure: returns the next state and the lines to say, in order. An event that doesn't apply
// to the current state is a no-op.
export function transitionFeedback(flow: FeedbackFlow, event: FeedbackEvent): FeedbackTransition {
  const unchanged: FeedbackTransition = { next: flow, effects: [] };

  if (event.type === "ACT") {
    if (flow.kind !== "dragging") return unchanged;
    const { attempt } = flow;
    const ecf = event.ecf === true && event.action !== "placement";
    const scenario = feedbackScenario(event.action, event.correct, attempt);

    // Correct after the 1st attempt: no ordinary feedback, move on (ECF still speaks).
    if (!scenario) {
      return {
        next: { kind: "resolved", how: "unprobed", attempt },
        effects: standaloneEcf(correctScenario(event.action), ecf),
      };
    }

    // a · correct 1st attempt: probed only when sampled (placement / PASS 10%, FAIL 50%).
    if (event.correct) {
      if (!shouldSampleFeedback(scenario, event.rand)) {
        return {
          next: { kind: "resolved", how: "unprobed", attempt },
          effects: standaloneEcf(scenario, ecf),
        };
      }
      return {
        next: { kind: "chat", node: "explain", scenario, attempt, correct: true, ecf },
        effects: [{ type: "say", scenario, feedback: "probe" }],
      };
    }

    // c · wrong on the 2nd attempt or later: no probe. The answer is revealed, but the TA
    // still has to act again; another wrong action repeats c.
    if (scenario.endsWith("c")) {
      return {
        next: { kind: "dragging", attempt: attempt + 1 },
        effects: feedbackEffects(scenario, "insufficient_2nd", ecf),
      };
    }

    // b · wrong 1st attempt: always probed. ECF waits for the feedback after the explanation.
    return {
      next: { kind: "chat", node: "explain", scenario, attempt, correct: false, ecf },
      effects: [{ type: "say", scenario, feedback: "probe" }],
    };
  }

  if (flow.kind !== "chat") return unchanged;

  const effects = feedbackEffects(
    flow.scenario,
    event.sufficient ? "sufficient" : "insufficient",
    flow.ecf
  );
  // a moves on; b leaves the criterion open for another try.
  return flow.correct
    ? { next: { kind: "resolved", how: "discussed", attempt: flow.attempt }, effects }
    : { next: { kind: "dragging", attempt: flow.attempt + 1 }, effects };
}
