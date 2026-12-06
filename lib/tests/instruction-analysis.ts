import scenario from "@/public/data/scenarios/5/module.json";
import { getLesson } from "@/lib/lessons/definitions";
import type { ChatAnalysis } from "./chat-analysis";
import { fullFlowSubjects } from "./export";
import { secondsByPage, type FlowSummary } from "./flow";
import {
  attemptKey,
  plainMath,
  type ExplanationCategory,
  type Step1Analysis,
} from "./question-analysis";
import type { LogDoc } from "./report";

/**
 * The Instruction section of the study dashboard: what each arm did during
 * instruction, for completers (decided 2026-12-06).
 *
 * Both arms use the same columns where they can — time, right on the first
 * try, tries, help used, most common wrong answer — so they read side by side:
 *
 *  - Agent arm: Step 1 (write the question: choices + explanations), Step 2
 *    (build the rubric: include/exclude each criterion), Step 3 (grade the AI
 *    students in the chat: a hard-spots grid per AI student × criterion, and
 *    the TA's explanations, AI-coded like Step 1's).
 *  - Control arm: each lesson question — time, first-try accuracy, tries,
 *    hints opened, the most common wrong answer, and every answer given.
 *
 * Built from FlowSummary (per-participant lesson tries and agent step times),
 * the Step 1 analysis, the chat analysis, and the raw rubric / grading events.
 */

const median = (v: number[]): number | null => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const share = (hit: number, of: number): number | null => (of ? hit / of : null);
const mean = (v: number[]): number | null => (v.length ? v.reduce((s, n) => s + n, 0) / v.length : null);
const nums = (v: (number | null | undefined)[]) => v.filter((x): x is number => typeof x === "number");

/* ------------------------------------------------------------- agent arm -- */

export type RubricRow = {
  criterionId: string;
  label: string;
  /** Belongs in the rubric (include) or not (exclude). */
  essential: boolean;
  n: number;
  /** Share who decided it right on their first submit. */
  rightFirst: number | null;
};

export type HardSpot = {
  answer: string;
  criterionId: string;
  criterion: string;
  /** Which decision: which step the criterion applies to, or pass/fail. */
  decision: "placement" | "status";
  /** Participants who made this decision. */
  n: number;
  wrongFirst: number | null;
  questioned: number | null;
  insufficient: number | null;
  revealed: number | null;
  /** Questioned or shown the answer: the agent arm's "help used". */
  helped: number | null;
};

export type ChatExplanation = {
  key: string;
  subjectId: string;
  answer: string;
  criterion: string;
  decision: "placement" | "status";
  moveRight: boolean | null;
  reply: string;
  /** The AI's own judgment of the explanation, at the time. */
  sufficient: boolean;
  category: ExplanationCategory | null;
};

export type AgentInstruction = {
  participants: number;
  minutes: number | null;
  /** Median minutes per step. */
  steps: { step: string; minutes: number | null }[];
  step1: Step1Analysis;
  rubric: { submitsPerPerson: number | null; perfectFirst: number | null; rows: RubricRow[] };
  hardSpots: HardSpot[];
  /** Step 3 per AI student: how often grading it went right first, and its hardest decisions. */
  aiStudents: AiStudentSummary[];
  chatExplanations: ChatExplanation[];
};

export type AiStudentSummary = {
  answer: string;
  /** How many rubric criteria this answer fails (0 = a fully correct answer). */
  failsCriteria: number;
  totalCriteria: number;
  decisions: number;
  rightFirst: number | null;
  questioned: number | null;
  revealed: number | null;
  /** The two decisions most often wrong on the first try (only those ever wrong). */
  hardest: HardSpot[];
};

/* ----------------------------------------------------------- control arm -- */

export type LessonAnswer = { response: string; correct: boolean; n: number };

export type LessonQuestionRow = {
  lesson: string;
  number: number;
  itemId: string;
  prompt: string;
  kind: "choice" | "short" | string;
  n: number;
  medianSeconds: number | null;
  rightFirst: number | null;
  meanTries: number | null;
  /** Share who opened a hint (null when the question has none). */
  hintShare: number | null;
  topWrong: LessonAnswer | null;
  answers: LessonAnswer[];
};

export type ControlInstruction = {
  participants: number;
  minutes: number | null;
  lessons: { lesson: string; minutes: number | null }[];
  rightFirst: number | null;
  hintShare: number | null;
  /** Of questions where a hint was opened, share answered right on the next try. */
  rightAfterHint: number | null;
  questions: LessonQuestionRow[];
};

export type InstructionAnalysis = {
  glance: {
    agent: { minutes: number | null; rightFirst: number | null; helpUsed: number | null };
    control: { minutes: number | null; rightFirst: number | null; helpUsed: number | null };
  };
  agent: AgentInstruction;
  control: ControlInstruction;
};

const RUBRIC = (scenario.rubricOptions as { id: string; label: string; correct: boolean }[]).map((o) => ({
  ...o,
  label: plainMath(o.label),
}));

/** The agent arm's parts, in order: the three steps and the worked example before Step 3. */
export const AGENT_STEP_NAMES: Record<string, string> = {
  Question: "Step 1 · Write the question",
  "Create Rubric": "Step 2 · Build the rubric",
  "Worked example": "Worked example",
  "Apply Rubric": "Step 3 · Grade the AI students",
};

/** The key the chat coding cache uses for one explanation. */
export const chatKey = (e: { subjectId: string; answer: string; criterionId: string; decision: string; at: string; reply: string }) =>
  attemptKey(e.subjectId, `${e.answer}|${e.criterionId}|${e.decision}`, Date.parse(e.at) || 0, e.reply);

function rubricOf(docs: LogDoc[], completers: Set<string>): AgentInstruction["rubric"] {
  const bySubject = new Map<string, LogDoc[]>();
  for (const d of docs) {
    if (d.event !== "rubric_submitted" || !d.subject_id || !completers.has(d.subject_id)) continue;
    bySubject.set(d.subject_id, [...(bySubject.get(d.subject_id) ?? []), d]);
  }
  const firsts = [...bySubject.values()].map(
    (list) => [...list].sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""))[0]
  );
  const decisionsOf = (d: LogDoc) => (d.data?.decisions ?? {}) as Record<string, string>;
  return {
    submitsPerPerson: mean([...bySubject.values()].map((l) => l.length)),
    perfectFirst: share(firsts.filter((d) => d.data?.is_perfect === true).length, firsts.length),
    rows: RUBRIC.map((o) => {
      const decided = firsts.filter((d) => decisionsOf(d)[o.id]);
      const right = decided.filter((d) => (decisionsOf(d)[o.id] === "include") === o.correct);
      return { criterionId: o.id, label: o.label, essential: o.correct, n: decided.length, rightFirst: share(right.length, decided.length) };
    }),
  };
}

/** Step 3: one "thread" per participant × answer × criterion × decision. */
function hardSpotsOf(docs: LogDoc[], completers: Set<string>): HardSpot[] {
  type Thread = { answer: string; criterionId: string; decision: "placement" | "status"; firstRight: boolean | null; questioned: boolean; insufficient: boolean; revealed: boolean };
  const threads = new Map<string, Thread>();
  const answerTitles = new Map<string, string>();
  const labels = new Map<string, string>();
  const sorted = docs
    .filter((d) => d.subject_id && completers.has(d.subject_id) && /^grade_lines_/.test(d.event ?? ""))
    .sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? "") || (a.seq ?? 0) - (b.seq ?? 0));
  for (const d of sorted) {
    const data = (d.data ?? {}) as Record<string, unknown>;
    const criterionId = String(data.criterion_id ?? "");
    const answerId = String(data.answer_id ?? "");
    if (d.event === "grade_lines_criterion_graded" && criterionId) {
      labels.set(criterionId, String(data.criterion_label ?? criterionId));
      if (answerId && data.answer_title) answerTitles.set(answerId, String(data.answer_title));
    }
    if (!criterionId || !answerId) continue;
    const kind =
      d.event === "grade_lines_status_feedback_transition" || data.kind === "status" ? "status" : "placement";
    const key = `${d.subject_id}::${answerId}::${criterionId}::${kind}`;
    const t =
      threads.get(key) ??
      { answer: answerId, criterionId, decision: kind, firstRight: null, questioned: false, insufficient: false, revealed: false };
    if (
      d.event === "grade_lines_placement_feedback_transition" ||
      d.event === "grade_lines_status_feedback_transition"
    ) {
      const ev = (data.event ?? {}) as Record<string, unknown>;
      if (ev.type === "ACT" && t.firstRight == null) t.firstRight = ev.correct === true;
    } else if (d.event === "grade_lines_feedback_message") {
      if (data.feedback_type === "probe") t.questioned = true;
      if (data.feedback_type === "insufficient_2nd") t.revealed = true;
    } else if (d.event === "grade_lines_feedback_diagnosis") {
      if (data.sufficient === false) t.insufficient = true;
    } else continue;
    threads.set(key, t);
  }

  const cells = new Map<string, Thread[]>();
  for (const t of threads.values()) {
    if (t.firstRight == null) continue;
    const k = `${t.answer}::${t.criterionId}::${t.decision}`;
    cells.set(k, [...(cells.get(k) ?? []), t]);
  }
  return [...cells.entries()]
    .map(([k, list]) => {
      const [answer, criterionId, decision] = k.split("::");
      return {
        answer: answerTitles.get(answer) ?? answer,
        criterionId,
        decision: decision as HardSpot["decision"],
        criterion: plainMath(labels.get(criterionId) ?? criterionId),
        n: list.length,
        wrongFirst: share(list.filter((t) => t.firstRight === false).length, list.length),
        questioned: share(list.filter((t) => t.questioned).length, list.length),
        insufficient: share(list.filter((t) => t.insufficient).length, list.length),
        revealed: share(list.filter((t) => t.revealed).length, list.length),
        helped: share(list.filter((t) => t.questioned || t.revealed).length, list.length),
      };
    })
    .sort((a, b) => a.answer.localeCompare(b.answer) || a.criterion.localeCompare(b.criterion));
}

const AI_ANSWERS = (scenario.finalAiAnswers as { id: string; label: string; rubricFit: Record<string, { pass: boolean }> }[]);

function aiStudentsOf(spots: HardSpot[]): AiStudentSummary[] {
  return AI_ANSWERS.map((a) => {
    const mine = spots.filter((s) => s.answer === a.label || s.answer === a.id);
    const n = mine.reduce((t, s) => t + s.n, 0);
    const weighted = (f: (s: HardSpot) => number | null) => share(Math.round(mine.reduce((t, s) => t + (f(s) ?? 0) * s.n, 0)), n);
    const fits = Object.values(a.rubricFit);
    return {
      answer: a.label,
      failsCriteria: fits.filter((f) => !f.pass).length,
      totalCriteria: fits.length,
      decisions: n,
      rightFirst: n ? 1 - (weighted((s) => s.wrongFirst) ?? 0) : null,
      questioned: weighted((s) => s.questioned),
      revealed: weighted((s) => s.revealed),
      hardest: [...mine]
        .filter((s) => (s.wrongFirst ?? 0) > 0)
        .sort((x, y) => (y.wrongFirst ?? 0) - (x.wrongFirst ?? 0) || y.n - x.n)
        .slice(0, 2),
    };
  });
}

/* ------------------------------------------------------------------ build -- */

export function buildInstructionAnalysis({
  docs,
  flow,
  step1,
  chat,
  chatCodes,
}: {
  docs: LogDoc[];
  flow: FlowSummary;
  step1: Step1Analysis;
  chat: ChatAnalysis;
  chatCodes: Record<string, ExplanationCategory>;
}): InstructionAnalysis {
  const completers = fullFlowSubjects(docs);
  const agents = flow.participants.filter((p) => p.arm === "agent");
  const controls = flow.participants.filter((p) => p.arm === "lesson");

  // ------------------------------------------------------------- agent arm
  const chatExplanations: ChatExplanation[] = chat.explanations.map((e) => {
    const key = chatKey({ ...e, reply: e.reply });
    return {
      key,
      subjectId: e.subjectId,
      answer: e.answer,
      criterion: plainMath(e.criterion),
      decision: e.decision,
      moveRight: e.moveRight,
      reply: e.reply,
      sufficient: e.sufficient,
      category: e.reply.trim() ? chatCodes[key] ?? null : "blank",
    };
  });
  const hardSpots = hardSpotsOf(docs, completers);
  const agent: AgentInstruction = {
    participants: agents.length,
    minutes: median(nums(agents.map((p) => p.instruction.minutes))),
    steps: Object.entries(AGENT_STEP_NAMES).map(([part, step]) => ({
      step,
      minutes: (() => {
        // The worked example is its own page, not part of a step's score.
        const secs =
          part === "Worked example"
            ? agents.map((p) =>
                secondsByPage(docs.filter((d) => d.subject_id === p.subjectId)).get("worked-example")
              )
            : agents.map((p) => p.instruction.agentParts.find((x) => x.part === part)?.seconds);
        const m = median(nums(secs));
        return m == null ? null : m / 60;
      })(),
    })),
    step1,
    rubric: rubricOf(docs, completers),
    hardSpots,
    aiStudents: aiStudentsOf(hardSpots),
    chatExplanations,
  };

  // ----------------------------------------------------------- control arm
  const kindOf = new Map<string, string>();
  for (const id of ["lesson-1", "lesson-2"])
    for (const s of getLesson(id)?.sections ?? [])
      for (const q of s.questions ?? []) kindOf.set(q.id, q.kind);

  const byQuestion = new Map<string, (typeof controls)[number]["instruction"]["lesson"]>();
  // Only questions actually answered (a lesson lists every question).
  const answered = (p: (typeof controls)[number]) => p.instruction.lesson.filter((i) => i.tries.length > 0);
  for (const p of controls)
    for (const item of answered(p)) {
      const k = `${item.lesson}::${item.itemId}`;
      byQuestion.set(k, [...(byQuestion.get(k) ?? []), item]);
    }
  const questions: LessonQuestionRow[] = [...byQuestion.values()]
    .map((list) => {
      const first = list[0];
      const answers = new Map<string, LessonAnswer>();
      for (const item of list)
        for (const t of item.tries) {
          const a = answers.get(t.response) ?? { response: t.response, correct: t.correct, n: 0 };
          a.n += 1;
          answers.set(t.response, a);
        }
      const all = [...answers.values()].sort((a, b) => b.n - a.n);
      return {
        lesson: first.lesson,
        number: first.number,
        itemId: first.itemId,
        prompt: first.prompt,
        kind: kindOf.get(first.itemId) ?? "",
        n: list.length,
        medianSeconds: median(
          list.map((i) => i.tries.reduce((s, t) => s + (t.seconds ?? 0), 0)).filter((s) => s > 0)
        ),
        rightFirst: share(list.filter((i) => i.firstTryCorrect).length, list.length),
        meanTries: mean(list.map((i) => i.attempts)),
        hintShare: first.hintsAvailable > 0 ? share(list.filter((i) => i.hints > 0).length, list.length) : null,
        topWrong: all.find((a) => !a.correct) ?? null,
        answers: all,
      };
    })
    .sort((a, b) => a.lesson.localeCompare(b.lesson) || a.number - b.number);

  const allItems = controls.flatMap(answered);
  const withHints = allItems.filter((i) => i.hintsAvailable > 0);
  const hinted = allItems.filter((i) => i.hints > 0);
  const control: ControlInstruction = {
    participants: controls.length,
    minutes: median(nums(controls.map((p) => p.instruction.minutes))),
    lessons: ["Lesson 1", "Lesson 2"].map((lesson) => {
      const m = median(nums(controls.map((p) => p.instruction.lessonTimes.find((t) => t.lesson === lesson)?.seconds)));
      return { lesson, minutes: m == null ? null : m / 60 };
    }),
    rightFirst: share(allItems.filter((i) => i.firstTryCorrect).length, allItems.length),
    hintShare: share(hinted.length, withHints.length),
    rightAfterHint: share(
      hinted.filter((i) => i.tries.find((t) => t.hintsBefore > 0)?.correct === true).length,
      hinted.filter((i) => i.tries.some((t) => t.hintsBefore > 0)).length
    ),
    questions,
  };

  // ---------------------------------------------------------- at a glance
  const step1Firsts = step1.attempts.filter((a) => a.attempt === 1);
  const threadsN = hardSpots.reduce((s, h) => s + h.n, 0);
  const threadsWrongFirst = hardSpots.reduce((s, h) => s + (h.wrongFirst ?? 0) * h.n, 0);
  // The agent arm's closest match to opening a hint: the tutor showed the
  // answer (after a second wrong try). Its questions are automatic (every wrong
  // first try, and a random share of right ones), so they don't count as help.
  const shown = hardSpots.reduce((s, h) => s + (h.revealed ?? 0) * h.n, 0);

  return {
    glance: {
      agent: {
        minutes: agent.minutes,
        rightFirst: share(
          step1Firsts.filter((a) => a.correct).length + (threadsN - threadsWrongFirst),
          step1Firsts.length + threadsN
        ),
        helpUsed: share(Math.round(shown), threadsN),
      },
      control: { minutes: control.minutes, rightFirst: control.rightFirst, helpUsed: control.hintShare },
    },
    agent,
    control,
  };
}
