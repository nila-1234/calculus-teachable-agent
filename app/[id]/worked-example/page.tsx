"use client";

import { Suspense, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import AppHeader from "@/components/app-header";
import StepIntro from "@/components/step-intro";
import StepProgress from "@/components/step-progress";
import WorkedExample from "@/components/worked-example";
import { parseScenarioId } from "@/lib/scenarios/utils";
import {
  WORKED_EXAMPLE,
  WORKED_EXAMPLE_INTRO,
  WORKED_EXAMPLE_SCENARIO,
} from "@/lib/tutorial/worked-example";

/**
 * Start of step 3 (Apply Rubric): the professor's worked example, on its own
 * page before grading Alex. Only scenario 5 has one — its criteria are that
 * scenario's — so any other scenario goes straight on to grading.
 */
function WorkedExamplePageContent() {
  const params = useParams();
  const router = useRouter();
  const query = useSearchParams().toString();
  const scenarioId = parseScenarioId(params.id);
  const gradeLines = `/${scenarioId}/grade-lines${query ? `?${query}` : ""}`;
  const hasExample = Number(scenarioId) === WORKED_EXAMPLE_SCENARIO;

  useEffect(() => {
    if (!hasExample) router.replace(gradeLines);
  }, [hasExample, gradeLines, router]);

  if (!hasExample) return null;

  return (
    <main className="min-h-screen bg-stone-100">
      <AppHeader />
      <div className="mx-auto max-w-7xl p-3 py-6 sm:px-6">
        <StepProgress currentStep={2} scenarioId={scenarioId ?? undefined} />
        <StepIntro className="max-w-7xl" {...WORKED_EXAMPLE_INTRO} />
        <WorkedExample
          example={WORKED_EXAMPLE}
          logScenario={scenarioId ?? "worked-example"}
          onFinish={() => router.push(gradeLines)}
        />
      </div>
    </main>
  );
}

export default function WorkedExamplePage() {
  return (
    <Suspense>
      <WorkedExamplePageContent />
    </Suspense>
  );
}
