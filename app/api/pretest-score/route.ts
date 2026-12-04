import { NextResponse } from "next/server";
import { gradeTest } from "@/lib/tests/grade";
import { writeStoredGrade } from "@/lib/tests/grade-store";
import type { PretestScore } from "@/lib/tests/pretest-gate";
import type { TestAnswers } from "@/lib/tests/types";

/**
 * The pre-test score check (lib/tests/pretest-gate.ts, applyScoreCeiling).
 *
 * At "Finish test" on the pre-test, a participant who already scores 90% or
 * more — on the whole pre-test, including screening Q5 (their version's Q1a) —
 * ends the study there: they already know the material (decided 2026-12-04).
 *
 * Grades with the same grader as the dashboard. One retry on a timeout, an
 * error or an incomplete result; after that it answers { status: "error" },
 * which the caller treats as "let through". A complete grade is stored, so the
 * dashboard reuses it instead of grading the same answers again.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Per attempt. Two attempts stay inside maxDuration. */
const GRADE_TIMEOUT_MS = 25_000;
const ATTEMPTS = 2;

async function gradeOnce(answers: TestAnswers, form: "A" | "B", items: string[]) {
  return Promise.race([
    gradeTest("pretest", answers, { form, items }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("grading timed out")), GRADE_TIMEOUT_MS)
    ),
  ]);
}

export async function POST(req: Request) {
  let score: PretestScore = { status: "error", error: "not graded" };
  try {
    const body = await req.json();
    const subjectId = typeof body?.subject_id === "string" ? body.subject_id.trim() : "";
    const form = body?.form === "A" || body?.form === "B" ? (body.form as "A" | "B") : null;
    const items = Array.isArray(body?.items) ? body.items.map(String) : null;
    const answers =
      body?.answers && typeof body.answers === "object" && !Array.isArray(body.answers)
        ? (body.answers as TestAnswers)
        : null;
    if (!form || !items?.length || !answers) {
      return NextResponse.json({ status: "error", error: "missing version, items or answers" } satisfies PretestScore);
    }

    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        const result = await gradeOnce(answers, form, items);
        if (result.complete && result.totalMaxPoints > 0) {
          if (subjectId) await writeStoredGrade(subjectId, "pretest", answers, result);
          score = {
            status: "graded",
            points: result.totalPoints,
            maxPoints: result.totalMaxPoints,
            attempts: attempt,
          };
          break;
        }
        score = { status: "error", error: result.gradingError ?? `ungraded: ${result.ungraded.join(", ")}` };
      } catch (err) {
        score = { status: "error", error: err instanceof Error ? err.message : String(err) };
      }
    }
  } catch (err) {
    score = { status: "error", error: err instanceof Error ? err.message : String(err) };
  }
  return NextResponse.json(score, { headers: { "Cache-Control": "no-store" } });
}
