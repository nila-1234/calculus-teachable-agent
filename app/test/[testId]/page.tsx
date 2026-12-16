"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { CheckIcon } from "@radix-ui/react-icons";
import AppHeader from "@/components/app-header";
import StepIntro from "@/components/step-intro";
import TestProgress from "@/components/test-progress";
import TestQuestionPanel from "@/components/test-question-panel";
import Button from "@/components/button";
import { getPhaseTest } from "@/lib/tests/definitions";
import { formForPhase, seededShuffle } from "@/lib/tests/forms";
import { getSubjectId } from "@/lib/subject";
import type { FormId, TestAnswers, TestId, TestItemAnswer } from "@/lib/tests/types";

/** Marks test events from the counterbalanced design (version + Q1b, Q1c, Q1e, Q1f). */
const TEST_DESIGN_VERSION = 2;
import { logEvent } from "@/lib/logger";
import { PREVIEW_PARAM, isPreviewActive } from "@/lib/preview";
import { fieldTypingFor } from "@/lib/keystroke-store";
import {
  applyScoreCeiling,
  checkPretestStop,
  evaluatePretestGate,
  fetchPretestScore,
  recordPretestStop,
  type PretestScore,
} from "@/lib/tests/pretest-gate";
import { instructionComplete } from "@/lib/condition";
import { startSitting } from "@/lib/sitting";

/** Whole seconds from an ISO time until now (called from event handlers). */
function secondsSince(iso: string): number {
  return Math.round((Date.now() - Date.parse(iso)) / 1000);
}

function TestPageContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  // Derived, not stored: no effect needed and it stays correct across navigation.
  const preview = searchParams.has(PREVIEW_PARAM);
  const testId = typeof params.testId === "string" ? params.testId : "";
  const isPhase = testId === "pretest" || testId === "posttest";

  // The participant's version for this phase. Read after mount: it lives in
  // localStorage, so the server can't know it. Preview may pick one with ?form=.
  const [form, setForm] = useState<FormId | null>(null);
  const formParam = searchParams.get("form");
  useEffect(() => {
    if (!isPhase) return;
    const chosen: FormId =
      preview && (formParam === "A" || formParam === "B")
        ? formParam
        : formForPhase(testId as TestId);
    queueMicrotask(() => setForm(chosen));
  }, [isPhase, preview, formParam, testId]);

  const test = useMemo(
    () => (isPhase && form ? getPhaseTest(testId as TestId, form) : null),
    [isPhase, form, testId]
  );

  // -1 = intro screen, 0..n-1 = question screens, n = complete screen
  const [screenIndex, setScreenIndex] = useState(-1);
  // Whether the pre-test gate's stop record has been checked (any browser).
  const [stopChecked, setStopChecked] = useState(false);
  // The pre-test score check is running ("Checking your answers…").
  const [checking, setChecking] = useState(false);
  const [answers, setAnswers] = useState<TestAnswers>({});
  // First / last edit per question, and when the current page was shown.
  const editTimes = useRef<Record<string, { first: string; last: string }>>({});
  const screenShownAt = useRef<string | null>(null);
  useEffect(() => {
    screenShownAt.current = screenIndex >= 0 ? new Date().toISOString() : null;
    // When the first question was shown, for the pre-test gate's time check.
    // Kept once, so a reload mid-test doesn't restart the clock.
    if (screenIndex >= 0 && !preview && testId) {
      const key = `test:${testId}:startedAt`;
      if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, new Date().toISOString());
    }
  }, [screenIndex, preview, testId]);

  // Q1b, Q1c, Q1e, Q1f come in a per-participant random order, stable across reloads.
  // Labels follow what is shown — Q1.1, Q1.2 … in display order, Q2.1 … — never
  // the item ids, which would give away the original order.
  const items = useMemo(
    () =>
      test
        ? test.sections.flatMap((section, sectionIndex) => {
            const list = section.shuffle
              ? seededShuffle(section.items, `${getSubjectId()}:${test.id}:${section.id}`)
              : section.items;
            const n = sectionIndex + 1;
            return list.map((item, index) => ({
              section,
              item,
              label: list.length > 1 ? `Q${n}.${index + 1}` : `Q${n}`,
            }));
          })
        : [],
    [test]
  );

  // Screens: a shuffled section (Question 1) is one page with all its parts;
  // every other question keeps a page of its own.
  const screens = useMemo(() => {
    const out: (typeof items)[] = [];
    for (const entry of items) {
      const last = out[out.length - 1];
      if (entry.section.shuffle && last?.[0].section.id === entry.section.id) last.push(entry);
      else out.push([entry]);
    }
    return out;
  }, [items]);

  useEffect(() => {
    if (!test) return;
    // Preview opens any test directly, with no prerequisite and no saved state.
    if (isPreviewActive()) return;

    if (
      test.id === "pretest" &&
      sessionStorage.getItem("survey:pre:completed") !== "true"
    ) {
      router.replace(query ? `/survey/pre?${query}` : "/survey/pre");
      return;
    }

    // The post-test comes after the pre-test and the instruction. Opened by URL
    // before those, go back: /scenarios sends on to the next unfinished step.
    if (test.id === "posttest") {
      const pretestDone = sessionStorage.getItem("test:pretest:completed") === "true";
      if (!pretestDone || !instructionComplete()) {
        const back = pretestDone ? "/scenarios" : "/test/pretest";
        router.replace(query ? `${back}?${query}` : back);
        return;
      }
    }

    // Someone the pre-test gate stopped can't retake the pre-test or take the
    // post-test, even from another browser.
    let cancelled = false;
    void checkPretestStop().then((stopped) => {
      if (cancelled) return;
      if (stopped) router.replace(query ? `/study-ended?${query}` : "/study-ended");
      else setStopChecked(true);
    });

    let restored: TestAnswers = {};
    const saved = sessionStorage.getItem(`test:${test.id}:answers`);
    if (saved) {
      try {
        restored = JSON.parse(saved);
      } catch {
      }
    }

    // Resume at the furthest question reached. Without this, a refresh or a
    // browser-back out of the test would drop the participant at the intro and
    // let them walk forward over answers they had already committed — which
    // would defeat removing the Back button.
    // No saved progress means a fresh start at the intro. (Number(null) is 0,
    // which used to skip the intro and "resume" at the first question.)
    const savedProgress = sessionStorage.getItem(`test:${test.id}:progress`);
    const stored = savedProgress === null ? NaN : Number(savedProgress);
    const resumeAt = Number.isInteger(stored) && stored > -1 ? stored : null;

    queueMicrotask(() => {
      setAnswers(restored);
      if (resumeAt !== null) setScreenIndex(resumeAt);
    });

    return () => {
      cancelled = true;
    };
  }, [test, query, router]);

  if (!isPhase) {
    return <main className="p-6">Test not found.</main>;
  }
  if (!test) return null; // version still loading (one frame)

  const isComplete = screenIndex >= screens.length;
  const current = screenIndex >= 0 && !isComplete ? screens[screenIndex] : null;

  const progressLabels = [...test.sections.map((s) => s.title), "Complete"];
  const progressStep = isComplete
    ? test.sections.length
    : current
      ? test.sections.findIndex((s) => s.id === current[0].section.id)
      : 0;

  const saveAnswers = (next: TestAnswers) => {
    // When each question was first and last edited: several questions share a
    // page (Question 1), so the submit time alone can't time each one.
    const now = new Date().toISOString();
    for (const id of Object.keys(next)) {
      if (JSON.stringify(next[id]) === JSON.stringify(answers[id])) continue;
      const seen = editTimes.current[id];
      editTimes.current[id] = { first: seen?.first ?? now, last: now };
    }
    setAnswers(next);
    // Preview must not leave participant answers behind in storage.
    if (!preview) {
      sessionStorage.setItem(`test:${test.id}:answers`, JSON.stringify(next));
    }
  };

  /** Every question on the screen is answered. */
  const isAnswered = (): boolean =>
    Boolean(current?.length) && current!.every(({ item }) => isItemAnswered(item));

  const isItemAnswered = (item: (typeof items)[number]["item"]): boolean => {
    const answer = answers[item.id] || {};

    if (item.kind === "multiple-choice") {
      if (!answer.choiceId) return false;
      const choice = item.choices?.find((c) => c.id === answer.choiceId);
      if (choice?.allowsOtherText && !answer.otherText?.trim()) return false;
      if (item.explanationPrompt && !answer.explanation?.trim()) return false;
      return true;
    }

    if (item.kind === "matching") {
      if (!item.matchRows?.length) return false;
      const selectedChoices = item.matchRows.map(
        (row) => answer.matches?.[row.id]
      );
      return (
        selectedChoices.every(Boolean) &&
        new Set(selectedChoices).size === selectedChoices.length
      );
    }

    return Boolean(answer.text?.trim());
  };

  /** Answers are final once submitted, so progress only ever moves forward. */
  const advanceTo = (next: number) => {
    setScreenIndex(next);
    // Preview must not write participant state into storage.
    if (!preview) {
      sessionStorage.setItem(`test:${test.id}:progress`, String(next));
    }
  };

  const handleStart = () => {
    // From here to the post-survey, the study is done in one sitting.
    if (test.id === "pretest" && !preview) startSitting();
    logEvent("test_started", test.id, {
      form,
      version: TEST_DESIGN_VERSION,
      order: items.map((entry) => entry.item.id),
    });
    advanceTo(0);
  };

  const handleNext = async () => {
    // Preview steps through without answering; a participant cannot.
    if (checking || !current || (!isAnswered() && !preview)) return;

    const pageStartedAt = screenShownAt.current;
    const pageSeconds = pageStartedAt ? secondsSince(pageStartedAt) : null;
    for (const entry of current) {
      const edits = editTimes.current[entry.item.id];
      logEvent("test_item_answered", test.id, {
        item_id: entry.item.id,
        answer: answers[entry.item.id],
        form,
        version: TEST_DESIGN_VERSION,
        // Position in the whole test, in the order shown, and its label there.
        position: items.indexOf(entry) + 1,
        label: entry.label,
        // Timing per question, even when several share a page.
        page_started_at: pageStartedAt,
        page_seconds: pageSeconds,
        page_questions: current.length,
        first_edit_at: edits?.first ?? null,
        last_edit_at: edits?.last ?? null,
      });
    }

    if (screenIndex === screens.length - 1 && !preview) {
      // The pre-test counts as completed only once its checks pass (below), so a
      // reload during the score check can't be used to skip ahead.
      if (test.id !== "pretest") sessionStorage.setItem(`test:${test.id}:completed`, "true");
      logEvent("test_completed", test.id, {
        answers,
        form,
        version: TEST_DESIGN_VERSION,
        // Exactly what this participant was given, in order: scored against these.
        items: items.map((entry) => entry.item.id),
      });

      // The pre-test gate: AI use, minimal effort, or already scoring 90%+
      // ends the study here.
      if (test.id === "pretest") {
        const startedAt = sessionStorage.getItem(`test:${test.id}:startedAt`);
        const gate = evaluatePretestGate({
          answers,
          fields: fieldTypingFor(`${test.id}:`),
          minutes: startedAt ? secondsSince(startedAt) / 60 : null,
        });

        // The score check only for someone who passed the other checks. Only
        // the questions asked in the pre-test are graded: screening Q5 (the
        // version's Q1a) already screened at the screener.
        let score: PretestScore | null = null;
        if (gate.pass && form) {
          setChecking(true);
          score = await fetchPretestScore({
            form,
            items: items.map((entry) => entry.item.id),
            answers,
          });
        }
        const outcome = applyScoreCeiling(gate, score);

        logEvent("pretest_gate", test.id, {
          passed: outcome.pass,
          ai_use: outcome.aiUse,
          low_effort: outcome.lowEffort,
          too_advanced: outcome.tooAdvanced,
          reasons: outcome.reasons,
          minutes: outcome.minutes,
          written_avg_chars: outcome.writtenAvgChars,
          ai_fields: outcome.aiFields,
          ai_wording: outcome.aiWording,
          score_status: score?.status ?? null,
          score_points: score?.status === "graded" ? score.points : null,
          score_max: score?.status === "graded" ? score.maxPoints : null,
          score_pct:
            score?.status === "graded" && score.maxPoints > 0 ? score.points / score.maxPoints : null,
          score_error: score?.status === "error" ? score.error : null,
        });
        if (!outcome.pass) {
          recordPretestStop();
          router.replace(query ? `/study-ended?${query}` : "/study-ended");
          return;
        }
        sessionStorage.setItem(`test:${test.id}:completed`, "true");
        setChecking(false);
      }
    }

    // No "Pre-test complete" screen: /scenarios opens with its own "You've
    // finished the pre-test" page, and two endings in a row read as a duplicate.
    if (test.id === "pretest" && screenIndex === screens.length - 1) {
      router.push(query ? `/scenarios?${query}` : "/scenarios");
      return;
    }

    advanceTo(screenIndex + 1);
  };

  return (
    <main className="min-h-screen bg-stone-100">
      <AppHeader />
      <div className="mx-auto max-w-4xl overflow-y-auto p-3 py-6 sm:px-6">
        {screenIndex >= 0 && (
          <TestProgress labels={progressLabels} currentStep={progressStep} />
        )}

        {screenIndex === -1 && (
          <div className="mx-auto w-full max-w-3xl">
            <StepIntro
              eyebrow="Assessment"
              title={test.title}
              paragraphs={test.intro}
            />

            {/* The assessment goals (test.goals) are not shown: they name the
                comparison ("conventional instruction" vs "our system"). */}
            <div className="mt-6 flex justify-end">
              <Button onClick={handleStart} disabled={!stopChecked && !preview}>
                Start the test
              </Button>
            </div>
          </div>
        )}

        {current && (
          <>
            <div className="space-y-4">
              {current.map((entry, index) => (
                <TestQuestionPanel
                  key={entry.item.id}
                  section={entry.section}
                  item={entry.item}
                  label={entry.label}
                  // A section's shared scenario is shown once, above its first part.
                  hideScenario={index > 0}
                  qidPrefix={test.id}
                  answer={answers[entry.item.id] || {}}
                  onAnswerChange={(next: TestItemAnswer) =>
                    saveAnswers({ ...answers, [entry.item.id]: next })
                  }
                />
              ))}
            </div>

            <div className="mx-auto mt-6 flex w-full max-w-3xl items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {/*
                  Back exists only in preview. The tests are several screens in
                  one route, so an instructor otherwise has no way to look at an
                  earlier question without restarting — while a participant must
                  not be able to revise a committed answer.
                */}
                {preview && (
                  <Button
                    variant="secondary"
                    onClick={() =>
                      setScreenIndex((previous) => Math.max(previous - 1, 0))
                    }
                    disabled={screenIndex === 0}
                  >
                    Back
                  </Button>
                )}
                <span className="text-xs font-semibold text-stone-400">
                  {screenIndex + 1} of {screens.length}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                {!preview && checking && (
                  <span className="text-xs font-semibold text-stone-500" role="status">
                    Saving and checking your answers. This can take up to a minute — please keep this page open.
                  </span>
                )}
                {!preview && !checking && (
                  <span className="text-xs text-stone-400">
                    {current.length > 1
                      ? "Answer every part, then review your answers before continuing. Once you continue, you will not be able to go back and change them."
                      : "Please review your answer before continuing. Once you continue, you will not be able to go back and change it."}
                  </span>
                )}
                <Button
                  onClick={() => void handleNext()}
                  disabled={checking || (!isAnswered() && !preview)}
                >
                  {checking
                    ? "Checking your answers…"
                    : screenIndex === screens.length - 1
                      ? "Finish test"
                      : "Next"}
                </Button>
              </div>
            </div>
          </>
        )}

        {isComplete && (
          <div className="mx-auto w-full max-w-3xl">
            <div className="flex flex-col items-center rounded-xl border-2 border-stone-200 bg-white p-10 text-center shadow-sm">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-lime-600">
                <CheckIcon className="text-white" width={24} height={24} />
              </span>
              <h2 className="mt-4 text-2xl font-bold text-stone-800">
                {test.id === "pretest" ? "Pre-test complete" : "Post-test complete"}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-6 text-stone-500">
                Your answers have been recorded. Thank you for completing this
                assessment.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button
                  onClick={() =>
                    router.push(
                      test.id === "posttest"
                        ? query
                          ? `/survey/post?${query}`
                          : "/survey/post"
                        : query
                          ? `/scenarios?${query}`
                          : "/scenarios"
                    )
                  }
                >
                  {test.id === "posttest"
                    ? "Continue to post-survey"
                    : "Continue"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

export default function TestPage() {
  return (
    <Suspense>
      <TestPageContent />
    </Suspense>
  );
}
