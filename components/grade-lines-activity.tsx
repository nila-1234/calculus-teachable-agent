"use client";

import { useMemo, useState } from "react";
import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import LineRubricPanel, {
  DiscussionMessage,
  GradeComment,
  FlowThread,
  StepPlacement,
  StepPlacementsState,
  StepCriterionFeedback,
  StepReviewState,
  RubricCriterion,
  SkipNotice,
} from "@/components/line-rubric-panel";
import { CommentSpeaker, pickPlacementSpeaker, pickStatusSpeaker } from "@/lib/grading-voice";
import {
  INITIAL_PLACEMENT_FLOW,
  MAX_PLACEMENT_ATTEMPTS,
  PlacementEffect,
  PlacementEvent,
  PlacementExplainSlot,
  PlacementFlow,
  ReplyLabel,
  placementLine,
  quickReplyLabel,
  transitionPlacement,
} from "@/lib/placement-flow";
import { statusLine, statusSpeaker } from "@/lib/status-flow";
import { FeedbackEvent, FeedbackFlow, transitionFeedback } from "@/lib/feedback-flow";
import {
  ECF,
  FeedbackAction,
  FeedbackScenario,
  FeedbackType,
  TemplatedFeedback,
  getEcfFeedback,
  getTemplatedFeedback,
} from "@/lib/feedback-templates";
import { getScenario } from "@/lib/scenarios/registry";
import { FinalAiAnswer } from "@/lib/scenarios/types";
import AppHeader from "@/components/app-header";
import StepProgress from "@/components/step-progress";
import StepIntro from "@/components/step-intro";
import { logEvent } from "@/lib/logger";

// Chance that the professor still asks "Are you sure?" about a drop or a Pass the TA got
// right, so questioning doesn't give away that a call is wrong. Otherwise the correct call
// is accepted on the spot. Wrong calls, and every Fail (the student's), are always questioned.
const PROFESSOR_CHALLENGE_RATE = 0.2;

type CommentKind = "placement" | "status";

// Keyed by answerId -> criterionId.
type FlowThreads = Record<string, Record<string, FlowThread>>;
type FlowItems = Record<string, Record<string, StepCriterionFeedback>>;

// Placement and status are graded — and discussed — as two separate, sequential
// moments on the same criterion, so every thread is keyed by criterionId + which of the
// two it's about, rather than by criterionId alone.
const commentKey = (criterionId: string, kind: CommentKind) => `${criterionId}::${kind}`;

// A step's text by its 1-based number; empty when there is no such step (e.g. a criterion no
// step addresses).
const stepTextOf = (answer: FinalAiAnswer, step: number | null) =>
  step != null ? answer.steps[step - 1] ?? "" : "";

// Mode 3: the answer key's reasoning for a placement discussion, built from where criteria go
// and never from whether the work passes (the criterion's own feedback is about its mark).
const placementReasoning = (item: StepCriterionFeedback, placedStepCriteria: string[]) => {
  const label = `"${item.criterion}"`;
  const step = item.placedStep ?? "?";
  if (item.placedStep != null && item.placedStep === item.expectedStep) {
    return `Step ${step} is the step that ${label} evaluates.`;
  }
  // Where the criterion does go is left out: 1b feedback mustn't reveal it (the prompt still
  // says where, for the LLM's understanding).
  return placedStepCriteria.length
    ? `Step ${step} is what ${placedStepCriteria.map((c) => `"${c}"`).join(" and ")} evaluate${placedStepCriteria.length === 1 ? "s" : ""}, not ${label}.`
    : `No rubric criterion evaluates step ${step}, so ${label} doesn't apply to it.`;
};

/**
 * The Apply Rubric activity: drag each rubric criterion onto the step of an AI
 * student's answer it applies to, mark it pass/fail, and discuss each call with
 * the AI professor and student.
 *
 * Used by the study at /[id]/grade-lines, and on its own at /internal_test
 * (`internalTest`): no step bar, no hand-off to the next page, and — because
 * that route is a non-participant context — nothing is logged.
 */
export default function GradeLinesActivity({
  scenarioId,
  internalTest = false,
}: {
  scenarioId: number | null;
  internalTest?: boolean;
}) {
  const router = useRouter();
  // Internal test only: shown once every criterion has been judged.
  const [finished, setFinished] = useState(false);
  // Keyed by answerId: the TA reviewed that answer's results and confirmed them.
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  // 1 = plain comment bubbles (previous setup), 2 = the "Are you sure?" discussion
  // (lib/placement-flow.ts), 3 = the templated feedback flow from Figma (lib/feedback-flow.ts).
  // Defaults to 3, the study's flow; ?discussionMode=2 still runs the pilot's flow.
  const discussionMode = parseInt(searchParams.get("discussionMode") || "3", 10);
  const templatedFeedback = discussionMode === 3;
  // The TA walks the answer step by step, putting on each step whichever rubric items apply
  // to it (none, one or several), then moving on. ?mode=1 = by dragging (the default),
  // ?mode=2 = by choosing from a dropdown. Until 2026-12-16 these were 2 and 3, so logs
  // before then have grading_mode 2 = drag, 3 = dropdown. Newer logs also carry grading_view.
  // ?mode=3 still opens the dropdown, so old links keep working.
  const modeParam = searchParams.get("mode");
  const dropdown = modeParam === "2" || modeParam === "3";
  const gradingMode = dropdown ? 2 : 1;
  const gradingView = dropdown ? "dropdown" : "drag";
  // Keyed by answerId: the 0-based step being worked on, how many
  // times the TA has tried to move past each step, and the professor's nudge after moving
  // on too early (cleared as soon as something is placed, or the step is passed).
  const [activeSteps, setActiveSteps] = useState<Record<string, number>>({});
  const [skipAttempts, setSkipAttempts] = useState<Record<string, Record<number, number>>>({});
  const [skipNotices, setSkipNotices] = useState<Record<string, SkipNotice | null>>({});
  const scenario = scenarioId ? getScenario(scenarioId) : null;

  if (!scenarioId || !scenario) {
    return <main className="p-6">Scenario not found.</main>;
  }

  const { RUBRIC_OPTIONS, FINAL_AI_ANSWERS, QUESTION_PLACEHOLDER: question } = scenario.schema;

  // Only the correct rubric criteria — step 2 can't be passed without selecting exactly these.
  const rubric = useMemo<RubricCriterion[]>(
    () =>
      RUBRIC_OPTIONS.filter((option) => option.correct).map(({ id, label }) => ({ id, label })),
    [RUBRIC_OPTIONS]
  );
  const [placements, setPlacements] = useState<StepPlacementsState>({});
  // An answer is done once every criterion is marked Pass/Fail or was left unselected.
  const allJudged = (feedback: Record<string, StepCriterionFeedback>) =>
    rubric.length > 0 &&
    rubric.every((c) => feedback[c.id]?.status != null || feedback[c.id]?.unselected === true);
  const [reviewStates, setReviewStates] = useState<StepReviewState>({});
  // Keyed by answerId -> criterionId: true while that criterion's placement or status
  // check is in flight.
  const [gradingCriteria, setGradingCriteria] = useState<Record<string, Record<string, boolean>>>(
    {}
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  // Keyed by answerId -> commentKey(criterionId, kind) -> comments, in display order.
  const [comments, setComments] = useState<Record<string, Record<string, GradeComment[]>>>({});
  // Bumped every time a criterion is (re-)graded, keyed by `${answerId}::${criterionId}`.
  // Dragging the same criterion again before its in-flight grade request resolves can
  // leave two requests racing — this lets a response tell whether it's still the latest
  // one for its criterion before touching state, so a stale reply can't clobber a fresher
  // result (or get the criterion mistakenly stuck as ungraded/undraggable).
  const gradeGenerationRef = useRef<Record<string, number>>({});
  // Discussion mode's two decision trees (placement, then pass/fail), one thread per
  // criterion each. Mirrored in a ref so the async dispatcher always transitions from the
  // latest flow state, not a stale render's.
  const [flowThreads, setFlowThreads] = useState<Record<CommentKind, FlowThreads>>({
    placement: {},
    status: {},
  });
  const flowThreadsRef = useRef<Record<CommentKind, FlowThreads>>({ placement: {}, status: {} });
  // The grading result of each criterion's latest drop (or mark) — that thread's lines and
  // explanations are about it.
  const flowItemsRef = useRef<Record<CommentKind, FlowItems>>({ placement: {}, status: {} });

  // Patches one speaker's bubble on a thread, leaving any other speaker's bubble alone.
  const patchComment = (
    answerId: string,
    key: string,
    speaker: CommentSpeaker,
    patch: Partial<GradeComment>
  ) => {
    setComments((prev) => ({
      ...prev,
      [answerId]: {
        ...prev[answerId],
        [key]: (prev[answerId]?.[key] ?? []).map((comment) =>
          comment.speaker === speaker ? { ...comment, ...patch } : comment
        ),
      },
    }));
  };

  // Drops every comment bubble tied to a criterion, or
  // just the status-phase bubble when `kind` is given. Used whenever a criterion's
  // placement or status changes and its old feedback no longer applies.
  const resetCriterionThreads = (answerId: string, criterionId: string, kind?: CommentKind) => {
    const keys = kind
      ? [commentKey(criterionId, kind)]
      : [commentKey(criterionId, "placement"), commentKey(criterionId, "status")];

    const dropKeys = <T,>(record: Record<string, T> | undefined) => {
      const next = { ...record };
      keys.forEach((key) => delete next[key]);
      return next;
    };

    setComments((prev) => ({ ...prev, [answerId]: dropKeys(prev[answerId]) }));
  };

  const clearCriterionFeedback = (answerId: string, criterionId: string) => {
    setReviewStates((prev) => {
      const prevAnswer = prev[answerId];
      if (!prevAnswer?.feedback?.[criterionId]) return prev;
      const nextFeedback = { ...prevAnswer.feedback };
      delete nextFeedback[criterionId];
      return { ...prev, [answerId]: { submitted: false, feedback: nextFeedback } };
    });
  };

  // Un-marking pass/fail (without moving the criterion) keeps the placement check that
  // already ran and just drops the status half of it.
  const clearCriterionStatus = (answerId: string, criterionId: string) => {
    setReviewStates((prev) => {
      const prevAnswer = prev[answerId];
      const existing = prevAnswer?.feedback?.[criterionId];
      if (!existing) return prev;
      const nextFeedback = {
        ...prevAnswer.feedback,
        [criterionId]: { ...existing, status: null, statusCorrect: false, correct: false },
      };
      return { ...prev, [answerId]: { submitted: false, feedback: nextFeedback } };
    });
  };

  const fetchNudgeComment = async (
    answerId: string,
    key: string,
    criterionLabel: string,
    stepText: string,
    expectedStepText: string,
    feedbackItem: StepCriterionFeedback,
    assignment: { speaker: CommentSpeaker; coversStep: boolean; coversStatus: boolean }
  ) => {
    const answer = FINAL_AI_ANSWERS.find((item) => item.id === answerId);
    if (!answer) return;

    try {
      const res = await fetch("/api/grade-lines-comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answerTitle: answer.label,
          answerText: answer.steps.join("\n\n"),
          question,
          criterionLabel,
          stepText,
          expectedStepText,
          feedback: feedbackItem.feedback,
          userStatus: feedbackItem.status,
          expectedStatus: feedbackItem.expectedStatus,
          statusCorrect: feedbackItem.statusCorrect,
          placedStep: feedbackItem.placedStep,
          expectedStep: feedbackItem.expectedStep,
          stepCorrect: feedbackItem.stepCorrect,
          speaker: assignment.speaker,
          coversStep: assignment.coversStep,
          coversStatus: assignment.coversStatus,
        }),
      });
      const data = await res.json();

      patchComment(answerId, key, assignment.speaker, {
        text: data.reply ?? "",
        pending: false,
      });
    } catch {
      // Ignore comment errors; the pass/fail result above is unaffected, and an empty
      // comment renders nothing rather than blocking the other speaker's bubble.
      patchComment(answerId, key, assignment.speaker, { text: "", pending: false });
    }
  };

  // Seeds a pending bubble for one thread, then kicks off the LLM call that fills it in.
  const openThread = (
    answerId: string,
    answer: FinalAiAnswer,
    criterionId: string,
    kind: CommentKind,
    speaker: CommentSpeaker,
    item: StepCriterionFeedback
  ) => {
    const key = commentKey(criterionId, kind);

    setComments((prev) => ({
      ...prev,
      [answerId]: { ...prev[answerId], [key]: [{ speaker, text: "", pending: true }] },
    }));

    const stepText = stepTextOf(answer, item.placedStep);
    const expectedStepText = stepTextOf(answer, item.expectedStep);

    fetchNudgeComment(
      answerId,
      key,
      item.criterion,
      stepText,
      expectedStepText,
      item,
      { speaker, coversStep: kind === "placement", coversStatus: kind === "status" }
    );
  };

  const getFlowThread = (kind: CommentKind, answerId: string, criterionId: string): FlowThread =>
    flowThreadsRef.current[kind][answerId]?.[criterionId] ?? {
      flow: INITIAL_PLACEMENT_FLOW,
      messages: [],
      pending: false,
      speaker: "professor",
    };

  const updateFlowThread = (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    update: (thread: FlowThread) => FlowThread
  ) => {
    const byKind = flowThreadsRef.current[kind];
    const next = {
      ...flowThreadsRef.current,
      [kind]: {
        ...byKind,
        [answerId]: {
          ...byKind[answerId],
          [criterionId]: update(getFlowThread(kind, answerId, criterionId)),
        },
      },
    };
    flowThreadsRef.current = next;
    setFlowThreads(next);
  };

  // Forgets a criterion's pass/fail thread, e.g. once it's moved and has to be marked afresh.
  const dropStatusThread = (answerId: string, criterionId: string) => {
    if (!flowThreadsRef.current.status[answerId]?.[criterionId]) return;
    const forAnswer = { ...flowThreadsRef.current.status[answerId] };
    delete forAnswer[criterionId];
    const next = {
      ...flowThreadsRef.current,
      status: { ...flowThreadsRef.current.status, [answerId]: forAnswer },
    };
    flowThreadsRef.current = next;
    setFlowThreads(next);
  };

  const appendFlowMessage = (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    role: DiscussionMessage["role"],
    text: string,
    extra?: Record<string, unknown>
  ) => {
    // Record every line of the discussion exactly as shown — the TA's own replies
    // included. Not every reply reaches an AI route (e.g. answers to "What are you
    // unsure about?" that lead straight to "Take another look"), so without this
    // the analysis could not show how the TA responded at each step. Mode 3 logs under
    // its own name so the mode 2 replay (lib/tests/flow.ts) never mixes the two.
    logEvent(
      templatedFeedback ? "grade_lines_feedback_message" : "grade_lines_flow_message",
      scenarioId,
      { kind, answer_id: answerId, criterion_id: criterionId, role, text, ...extra }
    );
    updateFlowThread(kind, answerId, criterionId, (thread) => ({
      ...thread,
      messages: [
        ...thread.messages,
        {
          id: `${role}-${Date.now()}-${thread.messages.length}`,
          role,
          text,
          stepIndex: thread.stepIndex,
        },
      ],
    }));
  };

  const fetchFlowExplain = async (
    kind: CommentKind,
    speaker: CommentSpeaker,
    answer: FinalAiAnswer,
    item: StepCriterionFeedback,
    slot: PlacementExplainSlot,
    taMessage: string | undefined
  ): Promise<string> => {
    try {
      const res = await fetch("/api/placement-explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slot,
          kind,
          speaker,
          answerTitle: answer.label,
          answerText: answer.steps.join("\n\n"),
          question,
          criterionLabel: item.criterion,
          placedStep: item.placedStep,
          stepText: stepTextOf(answer, item.placedStep),
          expectedStep: item.expectedStep,
          expectedStepText: stepTextOf(answer, item.expectedStep),
          userStatus: item.status,
          expectedStatus: item.expectedStatus,
          feedback: item.feedback,
          correct: kind === "status" ? item.statusCorrect : item.stepCorrect,
          taMessage,
        }),
      });
      const data = await res.json();
      return data.text ?? "";
    } catch {
      return "";
    }
  };

  const classifyFlowReply = async (questionText: string, reply: string) => {
    try {
      const res = await fetch("/api/placement-classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: questionText, reply }),
      });
      const data = await res.json();
      return (data.label as ReplyLabel) ?? "unclear";
    } catch {
      return "unclear";
    }
  };

  const renderFlowLine = (
    kind: CommentKind,
    line: Extract<PlacementEffect, { type: "say" }>["line"],
    item: StepCriterionFeedback
  ) =>
    kind === "status"
      ? statusLine(line, {
          marked: item.status,
          expected: item.expectedStatus,
          placedStep: item.placedStep,
        })
      : placementLine(line, {
          criterionLabel: item.criterion,
          placedStep: item.placedStep,
          expectedStep: item.expectedStep,
        });

  // Advances one criterion's placement or pass/fail decision tree and runs the resulting
  // effects in order. Which branch is taken is decided entirely by transitionPlacement —
  // both trees share it (see lib/status-flow.ts).
  const dispatchFlow = async (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    event: PlacementEvent,
    taMessage?: string
  ) => {
    const answer = FINAL_AI_ANSWERS.find((entry) => entry.id === answerId);
    const item = flowItemsRef.current[kind][answerId]?.[criterionId];
    if (!answer || !item) return;

    const { flow, speaker } = getFlowThread(kind, answerId, criterionId);
    const from = flow as PlacementFlow;
    const { next, effects } = transitionPlacement(from, event);

    logEvent(`grade_lines_${kind}_transition`, scenarioId, {
      answer_id: answerId,
      criterion_id: criterionId,
      from,
      event,
      to: next,
    });

    updateFlowThread(kind, answerId, criterionId, (thread) => ({
      ...thread,
      flow: next,
      pending: true,
    }));

    for (const effect of effects) {
      if (effect.type === "say") {
        appendFlowMessage(kind, answerId, criterionId, speaker, renderFlowLine(kind, effect.line, item));
      } else {
        const text = await fetchFlowExplain(kind, speaker, answer, item, effect.slot, taMessage);
        if (text) appendFlowMessage(kind, answerId, criterionId, speaker, text);
      }
    }

    updateFlowThread(kind, answerId, criterionId, (thread) => ({ ...thread, pending: false }));
  };

  // Mode 3: the request fields both feedback routes share — the solution, the criterion, and
  // the grading result being discussed. `placement`: the discussion is about which step the
  // criterion goes on, so the Pass/Fail side of the answer key (the mark, its reasoning, ECF)
  // is left out; otherwise the LLM judges the mark instead of the placement.
  const feedbackContext = (
    answer: FinalAiAnswer,
    item: StepCriterionFeedback,
    placement: boolean
  ) => {
    // The criteria whose answer-key step is the one the criterion was put on: what criterion
    // association feedback (1b, 1c) names as applicable there. Often none (e.g. step 1).
    const placedStepCriteria = rubric
      .filter((criterion) => answer.rubricFit?.[criterion.id]?.step === item.placedStep)
      .map((criterion) => criterion.label);
    const shared = {
      studentName: answer.label,
      question,
      answerText: answer.steps.join("\n\n"),
      criterionLabel: item.criterion,
      placedStep: item.placedStep,
      placedStepText: stepTextOf(answer, item.placedStep),
      expectedStep: item.expectedStep,
      expectedStepText: stepTextOf(answer, item.expectedStep),
      placedStepCriteria,
    };
    if (placement) {
      return {
        ...shared,
        userStatus: null,
        expectedStatus: null,
        feedback: placementReasoning(item, placedStepCriteria),
        ecf: false,
      };
    }
    return {
      ...shared,
      userStatus: item.status,
      expectedStatus: item.expectedStatus,
      feedback: item.feedback,
      // The step carries forward an earlier error (answer key), graded on its own.
      ecf: item.ecf === true,
    };
  };

  // Mode 3: the professor's ECF message (a flagged step marked FAIL) always opens with the
  // mandatory statement, verbatim and once, so code puts it there rather than trusting the LLM to.
  const withEcfStatement = (body: string) => {
    const rest = body.split(ECF.statement).join("").trim();
    return rest ? `${ECF.statement}\n\n${rest}` : ECF.statement;
  };

  // Mode 3: the LLM fills the bracketed gaps code couldn't. The route falls back to a plain
  // line from the answer key, so this only comes back empty if the request itself fails.
  // For an ECF message `fb` is the ECF template after the mandatory statement, which
  // withEcfStatement adds; the LLM never writes the statement.
  const fetchFeedbackWrite = async (
    answer: FinalAiAnswer,
    item: StepCriterionFeedback,
    scenario: FeedbackScenario,
    feedbackType: FeedbackType | "ecf",
    fb: Pick<TemplatedFeedback, "speaker" | "text" | "llmPlaceholders" | "example" | "exampleSource">,
    taMessage: string | undefined,
    history: DiscussionMessage[]
  ): Promise<string> => {
    try {
      const res = await fetch("/api/feedback-write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...feedbackContext(answer, item, scenario.startsWith("1")),
          scenario,
          feedbackType,
          speaker: fb.speaker,
          template: fb.text,
          placeholders: fb.llmPlaceholders,
          example: fb.example,
          exampleSource: fb.exampleSource,
          // The discussion so far, so feedback can build on what was already said.
          history: history.slice(-6).map(({ role, text }) => ({ role, text })),
          taMessage,
        }),
      });
      const data = await res.json();
      return data.text ?? "";
    } catch {
      return "";
    }
  };

  // Mode 3: whether the TA's explanation is sufficient (the scenario's diagnostic question).
  // Insufficient on failure, since that feedback still gives the correct reasoning, and for an
  // empty explanation without asking.
  const fetchFeedbackDiagnosis = async (
    kind: CommentKind,
    answer: FinalAiAnswer,
    item: StepCriterionFeedback,
    correct: boolean,
    probe: string,
    taMessage: string,
    scenario: FeedbackScenario
  ): Promise<{ sufficient: boolean }> => {
    if (!taMessage.trim()) return { sufficient: false };
    try {
      const res = await fetch("/api/feedback-diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...feedbackContext(answer, item, kind === "placement"),
          action: kind === "placement" ? "placement" : item.status,
          scenario,
          correct,
          probe,
          taMessage,
        }),
      });
      const data = await res.json();
      return { sufficient: data.sufficient === true };
    } catch {
      return { sufficient: false };
    }
  };

  // Mode 3: advances one criterion's placement or pass/fail tree (lib/feedback-flow.ts) and
  // says the resulting lines, each in the voice its template names.
  const dispatchFeedback = async (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    event: FeedbackEvent,
    taMessage?: string
  ) => {
    const answer = FINAL_AI_ANSWERS.find((entry) => entry.id === answerId);
    const item = flowItemsRef.current[kind][answerId]?.[criterionId];
    if (!answer || !item) return;

    const from = getFlowThread(kind, answerId, criterionId).flow as FeedbackFlow;
    const { next, effects } = transitionFeedback(from, event);

    logEvent(`grade_lines_${kind}_feedback_transition`, scenarioId, {
      answer_id: answerId,
      criterion_id: criterionId,
      from,
      event,
      to: next,
    });

    updateFlowThread(kind, answerId, criterionId, (thread) => ({
      ...thread,
      flow: next,
      pending: true,
    }));

    for (const effect of effects) {
      const history = getFlowThread(kind, answerId, criterionId).messages;
      // The professor's message about the error carried forward, in place of the probe.
      if (effect.type === "ecf") {
        const body = await fetchFeedbackWrite(
          answer,
          item,
          effect.scenario,
          "ecf",
          getEcfFeedback({ placedStep: item.placedStep, expectedStep: item.expectedStep }),
          taMessage,
          history
        );
        updateFlowThread(kind, answerId, criterionId, (thread) => ({ ...thread, speaker: ECF.speaker }));
        appendFlowMessage(kind, answerId, criterionId, ECF.speaker, withEcfStatement(body), {
          scenario: effect.scenario,
          feedback_type: "ecf",
          filled_by: "llm",
        });
        continue;
      }

      const fb = getTemplatedFeedback(effect.scenario, effect.feedback, criterionId, {
        placedStep: item.placedStep,
        expectedStep: item.expectedStep,
        studentName: answer.label,
      });
      const text = fb.complete
        ? fb.text
        : await fetchFeedbackWrite(answer, item, effect.scenario, effect.feedback, fb, taMessage, history);
      if (!text) continue;
      updateFlowThread(kind, answerId, criterionId, (thread) => ({ ...thread, speaker: fb.speaker }));
      appendFlowMessage(kind, answerId, criterionId, fb.speaker, text, {
        scenario: effect.scenario,
        feedback_type: effect.feedback,
        filled_by: fb.complete ? "code" : "llm",
      });
    }

    updateFlowThread(kind, answerId, criterionId, (thread) => ({ ...thread, pending: false }));
  };

  // Mode 3: the TA's explanation in reply to a probe is judged, then answered.
  const handleFeedbackReply = async (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    text: string
  ) => {
    const thread = getFlowThread(kind, answerId, criterionId);
    const flow = thread.flow as FeedbackFlow;
    const answer = FINAL_AI_ANSWERS.find((entry) => entry.id === answerId);
    const item = flowItemsRef.current[kind][answerId]?.[criterionId];
    if (flow.kind !== "chat" || thread.pending || !answer || !item) return;

    const probe =
      [...thread.messages].reverse().find((message) => message.role !== "user")?.text ?? "";
    appendFlowMessage(kind, answerId, criterionId, "user", text);
    updateFlowThread(kind, answerId, criterionId, (current) => ({ ...current, pending: true }));

    const { sufficient } = await fetchFeedbackDiagnosis(
      kind,
      answer,
      item,
      flow.correct,
      probe,
      text,
      flow.scenario
    );
    logEvent("grade_lines_feedback_diagnosis", scenarioId, {
      kind,
      answer_id: answerId,
      criterion_id: criterionId,
      scenario: flow.scenario,
      sufficient,
      empty: !text.trim(),
    });

    await dispatchFeedback(kind, answerId, criterionId, { type: "EXPLAIN", sufficient }, text);
  };

  const handleFlowReply = async (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    text: string
  ) => {
    if (templatedFeedback) return handleFeedbackReply(kind, answerId, criterionId, text);
    const thread = getFlowThread(kind, answerId, criterionId);
    if (thread.flow.kind !== "chat" || thread.pending) return;

    const lastQuestion =
      [...thread.messages].reverse().find((message) => message.role !== "user")?.text ?? "";
    appendFlowMessage(kind, answerId, criterionId, "user", text);

    // Only "Are you sure?" branches on what was said; the other questions move on whatever
    // the answer, so they skip classification entirely.
    let label: ReplyLabel | null = null;
    if (thread.flow.node === "askSure") {
      label = quickReplyLabel(text);
      if (!label) {
        updateFlowThread(kind, answerId, criterionId, (current) => ({ ...current, pending: true }));
        label = await classifyFlowReply(lastQuestion, text);
      }
    }

    await dispatchFlow(kind, answerId, criterionId, { type: "REPLY", label }, text);
  };

  // Records the grading result a drop or mark is being discussed about, then feeds that
  // drop or mark into its decision tree.
  const startFlowTurn = (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    item: StepCriterionFeedback,
    correct: boolean
  ) => {
    flowItemsRef.current = {
      ...flowItemsRef.current,
      [kind]: {
        ...flowItemsRef.current[kind],
        [answerId]: { ...flowItemsRef.current[kind][answerId], [criterionId]: item },
      },
    };
    // What's said from here on belongs to the step the criterion is on now.
    if (item.placedStep != null) {
      const stepIndex = item.placedStep - 1;
      updateFlowThread(kind, answerId, criterionId, (thread) => ({ ...thread, stepIndex }));
    }
    if (templatedFeedback) {
      // Sampling of correct 1st attempts is decided inside the tree, from `rand`.
      const action: FeedbackAction = kind === "placement" ? "placement" : item.status ?? "pass";
      dispatchFeedback(kind, answerId, criterionId, {
        type: "ACT",
        action,
        correct,
        rand: Math.random(),
        // From the answer key: the step carries forward an earlier error.
        ecf: item.ecf === true,
        // Criterion association: no rubric criterion applies to the step it was put on, so a
        // 2nd wrong attempt has no criterion to reveal.
        noCriterion:
          kind === "placement" &&
          !rubric.some(
            (criterion) =>
              FINAL_AI_ANSWERS.find((entry) => entry.id === answerId)?.rubricFit?.[criterion.id]
                ?.step === item.placedStep
          ),
      });
      return;
    }
    dispatchFlow(kind, answerId, criterionId, { type: "DROP", correct });
  };

  // Rolls the professor's challenge on a correct call. When it doesn't fire, the call is
  // accepted without a word and the discussion is skipped. Once the TA has been told the
  // answer, the decision tree confirms it instead.
  const acceptUnchallenged = (
    kind: CommentKind,
    answerId: string,
    criterionId: string,
    correct: boolean
  ): boolean => {
    // Mode 2 only, so the thread runs on the placement tree.
    const flow = getFlowThread(kind, answerId, criterionId).flow as PlacementFlow;
    if (!correct || flow.kind !== "dragging" || flow.revealed) return false;
    if (Math.random() < PROFESSOR_CHALLENGE_RATE) return false;
    logEvent(`grade_lines_${kind}_unchallenged`, scenarioId, {
      answer_id: answerId,
      criterion_id: criterionId,
      attempt: flow.attempt,
    });
    updateFlowThread(kind, answerId, criterionId, (thread) => ({
      ...thread,
      flow: { kind: "resolved", how: "accepted", attempt: flow.attempt },
    }));
    return true;
  };

  // Runs immediately after a criterion is dropped on a step: checks placement only
  // (status isn't chosen yet). In discussion mode every drop starts the placement
  // decision tree; otherwise a misplacement just gets a one-off correction bubble.
  const handlePlacementResult = (
    answerId: string,
    answer: FinalAiAnswer,
    criterionId: string,
    item: StepCriterionFeedback
  ) => {
    if (templatedFeedback) {
      startFlowTurn("placement", answerId, criterionId, item, item.stepCorrect);
      return;
    }
    if (discussionMode === 2) {
      if (acceptUnchallenged("placement", answerId, criterionId, item.stepCorrect)) {
        updateFlowThread("placement", answerId, criterionId, (thread) => ({ ...thread, pending: false }));
        return;
      }
      startFlowTurn("placement", answerId, criterionId, item, item.stepCorrect);
      return;
    }

    if (item.stepCorrect) return;
    openThread(answerId, answer, criterionId, "placement", pickPlacementSpeaker(), item);
  };

  // Runs immediately after the TA marks pass/fail. In discussion mode every mark starts
  // (or continues) the pass/fail decision tree, voiced by whoever that mark concerns;
  // otherwise a wrong call just gets a one-off correction bubble. Decoupled from
  // placement, which was already settled in the previous step.
  const handleStatusResult = (
    answerId: string,
    answer: FinalAiAnswer,
    criterionId: string,
    item: StepCriterionFeedback
  ) => {
    if (templatedFeedback) {
      if (!item.status) return;
      startFlowTurn("status", answerId, criterionId, item, item.statusCorrect);
      return;
    }
    if (discussionMode === 2) {
      if (!item.status) return;
      const speaker = statusSpeaker(item.status);
      updateFlowThread("status", answerId, criterionId, (thread) => ({ ...thread, speaker }));
      const correct = item.statusCorrect;
      if (speaker === "professor" && acceptUnchallenged("status", answerId, criterionId, correct)) {
        return;
      }
      startFlowTurn("status", answerId, criterionId, item, item.statusCorrect);
      return;
    }

    const speaker = pickStatusSpeaker(item);
    if (!speaker) return;
    openThread(answerId, answer, criterionId, "status", speaker, item);
  };

  // Grades one criterion in isolation — called automatically right after it's dropped on
  // a step (placement check, status left null) and again right after it's marked
  // pass/fail (status check), rather than waiting for the whole answer to be submitted.
  const gradeCriterion = async (
    answerId: string,
    criterionId: string,
    placement: StepPlacement
  ) => {
    const answer = FINAL_AI_ANSWERS.find((item) => item.id === answerId);
    const criterion = rubric.find((item) => item.id === criterionId);
    if (!answer || !criterion) return;

    const phase: CommentKind = placement.status == null ? "placement" : "status";
    const generationKey = `${answerId}::${criterionId}`;
    const generation = (gradeGenerationRef.current[generationKey] ?? 0) + 1;
    gradeGenerationRef.current[generationKey] = generation;
    const isLatest = () => gradeGenerationRef.current[generationKey] === generation;

    // Grading is a fixed lookup against the answer key, so record the verdict
    // with the move itself — the analysis never has to rely on the grading
    // reply having been logged.
    const fit = answer.rubricFit?.[criterionId];
    const placedStep = placement.stepIndex + 1;
    const expectedStatus = fit ? (fit.pass ? "pass" : "fail") : null;
    logEvent("grade_lines_criterion_graded", scenarioId, {
      answer_id: answerId,
      answer_title: answer.label,
      criterion_id: criterionId,
      criterion_label: criterion.label,
      grading_mode: gradingMode,
      grading_view: gradingView,
      phase,
      placement,
      placed_step: placedStep,
      expected_step: fit?.step ?? null,
      step_correct: fit ? placedStep === fit.step : null,
      status: placement.status,
      expected_status: expectedStatus,
      status_correct:
        placement.status != null && expectedStatus != null
          ? placement.status === expectedStatus
          : null,
    });

    setGradingCriteria((prev) => ({
      ...prev,
      [answerId]: { ...prev[answerId], [criterionId]: true },
    }));

    try {
      const res = await fetch("/api/grade-lines-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenarioId,
          answerId,
          answerTitle: answer.label,
          rubric: [{ criterionId, criterion: criterion.label }],
          rubricFit: answer.rubricFit,
          placements: { [criterionId]: placement },
        }),
      });

      const data = await res.json();
      const item: StepCriterionFeedback | undefined = Array.isArray(data.feedback)
        ? data.feedback[0]
        : undefined;
      // A newer drag for this same criterion fired its own grade request while this one
      // was in flight — that request owns the criterion's state now, so let this stale
      // reply fall on the floor instead of overwriting it.
      if (!item || !isLatest()) return;

      setReviewStates((prev) => {
        const prevAnswer = prev[answerId] ?? { submitted: false, feedback: {} };
        const nextFeedback = { ...prevAnswer.feedback, [criterionId]: item };
        return { ...prev, [answerId]: { submitted: allJudged(nextFeedback), feedback: nextFeedback } };
      });

      if (phase === "placement") {
        handlePlacementResult(answerId, answer, criterionId, item);
      } else {
        handleStatusResult(answerId, answer, criterionId, item);
      }
    } catch {
      // Silently drop: the placement/status the TA chose is still reflected locally,
      // only the automatic feedback for it is missing on a request failure.
      if (isLatest()) {
        updateFlowThread(phase, answerId, criterionId, (thread) => ({ ...thread, pending: false }));
      }
    } finally {
      if (isLatest()) {
        setGradingCriteria((prev) => ({
          ...prev,
          [answerId]: { ...prev[answerId], [criterionId]: false },
        }));
      }
    }
  };

  const handlePlacementsChange = (answerId: string, next: Record<string, StepPlacement>) => {
    const prevForAnswer = placements[answerId] ?? {};
    setPlacements((prev) => ({ ...prev, [answerId]: next }));

    // Record every change the TA makes, as it happens — including the ones that
    // are never graded (dragging a criterion back to the bank, clearing a mark),
    // which were previously not logged at all. Steps are 1-based, as shown.
    const ids = new Set([...Object.keys(prevForAnswer), ...Object.keys(next)]);
    ids.forEach((criterionId) => {
      const before = prevForAnswer[criterionId];
      const after = next[criterionId];
      const fromStep = before ? before.stepIndex + 1 : null;
      const toStep = after ? after.stepIndex + 1 : null;
      const fromStatus = before?.status ?? null;
      const toStatus = after?.status ?? null;
      if (fromStep === toStep && fromStatus === toStatus) return;
      const action = !after
        ? "removed"
        : !before
          ? "placed"
          : fromStep !== toStep
            ? "moved"
            : toStatus == null
              ? "unmarked"
              : "marked";
      const fit = FINAL_AI_ANSWERS.find((a) => a.id === answerId)?.rubricFit?.[criterionId];
      logEvent("grade_lines_move", scenarioId, {
        answer_id: answerId,
        criterion_id: criterionId,
        criterion_label: rubric.find((c) => c.id === criterionId)?.label ?? null,
        grading_mode: gradingMode,
        grading_view: gradingView,
        action,
        from_step: fromStep,
        to_step: toStep,
        from_status: fromStatus,
        to_status: toStatus,
        expected_step: fit?.step ?? null,
        expected_status: fit ? (fit.pass ? "pass" : "fail") : null,
      });
    });

    // Once the TA acts on the professor's "something still applies"
    // nudge by placing an item, the nudge has done its job.
    if (Object.keys(next).some((criterionId) => !prevForAnswer[criterionId])) {
      setSkipNotices((prev) => (prev[answerId] ? { ...prev, [answerId]: null } : prev));
    }

    // Newly placed, or moved to a different step: the old check (if any) no longer
    // applies, so drop it and re-check placement from scratch.
    Object.entries(next).forEach(([criterionId, placement]) => {
      const prevPlacement = prevForAnswer[criterionId];
      const moved = !prevPlacement || prevPlacement.stepIndex !== placement.stepIndex;
      const justMarked =
        !moved && placement.status != null && placement.status !== prevPlacement?.status;

      if (moved) {
        resetCriterionThreads(answerId, criterionId);
        dropStatusThread(answerId, criterionId);
        clearCriterionFeedback(answerId, criterionId);
        gradeCriterion(answerId, criterionId, { ...placement, status: null });
      } else if (justMarked) {
        // Switching directly from Pass to Fail (or vice versa) re-checks status, but the
        // old status thread has to be cleared first — if the new call needs no comment
        // (mode 1, and correct), nothing would otherwise overwrite the stale one left over
        // from the previous status. The pass/fail decision tree keeps going across re-marks.
        resetCriterionThreads(answerId, criterionId, "status");
        gradeCriterion(answerId, criterionId, placement);
      }
    });

    // Dragged back to the bank, or un-marked without moving: drop what no longer applies.
    Object.entries(prevForAnswer).forEach(([criterionId, prevPlacement]) => {
      const nextPlacement = next[criterionId];

      if (!nextPlacement) {
        resetCriterionThreads(answerId, criterionId);
        dropStatusThread(answerId, criterionId);
        clearCriterionFeedback(answerId, criterionId);
      } else if (
        prevPlacement.status != null &&
        nextPlacement.status == null &&
        prevPlacement.stepIndex === nextPlacement.stepIndex
      ) {
        resetCriterionThreads(answerId, criterionId, "status");
        clearCriterionStatus(answerId, criterionId);
      }
    });
  };

  // Dropping an unlocked item back on the step it's already on doesn't change placements,
  // but it's still a new answer to the placement question, so it's re-checked as a drop.
  const handlePlacementRedrop = (answerId: string, criterionId: string) => {
    const placement = placements[answerId]?.[criterionId];
    if (!placement) return;
    // The discussion opens right away, so show the reply as coming until the check is back.
    updateFlowThread("placement", answerId, criterionId, (thread) => ({ ...thread, pending: true }));
    gradeCriterion(answerId, criterionId, { ...placement, status: null });
  };

  // Clicking the status that's already marked, after being asked to look again, is a fresh
  // answer too — "I'm keeping it" — so it's re-checked as a new mark.
  const handleStatusRemark = (answerId: string, criterionId: string) => {
    const placement = placements[answerId]?.[criterionId];
    if (!placement?.status) return;
    gradeCriterion(answerId, criterionId, placement);
  };

  // After the last step: records the criteria the TA never placed as
  // unselected. Their result is the key's (Fail), with no discussion.
  const leaveUnselected = (answer: FinalAiAnswer, criteria: RubricCriterion[]) => {
    const items: Record<string, StepCriterionFeedback> = {};
    criteria.forEach((criterion) => {
      const fit = answer.rubricFit?.[criterion.id];
      const expectedStatus = fit ? (fit.pass ? "pass" : "fail") : null;
      logEvent("grade_lines_criterion_unselected", scenarioId, {
        answer_id: answer.id,
        answer_title: answer.label,
        criterion_id: criterion.id,
        criterion_label: criterion.label,
        grading_mode: gradingMode,
        grading_view: gradingView,
        judgement: "unselected",
        expected_step: fit?.step ?? null,
        expected_status: expectedStatus,
      });
      items[criterion.id] = {
        criterionId: criterion.id,
        criterion: criterion.label,
        placedStep: null,
        expectedStep: fit?.step ?? null,
        stepCorrect: false,
        status: null,
        expectedStatus,
        statusCorrect: false,
        correct: false,
        feedback: fit?.feedback ?? "",
        unselected: true,
      };
    });
    setReviewStates((prev) => {
      const prevAnswer = prev[answer.id] ?? { submitted: false, feedback: {} };
      const nextFeedback = { ...prevAnswer.feedback, ...items };
      return {
        ...prev,
        [answer.id]: { submitted: allJudged(nextFeedback), feedback: nextFeedback },
      };
    });
  };

  // The TA says nothing (more) in the rubric applies to the current step.
  // That's checked against the answer key like any other call: if an item still in the bank
  // belongs on this step, they stay on it and the professor nudges them — generically the
  // first time, naming the item from MAX_PLACEMENT_ATTEMPTS on, mirroring how placement
  // feedback escalates. Fixed lines, no LLM.
  const handleAdvanceStep = (answerId: string) => {
    const answer = FINAL_AI_ANSWERS.find((item) => item.id === answerId);
    if (!answer) return;

    const stepIndex = activeSteps[answerId] ?? 0;
    const stepNumber = stepIndex + 1;
    const placed = placements[answerId] ?? {};
    const unplaced = rubric.filter((criterion) => !placed[criterion.id]);
    const missing = unplaced.filter(
      (criterion) => answer.rubricFit?.[criterion.id]?.step === stepNumber
    );
    const attempt = (skipAttempts[answerId]?.[stepIndex] ?? 0) + 1;
    const correct = missing.length === 0;

    logEvent("grade_lines_step_advance", scenarioId, {
      answer_id: answerId,
      grading_mode: gradingMode,
      grading_view: gradingView,
      step: stepNumber,
      attempt,
      correct,
      placed_on_step: Object.values(placed)
        .filter((placement) => placement.stepIndex === stepIndex)
        .map((placement) => placement.criterionId),
      missing_criteria: missing.map((criterion) => criterion.id),
      unplaced_criteria: unplaced.map((criterion) => criterion.id),
    });

    setSkipAttempts((prev) => ({
      ...prev,
      [answerId]: { ...prev[answerId], [stepIndex]: attempt },
    }));

    if (correct) {
      // Past the last step, whatever is still unplaced was judged not to apply anywhere. Each
      // step's check above already caught any item that belongs on a step, so these are the
      // ones the key leaves off every step: failed automatically, and recorded as the TA's
      // judgement "unselected" (not as a Pass/Fail mark or a placement).
      if (stepNumber >= answer.steps.length && unplaced.length > 0) {
        leaveUnselected(answer, unplaced);
      }
      setActiveSteps((prev) => ({ ...prev, [answerId]: stepIndex + 1 }));
      setSkipNotices((prev) => ({ ...prev, [answerId]: null }));
      return;
    }

    const text =
      attempt < MAX_PLACEMENT_ATTEMPTS
        ? `Not so fast — at least one rubric item still applies to step ${stepNumber}. Take another look.`
        : `"${missing[0].label}" applies to step ${stepNumber} — ${dropdown ? "choose it from the menu" : "drag it here"}.`;
    setSkipNotices((prev) => ({ ...prev, [answerId]: { stepIndex, text } }));
  };

  // The TA reviewed the summary of an answer's results and confirmed the evaluation.
  const handleConfirm = (answerId: string) => {
    const answer = FINAL_AI_ANSWERS.find((item) => item.id === answerId);
    const feedback = reviewStates[answerId]?.feedback ?? {};
    const resultOf = (criterionId: string) =>
      feedback[criterionId]?.unselected ? "fail" : (feedback[criterionId]?.status ?? null);
    logEvent("grade_lines_answer_confirmed", scenarioId, {
      answer_id: answerId,
      answer_title: answer?.label ?? null,
      grading_mode: gradingMode,
      grading_view: gradingView,
      passed_criteria: rubric.filter((c) => resultOf(c.id) === "pass").map((c) => c.id),
      failed_criteria: rubric.filter((c) => resultOf(c.id) === "fail").map((c) => c.id),
      unselected_criteria: rubric.filter((c) => feedback[c.id]?.unselected).map((c) => c.id),
    });
    setConfirmed((prev) => ({ ...prev, [answerId]: true }));
  };

  const handleComplete = () => {
    // The sandbox has no next page: just say it's done and offer a restart.
    if (internalTest) {
      setFinished(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    sessionStorage.setItem(`scenario:${scenarioId}:rubricCompleted`, "true");
    logEvent("grade_lines_completed", scenarioId, {
      grading_mode: gradingMode,
      grading_view: gradingView,
    });
    router.push(query ? `/scenarios?${query}` : "/scenarios");
  };

  return (
    <main className="min-h-screen bg-stone-100">
      <AppHeader />
      <div className="mx-auto max-w-7xl p-3 py-6 sm:px-6">
        {internalTest ? (
          finished && (
            <p className="mb-4 rounded-xl border-2 border-lime-300 bg-lime-50 px-4 py-3 text-sm font-semibold text-lime-900">
              Finished — every criterion has been judged.{" "}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="underline underline-offset-2 hover:text-lime-700"
              >
                Start over
              </button>
            </p>
          )
        ) : (
          <StepProgress currentStep={2} scenarioId={scenarioId} />
        )}
        <StepIntro
          className="max-w-7xl"
          eyebrow={internalTest ? "Internal test" : "Your task"}
          title={
            internalTest
              ? "Evaluate AI student answers"
              : "Step 3 · Evaluate AI student answers"
          }
          paragraphs={[
            "Now try your rubric on answers from the AI students Alex, Bea, and Charlie. You are the grader.",
            dropdown
              ? "Grade one step at a time. For each step, choose every rubric criterion that applies (none, one, or several), then mark each one Pass or Fail. You'll see right away whether each choice is right. When nothing else applies, choose \"None applies\". A criterion may not apply to any step: leave it unselected, and it's marked Fail when you complete the evaluation. The AI student or Prof. Phoenix may ask you to explain a choice."
              : "Grade one step at a time. For each step, drag on every rubric item that applies (none, one, or several), then mark each one Pass or Fail. You'll see right away whether each choice is right. When nothing else applies, move on to the next step. A rubric item may not apply to any step: leave it in the list, and it's marked Fail when you complete the evaluation. The AI student or Prof. Phoenix may ask you to explain a choice.",
          ]}
        />

        <LineRubricPanel
          question={question}
          rubric={rubric}
          answers={FINAL_AI_ANSWERS}
          placements={placements}
          onPlacementsChange={handlePlacementsChange}
          reviewStates={reviewStates}
          gradingCriteria={gradingCriteria}
          comments={comments}
          placementThreads={flowThreads.placement}
          onPlacementReply={(answerId, criterionId, text) =>
            handleFlowReply("placement", answerId, criterionId, text)
          }
          onPlacementRedrop={handlePlacementRedrop}
          statusThreads={flowThreads.status}
          onStatusReply={(answerId, criterionId, text) =>
            handleFlowReply("status", answerId, criterionId, text)
          }
          onStatusRemark={handleStatusRemark}
          discussionMode={discussionMode}
          dropdown={dropdown}
          activeSteps={activeSteps}
          skipNotices={skipNotices}
          onAdvanceStep={handleAdvanceStep}
          currentIndex={currentIndex}
          onCurrentIndexChange={setCurrentIndex}
          onComplete={handleComplete}
          confirmed={confirmed}
          onConfirm={handleConfirm}
        />
      </div>
    </main>
  );
}
