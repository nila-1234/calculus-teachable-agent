import { LESSON_SEQUENCE } from "@/lib/lessons/definitions";

export const PREVIEW_PARAM = "preview";

/**
 * Instructor preview mode.
 *
 * The participant flow is strictly linear — you cannot reach the post-survey
 * without completing everything before it. Preview mode exists so an instructor
 * can open any page directly to check its content, without answering anything
 * and without the run being recorded.
 *
 * Two properties matter and are enforced elsewhere:
 *  - logEvent() drops every event while preview is active, so browsing never
 *    pollutes the study data with "unknown" subjects.
 *  - SubjectGuard does not redirect, so pages open without a subject ID.
 */
const PREVIEW_SESSION_KEY = "previewMode";

/** /scenarios, the scenario step routes, and the lesson routes. */
function isInstructionRoute(pathname: string): boolean {
  return (
    pathname === "/scenarios" ||
    /^\/\d+(\/|$)/.test(pathname) ||
    pathname.startsWith("/lesson/")
  );
}

export function isPreviewActive(): boolean {
  if (typeof window === "undefined") return false;

  try {
    if (new URLSearchParams(window.location.search).has(PREVIEW_PARAM)) {
      sessionStorage.setItem(PREVIEW_SESSION_KEY, "1");
      return true;
    }

    // The welcome page is where a real run begins, so reaching it without the
    // flag ends preview for this tab. This stops a leftover marker from
    // silently suppressing a participant's logging.
    if (window.location.pathname === "/") {
      sessionStorage.removeItem(PREVIEW_SESSION_KEY);
      return false;
    }

    // The instruction pages rebuild their query string as they navigate and can
    // drop the flag, so preview has to survive that — but only within the
    // instruction phase, so every other route still requires the flag
    // explicitly.
    return (
      sessionStorage.getItem(PREVIEW_SESSION_KEY) === "1" &&
      isInstructionRoute(window.location.pathname)
    );
  } catch {
    return false;
  }
}

/** Ends preview for this tab. */
export function clearPreviewMode(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(PREVIEW_SESSION_KEY);
  } catch {
    /* ignore unavailable storage */
  }
}

/** Instructor tooling pages are never part of a participant run. */
export function isInstructorRoute(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.pathname.startsWith("/instructor");
}

/** The internal-testing sandbox (/internal_test) — team only, never study data. */
export function isInternalTestRoute(): boolean {
  if (typeof window === "undefined") return false;
  return window.location.pathname.startsWith("/internal_test");
}

/**
 * True wherever events must not be recorded: instructor preview, and the
 * instructor tooling pages themselves. The preview hub has no ?preview flag of
 * its own, so without the route check its page views leaked into the logs as
 * subject "unknown".
 */
export function isNonParticipantContext(): boolean {
  return isPreviewActive() || isInstructorRoute() || isInternalTestRoute();
}

/** Adds the preview flag to a path, preserving any existing query string. */
export function previewHref(path: string): string {
  const [base, existing] = path.split("?");
  const params = new URLSearchParams(existing ?? "");
  params.set(PREVIEW_PARAM, "1");
  return `${base}?${params.toString()}`;
}

export type PreviewPhase = {
  id: string;
  label: string;
  description: string;
  /** Path without the preview flag; previewHref() adds it. */
  path: string;
  /** Differs by test version: the preview offers Version A and Version B (?form=). */
  versions?: boolean;
  /**
   * A shortcut card only: the page is already a stop inside another phase
   * (e.g. the tutorial inside Instructions), so Previous / Next skip it.
   */
  cardOnly?: boolean;
};

/**
 * The five phases an instructor may want to inspect, in participant order.
 *
 * Instructions enters at the scenario list; from there the scenario's own flow
 * (question -> create-rubric -> grade-lines) takes over, because that phase must
 * stay fully interactive for the AI conversation to be testable.
 */
export const PREVIEW_PHASES: PreviewPhase[] = [
  {
    id: "screening",
    label: "Screening",
    description:
      "The eligibility questions shown before anything else. Ineligible answers end the run. Q5 is the Q1a of the participant's pre-test version.",
    path: "/survey/screening",
    versions: true,
  },
  {
    id: "consent",
    label: "Consent form",
    description: "The IRB consent form, shown to eligible participants only.",
    path: "/consent",
  },
  {
    id: "not-eligible",
    label: "Not eligible",
    description: "The dead end shown to participants screened out at the screening questions.",
    path: "/not-eligible",
  },
  {
    id: "pre-survey",
    label: "Pre-survey",
    description: "The survey participants complete before anything else.",
    path: "/survey/pre",
  },
  {
    id: "pre-test",
    label: "Pre-test",
    description:
      "The optimization assessment taken before instruction: the four short Q1 problems on one page in a shuffled order, then Questions 2 and 3.",
    path: "/test/pretest",
    versions: true,
  },
  {
    id: "study-ended",
    label: "Stopped after pre-test",
    description:
      "The dead end for participants the pre-test check stops: AI use (pasted text or AI-style wording), minimal effort, or already scoring 90%+.",
    path: "/study-ended",
  },
  {
    id: "instructions",
    label: "Instructions",
    description:
      "One of the two instruction arms: the teachable-agent scenario. Fully interactive here, including the AI conversation.",
    path: "/scenarios",
  },
  {
    id: "tutorial",
    label: "Tutorial",
    description:
      "The worked example at the start of Step 3 (agent arm): Prof. Phoenix grades two steps of Sam's answer with the participant before they grade Alex.",
    path: "/5/worked-example",
    cardOnly: true,
  },
  {
    id: "lessons",
    label: "Lesson",
    description:
      "The other instruction arm: two ported course lessons with their own questions, hints, and feedback. Participants are assigned to one arm or the other automatically.",
    path: "/lesson/1",
  },
  {
    id: "post-test",
    label: "Post-test",
    description:
      "The parallel assessment taken after instruction — the other version from the pre-test.",
    path: "/test/posttest",
    versions: true,
  },
  {
    id: "post-survey",
    label: "Post-survey",
    description: "The closing survey.",
    path: "/survey/post",
  },
];

/**
 * Which phase a path belongs to. Scenario step routes (/1/question and friends)
 * all resolve to the Instructions phase.
 */
export function phaseIndexForPath(pathname: string): number {
  if (/^\/\d+(\/|$)/.test(pathname)) {
    return PREVIEW_PHASES.findIndex((phase) => phase.id === "instructions");
  }
  if (pathname.startsWith("/lesson/")) {
    return PREVIEW_PHASES.findIndex((phase) => phase.id === "lessons");
  }
  return PREVIEW_PHASES.findIndex((phase) => phase.path === pathname);
}

/** The scenario a path refers to, so the bar stays on the same one. */
export function scenarioIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/(\d+)(\/|$)/);
  return match ? match[1] : null;
}

/** The scenario's own steps, in the order a participant meets them. */
const SCENARIO_STEPS: { label: string; segment: string }[] = [
  { label: "Question", segment: "question" },
  { label: "Create rubric", segment: "create-rubric" },
  { label: "Worked example", segment: "worked-example" },
  { label: "Grade lines", segment: "grade-lines" },
];

export type PreviewStop = { label: string; path: string };

/**
 * Every page Previous/Next steps through, with the instruction phase expanded
 * into its individual steps.
 *
 * Expanded here rather than by enabling each scenario page's own Next button:
 * those buttons are gated on finishing the step, the gating differs per page,
 * and the pages are actively worked on elsewhere. Driving navigation from the
 * preview bar keeps all of it in one place.
 */
export function previewStops(scenarioId: string | number): PreviewStop[] {
  const stops: PreviewStop[] = [];

  for (const phase of PREVIEW_PHASES) {
    if (phase.cardOnly) continue;
    stops.push({ label: phase.label, path: phase.path });

    if (phase.id === "instructions") {
      for (const step of SCENARIO_STEPS) {
        stops.push({
          label: step.label,
          path: `/${scenarioId}/${step.segment}`,
        });
      }
    }

    // The lesson phase's own entry is the first lesson, so only the rest are
    // added here — otherwise Next would visit the first lesson twice.
    if (phase.id === "lessons") {
      for (let i = 1; i < LESSON_SEQUENCE.length; i += 1) {
        stops.push({ label: `Lesson ${i + 1}`, path: `/lesson/${i + 1}` });
      }
    }
  }

  return stops;
}

export function stopIndexForPath(
  pathname: string,
  scenarioId: string | number
): number {
  return previewStops(scenarioId).findIndex((stop) => stop.path === pathname);
}
