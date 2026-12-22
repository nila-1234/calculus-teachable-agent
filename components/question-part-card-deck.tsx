"use client";

import { TAG } from "@/lib/ui-colors";
import { useMemo, useRef, useEffect } from "react";
import { Flex, Heading, Text } from "@radix-ui/themes";
import FeedbackCard from "@/components/feedback-card";
import MathDisplay from "@/components/math-display";
import OptionRow, { OptionRowState } from "@/components/option-row";
import Button from "@/components/button";

type Choice = {
  id: string;
  text: string;
  correct?: boolean;
  feedback?: string;
};

type QuestionPart = {
  id: string;
  label: string;
  options: readonly Choice[];
};

type Props = {
  parts: readonly QuestionPart[];
  selectedParts: Record<string, string>;
  submittedParts: Record<string, boolean>;
  activeIndex: number;
  onSelectPart: (partId: string, choiceId: string) => void;
  onSubmitPart: (partId: string) => void;
  /** Parts whose explanation has been sent. */
  explainedParts?: Record<string, boolean>;
  onSubmitExplanation?: (partId: string) => void;
  onTryAgainPart: (partId: string) => void;
  onNextPart: () => void;
  onContinue?: () => void;
  explanations?: Record<string, string>;
  onExplanationChange?: (partId: string, value: string) => void;
  onExplanationBlur?: (partId: string, value: string) => void;
  llmFeedback?: Record<string, string>;
  loadingFeedback?: Record<string, boolean>;
};

export default function QuestionPartCardDeck({
  parts,
  selectedParts,
  submittedParts,
  activeIndex,
  onSelectPart,
  onSubmitPart,
  explainedParts = {},
  onSubmitExplanation,
  onTryAgainPart,
  onNextPart,
  onContinue,
  explanations = {},
  onExplanationChange,
  onExplanationBlur,
  llmFeedback = {},
  loadingFeedback = {},
}: Props) {
  const feedbackRef = useRef<HTMLDivElement | null>(null);

  const part = parts[activeIndex];
  const isLastPart = activeIndex === parts.length - 1;

  const selectedChoice = useMemo(() => {
    if (!part) return undefined;
    return part.options.find((choice) => choice.id === selectedParts[part.id]);
  }, [part, selectedParts]);

  const isSubmitted = part ? Boolean(submittedParts[part.id]) : false;
  const isCorrect = Boolean(selectedChoice?.correct);
  const canSubmit = Boolean(selectedChoice) && !isSubmitted;
  // The explanation is asked for only after the right choice (see the page).
  const isExplained = part ? Boolean(explainedParts[part.id]) : false;
  const explanation = part ? explanations[part.id] || "" : "";
  const waitingForFeedback = part ? Boolean(loadingFeedback[part.id]) : false;

  useEffect(() => {
    if (isSubmitted && feedbackRef.current) {
      feedbackRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [isSubmitted, isExplained, waitingForFeedback]);

  if (!part) return null;

  const getOptionState = (choice: Choice): OptionRowState => {
    const isSelected = selectedParts[part.id] === choice.id;

    if (!isSubmitted) {
      return isSelected ? "selected" : "default";
    }

    if (isSelected) {
      return choice.correct ? "correct" : "incorrect";
    }

    return "dimmed";
  };

  return (
    <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <Flex direction="column" gap="4">
        <Flex align="center" justify="between">
          <Heading size="4" className="text-stone-800">{part.label}</Heading>
          <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${TAG}`}>
            Part {activeIndex + 1} / {parts.length}
          </span>
        </Flex>

        <Flex direction="column" gap="2" className="w-full">
          {part.options.map((choice, index) => (
            <OptionRow
              key={choice.id}
              index={index}
              text={choice.text}
              state={getOptionState(choice)}
              disabled={isSubmitted}
              onClick={() => onSelectPart(part.id, choice.id)}
            />
          ))}
        </Flex>

        {!isSubmitted && (
          <Flex justify="center">
            <Button onClick={() => onSubmitPart(part.id)} disabled={!canSubmit}>
              Submit
            </Button>
          </Flex>
        )}

        {/* Wrong choice: that option's feedback, then try again. */}
        {isSubmitted && !isCorrect ? (
          <div ref={feedbackRef} className="pb-1">
            <Flex direction="column" gap="4">
              <FeedbackCard
                feedback={selectedChoice?.feedback || "No feedback available."}
                correct={false}
              />
              <Flex justify="center">
                <Button onClick={() => onTryAgainPart(part.id)}>Try Again</Button>
              </Flex>
            </Flex>
          </div>
        ) : null}

        {/* Right choice: no worded feedback yet. Explain first, then the
            feedback on the reasoning, then move on. */}
        {isSubmitted && isCorrect ? (
          <div ref={feedbackRef} className="pb-1">
            <Flex direction="column" gap="4">
              <Flex direction="column" gap="2">
                <Text size="2" weight="medium" className="text-stone-700">
                  That&apos;s right. Explain your reasoning:{" "}
                  <span className="font-bold text-red-600" aria-label="required">*</span>
                </Text>
                <textarea
                  data-qid={`question:${part.id}:explanation`}
                  placeholder="Why is this the right choice?"
                  value={explanation}
                  onChange={(e) => onExplanationChange?.(part.id, e.target.value)}
                  onBlur={(e) => onExplanationBlur?.(part.id, e.target.value)}
                  disabled={isExplained}
                  rows={4}
                  className="w-full resize-none rounded-xl border-2 border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 transition-colors focus:outline-none focus:border-lime-600 focus:ring-4 focus:ring-lime-50 disabled:bg-stone-50 disabled:opacity-60"
                />
              </Flex>

              {!isExplained && (
                <Flex justify="center">
                  <Button
                    onClick={() => onSubmitExplanation?.(part.id)}
                    disabled={!explanation.trim()}
                  >
                    Submit explanation
                  </Button>
                </Flex>
              )}

              {isExplained && waitingForFeedback && (
                <Text size="2" color="gray">Reading your explanation…</Text>
              )}

              {isExplained && !waitingForFeedback && llmFeedback[part.id] && (
                <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
                  <MathDisplay
                    className="text-md whitespace-pre-wrap leading-7 text-stone-700"
                    text={llmFeedback[part.id]}
                  />
                </div>
              )}

              {isExplained && !waitingForFeedback && (
                <Flex justify="center">
                  {isLastPart ? (
                    <Button onClick={onContinue}>Continue →</Button>
                  ) : (
                    <Button onClick={onNextPart}>Next Question</Button>
                  )}
                </Flex>
              )}
            </Flex>
          </div>
        ) : null}
      </Flex>
    </div>
  );
}
