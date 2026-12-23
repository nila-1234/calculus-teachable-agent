"use client";

import { TAG, decisionButton } from "@/lib/ui-colors";
import { Fragment, useEffect, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  Cross2Icon,
  DragHandleDots2Icon,
  UpdateIcon,
} from "@radix-ui/react-icons";
import { Dialog, DropdownMenu } from "@radix-ui/themes";
import MathDisplay from "@/components/math-display";
import Button from "@/components/button";
import DiscussionPanel, { DiscussionMessage } from "@/components/discussion-panel";
import { FinalAiAnswer } from "@/lib/scenarios/types";
import type { CommentSpeaker } from "@/lib/grading-voice";
import { PLACEMENT_QUICK_REPLIES, PlacementFlow } from "@/lib/placement-flow";
import type { FeedbackFlow } from "@/lib/feedback-flow";

export type { DiscussionMessage } from "@/components/discussion-panel";

export type GradeComment = {
  speaker: CommentSpeaker;
  text: string;
  pending: boolean;
};

// One criterion's placement or pass/fail discussion, driven by a decision tree: mode 2 uses
// lib/placement-flow (reused as-is for pass/fail, see lib/status-flow), mode 3 uses
// lib/feedback-flow. Both share the "dragging" / "chat" / "resolved" kinds the panel reads.
// Lives across re-drags and re-marks, so the transcript and attempt count survive them.
export type FlowThread = {
  flow: PlacementFlow | FeedbackFlow;
  messages: DiscussionMessage[];
  // True while a classify or explain call is in flight.
  pending: boolean;
  // Who the TA is talking to. Placement is always the professor; pass/fail depends on the mark.
  speaker: CommentSpeaker;
  // The step (0-based) the criterion is on for the current turn. New messages are tagged with it.
  stepIndex?: number;
};

// The part of a thread said while the criterion sat on a given step.
const messagesOnStep = (thread: FlowThread, stepIndex: number) =>
  thread.messages.filter((message) => (message.stepIndex ?? thread.stepIndex) === stepIndex);

type FlowKind = "placement" | "status";

const PROFESSOR_NAME = "Prof. Phoenix";

const SPEAKER_STYLES: Record<
  CommentSpeaker,
  { bubble: string; avatar: string; initial: string }
> = {
  student: {
    bubble: "bg-white text-stone-700",
    avatar: "bg-lime-600 text-white",
    initial: "S",
  },
  professor: {
    bubble: "bg-white text-stone-700",
    avatar: "bg-stone-700 text-white",
    initial: "P",
  },
};

export type RubricCriterion = {
  id: string;
  label: string;
};

// Where the single active criterion currently stands. Drives the spotlight/dim
// treatment and the header status pill.
type Phase =
  | "place"
  | "checking"
  | "discuss-placement"
  | "mark"
  | "discuss-status"
  | "resolve-placement"
  | "resolve-status"
  | "done";

const PHASE_PILL: Partial<Record<Phase, { text: string; className: string }>> = {
  place: { text: "Place it on a step", className: TAG },
  checking: { text: "Checking…", className: TAG },
  "discuss-placement": { text: "Check step placement", className: TAG },
  mark: { text: "Mark pass or fail", className: TAG },
  "discuss-status": { text: "Check evaluation", className: TAG },
  "resolve-placement": { text: "Check step placement", className: TAG },
  "resolve-status": { text: "Mark it again", className: TAG },
};

const DIM = "opacity-40 pointer-events-none";

// Radix menu items are one line tall by default; rubric labels can run to several lines.
const MENU_ITEM_STYLE: React.CSSProperties = {
  height: "auto",
  minHeight: "var(--base-menu-item-height)",
  paddingTop: 6,
  paddingBottom: 6,
  whiteSpace: "normal",
};

// Grading mode 2: the current step's criterion menu, in place of dragging. Choosing a
// criterion acts at once, like a drop. "None applies" is a separate button beside it.
function CriterionMenu({
  block = false,
  trigger,
  items,
  onChoose,
}: {
  // Full width, like the Pass / Fail buttons, instead of fitted to its label.
  block?: boolean;
  trigger: string;
  items: { criterion: RubricCriterion }[];
  onChoose: (criterionId: string) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        <button
          type="button"
          className={`flex items-center gap-1.5 rounded-lg border-2 border-lime-500 bg-white text-xs font-semibold text-lime-800 transition-colors hover:bg-lime-50 ${
            block ? "h-10 w-full justify-center" : "w-fit px-3 py-2"
          }`}
        >
          {trigger}
          <ChevronDownIcon width={13} height={13} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" style={{ maxWidth: "min(28rem, 90vw)" }}>
        {items.map(({ criterion }) => (
          <DropdownMenu.Item
            key={criterion.id}
            onSelect={() => onChoose(criterion.id)}
            style={MENU_ITEM_STYLE}
          >
            <MathDisplay inline text={criterion.label} />
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

export type StepPlacement = {
  criterionId: string;
  stepIndex: number;
  status: "pass" | "fail" | null;
};

// Keyed by answerId -> criterionId -> placement
export type StepPlacementsState = Record<string, Record<string, StepPlacement>>;

export type StepCriterionFeedback = {
  criterionId: string;
  criterion: string;
  placedStep: number | null;
  // null: no step of the answer addresses this criterion; it should be left unselected.
  expectedStep: number | null;
  stepCorrect: boolean;
  status: "pass" | "fail" | null;
  expectedStatus: "pass" | "fail" | null;
  statusCorrect: boolean;
  correct: boolean;
  feedback: string;
  // The answer key says this step carries forward an earlier error (ECF).
  ecf?: boolean;
  // Step by step: the TA finished the last step with this criterion still unplaced, so it
  // was failed automatically. The TA's judgement is "unselected", not a Pass/Fail mark.
  unselected?: boolean;
};

export type StepAnswerReviewState = {
  submitted: boolean;
  feedback: Record<string, StepCriterionFeedback>;
};

// Keyed by answerId
export type StepReviewState = Record<string, StepAnswerReviewState>;

// Step-by-step mode: the professor's nudge after the TA tried to move past a step that
// still has a rubric item in the bank belonging to it.
export type SkipNotice = { stepIndex: number; text: string };

// A thread key is `${criterionId}::placement` or `${criterionId}::status` — placement
// and status are graded and commented on as two separate, sequential moments on the same
// criterion, so the comment map below is keyed by thread, not by criterion.
type LineRubricPanelProps = {
  question?: string;
  rubric: RubricCriterion[];
  answers: readonly FinalAiAnswer[];
  placements: StepPlacementsState;
  onPlacementsChange: (answerId: string, placements: Record<string, StepPlacement>) => void;
  reviewStates: StepReviewState;
  // Keyed by answerId -> criterionId: true while that criterion's placement or status
  // check is in flight.
  gradingCriteria?: Record<string, Record<string, boolean>>;
  // Mode 1 only: one-off correction bubbles, keyed by answerId -> threadKey, in display order.
  comments?: Record<string, Record<string, GradeComment[]>>;
  // 1 = one-off correction bubbles (previous setup), 2 = every drop and every pass/fail
  // mark is discussed through its decision tree. Defaults to 2.
  discussionMode?: number;
  // Discussion mode only: each criterion's placement and pass/fail decision trees, keyed
  // by answerId -> criterionId, plus the TA's replies into them.
  placementThreads?: Record<string, Record<string, FlowThread>>;
  onPlacementReply?: (answerId: string, criterionId: string, text: string) => void;
  // An unlocked item dropped back on the step it's already on — still a fresh answer.
  onPlacementRedrop?: (answerId: string, criterionId: string) => void;
  statusThreads?: Record<string, Record<string, FlowThread>>;
  onStatusReply?: (answerId: string, criterionId: string, text: string) => void;
  // The already-marked status clicked again after a retry — still a fresh answer.
  onStatusRemark?: (answerId: string, criterionId: string) => void;
  // The TA walks the answer step by step: only the current step (keyed by answerId, 0-based)
  // takes criteria, any bank item can go on it, and the TA moves on with onAdvanceStep once
  // nothing else applies.
  // Grading mode 2 (?mode=2): step by step, but criteria are chosen for the current step from
  // a menu instead of dragged onto it. Nothing is draggable; the bank is just a list.
  dropdown?: boolean;
  activeSteps?: Record<string, number>;
  skipNotices?: Record<string, SkipNotice | null>;
  onAdvanceStep?: (answerId: string) => void;
  currentIndex: number;
  onCurrentIndexChange: (index: number) => void;
  // Called from the last answer once every answer's evaluation has been confirmed.
  onComplete?: () => void;
  // Keyed by answerId: the TA reviewed the summary of that answer's results and confirmed it.
  confirmed?: Record<string, boolean>;
  onConfirm?: (answerId: string) => void;
};

export default function LineRubricPanel({
  question,
  rubric,
  answers,
  placements,
  onPlacementsChange,
  reviewStates,
  gradingCriteria,
  comments,
  discussionMode = 2,
  placementThreads,
  onPlacementReply,
  onPlacementRedrop,
  statusThreads,
  onStatusReply,
  onStatusRemark,
  dropdown = false,
  activeSteps,
  skipNotices,
  onAdvanceStep,
  currentIndex,
  onCurrentIndexChange,
  onComplete,
  confirmed,
  onConfirm,
}: LineRubricPanelProps) {
  const [dragCriterionId, setDragCriterionId] = useState<string | null>(null);
  // Browsers ignore the wheel during a native drag and their own edge scroll is slow,
  // so scroll the page ourselves, faster the closer the pointer is to the edge.
  useEffect(() => {
    if (dragCriterionId == null) return;
    const EDGE = 100; // px from the top/bottom of the window where scrolling starts
    const MAX_SPEED = 24; // px per frame at the very edge
    let pointerY: number | null = null;
    let frame = 0;
    const onDragOver = (e: DragEvent) => {
      pointerY = e.clientY;
    };
    const stop = () => {
      pointerY = null;
    };
    const tick = () => {
      if (pointerY != null) {
        const h = window.innerHeight;
        let dy = 0;
        if (pointerY < EDGE) dy = -MAX_SPEED * ((EDGE - pointerY) / EDGE);
        else if (pointerY > h - EDGE) dy = MAX_SPEED * ((pointerY - (h - EDGE)) / EDGE);
        if (dy !== 0) window.scrollBy(0, dy);
      }
      frame = requestAnimationFrame(tick);
    };
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("drop", stop);
    document.addEventListener("dragend", stop);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("drop", stop);
      document.removeEventListener("dragend", stop);
    };
  }, [dragCriterionId]);
  const [dragOverStep, setDragOverStep] = useState<number | null>(null);
  const [dragOverBank, setDragOverBank] = useState(false);
  // A discussion the TA reopened from its card.
  const [activeDiscussion, setActiveDiscussion] = useState<{
    criterionId: string;
    kind: FlowKind;
    // Set to read back a discussion left on an earlier step (the criterion has since moved).
    pastStepIndex?: number;
  } | null>(null);
  // Keyed by `${answerId}::${criterionId}::${kind}`: how many messages the TA had seen
  // when they last closed that discussion. New messages past this reopen it by themselves.
  const [flowSeen, setFlowSeen] = useState<Record<string, number>>({});
  // Keyed by answerId: the TA closed the review dialog without confirming.
  const [reviewDismissed, setReviewDismissed] = useState<Record<string, boolean>>({});

  const currentAnswer = answers[currentIndex];
  const steps = currentAnswer.steps;
  const currentPlacements = placements[currentAnswer.id] ?? {};
  const currentReview = reviewStates[currentAnswer.id];
  const isSubmitted = currentReview?.submitted ?? false;
  const currentGrading = gradingCriteria?.[currentAnswer.id] ?? {};
  const currentComments = comments?.[currentAnswer.id] ?? {};
  const currentFlowThreads: Record<FlowKind, Record<string, FlowThread>> = {
    placement: placementThreads?.[currentAnswer.id] ?? {},
    status: statusThreads?.[currentAnswer.id] ?? {},
  };

  // Mode 2 ("Are you sure?") and mode 3 (templated feedback) share the discussion UI.
  const canDiscuss = discussionMode === 2 || discussionMode === 3;

  // In discussion mode, a call (placement, then pass/fail) is settled only by its decision
  // tree reaching the end — and that closing line having arrived — since every drop and
  // every mark is questioned, right or wrong. Otherwise it's settled once it's right: a
  // wrong call only clears when the TA redoes it and the re-check comes back correct.
  const isFlowSettled = (kind: FlowKind, criterionId: string, correct: boolean): boolean => {
    if (!canDiscuss) return correct;
    const thread = currentFlowThreads[kind][criterionId];
    return thread?.flow.kind === "resolved" && !thread.pending;
  };
  const isPlacementSettled = (criterionId: string, feedback: StepCriterionFeedback) =>
    isFlowSettled("placement", criterionId, feedback.stepCorrect);
  const isStatusSettled = (criterionId: string, feedback: StepCriterionFeedback) =>
    feedback.status != null && isFlowSettled("status", criterionId, feedback.statusCorrect);

  // The item stays put (or the call stays marked) while the TA is answering, and once
  // it's final.
  const isFlowLocked = (kind: FlowKind, criterionId: string): boolean =>
    canDiscuss && (currentFlowThreads[kind][criterionId]?.flow.kind ?? "dragging") !== "dragging";
  const isPlacementLocked = (criterionId: string) => isFlowLocked("placement", criterionId);

  // A criterion is "done" — and only then does the TA get to touch a different one —
  // once its placement is settled and, in turn, its pass/fail call is settled too.
  const isCriterionComplete = (criterionId: string): boolean => {
    const feedback = currentReview?.feedback?.[criterionId];
    if (!feedback) return false;
    if (!isPlacementSettled(criterionId, feedback)) return false;
    return isStatusSettled(criterionId, feedback);
  };

  // Step by step: criteria still unplaced when the TA finished the last step. They count as
  // judged (failed automatically) and leave the bank.
  const unselected = rubric.filter(
    (criterion) => currentReview?.feedback?.[criterion.id]?.unselected === true
  );
  const unassigned = rubric.filter(
    (criterion) =>
      !currentPlacements[criterion.id] && !currentReview?.feedback?.[criterion.id]?.unselected
  );

  // The TA picks which item to put on the current step, so the actionable one is whichever
  // is placed but not yet settled — at most one, since nothing else can be placed until it
  // is. None means the TA is free to place another item or move on.
  const activeCriterionId =
    rubric.find(
      (criterion) => currentPlacements[criterion.id] && !isCriterionComplete(criterion.id)
    )?.id ?? null;
  // The step being worked on. Once the TA moves past the last step it stays on the last one
  // (by then every criterion is placed or unselected).
  const currentStepIndex = Math.min(activeSteps?.[currentAnswer.id] ?? 0, steps.length - 1);
  const currentSkipNotice = skipNotices?.[currentAnswer.id] ?? null;
  const activePlacement = activeCriterionId ? currentPlacements[activeCriterionId] : undefined;
  const activeFeedback = activeCriterionId
    ? currentReview?.feedback?.[activeCriterionId]
    : undefined;
  const activeIsGrading = activeCriterionId ? (currentGrading[activeCriterionId] ?? false) : false;

  // True while a thread's opening comment is still being fetched — the pill and mark
  // block hold at "checking" until that comment has actually arrived, so the verdict
  // doesn't flash in ahead of the note explaining it.
  const isThreadPending = (key: string) => (currentComments[key] ?? []).some((c) => c.pending);

  const phase: Phase = !activeCriterionId
    ? unassigned.length > 0
      ? "place"
      : "done"
    : !activePlacement
      ? "place"
      : activeIsGrading || !activeFeedback
        ? "checking"
        : !isPlacementSettled(activeCriterionId, activeFeedback)
          ? canDiscuss
            ? currentFlowThreads.placement[activeCriterionId]?.flow.kind === "dragging"
              ? "resolve-placement"
              : "discuss-placement"
            : isThreadPending(`${activeCriterionId}::placement`)
              ? "checking"
              : "resolve-placement"
          : activeFeedback.status == null
            ? "mark"
            : !isStatusSettled(activeCriterionId, activeFeedback)
              ? canDiscuss
                ? currentFlowThreads.status[activeCriterionId]?.flow.kind === "dragging"
                  ? "resolve-status"
                  : "discuss-status"
                : isThreadPending(`${activeCriterionId}::status`)
                  ? "checking"
                  : "resolve-status"
              : "done";

  const speakerName = (speaker: CommentSpeaker) =>
    speaker === "professor" ? PROFESSOR_NAME : currentAnswer.label;

  // Pass/fail is talked through with whoever that mark concerns, so the pill names them.
  const activeStatusSpeaker = activeCriterionId
    ? currentFlowThreads.status[activeCriterionId]?.speaker
    : undefined;
  const phasePill =
    phase === "discuss-status"
      ? {
          text: `Answer ${activeStatusSpeaker === "student" ? currentAnswer.label : "the professor"}`,
          className: TAG,
        }
      : phase === "place"
        ? {
            text: `Step ${currentStepIndex + 1}: ${dropdown ? "choose" : "drag on"} what applies`,
            className: TAG,
          }
        : PHASE_PILL[phase];

  // A discussion opens by itself while the TA owes an answer, and whenever the other side
  // has said something the TA hasn't seen yet (e.g. the closing line). It can also be
  // reopened from the card. Pass/fail comes after placement, so it takes precedence.
  const flowSeenKey = (criterionId: string, kind: FlowKind) =>
    `${currentAnswer.id}::${criterionId}::${kind}`;
  const needsAttention = (kind: FlowKind, criterionId: string) => {
    const thread = currentFlowThreads[kind][criterionId];
    return (
      thread != null &&
      (thread.flow.kind === "chat" ||
        thread.messages.length > (flowSeen[flowSeenKey(criterionId, kind)] ?? 0))
    );
  };
  // Not just the active criterion: resolving a call completes it and moves on, but its
  // closing line should stay up until the TA closes it themselves.
  const autoOpen: { criterionId: string; kind: FlowKind } | null = !canDiscuss
    ? null
    : rubric
        .flatMap((criterion) =>
          (["status", "placement"] as const).map((kind) => ({ criterionId: criterion.id, kind }))
        )
        .find(({ criterionId, kind }) => needsAttention(kind, criterionId)) ?? null;
  const openDiscussion: typeof activeDiscussion = activeDiscussion ?? autoOpen;
  const openThread = openDiscussion
    ? currentFlowThreads[openDiscussion.kind][openDiscussion.criterionId]
    : undefined;
  // Reading back a discussion from an earlier step: nothing to answer there.
  const isPastDiscussion = openDiscussion?.pastStepIndex != null;

  const closeDiscussion = () => {
    if (openDiscussion) {
      setFlowSeen((prev) => ({
        ...prev,
        [flowSeenKey(openDiscussion.criterionId, openDiscussion.kind)]:
          openThread?.messages.length ?? 0,
      }));
    }
    setActiveDiscussion(null);
  };

  const gradedCount = rubric.filter(
    (criterion) =>
      currentReview?.feedback?.[criterion.id]?.status != null ||
      currentReview?.feedback?.[criterion.id]?.unselected === true
  ).length;

  const hasPrevious = currentIndex > 0;
  const hasNext = currentIndex < answers.length - 1;
  // Without a confirm handler there is no confirmation step: graded is done.
  const isAnswerDone = (answerId: string) =>
    (reviewStates[answerId]?.submitted ?? false) && (!onConfirm || confirmed?.[answerId] === true);
  const allSubmitted = answers.every((answer) => isAnswerDone(answer.id));
  const isConfirmed = isAnswerDone(currentAnswer.id);
  // For the confirmation summary: each criterion's result, with where it was applied.
  const results = rubric.map((criterion) => {
    const feedback = currentReview?.feedback?.[criterion.id];
    const placement = currentPlacements[criterion.id];
    return {
      criterion,
      status: feedback?.unselected ? ("fail" as const) : (feedback?.status ?? null),
      where: feedback?.unselected
        ? "not found in the work"
        : placement
          ? `step ${placement.stepIndex + 1}`
          : "",
    };
  });
  const passedResults = results.filter((result) => result.status === "pass");
  const failedResults = results.filter((result) => result.status === "fail");
  // Opens by itself once the answer is graded, after any discussion still on screen is
  // closed, and stays shut once the TA closes it (the button under the steps reopens it).
  const reviewOpen =
    isSubmitted &&
    phase === "done" &&
    !isConfirmed &&
    !openDiscussion &&
    !reviewDismissed[currentAnswer.id];
  // For the completion card: how the answer came out.
  const passCount = rubric.filter(
    (criterion) => currentReview?.feedback?.[criterion.id]?.status === "pass"
  ).length;
  const failCount = rubric.filter(
    (criterion) =>
      currentReview?.feedback?.[criterion.id]?.status === "fail" ||
      currentReview?.feedback?.[criterion.id]?.unselected === true
  ).length;

  const placementsByStep = (stepIndex: number) =>
    rubric.filter((criterion) => currentPlacements[criterion.id]?.stepIndex === stepIndex);

  const updatePlacements = (next: Record<string, StepPlacement>) => {
    onPlacementsChange(currentAnswer.id, next);
  };

  const assignToStep = (criterionId: string, stepIndex: number) => {
    // Only the current step takes drops, and only for the item in progress (if any) — the UI
    // already prevents anything else, this just makes sure of it.
    if (stepIndex !== currentStepIndex) return;
    if (activeCriterionId && criterionId !== activeCriterionId) return;
    const existing = currentPlacements[criterionId];
    // Moving a criterion to a different step invalidates its earlier checks, so it's
    // placement-checked again (and has to be marked pass/fail again too).
    const moved = existing != null && existing.stepIndex !== stepIndex;

    // Dropping an unlocked item back where it already sits changes nothing in placements,
    // but after a retry it's still a new answer, so it's checked again as a drop.
    const flow = currentFlowThreads.placement[criterionId]?.flow;
    if (existing && !moved) {
      if (canDiscuss && flow?.kind === "dragging" && flow.attempt > 1) {
        onPlacementRedrop?.(currentAnswer.id, criterionId);
        // A later attempt always gets an answer, so open the discussion now (it shows the
        // reply coming) instead of only once the reply has arrived.
        setActiveDiscussion({ criterionId, kind: "placement" });
      }
      return;
    }

    updatePlacements({
      ...currentPlacements,
      [criterionId]: {
        criterionId,
        stepIndex,
        status: moved ? null : existing?.status ?? null,
      },
    });
  };

  const unassign = (criterionId: string) => {
    const next = { ...currentPlacements };
    delete next[criterionId];
    updatePlacements(next);
  };

  const setStatus = (criterionId: string, status: "pass" | "fail") => {
    const existing = currentPlacements[criterionId];
    if (!existing) return;

    // In discussion mode a mark is never undone, only answered again: clicking the same
    // one after a retry means "I'm keeping it", and is checked again as a new mark.
    if (canDiscuss && existing.status === status) {
      const flow = currentFlowThreads.status[criterionId]?.flow;
      if (flow?.kind === "dragging" && flow.attempt > 1) {
        onStatusRemark?.(currentAnswer.id, criterionId);
      }
      return;
    }

    updatePlacements({
      ...currentPlacements,
      [criterionId]: {
        ...existing,
        status: existing.status === status ? null : status,
      },
    });
  };

  const handleDragStart = (criterionId: string) => (e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", criterionId);
    // Deferred: drop hints shift the card, and Chrome aborts a drag whose source moves.
    requestAnimationFrame(() => setDragCriterionId(criterionId));
  };

  const handleDragEnd = () => {
    setDragCriterionId(null);
    setDragOverStep(null);
    setDragOverBank(false);
  };

  const handleStepDrop = (stepIndex: number) => (e: React.DragEvent) => {
    e.preventDefault();
    const criterionId = e.dataTransfer.getData("text/plain") || dragCriterionId;
    setDragOverStep(null);
    setDragCriterionId(null);
    // Moving a criterion to a different step unmounts its card from one step's list and
    // mounts a fresh one in another's — different parents, so React can't preserve the
    // DOM node just via key. Doing that in the same tick as the drop can remove the
    // dragged element before the browser fires its native "dragend" on it, which leaves
    // the browser's drag session stuck and breaks the next real drag gesture. Deferring
    // the mutation one tick lets "dragend" land first.
    if (criterionId) setTimeout(() => assignToStep(criterionId, stepIndex), 0);
  };

  const handleBankDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const criterionId = e.dataTransfer.getData("text/plain") || dragCriterionId;
    setDragOverBank(false);
    setDragCriterionId(null);
    if (criterionId) setTimeout(() => unassign(criterionId), 0);
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-stone-800">Step-by-step rubric mapping</h2>
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-400">
          Answer {currentIndex + 1} of {answers.length}
        </span>
      </div>

      {question && (
        <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
          <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-stone-400">
            Question
          </span>
          <div className="whitespace-pre-wrap text-base leading-7 text-stone-700">
            <MathDisplay text={question} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_280px]">
        <div className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-stone-800">{currentAnswer.label}</h3>
            <div className="flex items-center gap-2">
              {phasePill ? (
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${phasePill.className}`}
                >
                  {phasePill.text}
                </span>
              ) : null}
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${isSubmitted ? "bg-lime-50 text-lime-700" : "bg-stone-100 text-stone-500"
                  }`}
              >
                {gradedCount} of {rubric.length} graded
              </span>
            </div>
          </div>

          {dropdown ? (
          <p className="mb-4 text-sm text-stone-500">
            For the highlighted step, choose every criterion that applies, then mark each{" "}
            <span className="font-semibold text-stone-600">Pass</span> or{" "}
            <span className="font-semibold text-stone-600">Fail</span>. When nothing else applies, choose{" "}
            <span className="font-semibold text-stone-600">None applies</span>. A criterion that
            applies to no step stays unselected and is marked Fail when you complete the evaluation.
          </p>
          ) : (
          <p className="mb-4 text-sm text-stone-500">
            For the highlighted step, drag on every rubric item that applies, then mark each{" "}
            <span className="font-semibold text-stone-600">Pass</span> or{" "}
            <span className="font-semibold text-stone-600">Fail</span>. When nothing else applies, move on to the next step.
            An item that applies to no step stays in the list and is marked Fail when you complete
            the evaluation.
          </p>
          )}

          <div className="flex select-none flex-col gap-2">
            {steps.map((step, stepIndex) => {
              const stepPlacements = placementsByStep(stepIndex);
              const isDragOver = dragOverStep === stepIndex;
              // Only the current step is ever in play; the rest stay dimmed, and every step
              // dims once the answer is done.
              const isCurrentStep = stepIndex === currentStepIndex;
              const isStepDimmed = phase === "done" || !isCurrentStep;
              // Only once something is actually being dragged, not just sitting there
              // unplaced in the bank.
              const showDropHint =
                !dropdown &&
                isCurrentStep &&
                phase === "place" &&
                dragCriterionId != null &&
                !currentPlacements[dragCriterionId];
              // With nothing in progress on the current step, the TA can move
              // on — or be told something here still applies.
              const showAdvance =
                isCurrentStep && phase === "place" && !activeCriterionId && unassigned.length > 0;
              const placedHereCount = stepPlacements.length;

              return (
                <div
                  key={stepIndex}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverStep(stepIndex);
                  }}
                  onDragLeave={() => setDragOverStep((prev) => (prev === stepIndex ? null : prev))}
                  onDrop={handleStepDrop(stepIndex)}
                  className={`flex gap-3 rounded-xl border-2 border-dashed p-3 transition-colors transition-opacity ${isDragOver
                      ? "border-blue-500 bg-blue-50"
                      : isCurrentStep && phase !== "done"
                        ? "border-blue-400"
                        : "border-transparent hover:border-stone-200"
                    } ${isStepDimmed ? DIM : ""}`}
                >
                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${isCurrentStep && phase !== "done"
                        ? "bg-blue-600 text-white"
                        : "bg-stone-100 text-stone-500"
                      }`}
                  >
                    {stepIndex + 1}
                  </div>

                  <div className="flex-1">
                    <div className="text-sm leading-7 text-stone-700">
                      <MathDisplay text={step} />
                    </div>

                    {showDropHint ? (
                      <div className="mt-2 rounded-lg border border-dashed border-stone-300 py-2 text-center text-xs font-medium text-stone-400">
                        {isDragOver ? "Release to place" : "↓ Drop the highlighted rubric here"}
                      </div>
                    ) : null}

                    {stepPlacements.length > 0 ? (
                      <div className="mt-1 flex flex-col gap-2">
                        {stepPlacements.map((criterion) => {
                          const placement = currentPlacements[criterion.id];
                          const criterionFeedback = currentReview?.feedback?.[criterion.id];
                          const isGrading = currentGrading[criterion.id] ?? false;
                          // Placement has been checked once feedback exists at all — its
                          // `status` field is only non-null once the status phase has
                          // also run.
                          const placementChecked = criterionFeedback != null;
                          const placementKey = `${criterion.id}::placement`;
                          const statusKey = `${criterion.id}::status`;
                          // A card only shows its green/red verdict once both the placement
                          // and status calls are settled — in discussion mode, showing it
                          // any earlier would give away the answer the discussion is asking for.
                          const isResolved =
                            placementChecked &&
                            isPlacementSettled(criterion.id, criterionFeedback) &&
                            isStatusSettled(criterion.id, criterionFeedback);
                          const fullyGraded =
                            placementChecked &&
                            criterionFeedback.status != null &&
                            (!canDiscuss || isResolved);
                          // Only the active criterion is ever interactive — every other
                          // placed card, by construction, is already done.
                          const isActive = criterion.id === activeCriterionId;
                          const lockedByOther = !isActive;
                          const placementLocked = isPlacementLocked(criterion.id);
                          // The latest thing each side of this card's discussions said, shown
                          // on the card with a way back into the conversation.
                          const flowBubbles = (["placement", "status"] as const).flatMap((kind) => {
                            const thread = currentFlowThreads[kind][criterion.id];
                            const last = [...(thread ? messagesOnStep(thread, stepIndex) : [])]
                              .reverse()
                              .find((message) => message.role !== "user");
                            return canDiscuss && thread && last
                              ? [
                                  {
                                    kind,
                                    speaker: thread.speaker,
                                    text: last.text,
                                    resolved: thread.flow.kind === "resolved" && !thread.pending,
                                  },
                                ]
                              : [];
                          });
                          // The mark block shows for the active card once its placement is
                          // settled and it hasn't been marked yet, or when the TA is asked to
                          // mark it again: after a retry in discussion mode, or after a wrong
                          // call otherwise.
                          const isRemark = phase === "resolve-status";
                          const showMarkBlock = isActive && (phase === "mark" || isRemark);
                          // Only outside discussion mode does being asked again mean it was wrong.
                          const isStatusMistake = isRemark && !canDiscuss;

                          return (
                            <Fragment key={criterion.id}>
                            <div
                              draggable={
                                !dropdown && !isGrading && !lockedByOther && !placementLocked
                              }
                              onDragStart={handleDragStart(criterion.id)}
                              onDragEnd={handleDragEnd}
                              className={`flex select-none flex-col gap-1.5 rounded-xl px-3.5 py-3 text-xs shadow-sm transition-opacity ${isResolved
                                  ? criterionFeedback!.correct
                                    ? "bg-green-50"
                                    : "bg-red-50"
                                  : "bg-stone-50"
                                } ${lockedByOther ? DIM : ""}`}
                            >
                              <div className="flex items-center gap-2">
                                {isGrading ? (
                                  <UpdateIcon className="shrink-0 animate-spin text-stone-400" />
                                ) : fullyGraded ? (
                                  criterionFeedback!.correct ? (
                                    <CheckIcon className="shrink-0 text-green-700" />
                                  ) : (
                                    <Cross2Icon className="shrink-0 text-red-700" />
                                  )
                                ) : (
                                  <DragHandleDots2Icon className="shrink-0 text-stone-400" />
                                )}
                                <span className="flex-1 font-medium text-stone-700">
                                  <MathDisplay text={criterion.label} />
                                </span>
                                {isGrading ? (
                                  <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                                    Checking...
                                  </span>
                                ) : null}
                                {fullyGraded ? (
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${criterionFeedback!.correct
                                        ? "bg-green-100 text-green-700"
                                        : "bg-red-100 text-red-700"
                                      }`}
                                  >
                                    {currentAnswer.label} {placement?.status === "fail" ? "Fail" : "Pass"}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={isGrading || lockedByOther || placementLocked}
                                  onClick={() => unassign(criterion.id)}
                                  className="shrink-0 text-stone-400 transition-colors hover:text-stone-600 disabled:cursor-not-allowed disabled:opacity-50"
                                  aria-label="Remove rubric item from this step"
                                >
                                  <Cross2Icon />
                                </button>
                              </div>


                              {showMarkBlock ? (
                                <div className="animate-fade-in-slide flex flex-col gap-2 border-t border-stone-200 pt-2.5">
                                  <div className="flex items-center gap-1.5 text-xs text-stone-600">
                                    {isStatusMistake ? (
                                      <Cross2Icon className="shrink-0 text-red-700" />
                                    ) : isRemark ? null : (
                                      <CheckIcon className="shrink-0 text-green-700" />
                                    )}
                                    <span>
                                      <span className="font-semibold">
                                        {isStatusMistake
                                          ? "That call was wrong."
                                          : isRemark
                                            ? "Take another look."
                                            : "Placement confirmed."}
                                      </span>{" "}
                                      Does this step meet the criterion?
                                      {isRemark && canDiscuss
                                        ? " Click your current mark again to keep it."
                                        : ""}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      disabled={isGrading}
                                      onClick={() => setStatus(criterion.id, "pass")}
                                      className={`h-10 rounded-lg text-xs ${decisionButton(placement?.status === "pass")}`}
                                    >
                                      {currentAnswer.label} Passes this Criterion
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isGrading}
                                      onClick={() => setStatus(criterion.id, "fail")}
                                      className={`h-10 rounded-lg text-xs ${decisionButton(placement?.status === "fail")}`}
                                    >
                                      {currentAnswer.label} Fails this Criterion
                                    </button>
                                  </div>
                                </div>
                              ) : null}

                            </div>

                            {/* Comments sit under the card, apart from it: they're about the
                                call on this step, not part of the rubric item. */}
                              {flowBubbles.map((bubble) => (
                                <div
                                  key={`${criterion.id}::${bubble.kind}`}
                                  className={`flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs shadow-sm ${SPEAKER_STYLES[bubble.speaker].bubble} ${bubble.resolved ? "opacity-50" : ""}`}
                                >
                                  <div className="flex-1">
                                    <span className="font-semibold">{speakerName(bubble.speaker)}</span>{" "}
                                    has a comment for you.
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActiveDiscussion({
                                          criterionId: criterion.id,
                                          kind: bubble.kind,
                                        })
                                      }
                                      disabled={bubble.resolved}
                                      className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-lime-700 hover:text-lime-900 disabled:cursor-not-allowed disabled:hover:text-lime-700"
                                    >
                                      Respond
                                      <ArrowRightIcon width={13} height={13} />
                                    </button>
                                  </div>
                                </div>
                              ))}

                              {[placementKey, statusKey].flatMap((key) =>
                                (currentComments[key] ?? [])
                                  .filter((comment) => comment.pending || comment.text)
                                  .map((comment) => {
                                    const style = SPEAKER_STYLES[comment.speaker];
                                    const name = speakerName(comment.speaker);

                                    return (
                                      <div
                                        key={key}
                                        className={`flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs shadow-sm ${style.bubble}`}
                                      >
                                        {comment.pending ? (
                                          <UpdateIcon className="mt-0.5 shrink-0 animate-spin text-stone-400" />
                                        ) : (
                                          <span
                                            title={name}
                                            aria-label={name}
                                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${style.avatar}`}
                                          >
                                            {style.initial}
                                          </span>
                                        )}
                                        {comment.pending ? (
                                          <span className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                                            Checking...
                                          </span>
                                        ) : (
                                          <div className="flex-1">
                                            <span className="font-semibold">{name}: </span>
                                            <MathDisplay
                                              text={comment.text}
                                              className="inline text-xs"
                                            />
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })
                              )}
                              {/* After a wrong choice: keep it or take it off, asked under the
                                  card (not in it), and only once the professor's comment is in. */}
                              {dropdown &&
                              isActive &&
                              phase === "resolve-placement" &&
                              !currentFlowThreads.placement[criterion.id]?.pending ? (
                                <div className="animate-fade-in-slide flex flex-col gap-2 rounded-lg bg-stone-50 px-3 py-3 text-xs text-stone-600">
                                  <p className="text-center">
                                    <span className="font-semibold text-stone-700">Take another look.</span>{" "}
                                    Does it apply to step {stepIndex + 1}?
                                  </p>
                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      onClick={() => assignToStep(criterion.id, stepIndex)}
                                      className={`h-10 rounded-lg text-xs ${decisionButton(false)}`}
                                    >
                                      Yes, keep it on step {stepIndex + 1}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => unassign(criterion.id)}
                                      className={`h-10 rounded-lg text-xs ${decisionButton(false)}`}
                                    >
                                      No, remove it from here
                                    </button>
                                  </div>
                                </div>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </div>
                    ) : null}

                    {/* Discussions held on this step about a criterion that has since moved
                        off it stay here, where they happened. Still openable on a dimmed step. */}
                    {canDiscuss
                      ? rubric
                          .filter((criterion) => currentPlacements[criterion.id]?.stepIndex !== stepIndex)
                          .flatMap((criterion) =>
                            (["placement", "status"] as const).flatMap((kind) => {
                              const thread = currentFlowThreads[kind][criterion.id];
                              const said = thread
                                ? messagesOnStep(thread, stepIndex).filter((m) => m.role !== "user")
                                : [];
                              return thread && said.length > 0 ? [{ criterion, kind, thread }] : [];
                            })
                          )
                          .map(({ criterion, kind, thread }) => (
                            <div
                              key={`${criterion.id}::${kind}`}
                              className={`pointer-events-auto mt-2 flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs shadow-sm ${SPEAKER_STYLES[thread.speaker].bubble}`}
                            >
                              <div className="flex-1">
                                <span className="font-semibold">{speakerName(thread.speaker)}</span>{" "}
                                commented on <MathDisplay inline text={criterion.label} /> here.
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveDiscussion({
                                      criterionId: criterion.id,
                                      kind,
                                      pastStepIndex: stepIndex,
                                    })
                                  }
                                  className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-lime-700 hover:text-lime-900"
                                >
                                  View
                                  <ArrowRightIcon width={13} height={13} />
                                </button>
                              </div>
                            </div>
                          ))
                      : null}

                    {showAdvance ? (
                      <div className="animate-fade-in-slide mt-2 flex flex-col gap-2">
                        {currentSkipNotice?.stepIndex === stepIndex ? (
                          <div
                            className={`flex items-start gap-2 rounded-xl px-3.5 py-3 text-xs shadow-sm ${SPEAKER_STYLES.professor.bubble}`}
                          >
                            <span
                              title={PROFESSOR_NAME}
                              aria-label={PROFESSOR_NAME}
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${SPEAKER_STYLES.professor.avatar}`}
                            >
                              {SPEAKER_STYLES.professor.initial}
                            </span>
                            <div className="flex-1">
                              <span className="font-semibold">{PROFESSOR_NAME}: </span>
                              <MathDisplay
                                text={currentSkipNotice.text}
                                className="inline text-xs"
                              />
                            </div>
                          </div>
                        ) : null}
                        {/* Asked as a question the TA answers, so the UI never asserts
                            for them that nothing applies. */}
                        {dropdown ? (
                          <div className="flex flex-col gap-2 rounded-lg bg-stone-50 px-3 py-3 text-xs text-stone-600">
                            <p className="text-center font-semibold text-stone-700">
                              {placedHereCount === 0
                                ? `Which rubric criterion applies to step ${stepIndex + 1}?`
                                : `Does any other rubric criterion apply to step ${stepIndex + 1}?`}
                            </p>
                            {/* The criterion menu takes 2/3 of the row, "none applies" 1/3. */}
                            <div className="flex gap-2">
                              {unassigned.length > 0 ? (
                                <div className="min-w-0 flex-[2]">
                                  <CriterionMenu
                                    block
                                    trigger={placedHereCount === 0 ? "Choose a criterion" : "Choose another"}
                                    items={unassigned.map((criterion) => ({ criterion }))}
                                    onChoose={(criterionId) => assignToStep(criterionId, stepIndex)}
                                  />
                                </div>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => onAdvanceStep?.(currentAnswer.id)}
                                className="flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border-2 border-stone-300 bg-white px-2 text-xs font-semibold text-stone-600 transition-colors hover:border-stone-400 hover:bg-stone-100 hover:text-stone-800"
                              >
                                {`None ${placedHereCount === 0 ? "" : "other "}applies — ${
                                  stepIndex < steps.length - 1
                                    ? `go to step ${stepIndex + 2}`
                                    : "complete evaluation"
                                }`}
                                <ArrowRightIcon width={13} height={13} className="shrink-0" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2 rounded-lg bg-stone-50 px-3 py-3 text-xs text-stone-600">
                            <p className="text-center">
                              <span className="font-semibold text-stone-700">
                                Does any {placedHereCount === 0 ? "" : "other "}rubric item apply
                                to step {stepIndex + 1}?
                              </span>{" "}
                              If so, drag it on.
                            </p>
                            <button
                              type="button"
                              onClick={() => onAdvanceStep?.(currentAnswer.id)}
                              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border-2 border-stone-300 bg-white text-xs font-semibold text-stone-600 transition-colors hover:border-stone-400 hover:bg-stone-100 hover:text-stone-800"
                            >
                              {stepIndex < steps.length - 1
                                ? `No, go to step ${stepIndex + 2}`
                                : "No, complete evaluation"}
                              <ArrowRightIcon width={13} height={13} />
                            </button>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Every criterion is placed and marked, or left unselected: the TA reviews the
              results in a dialog and confirms them before the answer counts as evaluated.
              The dialog opens by itself; once closed, this reopens it. */}
          {isSubmitted && phase === "done" && !isConfirmed ? (
            <button
              type="button"
              onClick={() => setReviewDismissed((prev) => ({ ...prev, [currentAnswer.id]: false }))}
              className="mt-4 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border-2 border-lime-600 bg-white text-sm font-semibold text-lime-700 transition-colors hover:bg-lime-50"
            >
              Review and confirm {currentAnswer.label}&apos;s evaluation
              <ArrowRightIcon width={14} height={14} />
            </button>
          ) : null}

          <Dialog.Root
            open={reviewOpen}
            onOpenChange={(open) => {
              if (!open) setReviewDismissed((prev) => ({ ...prev, [currentAnswer.id]: true }));
            }}
          >
            <Dialog.Content maxWidth="560px">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Dialog.Title size="3" mb="0">
                    Review your evaluation of {currentAnswer.label}&apos;s answer
                  </Dialog.Title>
                  <Dialog.Description size="1" color="gray">
                    {passCount} Pass · {failCount} Fail
                  </Dialog.Description>
                </div>
                <Dialog.Close>
                  <button
                    type="button"
                    aria-label="Close review"
                    className="rounded-md p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
                  >
                    <Cross2Icon width={16} height={16} />
                  </button>
                </Dialog.Close>
              </div>
              <div className="mt-4">
                {[
                  { title: `${currentAnswer.label} passed`, items: passedResults, pass: true },
                  { title: `${currentAnswer.label} failed`, items: failedResults, pass: false },
                ].map((group) =>
                  group.items.length > 0 ? (
                    <div key={group.title} className="mb-3">
                      <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-stone-400">
                        {group.title}
                      </span>
                      <ul className="flex flex-col gap-1.5">
                        {group.items.map(({ criterion, where }) => (
                          <li
                            key={criterion.id}
                            className="flex items-start gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-700"
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white ${group.pass ? "bg-lime-600" : "bg-red-500"}`}
                            >
                              {group.pass ? (
                                <CheckIcon width={11} height={11} />
                              ) : (
                                <Cross2Icon width={10} height={10} />
                              )}
                            </span>
                            <span className="flex-1">
                              <MathDisplay text={criterion.label} />
                            </span>
                            {where ? (
                              <span className="shrink-0 text-[11px] text-stone-400">{where}</span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null
                )}
              </div>
              <button
                type="button"
                onClick={() => onConfirm?.(currentAnswer.id)}
                className="mt-1 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-lime-600 text-sm font-semibold text-white transition-colors hover:bg-lime-700"
              >
                <CheckIcon width={14} height={14} />
                Confirm evaluation
              </button>
            </Dialog.Content>
          </Dialog.Root>
          {/* Confirmed: say so. */}
          {isSubmitted && phase === "done" && isConfirmed ? (
            <div className="mt-4 rounded-xl border-2 border-lime-300 bg-lime-50 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-lime-600 text-white">
                  <CheckIcon width={13} height={13} />
                </span>
                <div className="text-sm text-lime-900">
                  <p className="font-semibold">{currentAnswer.label}&apos;s answer is graded.</p>
                  <p className="text-xs text-lime-800">
                    {passCount} Pass · {failCount} Fail
                    {unselected.length > 0 ? ` (${unselected.length} not found in the work)` : ""}
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverBank(true);
            }}
            onDragLeave={() => setDragOverBank(false)}
            onDrop={handleBankDrop}
            className={`h-fit select-none rounded-xl border-2 border-dashed p-4 shadow-sm transition-colors ${dragOverBank ? "border-lime-500 bg-lime-50" : "border-stone-200 bg-white"
              }`}
          >
            {unassigned.length === 0 && unselected.length > 0 ? null : (
              <span className="mb-3 block text-xs font-bold uppercase tracking-wider text-stone-400">
                {dropdown
                  ? "Rubric criteria left to apply"
                  : unassigned.length > 0
                    ? `Drag what applies to step ${currentStepIndex + 1}`
                    : "Drag rubrics to the appropriate step"}
              </span>
            )}

            {!dropdown && phase === "resolve-placement" ? (
              <p className="mb-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
                Doesn&apos;t belong on step {currentStepIndex + 1}? Drag it back here. Drop it on
                the step again to keep it there.
              </p>
            ) : null}

            {unassigned.length === 0 ? (
              unselected.length > 0 ? null : (
                <p className="text-xs text-stone-400">
                  {dropdown
                    ? "Every rubric criterion has been applied."
                    : "All rubric items are placed. Drag one back here to unassign it."}
                </p>
              )
            ) : (
              <div className="flex flex-col gap-2">
                {unassigned.map((criterion) => {
                  // No item is singled out — any of them may (or may not) apply to the
                  // current step, so all are draggable while nothing is in progress.
                  const isAvailable = phase === "place";
                  // Dropdown mode: a plain reference list; criteria are chosen from the step.
                  if (dropdown) {
                    return (
                      <div
                        key={criterion.id}
                        className="rounded-lg border-2 border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700"
                      >
                        <MathDisplay text={criterion.label} />
                      </div>
                    );
                  }

                  return (
                    <div
                      key={criterion.id}
                      draggable={isAvailable}
                      onDragStart={handleDragStart(criterion.id)}
                      onDragEnd={handleDragEnd}
                      title={
                        isAvailable
                          ? undefined
                          : "Finish the criterion in progress before starting another"
                      }
                      className={`flex select-none flex-col gap-1.5 rounded-lg border-2 px-3 py-2 text-xs font-medium text-stone-700 transition-colors transition-opacity ${isAvailable
                          ? "cursor-grab border-stone-200 bg-white hover:border-lime-500 hover:bg-lime-50 active:cursor-grabbing"
                          : `cursor-not-allowed border-stone-200 bg-stone-50 ${DIM}`
                        } ${dragCriterionId === criterion.id ? "opacity-40" : ""}`}
                    >
                      <div className="flex items-start gap-2">
                        <DragHandleDots2Icon className="mt-0.5 shrink-0 text-stone-400" />
                        <MathDisplay text={criterion.label} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {unselected.length > 0 ? (
              <div className={unassigned.length > 0 ? "mt-4" : ""}>
                <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-stone-400">
                  Not found in {currentAnswer.label}&apos;s work
                </span>
                <p className="mb-3 text-xs text-stone-500">
                  No step applied these, so each one is marked Fail.
                </p>
                <div className="flex flex-col gap-2">
                  {unselected.map((criterion) => (
                    <div
                      key={criterion.id}
                      className="flex items-start gap-2 rounded-lg border-2 border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700"
                    >
                      <span className="flex-1">
                        <MathDisplay text={criterion.label} />
                      </span>
                      <span className="shrink-0 rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-600">
                        {currentAnswer.label} Fail
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <Button
          variant="secondary"
          disabled={!hasPrevious}
          onClick={() => onCurrentIndexChange(currentIndex - 1)}
        >
          <ArrowLeftIcon />
          Previous
        </Button>

        {!hasNext && onComplete ? (
          <Button
            variant="secondary"
            disabled={!allSubmitted}
            onClick={onComplete}
            title={
              allSubmitted
                ? undefined
                : "Grade and confirm every answer before finishing this scenario"
            }
          >
            Continue to scenarios
            <ArrowRightIcon />
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={!hasNext}
            onClick={() => onCurrentIndexChange(currentIndex + 1)}
          >
            Next
            <ArrowRightIcon />
          </Button>
        )}
      </div>

      {canDiscuss && openDiscussion && openThread ? (
        <DiscussionPanel
          open
          onClose={closeDiscussion}
          counterpartLabel={speakerName(openThread.speaker)}
          speakerNames={{ professor: PROFESSOR_NAME, student: currentAnswer.label }}
          criterionLabel={
            rubric.find((c) => c.id === openDiscussion.criterionId)?.label ?? "this criterion"
          }
          messages={messagesOnStep(
            openThread,
            openDiscussion.pastStepIndex ?? openThread.stepIndex ?? currentStepIndex
          )}
          pending={openThread.pending}
          closable={isPastDiscussion || openThread.flow.kind !== "chat"}
          quickReplies={
            !isPastDiscussion &&
            openThread.flow.kind === "chat" &&
            openThread.flow.node === "askSure"
              ? PLACEMENT_QUICK_REPLIES.map((reply) => reply.text)
              : []
          }
          inputDisabledReason={
            isPastDiscussion
              ? "This was about an earlier step"
              : openThread.flow.kind === "dragging"
              ? openDiscussion.kind === "status"
                ? "Close this and mark it again to try again"
                : dropdown
                  ? "Close this, then keep it on the step or remove it"
                  : "Close this and drag the item back to the rubric list, or onto the step again to keep it"
              : openThread.flow.kind === "resolved"
                ? openDiscussion.kind === "status"
                  ? "This call is settled"
                  : "Placement is settled"
                : undefined
          }
          resolved={isPastDiscussion || openThread.flow.kind === "resolved"}
          resolvedNote={
            isPastDiscussion
              ? `This discussion was on step ${(openDiscussion.pastStepIndex ?? 0) + 1}. The criterion has since moved.`
              : openDiscussion.kind === "status"
              ? "Call confirmed. Close this to keep going on this step."
              : "Placement confirmed. Close this to mark pass or fail."
          }
          onSend={(text) =>
            (openDiscussion.kind === "status" ? onStatusReply : onPlacementReply)?.(
              currentAnswer.id,
              openDiscussion.criterionId,
              text
            )
          }
        />
      ) : null}
    </div>
  );
}
