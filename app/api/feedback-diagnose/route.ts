import { NextResponse } from "next/server";
import client from "@/lib/openai";
import { MODELS } from "@/lib/models";

// Discussion mode 3 (lib/feedback-flow.ts): the one decision the LLM makes. After the TA
// explains their reasoning in reply to a probe, judge whether that explanation is sufficient.
// The verdict picks the Sufficient or Insufficient template; it never changes whether the
// criterion moves on or is tried again — the decision tree already knows that.
// After a wrong PASS (scenario 2b) it also says whether the TA recognized an error carried
// forward (ECF) but kept the PASS anyway; that picks the ECF Feedback instead.

type FeedbackDiagnoseRequestBody = {
  // "placement", "pass" or "fail": what the TA did.
  action?: "placement" | "pass" | "fail";
  // Whether that action was right (scenario a) or wrong on the 1st attempt (scenario b).
  correct?: boolean;
  question?: string;
  answerText?: string;
  criterionLabel?: string;
  placedStep?: number | null;
  placedStepText?: string;
  // null: no step of the answer addresses the criterion.
  expectedStep?: number | null;
  expectedStepText?: string;
  expectedStatus?: "pass" | "fail" | null;
  // Ground-truth reasoning from the answer key.
  feedback?: string;
  // The probe the TA was answering, and their reply.
  probe?: string;
  taMessage?: string;
};

// Where the criterion actually goes, for a wrong placement.
const belongsOn = (body: FeedbackDiagnoseRequestBody) =>
  body.expectedStep == null
    ? "no step of the solution addresses this criterion, so it should be left unselected"
    : `it belongs on step ${body.expectedStep} ("${body.expectedStepText ?? ""}")`;

function describeAction(body: FeedbackDiagnoseRequestBody): string {
  const label = body.criterionLabel ?? "this criterion";
  const placed = `step ${body.placedStep ?? "?"} ("${body.placedStepText ?? ""}")`;
  if (body.action === "placement") {
    return body.correct
      ? `The TA placed the criterion "${label}" on ${placed}. That is correct.`
      : `The TA placed the criterion "${label}" on ${placed}. That is wrong: ${belongsOn(body)}.`;
  }
  const marked = (body.action ?? "?").toUpperCase();
  return body.correct
    ? `The TA marked ${placed} ${marked} for the criterion "${label}". That is correct.`
    : `The TA marked ${placed} ${marked} for the criterion "${label}". That is wrong: it should be ${(body.expectedStatus ?? "?").toUpperCase()}.`;
}

// Scenario 2b: a wrong PASS, 1st attempt. The only place the ECF branch exists.
const checksEcf = (body: FeedbackDiagnoseRequestBody) =>
  body.action === "pass" && body.correct === false;

function buildPrompt(body: FeedbackDiagnoseRequestBody): string {
  const standard = body.correct
    ? `The TA's call was correct. Their explanation is SUFFICIENT if it gives a mathematically sound reason, specific to this step and criterion, for why the call is right. It is INSUFFICIENT if it is vague ("it just is", "I think so"), off-topic, contains a misconception, or gives a wrong reason for the right answer.`
    : `The TA's call was wrong. Their explanation is SUFFICIENT only if they recognize that their call was wrong AND give a mathematically sound reason why (what the step actually does, or what the criterion actually requires). It is INSUFFICIENT if they defend the wrong call, only say they're unsure, or admit the error without a sound reason.`;

  return `You judge a teaching assistant (TA) who is grading an AI student's calculus solution against a rubric, one criterion at a time.

Question:
${body.question || "(question not provided)"}

The student's solution:
${body.answerText || "(solution not provided)"}

${describeAction(body)}

Answer key reasoning for this criterion:
"${body.feedback || "(none)"}"

The TA was asked: "${body.probe ?? ""}"

${standard}

${
    checksEcf(body)
      ? `
Also decide "ecf". An error carried forward (ECF) is when a step's own procedure is done correctly, but it starts from a wrong result of an earlier step, so its result is still wrong. "ecf" is true only if BOTH hold:
- The answer key shows this step does carry forward an earlier error.
- The TA's explanation recognizes that (e.g. "the derivative is wrong, but the equation is solved correctly from it") and uses it to keep the PASS.
"ecf" is false otherwise, including when the TA recognizes the carried-forward error and agrees the step fails (judge that as sufficient or not as usual).
`
      : ""
  }
Do not reward length or confidence. Judge only the reasoning.
Answer with ONLY a JSON object: ${
    checksEcf(body)
      ? `{"sufficient": true|false, "ecf": true|false}`
      : `{"sufficient": true} or {"sufficient": false}`
  }.`;
}

export async function POST(req: Request) {
  const body: FeedbackDiagnoseRequestBody = await req.json();
  const reply = body.taMessage?.trim();

  // Nothing to judge: an empty reply can't be sufficient.
  if (!reply) return NextResponse.json({ sufficient: false, ecf: false });

  try {
    const completion = await client.chat.completions.create({
      model: MODELS.GEMINI_FAST,
      messages: [
        { role: "system", content: buildPrompt(body) },
        { role: "user", content: `TA's explanation: ${reply}` },
      ],
      temperature: 0,
      response_format: { type: "json_object" },
    });

    const raw = completion.choices[0]?.message?.content ?? "";
    const match = raw.match(/"sufficient"\s*:\s*(true|false)/);
    const ecf = checksEcf(body) && /"ecf"\s*:\s*true/.test(raw);
    return NextResponse.json({ sufficient: match?.[1] === "true", ecf });
  } catch (error) {
    // Insufficient is the safe fallback: that message still gives the correct reasoning.
    console.error("feedback-diagnose error, falling back to insufficient:", error);
    return NextResponse.json({ sufficient: false, ecf: false });
  }
}
