import { Flex, Text } from "@radix-ui/themes";
import { CheckIcon, Cross2Icon } from "@radix-ui/react-icons";
import { ReaderIcon } from "@radix-ui/react-icons";
import MathDisplay from "@/components/math-display";
import { DEFINITION_POINTER, mentionsDefinedTerm } from "@/lib/glossary";

type FeedbackCardProps = {
  feedback: string;
  llmFeedback?: string;
  loadingLlm?: boolean;
  /** Kept for callers; the card no longer shows a title (UX review). */
  title?: string;
  llmLabel?: string;
  correct?: boolean;
};

export default function FeedbackCard({
  feedback,
  llmFeedback,
  loadingLlm = false,
  llmLabel = "Reasoning feedback",
  correct = true,
}: FeedbackCardProps) {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
      <Flex direction="column" gap="3">
        <Flex align="start" gap="3">
          <div
            aria-label={correct ? "Correct" : "Incorrect"}
            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
              correct ? "bg-green-600" : "bg-red-600"
            }`}
          >
            {correct ? (
              <CheckIcon className="text-white" width={14} height={14} />
            ) : (
              <Cross2Icon className="text-white" width={14} height={14} />
            )}
          </div>
          <MathDisplay className="text-md whitespace-pre-wrap leading-7 text-stone-700" text={feedback} />
        </Flex>

        {mentionsDefinedTerm(feedback) && (
          <p className="flex items-start gap-2 text-sm leading-6 text-stone-500">
            <ReaderIcon className="mt-1 shrink-0 text-lime-700" />
            {DEFINITION_POINTER}
          </p>
        )}

        {loadingLlm && (
          <Text size="2" color="gray">Analyzing your explanation…</Text>
        )}

        {!loadingLlm && llmFeedback && (
          <Flex direction="column" gap="2" className="border-t border-stone-200 pt-3">
            <Text size="1" weight="bold" className="uppercase tracking-wider text-stone-400">
              {llmLabel}
            </Text>
            <MathDisplay className="text-md whitespace-pre-wrap leading-7 text-stone-700" text={llmFeedback} />
          </Flex>
        )}
      </Flex>
    </div>
  );
}
