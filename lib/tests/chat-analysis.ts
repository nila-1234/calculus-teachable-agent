import type { LogDoc } from "./report";
import { fullFlowSubjects } from "./export";

/**
 * Agent-arm chat analysis for the Apply Rubric activity (/grade-lines): where
 * participants struggle, how they engage with the AI professor and student, and
 * which kinds of AI feedback are followed by a right next move.
 *
 * Built from the raw events, which carry timestamps and outcomes: each move the
 * participant makes (`grade_lines_*_feedback_transition`, event ACT, with
 * `correct`), every chat line (`grade_lines_feedback_message`, or
 * `grade_lines_flow_message` in the older discussion mode 2), and the AI's
 * judgment of each explanation (`grade_lines_feedback_diagnosis`).
 *
 * A "thread" is one criterion on one student answer, for one decision (which
 * step it goes on, or pass / fail) — the unit the chat is about.
 */

/** Replies the participant clicked rather than typed. */
export const QUICK_REPLY_TEXTS = new Set([
  "Yes, I'm sure",
  "No, I'm not sure",
  "No, let me look again",
  "Oh, you're right",
]);

export type CriterionStruggle = {
  criterionId: string;
  label: string;
  /** Moves made (drops and pass/fail marks), and how many were wrong. */
  moves: number;
  wrong: number;
  /** Threads where the first move was right, out of threads. */
  firstTryRight: number;
  threads: number;
  /** Explanations the AI judged insufficient, out of those judged. */
  insufficient: number;
  judged: number;
};

export type FeedbackQuality = {
  /** e.g. "probe", "sufficient", "insufficient", or "mode 2". */
  type: string;
  source: "template" | "model";
  lines: number;
  /** Lines followed by another move in the same thread, and how many were right. */
  followedByMove: number;
  nextRight: number;
};

export type ChatEngagement = {
  subjectId: string;
  moves: number;
  wrong: number;
  typedReplies: number;
  quickReplies: number;
  /** Median characters per typed reply. */
  medianReplyChars: number | null;
  /** Median seconds from the AI's line to the participant's reply. */
  medianReplySeconds: number | null;
  insufficient: number;
  judged: number;
};

/** What kind of reply an explanation was (see replyType). */
export type ReplyType = "didnt-know" | "assumed-correct" | "reasoning" | "owned-mistake";

/** One explanation the AI judged: what led to it, what was written, what came next. */
export type ExplanationRecord = {
  subjectId: string;
  at: string;
  /** The AI student whose answer was being graded (Alex / Bea / Charlie). */
  answer: string;
  criterionId: string;
  criterion: string;
  decision: "placement" | "status";
  /** Whether the move being explained was right (null if unknown). */
  moveRight: boolean | null;
  reply: string;
  replyType: ReplyType;
  sufficient: boolean;
  /** The AI's next line in that conversation, and its kind. */
  aiNextType: string | null;
  aiNext: string | null;
};

export type ChatAnalysis = {
  participants: number;
  struggle: CriterionStruggle[];
  engagement: ChatEngagement[];
  feedback: FeedbackQuality[];
  explanations: ExplanationRecord[];
};

/**
 * Sorts a typed explanation into a reply type with plain keyword rules, so the
 * rule is readable and every result can be checked against the quote. First
 * match wins, in this order:
 *  - owned-mistake:   says the move was a mistake ("I made a mistake…")
 *  - assumed-correct: trusts the AI student's work ("I assume they answered
 *                     correctly", "It is the correct answer")
 *  - didnt-know:      says they don't know or guessed ("not sure", "no idea",
 *                     "I had to guess", "took a gamble")
 *  - reasoning:       anything else — an attempt at a reason
 */
export function replyType(text: string): ReplyType {
  const t = text.toLowerCase();
  if (/\b(i made a mistake|my mistake|i was wrong|wrong (section|step|place)|i misplaced)\b/.test(t))
    return "owned-mistake";
  if (/\b(assume|assumed|answered correctly|is correct|correct answer|looks? (right|correct)|(they|he|she) (are|is|was|were) right)\b/.test(t))
    return "assumed-correct";
  if (/\b(don'?t know|do not know|not sure|unsure|no idea|no clue|guess|guessing|guessed|gamble|not good at)\b/.test(t))
    return "didnt-know";
  return "reasoning";
}

const median = (v: number[]): number | null => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const ts = (d: LogDoc) => Date.parse(d.timestamp ?? "");

type Data = Record<string, unknown>;
const threadOf = (d: Data, kind: "placement" | "status") =>
  `${d.answer_id}::${d.criterion_id}::${kind}`;

export function buildChatAnalysis(docs: LogDoc[]): ChatAnalysis {
  const completers = fullFlowSubjects(docs);
  const bySubject = new Map<string, LogDoc[]>();
  for (const d of docs) {
    if (!d.subject_id || !completers.has(d.subject_id)) continue;
    if (!/^grade_lines_/.test(d.event ?? "")) continue;
    bySubject.set(d.subject_id, [...(bySubject.get(d.subject_id) ?? []), d]);
  }

  const labels = new Map<string, string>();
  const answerTitles = new Map<string, string>();
  const explanations: ExplanationRecord[] = [];
  const crit = new Map<string, CriterionStruggle>();
  const fb = new Map<string, FeedbackQuality>();
  const engagement: ChatEngagement[] = [];

  for (const [subjectId, raw] of bySubject) {
    const list = [...raw].sort((a, b) => ts(a) - ts(b) || (a.seq ?? 0) - (b.seq ?? 0));
    const seenThread = new Set<string>();
    /** AI lines waiting for the thread's next move: [thread, feedback key]. */
    const pendingLines: { thread: string; key: string }[] = [];
    const lastAiAt = new Map<string, number>();
    const e: ChatEngagement = {
      subjectId,
      moves: 0,
      wrong: 0,
      typedReplies: 0,
      quickReplies: 0,
      medianReplyChars: null,
      medianReplySeconds: null,
      insufficient: 0,
      judged: 0,
    };
    const replyChars: number[] = [];
    const replySecs: number[] = [];
    // For explanation records: last move result and last reply per thread, and
    // records still waiting for the AI's next line.
    const lastMoveRight = new Map<string, boolean>();
    const lastReply = new Map<string, string>();
    const awaitingAi = new Map<string, ExplanationRecord>();

    for (const d of list) {
      const data = (d.data ?? {}) as Data;
      const criterionId = String(data.criterion_id ?? "");
      if (d.event === "grade_lines_criterion_graded" && criterionId) {
        labels.set(criterionId, String(data.criterion_label ?? criterionId));
        if (data.answer_id && data.answer_title) answerTitles.set(String(data.answer_id), String(data.answer_title));
      }
      const c =
        crit.get(criterionId) ??
        { criterionId, label: criterionId, moves: 0, wrong: 0, firstTryRight: 0, threads: 0, insufficient: 0, judged: 0 };

      // A move (drop on a step, or a pass/fail mark), mode 3.
      if (
        d.event === "grade_lines_placement_feedback_transition" ||
        d.event === "grade_lines_status_feedback_transition"
      ) {
        const ev = (data.event ?? {}) as Data;
        if (ev.type !== "ACT") continue;
        const kind = d.event.includes("_status_") ? "status" : "placement";
        const thread = threadOf(data, kind);
        const right = ev.correct === true;
        lastMoveRight.set(thread, right);
        c.moves += 1;
        e.moves += 1;
        if (!right) {
          c.wrong += 1;
          e.wrong += 1;
        }
        if (!seenThread.has(thread)) {
          seenThread.add(thread);
          c.threads += 1;
          if (right) c.firstTryRight += 1;
        }
        // Credit every AI line in this thread that preceded this move.
        for (let i = pendingLines.length - 1; i >= 0; i -= 1) {
          if (pendingLines[i].thread !== thread) continue;
          const q = fb.get(pendingLines[i].key)!;
          q.followedByMove += 1;
          if (right) q.nextRight += 1;
          pendingLines.splice(i, 1);
        }
        crit.set(criterionId, c);
        continue;
      }

      if (d.event === "grade_lines_feedback_diagnosis") {
        const kind = data.kind === "status" ? "status" : "placement";
        const thread = threadOf(data, kind);
        const reply = lastReply.get(thread) ?? "";
        const rec: ExplanationRecord = {
          subjectId,
          at: d.timestamp ?? "",
          answer: answerTitles.get(String(data.answer_id)) ?? String(data.answer_id ?? ""),
          criterionId,
          criterion: criterionId,
          decision: kind,
          moveRight: lastMoveRight.get(thread) ?? null,
          reply,
          replyType: replyType(reply),
          sufficient: data.sufficient === true,
          aiNextType: null,
          aiNext: null,
        };
        explanations.push(rec);
        awaitingAi.set(thread, rec);
        c.judged += 1;
        e.judged += 1;
        if (data.sufficient === false) {
          c.insufficient += 1;
          e.insufficient += 1;
        }
        crit.set(criterionId, c);
        continue;
      }

      if (d.event === "grade_lines_feedback_message" || d.event === "grade_lines_flow_message") {
        const kind = data.kind === "status" ? "status" : "placement";
        const thread = threadOf(data, kind);
        const role = String(data.role ?? "");
        const text = String(data.text ?? "").trim();
        if (role === "user") {
          lastReply.set(thread, text);
          if (QUICK_REPLY_TEXTS.has(text)) e.quickReplies += 1;
          else if (text) {
            e.typedReplies += 1;
            replyChars.push(text.length);
          }
          const aiAt = lastAiAt.get(thread);
          if (aiAt != null) {
            const s = (ts(d) - aiAt) / 1000;
            if (s >= 0 && s < 30 * 60) replySecs.push(s);
          }
        } else if (text) {
          lastAiAt.set(thread, ts(d));
          const waiting = awaitingAi.get(thread);
          if (waiting) {
            waiting.aiNextType = String(data.feedback_type ?? (data.filled_by === "code" ? "template" : "ai"));
            waiting.aiNext = text;
            awaitingAi.delete(thread);
          }
          const type =
            d.event === "grade_lines_flow_message" ? "mode 2" : String(data.feedback_type ?? "other");
          const source = data.filled_by === "code" ? "template" : "model";
          const key = `${type}|${source}`;
          const q = fb.get(key) ?? { type, source, lines: 0, followedByMove: 0, nextRight: 0 };
          q.lines += 1;
          fb.set(key, q);
          pendingLines.push({ thread, key });
        }
      }
    }

    e.medianReplyChars = median(replyChars);
    e.medianReplySeconds = median(replySecs);
    engagement.push(e);
  }

  for (const c of crit.values()) c.label = labels.get(c.criterionId) ?? c.criterionId;
  for (const x of explanations) {
    x.criterion = labels.get(x.criterionId) ?? x.criterionId;
    // Answer ids seen before their title event (first grading of that answer).
    x.answer = answerTitles.get(x.answer) ?? x.answer;
  }

  return {
    participants: bySubject.size,
    struggle: [...crit.values()]
      .filter((c) => c.criterionId)
      .sort((a, b) => b.wrong / Math.max(1, b.moves) - a.wrong / Math.max(1, a.moves)),
    engagement: engagement.sort((a, b) => a.subjectId.localeCompare(b.subjectId)),
    feedback: [...fb.values()].sort((a, b) => a.type.localeCompare(b.type) || a.source.localeCompare(b.source)),
    explanations: explanations.sort((a, b) => a.subjectId.localeCompare(b.subjectId) || a.at.localeCompare(b.at)),
  };
}
