import { NextResponse } from "next/server";
import client from "@/lib/openai";
import { MODELS } from "@/lib/models";
import type { CommentSpeaker } from "@/lib/grading-voice";
import type { FeedbackScenario, FeedbackType } from "@/lib/feedback-templates";

// Discussion mode 3 (lib/feedback-flow.ts): fills the bracketed gaps of a Figma template that
// code couldn't fill (lib/feedback-templates.ts already put in step numbers and, for scenario
// 5, the criterion). The LLM keeps every word outside the brackets. Which template is said,
// and what happens next, is already decided.

type FeedbackWriteRequestBody = {
  scenario?: FeedbackScenario;
  feedbackType?: FeedbackType;
  speaker?: CommentSpeaker;
  // Template with code-fillable slots already filled, and the slots left for the LLM.
  template?: string;
  placeholders?: string[];
  // Figma example response, as a style reference. exampleFor names the criterion it was
  // written for when that is not this one.
  example?: string | null;
  exampleFor?: string | null;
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
  // The TA's explanation, for Sufficient / Insufficient feedback to respond to.
  taMessage?: string;
};

const upper = (status: string | null | undefined) => (status ?? "?").toUpperCase();

// Used when the LLM is unavailable: a plain line built from the answer key, so the TA
// still gets the substance of the feedback.
// Where the criterion actually goes, said to the TA after a wrong placement.
function belongsOn(body: FeedbackWriteRequestBody): string {
  const label = `"${body.criterionLabel ?? "this criterion"}"`;
  return body.expectedStep == null
    ? `No step of ${body.studentName ?? "the student"}'s work addresses ${label}, so leave it unselected.`
    : `${label} belongs on step ${body.expectedStep}.`;
}

function buildFallback(body: FeedbackWriteRequestBody): string {
  const label = `"${body.criterionLabel ?? "this criterion"}"`;
  const group = body.scenario?.[0];
  const reason = body.feedback ?? "";
  const step = body.placedStep ?? "?";

  const applicable = body.placedStepCriteria?.length
    ? `The applicable criterion for step ${step} is ${body.placedStepCriteria.map((c) => `"${c}"`).join(" and ")}.`
    : `None of the rubric criteria applies to step ${step}.`;
  const verdict = (status: string | null | undefined) =>
    `Therefore, step ${step} ${status === "pass" ? "meets" : "does not meet"} the criterion.`;

  switch (body.feedbackType) {
    case "probe":
      if (group === "1") return `What about Step ${step} makes you think the selected criterion applies?`;
      if (group === "2") return `What in the student's step ${step} shows it meets ${label}?`;
      return `Where did I go wrong on ${label}?`;
    case "sufficient":
      if (body.scenario === "1a") return `Exactly! ${reason}`;
      if (group === "1") return `Exactly! You've recognized why your original criterion selection was incorrect.\n\n${applicable}`;
      if (body.scenario === "3a") return `Oh, I see! ${reason}`;
      if (body.scenario === "3b") return `Oh, I see! ${reason} Can you change my mark to 'pass'?`;
      return `Exactly! ${reason}\n\n${verdict(body.expectedStatus)}`;
    case "insufficient":
      if (body.scenario === "1a") return `Your criterion selection is correct.\n\n${reason}`;
      if (group === "1") return `Take another look at what step ${step} does and which criterion evaluates that.`;
      if (body.scenario === "2a") return `Your Pass decision is correct.\n\n${reason}`;
      if (body.scenario === "3a") return `Your Fail decision is correct.\n\n${reason}`;
      return `${reason}\n\n${verdict(body.expectedStatus)}`;
    case "ecf_recognized":
      return `Good observation! ${body.studentName ?? "The student"} carries an earlier error forward here.\n\nHowever, the result is still wrong for the original problem: ${reason}\n\n${verdict("fail")}`;
    case "insufficient_2nd":
      if (group === "1") return `${applicable}\n\n${belongsOn(body)}`;
      return `Step ${step} should be marked ${body.expectedStatus === "pass" ? "Pass" : "Fail"}.\n\n${reason}`;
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
  return `The criterion "${label}" is on ${placed}. The TA marked it ${upper(body.userStatus)}; the correct mark is ${upper(body.expectedStatus)}.`;
}

function buildPrompt(body: FeedbackWriteRequestBody): string {
  const studentName = body.studentName || "the AI student";
  const persona =
    body.speaker === "student"
      ? `You are role-playing as ${studentName}, an AI student in a calculus tutoring exercise. A teaching assistant (TA) is grading your solution against a rubric, one criterion at a time.`
      : `You are role-playing as a calculus professor supervising a teaching assistant (TA) who is grading ${studentName}'s solution against a rubric, one criterion at a time.`;

  // A probe is the same whether the TA was right or wrong, so it must not hint either way:
  // the model only sees the criterion, never the answer key.
  if (body.feedbackType === "probe") {
    return `${persona}

Fill in this message template:
${body.template}

Rules:
- Keep every word outside the square brackets exactly as written.
- Replace [criterion] with a short verb phrase for the rubric criterion "${body.criterionLabel ?? ""}" (e.g. "computes the derivative"). Replace [criterion action] with the same phrase in the past tense (e.g. "computed the derivative").
- Output only the finished message, with no square brackets left.`;
  }

  // 1b Insufficient points the TA at the right criterion without naming it. A step may have
  // none (e.g. Bea's last step), and then there is no criterion to look for.
  const stepHasCriterion = (body.placedStepCriteria?.length ?? 0) > 0;
  const noReveal =
    body.scenario === "1b" && body.feedbackType === "insufficient"
      ? stepHasCriterion
        ? "\n- Don't quote the label of the criterion that applies, and don't say which step the selected criterion belongs on: describe the mathematical action so the TA can find it."
        : `\n- No rubric criterion applies to step ${body.placedStep ?? "?"} ("${body.placedStepText ?? ""}"). Describe only what that step itself does, not what earlier steps do. Replace the last sentence ("Look for a criterion that evaluates ...") with "Check whether any rubric criterion evaluates [what the step does]." so the TA isn't sent looking for a criterion that isn't there, and don't say outright that none applies.`
      : "";
  // 1b Sufficient ends by naming the applicable criterion, which a step may not have.
  const noCriterion =
    body.scenario === "1b" && body.feedbackType === "sufficient"
      ? "\n- Fill [correct criterion] with the exact label of the criterion that applies to the step. If no criterion applies, replace the whole last sentence with \"Therefore, none of the rubric criteria applies to this step.\""
      : "";

  return `${persona}

Question:
${body.question || "(question not provided)"}

The student's solution:
${body.answerText || "(solution not provided)"}

${describeContext(body)}

Answer key reasoning for this criterion, for your understanding only (don't quote it verbatim):
"${body.feedback || "(none)"}"

Fill in this message template:
${body.template}
${
    body.example
      ? `\nExample of a finished message${body.exampleFor ? ` for a different criterion ("${body.exampleFor}")` : " for this criterion"}, for style only (its student, step numbers and math may not match this solution):\n${body.example}\n`
      : ""
  }
Rules:
- Keep every word outside the square brackets exactly as written.
- Replace each bracketed part with content grounded in the solution and the answer key above. Don't invent math facts.
- Speak to the TA directly as "you" (e.g. "Your explanation ..."), never as "the TA".
- Some bracketed parts are instructions (e.g. "[Address any identifiable misconception in the TA's explanation.]", "[If an error is carried forward, ...]"). Follow them using the TA's message and the answer key; if they don't apply, drop them entirely, along with the blank line around them (never write that there is nothing to address).
- Keep the template's line breaks. Inside a bracketed part you may use short "- " bullet lines or a worked line of math on its own line, as the example does. Write math as plain text (e.g. A′(x) = 100 − 4x), not LaTeX.
- An error carried forward (ECF) is when a step's own procedure is correct but starts from a wrong earlier result. When the answer key shows one, say which earlier step the error comes from and that this step's procedure is otherwise correct.
- [criterion] is the rubric criterion "${body.criterionLabel ?? ""}"; phrase it to fit the sentence.${noReveal}${noCriterion}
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
