import { NextRequest, NextResponse } from "next/server";
import { authorizeInstructor } from "@/lib/instructor-auth";
import { cohortStart } from "@/lib/tests/cohort";
import { loadStudyCohortCached } from "@/lib/tests/study-data";
import { buildStep1Analysis } from "@/lib/tests/question-analysis";
import { buildChatAnalysis } from "@/lib/tests/chat-analysis";
import { chatKey } from "@/lib/tests/instruction-analysis";
import { codeExplanations } from "@/lib/tests/question-codes";

/**
 * Instructor-only: AI-codes the agent arm's written explanations that have no
 * code yet — Step 1 (why they chose an option) and Step 3 (their replies in
 * the grading chat) — see lib/tests/question-codes.ts. Run from the
 * dashboard's "Code explanations" button; the dashboard then reloads.
 * Covers everyone in the study cohort (excluded participants too, so the codes
 * are there if "Show excluded" is turned on).
 */

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const denied = authorizeInstructor(req);
  if (denied) return denied;
  try {
    const includeTeamTests = req.nextUrl.searchParams.get("tests") === "1";
    const docs = await loadStudyCohortCached(cohortStart(req.nextUrl.searchParams.get("pilot") === "1"), {
      includeTeamTests,
    });

    const step1 = buildStep1Analysis(docs);
    const labels = Object.fromEntries(step1.parts.map((p) => [p.partId, p.label]));
    const step1Result = await codeExplanations(
      "step1",
      step1.attempts.map((a) => ({
        key: a.key,
        context: { question_part: labels[a.partId] ?? `Part ${a.partId}`, chosen_option: a.choiceText },
        explanation: a.explanation,
      }))
    );

    const chat = buildChatAnalysis(docs);
    const chatResult = await codeExplanations(
      "chat",
      chat.explanations.map((e) => ({
        key: chatKey(e),
        context: {
          ai_student: e.answer,
          rubric_criterion: e.criterion,
          decision: e.decision === "status" ? "marked pass or fail" : "placed the criterion on a step",
          decision_was_right: e.moveRight == null ? "unknown" : e.moveRight ? "yes" : "no",
        },
        explanation: e.reply,
      }))
    );

    return NextResponse.json(
      {
        codedNow: step1Result.codedNow + chatResult.codedNow,
        coded: step1Result.coded + chatResult.coded,
        written: step1Result.written + chatResult.written,
        errors: [...step1Result.errors, ...chatResult.errors],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Instruction coding failed:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
