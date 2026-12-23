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
// ECF (an error carried forward, flagged in the answer key) adds the professor's mandatory
// statement. The client puts the statement itself at the start of the message; this route
// writes what follows it: "merge" (the professor's ordinary feedback, in ECF order),
// "standalone" (no ordinary feedback was given) or "append" (after the student's feedback).

type FeedbackWriteRequestBody = {
  scenario?: FeedbackScenario;
  // "ecf": a separate professor message about the error carried forward.
  feedbackType?: FeedbackType | "ecf";
  speaker?: CommentSpeaker;
  // Template with code-fillable slots already filled (null for an ECF message), and the
  // bracketed parts left for the LLM.
  template?: string | null;
  placeholders?: string[];
  // This criterion's example exchange, as a style reference. "illustrative" examples are for
  // a hypothetical problem whose numbers don't match this solution.
  example?: string | null;
  exampleSource?: string | null;
  ecfMode?: "merge" | "standalone" | "append" | null;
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

// Where the criterion actually goes, said to the TA after a wrong placement.
function belongsOn(body: FeedbackWriteRequestBody): string {
  const label = `"${body.criterionLabel ?? "this criterion"}"`;
  return body.expectedStep == null
    ? `No step of ${body.studentName ?? "the student"}'s work addresses ${label}, so leave it unselected.`
    : `${label} belongs on step ${body.expectedStep}.`;
}

// The closing judgment of an ECF message: confirm a correct mark, or state the correct one.
function ecfJudgment(body: FeedbackWriteRequestBody): string {
  return body.userStatus != null && body.userStatus === body.expectedStatus
    ? `Your ${title(body.userStatus)} decision is correct.`
    : `It should be marked ${title(body.expectedStatus)}.`;
}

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

  switch (body.feedbackType) {
    case "ecf":
      return `${reason}\n\n${ecfJudgment(body)}`;
    case "probe":
      if (group === "1") return `What about Step ${step} makes you think the selected criterion applies?`;
      if (group === "2") return `What in the student's work in Step ${step} shows that the criterion is satisfied?`;
      return `Where did I go wrong in Step ${step}?`;
    case "sufficient":
      if (scenario === "1a" || scenario === "2a") return `Exactly! ${reason}`;
      if (scenario === "1b") return `Exactly! You've recognized why your original criterion selection was incorrect.\n\n${applicable}`;
      if (scenario === "2b") return `Exactly! ${reason}\n\nTherefore, the step should be marked Fail.`;
      if (scenario === "3a") return `Oh, I see! ${reason}`;
      return `Oh, I see! ${reason}\n\nMy work should therefore be marked Pass.`;
    case "insufficient":
      if (scenario === "1a") return `Your criterion selection is correct.\n\n${reason}`;
      if (scenario === "1b")
        return body.placedStepCriteria?.length
          ? `Step ${step} does something different from what the selected criterion evaluates.\n\nLook at what this step does, and find the criterion that evaluates that.`
          : `Step ${step} does something different from what the selected criterion evaluates.\n\nCheck whether any rubric criterion evaluates what this step does.`;
      if (scenario === "2a") return `Your Pass decision is correct.\n\n${reason}`;
      if (scenario === "2b") return `The work in Step ${step} doesn't meet everything the criterion requires.\n\nCompare the step with the criterion again.`;
      if (scenario === "3a") return `Your Fail decision is correct.\n\n${reason}`;
      return `${reason}\n\nTherefore, Step ${step} meets the criterion.`;
    case "insufficient_2nd":
      if (group === "1") return `${applicable}\n\n${belongsOn(body)}`;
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
    const where =
      body.expectedStep == null
        ? `No step of the solution addresses "${label}"; it should be left unselected.`
        : `"${label}" belongs on step ${body.expectedStep} ("${body.expectedStepText ?? ""}").`;
    return `The TA selected the criterion "${label}" for ${placed}. ${where} ${onStep}`;
  }
  const marked = `The criterion "${label}" is on ${placed}. The TA marked it ${title(body.userStatus).toUpperCase()}; the correct mark is ${title(body.expectedStatus).toUpperCase()}.`;
  return body.ecf
    ? `${marked}\nThis step carries forward an error from an earlier step (ECF). ${ECF.evaluationRule}`
    : marked;
}

// Examples of a template's fixed sentences, from its own group: a placement template has none
// of the Pass/Fail ones, and naming them made the LLM add them to placement feedback.
const fixedSentenceExamples = (scenario: FeedbackScenario | undefined) =>
  scenario?.startsWith("1")
    ? ' (e.g. "Your criterion selection is correct.")'
    : ' (e.g. "Your Pass decision is correct.", "Therefore, the step should be marked Fail.")';

const bulletList = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n");

// The flow's flexible word targets for the whole displayed message, by template type.
const WORD_TARGETS: Partial<Record<FeedbackType, string>> = {
  probe: "10–15",
  sufficient: "15–30",
  insufficient: "25–40",
  insufficient_2nd: "30–45",
};

// What the professor writes after the mandatory ECF statement, which the client adds.
function ecfInstructions(body: FeedbackWriteRequestBody): string {
  const intro = `The message opens with this mandatory statement, which is added for you: "${ECF.statement}"\nDon't write it, paraphrase it or repeat the ECF principle. Write only what follows it.`;
  const rules = bulletList(ECF.compositionRules);
  if (body.ecfMode === "merge") {
    return `${intro}
For this message the ECF order replaces the template's judgment-first order: acknowledge correct reasoning in the TA's explanation if present, cite concise evidence from this step, and end with the judgment or guidance the template gives (move a sentence like "Your Pass decision is correct." to the end). Keep the template's instructional content and how much of the answer it reveals.
Your part should be about 10–25 words, so the whole message stays near 40–55 words.

ECF rules:
${rules}`;
  }
  const after =
    body.ecfMode === "append"
      ? `This is a separate message from you, the professor, right after ${body.studentName ?? "the student"}'s own reply in the discussion below. Don't repeat evidence that reply already gave.`
      : "No other feedback was given on this grading action, so this message stands on its own.";
  return `${intro}
${after}
Then: acknowledge correct reasoning in the TA's explanation if there is one, briefly cite the mathematical evidence in this step, and end with this judgment: "${ecfJudgment(body)}"
Your part should be about 10–25 words, so the whole message stays near 40–55 words. No question.

ECF rules:
${rules}

Example of a whole ECF message (the statement, then the part you write), for style only:
${body.userStatus === body.expectedStatus ? ECF.standaloneExample : ECF.correctionExample}`;
}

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
- Replace [mathematical action evaluated by the criterion] with a short verb phrase in the infinitive for the rubric criterion "${body.criterionLabel ?? ""}" (e.g. "find the critical value").
- Output only the finished question, with no square brackets left.`;
  }

  // 1b Insufficient points the TA at the right criterion without naming it. A step may have
  // none (e.g. Bea's last step), and then there is no criterion to look for.
  const stepHasCriterion = (body.placedStepCriteria?.length ?? 0) > 0;
  const overrides: string[] = [];
  if (body.scenario === "1b" && body.feedbackType === "insufficient") {
    overrides.push(
      stepHasCriterion
        ? "Don't quote the label of the criterion that applies, and don't say which step the selected criterion belongs on: describe the mathematical action so the TA can find it."
        : `No rubric criterion applies to step ${body.placedStep ?? "?"} ("${body.placedStepText ?? ""}"). Describe only what that step itself does, not what earlier steps do. For the last part, guide the TA to check whether any rubric criterion evaluates what the step does, so they aren't sent looking for a criterion that isn't there; don't say outright that none applies.`
    );
  }
  // 1b Sufficient ends by naming the applicable criterion, which a step may not have.
  if (body.scenario === "1b" && body.feedbackType === "sufficient") {
    overrides.push(
      "Fill [correct criterion] with the exact label of the criterion that applies to the step. If no criterion applies, replace the whole last sentence with \"Therefore, none of the rubric criteria applies to this step.\""
    );
  }

  // Placement feedback is only about which criterion fits the step. Without this the LLM
  // drifts into the Pass/Fail templates' sentences and judges the work instead.
  if (body.scenario?.startsWith("1")) {
    overrides.push(
      "This discussion is only about which rubric criterion fits the step, not about whether the work is right. Never mention Pass, Fail, marking, a decision being correct, or an error carried forward, and don't say whether the work in any step is correct or wrong: describe only what the step does."
    );
  }

  const history = (body.history ?? [])
    .map((m) => `${m.role === "user" ? "TA" : m.role === "student" ? studentName : "Prof. Phoenix"}: ${m.text}`)
    .join("\n");

  const task =
    body.feedbackType === "ecf"
      ? ecfInstructions(body)
      : `Fill in this message template:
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
          body.ecfMode !== "merge" && body.feedbackType && WORD_TARGETS[body.feedbackType as FeedbackType]
            ? `\n- Aim for ${WORD_TARGETS[body.feedbackType as FeedbackType]} words in total. Don't restate the TA's explanation back to them.`
            : ""
        }${overrides.length ? `\n${bulletList(overrides)}` : ""}${
          body.ecfMode === "merge" ? `\n\n${ecfInstructions(body)}` : ""
        }`;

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
