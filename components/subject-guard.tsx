"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { hasSubjectId } from "@/lib/subject";
import { isPreviewActive } from "@/lib/preview";
import { isStoppedAfterPretest } from "@/lib/tests/pretest-gate";

/**
 * Routes reachable without a subject ID: the welcome page (where the study
 * starts), the surveys (where the ID is entered), the instructor tooling
 * (researcher-only, not part of a participant run), and the scenarios
 * section (/scenarios and /[id]/...) so it can be reached directly by URL
 * without first going through the pre-survey/pre-test.
 */
const EXEMPT = [
  /^\/$/,
  /^\/survey(\/|$)/,
  /^\/consent(\/|$)/,
  /^\/not-eligible(\/|$)/,
  /^\/instructor(\/|$)/,
  // Internal-testing sandbox: team only, nothing logged, no participant ID.
  /^\/internal_test(\/|$)/,
  /^\/scenarios(\/|$)/,
  /^\/[^/]+\/(question|create-rubric|grade-lines)(\/|$)/,
];

/**
 * Pages a participant stopped by the pre-test gate may still open: the
 * screen-out page itself, and team-only tooling.
 */
const OPEN_AFTER_STOP = [/^\/not-eligible(\/|$)/, /^\/instructor(\/|$)/, /^\/internal_test(\/|$)/];

/**
 * Keeps participants from reaching a logged step before they have an ID.
 * Landing on a test directly used to work fine and tag every event
 * "unknown", which is unrecoverable after the fact.
 *
 * Also keeps anyone the pre-test gate stopped (lib/tests/pretest-gate.ts) on
 * the screen-out page: a reload or the back button can't take them on.
 */
export default function SubjectGuard() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!pathname) return;
    // Instructor preview opens any page directly, with no subject ID.
    if (isPreviewActive()) return;

    if (isStoppedAfterPretest() && !OPEN_AFTER_STOP.some((pattern) => pattern.test(pathname))) {
      const query = window.location.search;
      router.replace(query ? `/not-eligible${query}` : "/not-eligible");
      return;
    }

    if (EXEMPT.some((pattern) => pattern.test(pathname))) return;
    if (hasSubjectId()) return;

    const query = window.location.search;
    router.replace(query ? `/survey/pre${query}` : "/survey/pre");
  }, [pathname, router]);

  return null;
}
