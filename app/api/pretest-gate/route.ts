import { NextRequest, NextResponse } from "next/server";
import getFirestore from "@/lib/firestore";

/**
 * Whether the pre-test gate stopped this participant: one document read in
 * `pretest_stops` (written by /api/log when a failed `pretest_gate` event
 * arrives). Lets the study turn them away in any browser, not just the one
 * they were stopped in.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const subject = req.nextUrl.searchParams.get("subject")?.trim();
  if (!subject || subject === "unknown") return NextResponse.json({ stopped: false });
  try {
    const doc = await getFirestore().collection("pretest_stops").doc(subject).get();
    return NextResponse.json({ stopped: doc.exists });
  } catch (err) {
    console.error("pretest-gate check failed:", err);
    return NextResponse.json({ stopped: false, error: "check failed" }, { status: 500 });
  }
}
