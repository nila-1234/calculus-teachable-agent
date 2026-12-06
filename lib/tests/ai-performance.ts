import type { GradedSubmission, LogDoc } from "./report";
import { keystrokeAnswers, TYPING_TOLERANCE, type KeystrokeAnswer } from "./ai-check";
import { fullFlowSubjects } from "./export";
import { exclusionFor, type ExclusionCategory } from "./exclusions";

/**
 * AI use next to performance, one row per completer (including excluded ones,
 * marked, since they are the point of the comparison).
 *
 * A paste is only evidence if the pasted text stayed in the answer. A box where
 * the final text has more characters than were typed or entered on the keypad
 * still holds pasted (or otherwise untyped) text; a paste the participant then
 * deleted does not count — the pilot had an accidental 186-character paste that
 * left a 7-character answer.
 *
 * Chat boxes are reported on their own: the keystroke tracker could miss the
 * last key of a quickly sent chat reply (fixed 2026-12-04), so older chat
 * "more characters than keys" flags are not reliable evidence.
 *
 * Answers logged from 2026-12-04 on know where a paste came from
 * (lib/page-clipboard): only text pasted from OUTSIDE the page counts here —
 * pasting the problem statement or one's own work is allowed. Older answers
 * count every paste.
 */

export type AiPerformanceRow = {
  subjectId: string;
  arm: string | null;
  excluded: ExclusionCategory | null;
  pre: number | null;
  post: number | null;
  max: number | null;
  gain: number | null;
  /** Test answers (pre or post) that still hold pasted / untyped text. */
  testAnswersWithPaste: number;
  /** Characters pasted into test answers that kept pasted text. */
  testPastedChars: number;
  /** Instruction answers (not chat) that still hold pasted / untyped text. */
  instructionAnswersWithPaste: number;
  /** Answers pasted into and then cleared again (not counted as evidence). */
  pastedThenDeleted: number;
  /** Chat replies with more characters than keys — unreliable (tracker bug). */
  chatShortFlags: number;
  totalPastedChars: number;
};

const isChat = (a: KeystrokeAnswer) => a.qid.startsWith("discussion:");
const isTest = (a: KeystrokeAnswer) => a.step === "pretest" || a.step === "posttest";
/** Characters pasted that count as evidence: from outside the page (new logs), or any (older). */
const evidenceChars = (a: KeystrokeAnswer) => (a.outsidePastes != null ? a.outsidePastedChars : a.pastedChars);
/** Pasted from the page itself (allowed): accounted for like typing. */
const pageChars = (a: KeystrokeAnswer) => (a.outsidePastes != null ? a.pastedChars - a.outsidePastedChars : 0);
/** Final text not explained by typing, the keypad or page pastes: pasted text remains. */
const keepsPaste = (a: KeystrokeAnswer) =>
  evidenceChars(a) > 0 && a.chars > a.keypresses + a.keypadChars + pageChars(a) + TYPING_TOLERANCE;

export function buildAiPerformance(
  docs: LogDoc[],
  /** Comparable pre/post grades (screening Q1a taken out). */
  graded: GradedSubmission[]
): AiPerformanceRow[] {
  const completers = fullFlowSubjects(docs);
  const answers = keystrokeAnswers(docs);
  const arms = new Map<string, string>();
  for (const d of docs) {
    const c = d.event === "condition_assigned" ? d.data?.condition : undefined;
    if (typeof c === "string" && d.subject_id) arms.set(d.subject_id, c);
  }

  return [...completers].sort().map((subjectId) => {
    const mine = answers.filter((a) => a.subjectId === subjectId);
    const total = (testId: string) =>
      graded.find((g) => g.submission.subjectId === subjectId && g.submission.testId === testId)?.result;
    const pre = total("pretest");
    const post = total("posttest");
    const testKept = mine.filter((a) => isTest(a) && keepsPaste(a));
    return {
      subjectId,
      arm: arms.get(subjectId) ?? null,
      excluded: exclusionFor(subjectId)?.category ?? null,
      pre: pre?.totalPoints ?? null,
      post: post?.totalPoints ?? null,
      max: pre?.totalMaxPoints ?? post?.totalMaxPoints ?? null,
      gain: pre && post ? post.totalPoints - pre.totalPoints : null,
      testAnswersWithPaste: testKept.length,
      testPastedChars: testKept.reduce((s, a) => s + evidenceChars(a), 0),
      instructionAnswersWithPaste: mine.filter((a) => !isTest(a) && !isChat(a) && keepsPaste(a)).length,
      pastedThenDeleted: mine.filter((a) => evidenceChars(a) > 0 && !keepsPaste(a)).length,
      chatShortFlags: mine.filter((a) => isChat(a) && a.flagTooShort && evidenceChars(a) === 0).length,
      totalPastedChars: mine.reduce((s, a) => s + evidenceChars(a), 0),
    };
  });
}
