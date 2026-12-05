import { NextRequest, NextResponse } from "next/server";
import getFirestore from "@/lib/firestore";

/**
 * Whether this participant was stopped, and the state of their one sitting
 * (lib/sitting.ts): two document reads, `pretest_stops` and `sittings`, both
 * written by /api/log. Lets the study turn them away in any browser, not just
 * the one they were stopped in or started in.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const subject = req.nextUrl.searchParams.get("subject")?.trim();
  if (!subject || subject === "unknown") return NextResponse.json({ stopped: false, sitting: "none" });
  try {
    const db = getFirestore();
    const [stop, sitting] = await Promise.all([
      db.collection("pretest_stops").doc(subject).get(),
      db.collection("sittings").doc(subject).get(),
    ]);
    const state = !sitting.exists ? "none" : sitting.data()?.done_at ? "done" : "open";
    return NextResponse.json({ stopped: stop.exists, sitting: state });
  } catch (err) {
    console.error("pretest-gate check failed:", err);
    return NextResponse.json({ stopped: false, error: "check failed" }, { status: 500 });
  }
}
