"use client";

import { Suspense, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import AuthorQuestionPanel from "@/components/author-question-panel";
import StepProgress from "@/components/step-progress";
import StepIntro from "@/components/step-intro";
import { DEFINITION_POINTER } from "@/lib/glossary";
import AppHeader from "@/components/app-header";
import { getScenario } from "@/lib/scenarios/registry";
import { parseScenarioId } from "@/lib/scenarios/utils";
import { logEvent } from "@/lib/logger";

function AuthorQuestionPageContent() {
  const router = useRouter();
  const params = useParams();

  const scenarioId = parseScenarioId(params.id);
  const scenario = scenarioId ? getScenario(scenarioId) : null;

  const [selectedParts, setSelectedParts] = useState<Record<string, string>>({});
  const [submittedParts, setSubmittedParts] = useState<Record<string, boolean>>({});
  const [activePartIndex, setActivePartIndex] = useState(0);
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const [llmFeedback, setLlmFeedback] = useState<Record<string, string>>({});
  const [loadingFeedback, setLoadingFeedback] = useState<Record<string, boolean>>({});
  // Parts whose explanation has been sent (asked only after a correct choice).
  const [explainedParts, setExplainedParts] = useState<Record<string, boolean>>({});

  if (!scenarioId || !scenario) {
    return <main className="p-6">Scenario not found.</main>;
  }

  const {
    SCENARIO_PLACEHOLDER,
    QUESTION_PLACEHOLDER,
    QUESTION_PARTS,
    PLOT_DATA_SRC,
    SCENARIO_IMAGE_SRC,
  } = scenario.schema;

  const selectedChoices = QUESTION_PARTS.map((part) => {
    const selectedId = selectedParts[part.id];
    return part.options.find((opt) => opt.id === selectedId);
  });

  const allAnswered = QUESTION_PARTS.every((part) => selectedParts[part.id]);

  const isFullyCorrect =
    allAnswered && selectedChoices.every((choice) => choice?.correct);

  const composedQuestion = useMemo(() => {
    if (!allAnswered) return "";

    let result = QUESTION_PLACEHOLDER;

    selectedChoices.forEach((choice, index) => {
      if (!choice) return;
      result = result.replace(`__(${index + 1})__`, choice.text);
    });

    return result;
  }, [QUESTION_PLACEHOLDER, selectedChoices, allAnswered]);

  /**
   * Step 1 runs in two moves per part (team decision, 2026-12-22):
   *  1. Pick an option and submit. A wrong pick gets that option's feedback and
   *     "Try again". A right pick gets only the Correct mark, no wording the
   *     participant could copy into their explanation.
   *  2. After a right pick, explain why. Only then does the feedback on the
   *     reasoning appear, and the part can be left.
   */
  const handleSubmitPart = (partId: string) => {
    const selectedId = selectedParts[partId];
    if (!selectedId) return;

    const part = QUESTION_PARTS.find((p) => p.id === partId);
    const selectedChoice = part?.options.find((opt) => opt.id === selectedId);

    logEvent("question_part_submitted", scenarioId, {
      part_id: partId,
      selected_choice_id: selectedId,
      is_correct: selectedChoice?.correct ?? false,
      // The explanation is asked for after a correct choice, not with the choice.
      flow: "explain-after-correct",
    });

    setSubmittedParts((prev) => ({ ...prev, [partId]: true }));
  };

  const handleSubmitExplanation = async (partId: string) => {
    const selectedId = selectedParts[partId];
    const part = QUESTION_PARTS.find((p) => p.id === partId);
    const selectedChoice = part?.options.find((opt) => opt.id === selectedId);
    const explanation = (explanations[partId] || "").trim();
    if (!part || !selectedChoice?.correct || !explanation || explainedParts[partId]) return;

    logEvent("question_explanation_submitted", scenarioId, {
      part_id: partId,
      selected_choice_id: selectedId,
      explanation,
    });
    setExplainedParts((prev) => ({ ...prev, [partId]: true }));
    setLoadingFeedback((prev) => ({ ...prev, [partId]: true }));

    try {
      const res = await fetch("/api/question-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario: SCENARIO_PLACEHOLDER,
          question: QUESTION_PLACEHOLDER,
          responses: [
            {
              partId,
              partLabel: part.label,
              selectedChoiceId: selectedId,
              selectedChoiceText: selectedChoice.text,
              selectedChoiceCorrect: selectedChoice.correct,
              hardcodedFeedback: selectedChoice.feedback,
              explanation,
            },
          ],
        }),
      });

      const data = await res.json();
      if (data.feedbackByPart?.[partId]) {
        setLlmFeedback((prev) => ({
          ...prev,
          [partId]: data.feedbackByPart[partId],
        }));
      }
    } catch (e) {
      console.error("Failed to get LLM feedback:", e);
    } finally {
      setLoadingFeedback((prev) => ({ ...prev, [partId]: false }));
    }
  };

  const handleTryAgainPart = (partId: string) => {
    logEvent("question_try_again", scenarioId, { part_id: partId });
    setSubmittedParts((prev) => ({ ...prev, [partId]: false }));
    setSelectedParts((prev) => {
      const next = { ...prev };
      delete next[partId];
      return next;
    });
    setExplanations((prev) => {
      const next = { ...prev };
      delete next[partId];
      return next;
    });
    setLlmFeedback((prev) => {
      const next = { ...prev };
      delete next[partId];
      return next;
    });
  };

  const handleNextPart = () => {
    const currentPart = QUESTION_PARTS[activePartIndex];
    const selectedId = selectedParts[currentPart.id];
    const selectedChoice = currentPart.options.find((opt) => opt.id === selectedId);

    if (!selectedChoice?.correct || !explainedParts[currentPart.id]) return;

    logEvent("question_next_part", scenarioId, {
      from_part_id: currentPart.id,
      from_part_index: activePartIndex,
    });
    setActivePartIndex((prev) => Math.min(prev + 1, QUESTION_PARTS.length - 1));
  };

  const handleExplanationBlur = (partId: string, value: string) => {
    logEvent("question_explanation_blur", scenarioId, {
      part_id: partId,
      explanation: value,
    });
  };

  const handleContinue = () => {
    if (!isFullyCorrect || !allAnswered) return;

    logEvent("question_continue", scenarioId, {
      selected_parts: selectedParts,
      all_correct: isFullyCorrect,
      composed_question: composedQuestion,
    });

    sessionStorage.setItem(
      `scenario:${scenarioId}:authorScenario`,
      SCENARIO_PLACEHOLDER
    );
    sessionStorage.setItem(
      `scenario:${scenarioId}:studentQuestion`,
      composedQuestion
    );
    sessionStorage.setItem(
      `scenario:${scenarioId}:selectedParts`,
      JSON.stringify(selectedParts)
    );
    sessionStorage.setItem(
      `scenario:${scenarioId}:selectedPartsMeta`,
      JSON.stringify(
        selectedChoices.map((choice) => ({
          id: choice?.id,
          correct: choice?.correct,
          feedback: choice?.feedback,
        }))
      )
    );
    sessionStorage.setItem(
      `scenario:${scenarioId}:selectedChoiceCorrect`,
      isFullyCorrect ? "true" : "false"
    );

    router.push(`/${scenarioId}/create-rubric`);
  };

  return (
    <main className="min-h-screen bg-stone-100">
      <AppHeader />
      <div className="mx-auto max-w-6xl overflow-y-auto p-3 py-6 sm:px-6">
        <StepProgress currentStep={0} scenarioId={scenarioId} />
        <StepIntro
          className="max-w-6xl"
          eyebrow="Your task"
          title="Step 1 · Create the question"
          paragraphs={[
            "Your professor started writing a question from a real-world problem, then was called into a meeting. Finish it: choose the function that models the situation, then choose what students should analyze.",
            DEFINITION_POINTER,
          ]}
        />
        <AuthorQuestionPanel
          scenario={SCENARIO_PLACEHOLDER}
          question={QUESTION_PLACEHOLDER}
          scatterPlotSrc={PLOT_DATA_SRC}
          scenarioImageSrc={SCENARIO_IMAGE_SRC}
          parts={QUESTION_PARTS}
          selectedParts={selectedParts}
          onSelectPart={(partId, choiceId) => {
            if (submittedParts[partId]) return;
            const part = QUESTION_PARTS.find((p) => p.id === partId);
            const choice = part?.options.find((opt) => opt.id === choiceId);
            logEvent("question_option_selected", scenarioId, {
              part_id: partId,
              choice_id: choiceId,
            });
            setSelectedParts((prev) => ({ ...prev, [partId]: choiceId }));
          }}
          submittedParts={submittedParts}
          activePartIndex={activePartIndex}
          onSubmitPart={handleSubmitPart}
          explainedParts={explainedParts}
          onSubmitExplanation={handleSubmitExplanation}
          onTryAgainPart={handleTryAgainPart}
          onNextPart={handleNextPart}
          onContinue={handleContinue}
          explanations={explanations}
          onExplanationChange={(partId, value) =>
            setExplanations((prev) => ({ ...prev, [partId]: value }))
          }
          onExplanationBlur={handleExplanationBlur}
          llmFeedback={llmFeedback}
          loadingFeedback={loadingFeedback}
        />
      </div>
    </main>
  );
}

export default function AuthorQuestionPage() {
  return (
    <Suspense>
      <AuthorQuestionPageContent />
    </Suspense>
  );
}
