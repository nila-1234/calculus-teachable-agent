import { NextResponse } from "next/server";
import { gradeTest } from "@/lib/tests/grade";
import type { CeilingCheck } from "@/lib/surveys/eligibility";

/**
 * Screening ceiling check (lib/surveys/eligibility.ts, applyCeilingCheck).
 *
 * Someone who self-reports Calculus II+ or 3+ calculus courses is no longer
 * screened out on that alone. Their screening Q5 — the worked optimization
 * problem, i.e. their pre-test version's Q1a — is graded here with the same
 * rubric and grader as the pre-test, and the caller screens them out only if
 * every rubric point is met.
 *
 * Always answers 200 with a CeilingCheck: a grading failure or timeout comes
 * back as { status: "error" }, which the caller treats as "admit".
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Past this, give up and admit rather than keep a participant waiting. */
const GRADE_TIMEOUT_MS = 25_000;

export async function POST(req: Request) {
  let check: CeilingCheck;
  try {
    const body = await req.json();
    const text = String(body?.answer ?? "").trim();
    const form = body?.form === "A" || body?.form === "B" ? body.form : null;
    if (!text || !form) {
      return NextResponse.json({ status: "error", error: "missing answer or version" } satisfies CeilingCheck);
    }

    const result = await Promise.race([
      gradeTest("pretest", { "1": { text } }, { form, items: ["1"] }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("grading timed out")), GRADE_TIMEOUT_MS)
      ),
    ]);

    const item = result.items.find((i) => i.itemId === "1");
    check =
      item && result.complete && item.points != null
        ? { status: "graded", points: item.points, maxPoints: item.maxPoints }
        : { status: "error", error: result.gradingError ?? "Q5 was not graded" };
  } catch (err) {
    check = { status: "error", error: err instanceof Error ? err.message : String(err) };
  }
  return NextResponse.json(check, { headers: { "Cache-Control": "no-store" } });
}
