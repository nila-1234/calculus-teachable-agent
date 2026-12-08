import { NextRequest, NextResponse } from "next/server";
import getFirestore from "@/lib/firestore";
import { authorizeInstructor } from "@/lib/instructor-auth";
import {
  buildPairReport,
  collectSubmissions,
  toCsv,
  type LogDoc,
} from "@/lib/tests/report";
import { buildInsights } from "@/lib/tests/insights";
import { buildFlowSummary } from "@/lib/tests/flow";
import { buildEventSheet, fullFlowSubjects } from "@/lib/tests/export";
import { dropExcluded, exclusionFor, EXCLUSIONS, EXCLUSION_LABELS } from "@/lib/tests/exclusions";
import { buildAiPerformance } from "@/lib/tests/ai-performance";
import { buildPosttestEffort } from "@/lib/tests/posttest-effort";
import { buildChatAnalysis } from "@/lib/tests/chat-analysis";
import { applyCodes, buildStep1Analysis, CATEGORY_LABELS } from "@/lib/tests/question-analysis";
import { readCodes } from "@/lib/tests/question-codes";
import { buildInstructionAnalysis } from "@/lib/tests/instruction-analysis";
import type { FlowSummary } from "@/lib/tests/flow";
import { buildAiCheck, instructionFlags, keystrokeAnswers } from "@/lib/tests/ai-check";
import { buildScreeningOutcomes } from "@/lib/tests/screening-outcomes";
import {
  buildAnswersSheet,
  buildParticipantsSheet,
  buildScreeningSheet,
} from "@/lib/tests/study-export";
import { rehydrateLog } from "@/lib/log-rehydrate";
import { cohortStart, dropTestRuns, filterTeamTests, isCohort } from "@/lib/tests/cohort";
import {
  cohortFingerprint,
  gradeSubmissions,
  loadStudyCohortCached,
} from "@/lib/tests/study-data";
import { splitScreeningQ1a } from "@/lib/tests/screening-q1a";

/**
 * Instructor-only grading export.
 *
 * Grades are never returned to a participant: this endpoint refuses every
 * request unless GRADING_EXPORT_TOKEN is set in the environment AND the caller
 * presents it. It fails closed — an unset token disables the endpoint entirely
 * rather than leaving it open, so forgetting to configure it cannot expose
 * scores.
 *
 * Nothing in the participant flow links to or calls this.
 */

export const dynamic = "force-dynamic";
// The backstop grading of finished-but-ungraded runs needs LLM round-trips.
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const denied = authorizeInstructor(req);
  if (denied) return denied;

  try {
    const format = req.nextUrl.searchParams.get("format") ?? "json";
    const subject = req.nextUrl.searchParams.get("subject");
    const env = req.nextUrl.searchParams.get("env");
    // Escape hatch: force a re-grade after changing the key or the rubric.
    const regrade = req.nextUrl.searchParams.has("regrade");

    // ?cohort=study: the new study's recruits only (screened since STUDY_START).
    // ?tests=1 also shows the team's own test- runs, which are otherwise hidden.
    const cohort = req.nextUrl.searchParams.get("cohort");
    const isStudy = isCohort(cohort);
    const includeTeamTests = req.nextUrl.searchParams.get("tests") === "1";
    // ?pilot=1: start from the pilot (Nov 23) instead, to show earlier participants.
    const start = cohortStart(req.nextUrl.searchParams.get("pilot") === "1");

    // ?format=status: a cheap fingerprint for the dashboard's auto-refresh. Count
    // aggregations only — no documents are read — so polling it costs almost
    // nothing. The dashboard reloads the full summary only when it changes.
    // Counts milestones (a step finished) rather than every event, so a
    // participant clicking through a step doesn't trigger a reload each poll.
    if (format === "status") {
      const db = getFirestore();
      const [events, grades] = await Promise.all([
        cohortFingerprint(start),
        db.collection("grades").count().get(),
      ]);
      return NextResponse.json(
        {
          start,
          fingerprint: `${events}:${grades.data().count}`,
          checkedAt: new Date().toISOString(),
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    let docs: LogDoc[];
    if (isStudy) {
      docs = await loadStudyCohortCached(start, { includeTeamTests });
      if (subject) docs = docs.filter((d) => d.subject_id === subject);
      if (env) docs = docs.filter((d) => d.env === env);
    } else {
      // The whole event stream — survey, scenario and timing events all feed the
      // subject sheet, so filtering to test events here would silently empty it.
      let query: FirebaseFirestore.Query = getFirestore().collection("logs");
      if (subject) query = query.where("subject_id", "==", subject);
      if (env) query = query.where("env", "==", env);
      query = query.orderBy("timestamp", "asc");

      const snapshot = await query.get();
      // Claude's test runs (pid claude-test-…) and the team's test- runs are
      // fake data: never in the all-participants results.
      docs = filterTeamTests(
        dropTestRuns(snapshot.docs.map((doc) => rehydrateLog(doc.data()) as LogDoc)),
        false
      );
    }

    // The study grades only runs that finished every step: someone who stops
    // partway is never graded. (The all-participants view keeps grading every
    // submitted test, as before.) Finished runs are normally graded already, by
    // /api/log when the post-survey arrives; this is the backstop for any that
    // failed there, and otherwise just reads the stored grades.
    // Excluded participants (lib/tests/exclusions.ts) keep all their data but
    // are left out of the analysis unless ?excluded=1. `allDocs` still counts
    // them where they really happened: the screening funnel, AI use vs
    // performance, and the exports.
    const allDocs = docs;
    const showExcluded = req.nextUrl.searchParams.get("excluded") === "1";
    if (isStudy && !showExcluded) docs = dropExcluded(allDocs);
    const inAnalysis = new Set(docs.map((d) => d.subject_id));

    const finished = isStudy ? fullFlowSubjects(allDocs) : null;
    const submissions = collectSubmissions(allDocs).filter(
      (s) => !finished || finished.has(s.subjectId)
    );
    const { graded: allFullGrades, gradedFresh } = await gradeSubmissions(submissions, { regrade });
    const fullGrades = allFullGrades.filter((g) => inAnalysis.has(g.submission.subjectId));

    // Screening Q1a is graded with the pre-test but only that side has it, so it
    // is taken out of every pre/post figure and reported on its own. `graded`
    // below is the comparable set; `fullGrades` is kept for the "not fully
    // graded" list (so a Q1a the grader missed is still flagged) and the raw
    // JSON export.
    const { comparable: graded, screeningQ1a } = splitScreeningQ1a(fullGrades);
    const { comparable: allGraded } = splitScreeningQ1a(allFullGrades);

    const stamp = new Date().toISOString().slice(0, 10);
    const flow = buildFlowSummary(docs);
    const insights = buildInsights(docs, graded);

    // Per-arm views so lesson (control) and agent can be analysed separately.
    const armBySubject = new Map<string, string>();
    for (const d of docs) {
      if (d.event === "condition_assigned") {
        const c = (d.data as Record<string, unknown> | undefined)?.condition;
        if (typeof c === "string" && d.subject_id) {
          armBySubject.set(d.subject_id, c);
        }
      }
    }
    const viewForArm = (arm: string) => {
      const subs = new Set(
        [...armBySubject]
          .filter(([, c]) => c === arm)
          .map(([s]) => s)
      );
      const d = docs.filter((x) => x.subject_id && subs.has(x.subject_id));
      const g = graded.filter((x) => subs.has(x.submission.subjectId));
      return { insights: buildInsights(d, g), flow: buildFlowSummary(d) };
    };
    const armViews = { lesson: viewForArm("lesson"), agent: viewForArm("agent") };
    const screeningQ1aWithArm = screeningQ1a.map((q) => ({
      ...q,
      arm: armBySubject.get(q.subjectId) ?? null,
    }));

    // JSON shape of the same sheets, so the instructor analysis view can render
    // a table without parsing CSV on the client.
    if (format === "summary") {
      const incomplete = fullGrades.filter(({ result }) => !result.complete);

      return NextResponse.json(
        {
          generatedAt: new Date().toISOString(),
          ...(isStudy ? { studyStart: start, includeTeamTests } : {}),
          events: docs.length,
          submissions: fullGrades.length,
          gradedFresh,
          allComplete: incomplete.length === 0,
          incomplete: incomplete.map(({ submission, result }) => ({
            subject_id: submission.subjectId,
            test_id: submission.testId,
            ungraded: result.ungraded,
            error: result.gradingError,
          })),
          pairs: buildPairReport(graded),
          insights,
          flow,
          armViews,
          screeningQ1a: screeningQ1aWithArm,
          ...(isStudy
            ? studyExtras(allDocs, allGraded, docs, showExcluded, flow, {
                step1: await readCodes("step1"),
                chat: await readCodes("chat"),
              })
            : {}),
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // The study's exports: participants.csv, answers.csv, screening.csv, plus
    // the raw event log. Each is built only when asked for.
    // Exports always cover everyone (excluded people are marked, not dropped).
    const allFlow = () => (allDocs === docs ? flow : buildFlowSummary(allDocs));
    const codes = format === "explanations" ? await readCodes("step1") : {};
    const sheet = (() => {
      switch (format) {
        case "participants": {
          // Everyone who finished, excluded or not, with the exclusion marked.
          const report = buildParticipantsSheet(allDocs, allGraded, allFlow());
          report.columns.push("excluded", "exclusion_reason");
          for (const row of report.rows) {
            const ex = exclusionFor(String(row.participant_id));
            row.excluded = ex ? "yes" : "no";
            row.exclusion_reason = ex ? `${EXCLUSION_LABELS[ex.category]}: ${ex.reason}` : "";
          }
          return { report, name: `participants-${stamp}.csv` };
        }
        case "answers": {
          // ?flagged=1: exactly the answers the dashboard's "AI-use flags" lists.
          if (req.nextUrl.searchParams.get("flagged") === "1") {
            return { report: flaggedSheet(allDocs, showExcluded), name: `flagged-answers-${stamp}.csv` };
          }
          // Response seconds, from the per-item insights.
          const seconds = new Map<string, number>();
          const allInsights = allDocs === docs ? insights : buildInsights(allDocs, allGraded);
          for (const item of allInsights.items)
            for (const r of item.detail.responses)
              if (r.seconds != null) seconds.set(`${r.subjectId}::${r.testId}::${item.itemId}`, r.seconds);
          const everyone = allFlow();
          const report = buildAnswersSheet(allDocs, allGraded, allFullGrades, collectSubmissions(allDocs), everyone, seconds);
          return { report, name: `answers-${stamp}.csv` };
        }
        case "screening":
          return { report: buildScreeningSheet(buildScreeningOutcomes(allDocs), allFullGrades), name: `screening-${stamp}.csv` };
        case "events":
          return { report: buildEventSheet(allDocs), name: `events-${stamp}.csv` };
        case "explanations":
          return { report: explanationsSheet(applyCodes(buildStep1Analysis(allDocs), codes)), name: `explanations-${stamp}.csv` };
        default:
          return null;
      }
    })();

    if (sheet) {
      return new NextResponse(toCsv(sheet.report.rows, sheet.report.columns), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${sheet.name}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const incomplete = fullGrades.filter(({ result }) => !result.complete);

    return NextResponse.json(
      {
        generatedAt: new Date().toISOString(),
        submissions: fullGrades.length,
        // Callers must check this before treating totals as scores.
        allComplete: incomplete.length === 0,
        incomplete: incomplete.map(({ submission, result }) => ({
          subject_id: submission.subjectId,
          test_id: submission.testId,
          ungraded: result.ungraded,
          error: result.gradingError,
        })),
        results: fullGrades.map(({ submission, result }) => ({
          subject_id: submission.subjectId,
          test_id: submission.testId,
          submitted_at: submission.submittedAt,
          answers: submission.answers,
          result,
        })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Grading export failed:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

/**
 * Study dashboard additions: the full-cohort numbers Data quality shows (the
 * funnel and AI flags count excluded people too — they really were screened
 * and did finish), the exclusion list, AI use vs performance, and the agent
 * chat analysis (which follows the "Show excluded" toggle).
 */
function studyExtras(
  allDocs: LogDoc[],
  allGraded: ReturnType<typeof splitScreeningQ1a>["comparable"],
  analysisDocs: LogDoc[],
  showExcluded: boolean,
  flow: FlowSummary,
  codes: { step1: Awaited<ReturnType<typeof readCodes>>; chat: Awaited<ReturnType<typeof readCodes>> }
) {
  const chat = buildChatAnalysis(analysisDocs);
  const step1 = applyCodes(buildStep1Analysis(analysisDocs), codes.step1);
  const arms = new Map<string, string>();
  for (const d of allDocs) {
    const c = d.event === "condition_assigned" ? d.data?.condition : undefined;
    if (typeof c === "string" && d.subject_id) arms.set(d.subject_id, c);
  }
  const completers = fullFlowSubjects(allDocs);
  const screeningOutcomes = buildScreeningOutcomes(allDocs);
  const stoppedIds = new Set(screeningOutcomes.people.filter((p) => p.stop).map((p) => p.subjectId));
  const forArm =(arm: string) => allDocs.filter((d) => d.subject_id && arms.get(d.subject_id) === arm);
  const count = (arm?: string) => [...completers].filter((s) => !arm || arms.get(s) === arm).length;
  return {
    showExcluded,
    dataQuality: {
      screeningOutcomes,
      completers: { total: count(), agent: count("agent"), lesson: count("lesson") },
      aiCheck: { all: buildAiCheck(allDocs), agent: buildAiCheck(forArm("agent")), lesson: buildAiCheck(forArm("lesson")) },
    },
    exclusions: EXCLUSIONS.filter((e) => allDocs.some((d) => d.subject_id === e.id)).map((e) => ({
      ...e,
      label: EXCLUSION_LABELS[e.category],
      arm: arms.get(e.id) ?? null,
      completed: completers.has(e.id),
    })),
    // Same stopped set as the AI-use flags (flaggedSheet below).
    aiPerformance: buildAiPerformance(allDocs, allGraded, stoppedIds),
    posttestEffort: buildPosttestEffort(allDocs, stoppedIds),
    chat,
    instruction: buildInstructionAnalysis({ docs: analysisDocs, flow, step1, chat, chatCodes: codes.chat }),
  };
}

/**
 * flagged-answers.csv: the instruction answers the "AI-use flags" section
 * lists (lib/tests/ai-check instructionFlags), one row each.
 */
function flaggedSheet(allDocs: LogDoc[], showExcluded: boolean) {
  const outcomes = buildScreeningOutcomes(allDocs);
  const arms = new Map(outcomes.people.map((p) => [p.subjectId, p.arm]));
  const rows = instructionFlags(keystrokeAnswers(allDocs), {
    completers: fullFlowSubjects(allDocs),
    stopped: new Set(outcomes.people.filter((p) => p.stop).map((p) => p.subjectId)),
    excludedIds: new Set(showExcluded ? [] : EXCLUSIONS.map((e) => e.id)),
  }).map((a) => ({
    participant_id: a.subjectId,
    arm: arms.get(a.subjectId) ?? "",
    step: a.step,
    answer_box: a.qid,
    rule: a.outsidePastes != null ? "pasted from outside the page" : "earlier rule (before Dec 4)",
    outside_pasted_chars: a.outsidePastes != null ? a.outsidePastedChars : "",
    pasted_chars: a.pastedChars,
    pastes: a.pastes,
    keys_pressed: a.keypresses,
    keypad_chars: a.keypadChars,
    answer_chars: a.chars,
    answer_text: a.text,
    logged_at: a.at,
  }));
  return {
    rows,
    columns: [
      "participant_id",
      "arm",
      "step",
      "answer_box",
      "rule",
      "outside_pasted_chars",
      "pasted_chars",
      "pastes",
      "keys_pressed",
      "keypad_chars",
      "answer_chars",
      "answer_text",
      "logged_at",
    ],
  };
}

/** explanations.csv: one row per Step 1 try in the agent arm, with its AI code. */
function explanationsSheet(analysis: ReturnType<typeof buildStep1Analysis>) {
  const parts = new Map(analysis.parts.map((p) => [p.partId, p.label]));
  return {
    columns: [
      "participant_id",
      "part",
      "question_part",
      "attempt",
      "chosen_option",
      "correct",
      "explanation",
      "explanation_chars",
      "category",
      "ai_feedback",
      "submitted_at",
    ],
    rows: analysis.attempts.map((a) => ({
      participant_id: a.subjectId,
      part: a.partId,
      question_part: parts.get(a.partId) ?? "",
      attempt: a.attempt,
      chosen_option: a.choiceText,
      correct: a.correct ? "yes" : "no",
      explanation: a.explanation,
      explanation_chars: a.explanation.length,
      category: a.category ? CATEGORY_LABELS[a.category] : "not coded yet",
      ai_feedback: a.feedback,
      submitted_at: a.at,
    })),
  };
}
