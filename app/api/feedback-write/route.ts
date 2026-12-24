import { NextResponse } from "next/server";
import client from "@/lib/openai";
import { MODELS } from "@/lib/models";
import type { CommentSpeaker } from "@/lib/grading-voice";
import {
  ECF,
  GLOBAL_INSTRUCTIONS,
  type FeedbackScenario,
  type FeedbackType,
} from "@/lib/feedback-templates";

// Discussion mode 3 (lib/feedback-flow.ts): writes the bracketed parts of a template that code
// couldn't fill (lib/feedback-templates.ts already put in step numbers and fixed phrases). Most
// bracketed parts are instructions ("[Acknowledge any correct elements ...]"); the LLM keeps the
// fixed sentences outside them. Which template is said, and what happens next, is already
// decided.
//
// ECF (an error carried forward, flagged in the answer key): when such a step is marked FAIL the
// professor's message replaces the probe. The client puts the mandatory statement at the start
// of the message; this route fills the rest of the ECF template (feedbackType "ecf").

type FeedbackWriteRequestBody = {
  scenario?: FeedbackScenario;
  // "ecf": the professor's message about the error carried forward (probe skipped).
  feedbackType?: FeedbackType | "ecf";
  speaker?: CommentSpeaker;
  // Template with code-fillable slots already filled (for an ECF message: the part after the
  // mandatory statement), and the bracketed parts left for the LLM.
  template?: string | null;
  placeholders?: string[];
  // This criterion's example exchange, as a style reference. "illustrative" examples are for
  // a hypothetical problem whose numbers don't match this solution.
  example?: string | null;
  exampleSource?: string | null;
  // The discussion so far (most recent last).
  history?: { role: string; text: string }[];
  studentName?: string;
  question?: string;
  answerText?: string;
  criterionLabel?: string;
  placedStep?: number | null;
  placedStepText?: string;
  // null: no step of the answer addresses the criterion.
  expectedStep?: number | null;
  expectedStepText?: string;
  // Labels of the rubric criteria whose answer-key step is placedStep (none, one or several):
  // what criterion association feedback names as applicable.
  placedStepCriteria?: string[];
  userStatus?: "pass" | "fail" | null;
  expectedStatus?: "pass" | "fail" | null;
  feedback?: string;
  // The answer key flags this step as an error carried forward.
  ecf?: boolean;
  // The TA's explanation, for Sufficient / Insufficient feedback to respond to.
  taMessage?: string;
};

const title = (status: string | null | undefined) =>
  status === "pass" ? "Pass" : status === "fail" ? "Fail" : "?";

// Used when the LLM is unavailable: a plain message built from the answer key, so the TA
// still gets the substance of the feedback. (For ECF the client adds the statement before it.)
function buildFallback(body: FeedbackWriteRequestBody): string {
  const scenario = body.scenario ?? "";
  const group = scenario[0];
  const reason = body.feedback ?? "";
  const step = body.placedStep ?? "?";

  const applicable = body.placedStepCriteria?.length
    ? `The applicable criterion for step ${step} is ${body.placedStepCriteria.map((c) => `"${c}"`).join(" and ")}.`
    : `None of the rubric criteria applies to step ${step}.`;
  // 1b never names the applicable criterion: the TA looks for it and revises the selection.
  const lookAgain = body.placedStepCriteria?.length
    ? "Look at what this step does, find the criterion that evaluates that, and revise your selection."
    : "Check whether any rubric criterion evaluates what this step does, and revise your selection.";

  switch (body.feedbackType) {
    case "ecf":
      return `${reason}\n\nTherefore, Step ${step} should be marked Pass.`;
    case "none_applies":
      return `None of the available criteria applies to Step ${step}. Select ‘None applies’ and move on to the next step.`;
    case "probe":
      if (group === "1") return `What about Step ${step} makes you think the selected criterion applies?`;
      if (group === "2") return `What in the student's work in Step ${step} shows that the selected criterion is satisfied?`;
      return `Where did I go wrong in Step ${step}?`;
    case "sufficient":
      if (scenario === "1a" || scenario === "2a") return `Exactly! ${reason}`;
      if (scenario === "1b")
        return `Exactly! Step ${step} does something different from what the selected criterion evaluates.\n\n${lookAgain}`;
      if (scenario === "2b") return `Exactly! ${reason}\n\nTherefore, Step ${step} should be marked Fail.`;
      if (scenario === "3a") return `Oh, I see! ${reason}`;
      return `Oh, I see! ${reason}\n\nMy work in Step ${step} should be marked Pass.`;
    case "insufficient":
      if (scenario === "1a") return `Your criterion selection is correct.\n\n${reason}`;
      if (scenario === "1b")
        return `Step ${step} does something different from what the selected criterion evaluates.\n\n${lookAgain}`;
      if (scenario === "2a") return `Your Pass decision is correct.\n\n${reason}`;
      if (scenario === "2b") return `${reason}\n\nTherefore, Step ${step} should be marked Fail.`;
      if (scenario === "3a") return `Your Fail decision is correct.\n\n${reason}`;
      return `${reason}\n\nTherefore, Step ${step} should be marked Pass.`;
    case "insufficient_2nd":
      if (group === "1")
        return `Step ${step} does something different from what the selected criterion evaluates.\n\n${applicable}`;
      return `Step ${step} should be marked ${title(body.expectedStatus)}.\n\n${reason}`;
    default:
      return reason || "Okay.";
  }
}

function describeContext(body: FeedbackWriteRequestBody): string {
  const label = body.criterionLabel ?? "this criterion";
  const placed = `step ${body.placedStep ?? "?"} ("${body.placedStepText ?? ""}")`;
  if (body.scenario?.startsWith("1")) {
    const onStep = body.placedStepCriteria?.length
      ? `The rubric criteria that apply to step ${body.placedStep ?? "?"}: ${body.placedStepCriteria.map((c) => `"${c}"`).join(", ")}.`
      : `No rubric criterion applies to step ${body.placedStep ?? "?"}.`;
    // Where the selected criterion does belong is left out: no placement feedback may say it,
    // and the LLM repeats whatever it is told.
    const fits =
      body.placedStep != null && body.placedStep === body.expectedStep
        ? "That is the right step for it."
        : "That is not the right step for it.";
    return `The TA selected the criterion "${label}" for ${placed}. ${fits} ${onStep}`;
  }
  const marked = `The criterion "${label}" is on ${placed}. The TA marked it ${title(body.userStatus).toUpperCase()}; the correct mark is ${title(body.expectedStatus).toUpperCase()}.`;
  return body.ecf
    ? `${marked}\nThis step carries forward an error from an earlier step (ECF). ${ECF.evaluationRule} When you demonstrate the mathematics, use the result ${body.studentName ?? "the student"} obtained earlier, not the globally correct one.`
    : marked;
}

// Examples of a template's fixed sentences, from its own group: a placement template has none
// of the Pass/Fail ones, and naming them made the LLM add them to placement feedback.
const fixedSentenceExamples = (scenario: FeedbackScenario | undefined) =>
  scenario?.startsWith("1")
    ? ' (e.g. "Your criterion selection is correct.", "Exactly!")'
    : ' (e.g. "Your Pass decision is correct.", "Therefore, Step 3 should be marked Fail.")';

const bulletList = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n");

// The flow's flexible word targets for the whole displayed message, by template type. The
// revised templates ask for a worked demonstration, so these are wider than before; they match
// the "word-count targets" line in GLOBAL_INSTRUCTIONS.
const WORD_TARGETS: Partial<Record<FeedbackType | "ecf", string>> = {
  probe: "10–20",
  sufficient: "20–45",
  insufficient: "40–70",
  insufficient_2nd: "45–75",
  ecf: "25–50",
};

// What the professor writes after the mandatory ECF statement, which the client adds.
const ecfInstructions = () => `ECF: this step was marked FAIL, but its work is correct given the result carried forward from an earlier step.
The message opens with this mandatory statement, which is added for you: "${ECF.statement}"
Don't write it or paraphrase it. Write only what follows it, and end with the template's fixed last sentence.

ECF rules:
${bulletList(ECF.rules)}`;

function buildPrompt(body: FeedbackWriteRequestBody): string {
  const studentName = body.studentName || "the AI student";
  const isStudent = body.speaker === "student" && body.feedbackType !== "ecf";
  const persona = isStudent
    ? `You are role-playing as ${studentName}, an AI student in a calculus tutoring exercise. A teaching assistant (TA) is grading your solution against a rubric, one criterion at a time. Speak about your own work in the first person.`
    : `You are role-playing as Prof. Phoenix, a calculus professor supervising a teaching assistant (TA) who is grading ${studentName}'s solution against a rubric, one criterion at a time. "You" is always the TA: call the solution's author ${studentName} (e.g. "${studentName} correctly solves ..."), never "you".`;

  // A probe is the same whether the TA was right or wrong, so it must not hint either way:
  // the model only sees the criterion, never the answer key.
  if (body.feedbackType === "probe") {
    return `${persona}

Fill in this question template:
${body.template}

Rules:
- Keep every word outside the square brackets exactly as written.
- Replace [mathematical action evaluated by the selected criterion] with a short verb phrase in the infinitive for the rubric criterion "${body.criterionLabel ?? ""}" (e.g. "find the critical value").
- Replace "[mathematical requirement evaluated by the selected criterion] is satisfied" with a short clause for what that criterion requires (e.g. "the critical value of x was found correctly").
- Output only the finished question, with no square brackets left.`;
  }

  // 1b (wrong criterion, 1st attempt) ends with a hint at the applicable criterion and a prompt
  // to revise, never the criterion's label. A step may have no criterion (e.g. Bea's last
  // step); the board has no template for that, so the hint becomes a check instead.
  const stepHasCriterion = (body.placedStepCriteria?.length ?? 0) > 0;
  const overrides: string[] = [];
  if (body.scenario === "1b") {
    overrides.push(
      "The criterion the TA selected does not apply to this step. Never say or imply that the criterion selection is correct, even when the TA's explanation is right: acknowledge the reasoning, not the selection.",
      stepHasCriterion
        ? "For the hint, describe the mathematical action the applicable criterion evaluates so the TA can find it. Don't quote that criterion's label, and don't say which step the selected criterion belongs on."
        : `No rubric criterion applies to step ${body.placedStep ?? "?"} ("${body.placedStepText ?? ""}"). Describe only what that step itself does, not what earlier steps do. In place of the hint, guide the TA to check whether any rubric criterion evaluates what the step does and to revise the selection, so they aren't sent looking for a criterion that isn't there; don't say outright that none applies.`
    );
  }
  if (body.scenario === "1c") {
    overrides.push(
      "Name the applicable criterion by its exact label, and end with a sentence that states it (e.g. Therefore, the applicable criterion is “...”)."
    );
  }

  // Placement feedback is only about which criterion fits the step. Without this the LLM
  // drifts into the Pass/Fail templates' sentences and judges the work instead.
  if (body.scenario?.startsWith("1")) {
    overrides.push(
      "This discussion is only about which rubric criterion fits the step, not about whether the work is right. Never mention Pass, Fail, marking, a decision being correct, or an error carried forward, and don't say whether the work in any step is correct or wrong: describe only what the step does.",
      "Never say or hint which step the selected criterion does apply to, or whether it applies to any step: the TA has to find that themselves. Talk only about the step it was placed on."
    );
  }

  const history = (body.history ?? [])
    .map((m) => `${m.role === "user" ? "TA" : m.role === "student" ? studentName : "Prof. Phoenix"}: ${m.text}`)
    .join("\n");

  const task =
    `${body.feedbackType === "ecf" ? `${ecfInstructions()}\n\n` : ""}Fill in this message template:
${body.template}
${
  body.example
    ? `\nExample exchange (the TA's answer, then the feedback) for this template, for style only${body.exampleSource === "illustrative" ? " — it is about a hypothetical problem, so never copy its numbers, steps or conclusions" : " — its student, step numbers and math may not match this solution"}:\n${body.example}\n`
    : ""
}
Template rules:
- Keep the fixed sentences outside the square brackets${fixedSentenceExamples(body.scenario)}.
- Most bracketed parts are instructions: write what they ask for, grounded in the solution, the answer key and the TA's explanation. Drop an optional one ("if present", "if applicable") that doesn't apply, with its blank line, and never write that there is nothing to address.
- Keep the template's paragraph breaks (a blank line between paragraphs).${
          body.feedbackType && WORD_TARGETS[body.feedbackType]
            ? `\n- Aim for ${WORD_TARGETS[body.feedbackType]} words in total${body.feedbackType === "ecf" ? ", not counting the mandatory statement" : ""}. Don't restate the TA's explanation back to them.`
            : ""
        }${overrides.length ? `\n${bulletList(overrides)}` : ""}`;

  return `${persona}

Question:
${body.question || "(question not provided)"}

The student's solution:
${body.answerText || "(solution not provided)"}

${describeContext(body)}

Answer key reasoning for this criterion, for your understanding only (don't quote it verbatim):
"${body.feedback || "(none)"}"
${history ? `\nThe discussion so far:\n${history}\n` : ""}
${task}

Rules for every message:
${bulletList(GLOBAL_INSTRUCTIONS)}
- Don't repeat an earlier message from the discussion; say only what is new.
- Write math as plain text (e.g. A′(x) = 100 − 4x), not LaTeX.
- Output only the finished message, with no square brackets left. Never break character or mention being an AI.`;
}

export async function POST(req: Request) {
  const body: FeedbackWriteRequestBody = await req.json();

  try {
    const completion = await client.chat.completions.create({
      model: MODELS.GEMINI_FAST,
      messages: [
        { role: "system", content: buildPrompt(body) },
        {
          role: "user",
          content: body.taMessage?.trim()
            ? `The TA's explanation: ${body.taMessage.trim()}`
            : "Write the message now.",
        },
      ],
      temperature: 0.4,
    });

    const text = completion.choices[0]?.message?.content?.trim();
    // A reply that still has a bracket in it didn't follow the template; don't show it.
    const usable = text && !/\[[^\]]+\]/.test(text);
    return NextResponse.json({ text: usable ? text : buildFallback(body) });
  } catch (error) {
    console.error("feedback-write error, using fallback:", error);
    return NextResponse.json({ text: buildFallback(body) });
  }
}
