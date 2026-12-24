// Templated feedback for the placement and pass/fail discussions in /grade-lines, discussion
// mode 3 (see Diagrams/feedback_flow.mmd; the decision tree is lib/feedback-flow.ts). Picks
// which template a TA action gets and fills in what code can; the wording lives in
// feedback-templates.json, built by Diagrams/build_feedback_templates.py (do not edit the JSON).
//
// Criterion ids with fixed phrases are the rubric option ids of scenario 5
// (public/data/scenarios/5/module.json). Every template has one example per criterion: the
// PDF's own example for one criterion, illustrative ones (a hypothetical problem) for the rest.
//
//   const scenario = feedbackScenario("fail", true, 1);   // "3a": correct FAIL, 1st attempt
//   const fb = getTemplatedFeedback(scenario!, "probe", "critical-value",
//     { placedStep: 3, expectedStep: 3, studentName: "Charlie" });
//   fb.speaker   // "student"
//   fb.text      // "Where did I go wrong when I tried to find the critical value?"
//   fb.complete  // true: nothing left for the LLM, say it as is
//
// When `complete` is false, give the LLM `text`, `llmPlaceholders` and `example`: it writes the
// bracketed parts (most are instructions) and keeps the rest of the wording.
//
// ECF (an error carried forward) is a special condition on FAIL: when the TA marks FAIL on a step
// the answer key flags (rubricFit.ecf), the probe is skipped and the professor says the ECF
// message. See ECF and getEcfFeedback below, and lib/feedback-flow.ts.
import type { CommentSpeaker } from "./grading-voice";
import { MAX_PLACEMENT_ATTEMPTS } from "./placement-flow";
import type { StatusMark } from "./status-flow";
import bank from "./feedback-templates.json";

// What the TA did: placed the criterion on a step, or marked the step pass / fail.
export type FeedbackAction = "placement" | StatusMark;
// "none_applies" exists only in 1c: the fixed sentence for a step no rubric criterion applies to.
export type FeedbackType =
  | "probe"
  | "sufficient"
  | "insufficient"
  | "insufficient_2nd"
  | "none_applies";
// "1a" ... "3c": 1 placement, 2 pass, 3 fail · a correct, b wrong 1st attempt, c wrong later attempt.
export type FeedbackScenario = keyof typeof bank.templates;
// Generic ids for the nodes in feedback_flow.mmd that speak a template, whatever the action:
// PA, SA, IA, PB, SB, IB, C. CN (1c.none_applies) is for criterion association only.
export type FeedbackNode = keyof typeof bank.mermaid_nodes;

// Same shape as the context placementLine already takes, plus the AI student's name.
export type FeedbackContext = {
  placedStep: number | null;
  // null: no step addresses the criterion.
  expectedStep: number | null;
  studentName?: string;
};

export type TemplatedFeedback = {
  scenario: FeedbackScenario;
  type: FeedbackType;
  speaker: CommentSpeaker;
  // Template with the code-fillable slots replaced.
  text: string;
  // Bracketed parts still in `text`, for the LLM to write (most are instructions).
  llmPlaceholders: string[];
  complete: boolean;
  // This criterion's example exchange (the TA's answer, then the feedback), as a style
  // reference. Null if the template has none.
  example: string | null;
  // "PDF" for the approved example, "illustrative" for one written for a hypothetical problem
  // whose numbers don't match the live solution.
  exampleSource: string | null;
  // move_on: the criterion is resolved. try_again: it stays open and the TA acts on it again
  // (after b, and after c, where the answer has been revealed).
  then: "move_on" | "try_again";
};

type TemplateEntry = {
  speaker: string;
  template: string;
  placeholders: string[];
  examples: Record<string, string>;
  example_sources: Record<string, string>;
};
type CriterionPhrases = {
  criterion: string;
  criterion_action: string;
  criterion_action_infinitive: string;
  // A clause for what the criterion requires, for the PASS probe ("... shows that <this>?").
  criterion_requirement: string;
};

const GROUP: Record<FeedbackAction, "1" | "2" | "3"> = { placement: "1", pass: "2", fail: "3" };

// ECF: the professor's message when a step flagged as ECF is marked FAIL (probe skipped).
export const ECF = {
  // The scenarios it replaces: a wrong FAIL, on any attempt.
  appliesTo: bank.ecf.applies_to as FeedbackScenario[],
  statement: bank.ecf.mandatory_feedback,
  // The whole message: the statement, bracketed instructions, then the fixed Pass sentence.
  template: bank.ecf.template,
  example: bank.ecf.example,
  evaluationRule: bank.ecf.evaluation_rule,
  rules: bank.ecf.rules,
  speaker: bank.ecf.speaker as CommentSpeaker,
};

// Rules for every LLM-written message (paragraphs, length targets, no follow-up questions...).
export const GLOBAL_INSTRUCTIONS: string[] = bank.global_instructions;

// The LLM's question for judging the TA's explanation, by scenario (a and b only), with the
// step filled in.
export function diagnosticQuestion(scenario: FeedbackScenario, step: number | null): string | null {
  const question = (bank.diagnostics as Record<string, string | undefined>)[scenario];
  return question ? question.replace(/\[[XY]\]/g, String(step ?? "?")) : null;
}

// Which scenario a TA action falls into, or null when it gets no feedback: a correct answer
// after the 1st attempt. `attempt` is the same 1-based count as PlacementFlow's. Every wrong
// attempt from MAX_PLACEMENT_ATTEMPTS on is c, so the corrective feedback repeats until the
// TA gets it right. Correct 1st attempts (a) are also sampled, see shouldSampleFeedback.
export function feedbackScenario(
  action: FeedbackAction,
  correct: boolean,
  attempt: number
): FeedbackScenario | null {
  if (correct) return attempt === 1 ? (`${GROUP[action]}a` as FeedbackScenario) : null;
  const branch = attempt < MAX_PLACEMENT_ATTEMPTS ? "b" : "c";
  return `${GROUP[action]}${branch}` as FeedbackScenario;
}

export function templateSpeaker(scenario: FeedbackScenario, type: FeedbackType): CommentSpeaker {
  const entry = (bank.templates[scenario] as Record<string, TemplateEntry | undefined>)[type];
  if (!entry) throw new Error(`No "${type}" feedback in scenario ${scenario}`);
  return entry.speaker as CommentSpeaker;
}

// a is sampled (placement / pass 10%, fail 50%); b and c always get feedback.
export function shouldSampleFeedback(scenario: FeedbackScenario, rand: number = Math.random()) {
  return rand < bank.scenarios[scenario].sample_rate;
}

export function getTemplatedFeedback(
  scenario: FeedbackScenario,
  type: FeedbackType,
  criterionId: string,
  ctx: FeedbackContext
): TemplatedFeedback {
  const entry = (bank.templates[scenario] as Record<string, TemplateEntry | undefined>)[type];
  if (!entry) throw new Error(`No "${type}" feedback in scenario ${scenario}`);
  const phrases = (bank.criteria as Record<string, CriterionPhrases | undefined>)[criterionId];

  const isPlacement = scenario.startsWith("1");
  const placed = String(ctx.placedStep ?? "?");
  // Code slots. [X] is the step the action is on (the revised flow uses it everywhere); [Y],
  // from the older templates, the step being graded (the same step for pass / fail). Both can sit inside an instruction ("[Explain ... Step [X] ...]"),
  // so they are filled first, which leaves no nested brackets for the LLM.
  const codeSlots: Record<string, string | undefined> = {
    X: placed,
    Y: isPlacement ? String(ctx.expectedStep ?? "?") : placed,
    "Student name": ctx.studentName,
    // The PASS probe: the slot and "is satisfied" together become one clause, so the question
    // reads "... shows that the critical value of x was found correctly?".
    "mathematical requirement evaluated by the selected criterion] is satisfied":
      phrases?.criterion_requirement,
    "mathematical action evaluated by the selected criterion": phrases?.criterion_action_infinitive,
    "mathematical action evaluated by the criterion": phrases?.criterion_action_infinitive,
  };
  let text = entry.template;
  for (const [name, value] of Object.entries(codeSlots)) {
    if (value === undefined) continue;
    // A name that carries its own "]" also replaces the fixed words after the slot.
    text = text.split(name.includes("]") ? `[${name}` : `[${name}]`).join(value);
  }
  if (ctx.studentName) text = text.replace(/\bAlex\b/g, ctx.studentName);

  const llmPlaceholders: string[] = [];
  for (const match of text.matchAll(/\[([^\[\]]+)\]/g)) {
    if (!llmPlaceholders.includes(match[1])) llmPlaceholders.push(match[1]);
  }

  return {
    scenario,
    type,
    speaker: entry.speaker as CommentSpeaker,
    text,
    llmPlaceholders,
    complete: llmPlaceholders.length === 0,
    example: entry.examples[criterionId] ?? Object.values(entry.examples)[0] ?? null,
    exampleSource:
      entry.example_sources[criterionId] ?? Object.values(entry.example_sources)[0] ?? null,
    then: bank.scenarios[scenario].then as TemplatedFeedback["then"],
  };
}

// The ECF message for a step: what the LLM fills (the template after the mandatory statement,
// which code adds verbatim) and the board's example.
export function getEcfFeedback(ctx: FeedbackContext): {
  speaker: CommentSpeaker;
  text: string;
  llmPlaceholders: string[];
  example: string;
  exampleSource: string;
} {
  const step = String(ctx.placedStep ?? "?");
  const text = ECF.template.split(ECF.statement).join("").split("[X]").join(step).trim();
  const llmPlaceholders: string[] = [];
  for (const match of text.matchAll(/\[([^\[\]]+)\]/g)) {
    if (!llmPlaceholders.includes(match[1])) llmPlaceholders.push(match[1]);
  }
  return { speaker: ECF.speaker, text, llmPlaceholders, example: ECF.example, exampleSource: "PDF" };
}

// Same as getTemplatedFeedback, addressed by a node id in feedback_flow.mmd. The scenario's
// number comes from the action; its letter comes from the node.
export function templatedFeedbackForNode(
  node: FeedbackNode,
  action: FeedbackAction,
  criterionId: string,
  ctx: FeedbackContext
): TemplatedFeedback {
  const [branch, type] = bank.mermaid_nodes[node];
  const scenario = `${GROUP[action]}${branch}` as FeedbackScenario;
  return getTemplatedFeedback(scenario, type as FeedbackType, criterionId, ctx);
}
