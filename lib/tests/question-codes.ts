import { FieldValue } from "firebase-admin/firestore";
import getFirestore from "@/lib/firestore";
import { resolveGraderClient } from "./grading-model";
import type { ExplanationCategory, Step1Attempt } from "./question-analysis";

/**
 * AI coding of the agent arm's Step 1 explanations (decided 2026-12-06):
 * each written explanation is sorted into one category —
 *
 *   reasoning  · gives a reason why the chosen option fits (right or wrong)
 *   restates   · repeats or paraphrases the chosen option, no reason
 *   off-topic  · unrelated, unclear, or not an explanation ("idk", "ok")
 *
 * Blank explanations are "blank" without asking the AI.
 *
 * Run on demand (the dashboard's "Code explanations" button), never on page
 * load. Results are kept in one document, keyed by each try's text-dependent
 * key, so each explanation is coded once and only new ones cost a call.
 */

const DOC = () => getFirestore().collection("analysis_meta").doc("step1_explanation_codes");
const BATCH = 25;
const CODED: ExplanationCategory[] = ["reasoning", "restates", "off-topic"];

export async function readCodes(): Promise<Record<string, ExplanationCategory>> {
  try {
    const snap = await DOC().get();
    const codes = (snap.data()?.codes ?? {}) as Record<string, { category?: string }>;
    return Object.fromEntries(
      Object.entries(codes)
        .filter(([, v]) => CODED.includes(v?.category as ExplanationCategory))
        .map(([k, v]) => [k, v.category as ExplanationCategory])
    );
  } catch (err) {
    console.error("Could not read explanation codes:", err);
    return {};
  }
}

const SYSTEM = `You code short written explanations from a research study.

Participants saw a calculus optimization scenario (a rectangular storage area with a fencing constraint) and completed a question by choosing an option, then wrote why they chose it.

Put each explanation in exactly one category:
- "reasoning": gives a reason for the choice — why the option fits the problem (a constraint, a definition, a calculation, what the question asks). Counts even if the choice or reasoning is wrong.
- "restates": repeats, paraphrases or simply asserts the chosen option ("because it is the area function", "it's correct") without a reason.
- "off-topic": unrelated, unclear, or not an explanation ("idk", "ok", "next", random text).

Reply with JSON only: {"codes": [{"id": "<id>", "category": "reasoning" | "restates" | "off-topic"}]} — one entry per explanation, using the ids given.`;

function parseCodes(text: string): Record<string, ExplanationCategory> {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const parsed = JSON.parse(json) as { codes?: { id?: string; category?: string }[] };
  const out: Record<string, ExplanationCategory> = {};
  for (const c of parsed.codes ?? []) {
    if (c?.id && CODED.includes(c.category as ExplanationCategory)) out[c.id] = c.category as ExplanationCategory;
  }
  return out;
}

/**
 * Codes every written explanation without a stored code, and stores the
 * results. Returns how many were coded now and how many are coded in all.
 */
export async function codeExplanations(
  attempts: Step1Attempt[],
  partLabels: Record<string, string>
): Promise<{ codedNow: number; coded: number; written: number; model: string; errors: string[] }> {
  const existing = await readCodes();
  const written = attempts.filter((a) => a.explanation);
  const todo = written.filter((a) => !existing[a.key]);
  const client = resolveGraderClient();
  const fresh: Record<string, ExplanationCategory> = {};
  const errors: string[] = [];

  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const user = JSON.stringify(
      batch.map((a) => ({
        id: a.key,
        question_part: partLabels[a.partId] ?? `Part ${a.partId}`,
        chosen_option: a.choiceText,
        explanation: a.explanation.slice(0, 1500),
      }))
    );
    try {
      Object.assign(fresh, parseCodes(await client.complete(SYSTEM, user)));
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (Object.keys(fresh).length) {
    await DOC().set(
      {
        codes: Object.fromEntries(
          Object.entries(fresh).map(([k, category]) => [k, { category, model: client.label }])
        ),
        updated_at: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  const all = { ...existing, ...fresh };
  return {
    codedNow: Object.keys(fresh).length,
    coded: written.filter((a) => all[a.key]).length,
    written: written.length,
    model: client.label,
    errors,
  };
}
