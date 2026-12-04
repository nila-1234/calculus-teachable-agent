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
 * Chat boxes are reported on their own: the keystroke tracker can miss the last
 * key of a quickly sent chat reply, so their "more characters than keys" flags
 * are not reliable evidence (pinned issue).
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
/** Final text not explained by typing or the keypad: pasted text remains. */
const keepsPaste = (a: KeystrokeAnswer) =>
  a.pastedChars > 0 && a.chars > a.keypresses + a.keypadChars + TYPING_TOLERANCE;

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
      testPastedChars: testKept.reduce((s, a) => s + a.pastedChars, 0),
      instructionAnswersWithPaste: mine.filter((a) => !isTest(a) && !isChat(a) && keepsPaste(a)).length,
      pastedThenDeleted: mine.filter((a) => a.pastedChars > 0 && !keepsPaste(a)).length,
      chatShortFlags: mine.filter((a) => isChat(a) && a.flagTooShort && a.pastedChars === 0).length,
      totalPastedChars: mine.reduce((s, a) => s + a.pastedChars, 0),
    };
  });
}
