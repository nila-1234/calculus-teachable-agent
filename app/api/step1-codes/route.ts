import { NextRequest, NextResponse } from "next/server";
import { authorizeInstructor } from "@/lib/instructor-auth";
import { studyStart } from "@/lib/tests/cohort";
import { loadStudyCohortCached } from "@/lib/tests/study-data";
import { buildStep1Analysis } from "@/lib/tests/question-analysis";
import { codeExplanations } from "@/lib/tests/question-codes";

/**
 * Instructor-only: AI-codes the agent arm's Step 1 explanations that have no
 * code yet (lib/tests/question-codes.ts). Run from the dashboard's "Code
 * explanations" button; the dashboard then reloads to show the codes.
 * Covers everyone in the study cohort (excluded participants too, so the
 * codes are there if "Show excluded" is turned on).
 */

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const denied = authorizeInstructor(req);
  if (denied) return denied;
  try {
    const includeTeamTests = req.nextUrl.searchParams.get("tests") === "1";
    const docs = await loadStudyCohortCached(studyStart(), { includeTeamTests });
    const analysis = buildStep1Analysis(docs);
    const labels = Object.fromEntries(analysis.parts.map((p) => [p.partId, p.label]));
    const result = await codeExplanations(analysis.attempts, labels);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Step 1 coding failed:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
