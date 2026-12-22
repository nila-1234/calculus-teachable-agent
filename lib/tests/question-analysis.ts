import scenario from "@/public/data/scenarios/5/module.json";
import { fullFlowSubjects } from "./export";
import type { LogDoc } from "./report";

/**
 * Agent arm, Step 1 ("Create the question", /5/question): for each part the
 * participant picks an option and writes why, then gets the AI's feedback,
 * trying again until the choice is right.
 *
 * One record per try, built from the raw events:
 *  - `question_part_submitted`: the part, the option picked, and whether it
 *    was right (always logged);
 *  - the `ai_exchange` for `question-feedback` right after it: the
 *    explanation sent with the choice, and the AI's feedback;
 *  - `question_explanation_blur`, if that exchange is missing: the last text
 *    in the explanation box before the submit.
 *
 * Explanations are sorted into categories (lib/tests/question-codes) on
 * demand by an AI coder; blanks are coded here, without AI.
 */

export type ExplanationCategory = "reasoning" | "restates" | "off-topic" | "blank";

export const CATEGORY_LABELS: Record<ExplanationCategory, string> = {
  reasoning: "Real reasoning",
  restates: "Restates the choice",
  "off-topic": "Off-topic or unclear",
  blank: "Blank",
};

export type Step1Attempt = {
  /** Stable id for the AI coding cache: changes if the text changes. */
  key: string;
  subjectId: string;
  partId: string;
  /** 1 for the first try at this part. */
  attempt: number;
  choiceId: string;
  choiceText: string;
  correct: boolean;
  explanation: string;
  /** The AI's feedback on this try, if logged. */
  feedback: string;
  at: string;
  /** Filled from the coding cache (null = not coded yet). */
  category: ExplanationCategory | null;
  /**
   * Whether this try was asked for an explanation. Since 2026-12-22 the
   * explanation is asked only after a correct choice (the submit carries
   * flow: "explain-after-correct"); before that, every try had the box.
   */
  explanationAsked: boolean;
};

export type Step1Choice = { choiceId: string; choiceText: string; correct: boolean };

export type Step1Part = {
  partId: string;
  label: string;
  choices: Step1Choice[];
  /** Participants who submitted this part at least once. */
  participants: number;
  /** Share right on the first try (0–1), or null with nobody. */
  firstTryCorrect: number | null;
  meanTries: number | null;
  /** Wrong options picked, most common first (every try counted). */
  wrongChoices: (Step1Choice & { n: number })[];
  /** Share of tries with no explanation (0–1). */
  blankShare: number | null;
  /** Median characters per written explanation (blanks left out). */
  medianChars: number | null;
  /** First tries only: median explanation length when right vs wrong. */
  medianCharsFirstRight: number | null;
  medianCharsFirstWrong: number | null;
};

export type Step1Analysis = {
  participants: number;
  parts: Step1Part[];
  attempts: Step1Attempt[];
};

type Option = { id: string; text: string; correct: boolean };
type Part = { id: string; label: string; options: Option[] };

/** Plain text for the dashboard: "\\(A(x)=x\\cdot y\\)" → "A(x)=x·y". */
export function plainMath(text: string): string {
  return text
    .replace(/\\\(|\\\)/g, "")
    .replace(/\s*\\cdot\s*/g, "·")
    .replace(/\^\{2\}/g, "²")
    .replace(/\\prime|′/g, "′")
    .replace(/[▁]+/g, "____")
    .replace(/\s+/g, " ")
    .trim();
}

const PARTS: Part[] = (scenario.questionParts as Part[]).map((p) => ({
  ...p,
  label: plainMath(p.label),
  options: p.options.map((o) => ({ ...o, text: plainMath(o.text) })),
}));

const median = (v: number[]): number | null => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const ts = (d: LogDoc) => d.timestamp ?? "";

/**
 * The coding cache's key for one try: a hash of who, which part, which try and
 * the exact text, so an edited explanation is coded again. A small pure hash
 * (cyrb53), so this module also runs in the browser.
 */
export function attemptKey(subjectId: string, partId: string, attempt: number, explanation: string): string {
  const str = `${subjectId}|${partId}|${attempt}|${explanation.trim()}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

/**
 * The explanation and feedback sent with one submit, from its ai_exchange.
 *
 * Matched on the part AND the option picked, first unused exchange logged at or
 * after the submit. An exchange is logged when the AI answers, so a slow reply
 * can land after the participant's next submit: matching by time window alone
 * gave one try the previous try's feedback (found 2026-12-07).
 */
function exchangeFor(list: LogDoc[], partId: string, choiceId: string, from: string, used: Set<LogDoc>) {
  const responseFor = (x: LogDoc) =>
    ((x.data?.request as { responses?: Record<string, unknown>[] } | undefined)?.responses ?? []).find(
      (r) => String(r.partId) === partId
    );
  const d = list.find((x) => {
    if (used.has(x) || x.event !== "ai_exchange" || x.data?.route !== "question-feedback" || ts(x) < from) return false;
    const r = responseFor(x);
    // Older logs may not carry the choice id; then any exchange for the part matches.
    return !!r && (r.selectedChoiceId == null || String(r.selectedChoiceId) === choiceId);
  });
  if (!d) return null;
  used.add(d);
  const req = d.data!.request as { responses: Record<string, unknown>[] };
  const r = req.responses.find((x) => String(x.partId) === partId)!;
  const fb = ((d.data?.response ?? {}) as Record<string, unknown>).feedbackByPart as
    | Record<string, unknown>
    | undefined;
  const raw = fb?.[partId];
  const feedback =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object"
        ? String((raw as Record<string, unknown>).feedback ?? (raw as Record<string, unknown>).text ?? "")
        : "";
  return { explanation: String(r.explanation ?? ""), feedback };
}

export function buildStep1Analysis(docs: LogDoc[]): Step1Analysis {
  const completers = fullFlowSubjects(docs);
  const bySubject = new Map<string, LogDoc[]>();
  for (const d of docs) {
    if (!d.subject_id || !completers.has(d.subject_id)) continue;
    const step1 =
      d.event === "question_part_submitted" ||
      d.event === "question_explanation_blur" ||
      d.event === "question_explanation_submitted" ||
      (d.event === "ai_exchange" && d.data?.route === "question-feedback");
    if (step1) bySubject.set(d.subject_id, [...(bySubject.get(d.subject_id) ?? []), d]);
  }

  const attempts: Step1Attempt[] = [];
  for (const [subjectId, raw] of bySubject) {
    const list = [...raw].sort((a, b) => ts(a).localeCompare(ts(b)) || (a.seq ?? 0) - (b.seq ?? 0));
    const submits = list.filter((d) => d.event === "question_part_submitted");
    const tries = new Map<string, number>();
    const used = new Set<LogDoc>();
    submits.forEach((s) => {
      const partId = String(s.data?.part_id ?? "");
      const part = PARTS.find((p) => p.id === partId);
      const choiceId = String(s.data?.selected_choice_id ?? "");
      const option = part?.options.find((o) => o.id === choiceId);
      const attempt = (tries.get(partId) ?? 0) + 1;
      tries.set(partId, attempt);

      const exchange = exchangeFor(list, partId, choiceId, ts(s), used);
      const blur = [...list]
        .reverse()
        .find((x) => x.event === "question_explanation_blur" && String(x.data?.part_id) === partId && ts(x) <= ts(s));
      const correct = s.data?.is_correct === true;
      const explanationAsked = s.data?.flow === "explain-after-correct" ? correct : true;
      // New flow: the explanation is written after the submit, so take the one
      // submitted next for this part (before the part's next try).
      const nextSubmit = submits.find((x) => String(x.data?.part_id) === partId && ts(x) > ts(s));
      const later = list.find(
        (x) =>
          x.event === "question_explanation_submitted" &&
          String(x.data?.part_id) === partId &&
          ts(x) >= ts(s) &&
          (!nextSubmit || ts(x) < ts(nextSubmit))
      );
      const explanation = !explanationAsked
        ? ""
        : (exchange?.explanation ?? String(later?.data?.explanation ?? blur?.data?.explanation ?? "")).trim();

      attempts.push({
        key: attemptKey(subjectId, partId, attempt, explanation),
        subjectId,
        partId,
        attempt,
        choiceId,
        choiceText: option?.text ?? choiceId,
        correct,
        explanation,
        explanationAsked,
        feedback: exchange?.feedback ?? "",
        at: ts(s),
        category: explanation ? null : "blank",
      });
    });
  }

  const parts: Step1Part[] = PARTS.map((part) => {
    const mine = attempts.filter((a) => a.partId === part.id);
    const people = [...new Set(mine.map((a) => a.subjectId))];
    const firsts = mine.filter((a) => a.attempt === 1);
    const triesPer = people.map((id) => mine.filter((a) => a.subjectId === id).length);
    const written = mine.filter((a) => a.explanation);
    const wrong = new Map<string, number>();
    for (const a of mine) if (!a.correct) wrong.set(a.choiceId, (wrong.get(a.choiceId) ?? 0) + 1);
    return {
      partId: part.id,
      label: part.label,
      choices: part.options.map((o) => ({ choiceId: o.id, choiceText: o.text, correct: o.correct })),
      participants: people.length,
      firstTryCorrect: firsts.length ? firsts.filter((a) => a.correct).length / firsts.length : null,
      meanTries: triesPer.length ? triesPer.reduce((s, n) => s + n, 0) / triesPer.length : null,
      wrongChoices: [...wrong]
        .map(([choiceId, n]) => {
          const o = part.options.find((x) => x.id === choiceId);
          return { choiceId, choiceText: o?.text ?? choiceId, correct: false, n };
        })
        .sort((a, b) => b.n - a.n),
      blankShare: (() => {
        const asked = mine.filter((a) => a.explanationAsked);
        return asked.length ? asked.filter((a) => !a.explanation).length / asked.length : null;
      })(),
      medianChars: median(written.map((a) => a.explanation.length)),
      medianCharsFirstRight: median(firsts.filter((a) => a.correct && a.explanation).map((a) => a.explanation.length)),
      medianCharsFirstWrong: median(firsts.filter((a) => !a.correct && a.explanation).map((a) => a.explanation.length)),
    };
  });

  return {
    participants: new Set(attempts.map((a) => a.subjectId)).size,
    parts,
    attempts: attempts.sort((a, b) => a.partId.localeCompare(b.partId) || a.at.localeCompare(b.at)),
  };
}

/** Fills each attempt's category from the coding cache (key → category). */
export function applyCodes(analysis: Step1Analysis, codes: Record<string, ExplanationCategory>): Step1Analysis {
  return {
    ...analysis,
    attempts: analysis.attempts.map((a) => (a.category ? a : { ...a, category: codes[a.key] ?? null })),
  };
}
