import { FieldValue } from "firebase-admin/firestore";
import getFirestore from "@/lib/firestore";
import { resolveGraderClient } from "./grading-model";
import type { ExplanationCategory } from "./question-analysis";

/**
 * AI coding of the agent arm's written explanations (decided 2026-12-06), in
 * Step 1 (why they chose an option) and Step 3 (why they graded the AI
 * student's work the way they did, when the tutor asked). Each written
 * explanation goes into one category —
 *
 *   reasoning  · gives a reason (right or wrong)
 *   restates   · repeats or asserts the choice, no reason
 *   off-topic  · unrelated, unclear, or not an explanation ("idk", "ok")
 *
 * Blank explanations are "blank" without asking the AI.
 *
 * Run on demand (the dashboard's "Code explanations" button), never on page
 * load. Results are kept in one document per step, keyed by each
 * explanation's text-dependent key, so each one is coded once.
 */

export type CodeStep = "step1" | "chat";

/** One written explanation to code: its cache key and what to show the coder. */
export type CodeItem = { key: string; context: Record<string, string>; explanation: string };

const DOC_IDS: Record<CodeStep, string> = {
  step1: "step1_explanation_codes",
  chat: "chat_explanation_codes",
};
const doc = (step: CodeStep) => getFirestore().collection("analysis_meta").doc(DOC_IDS[step]);
const BATCH = 25;
const CODED: ExplanationCategory[] = ["reasoning", "restates", "off-topic"];

export async function readCodes(step: CodeStep): Promise<Record<string, ExplanationCategory>> {
  try {
    const snap = await doc(step).get();
    const codes = (snap.data()?.codes ?? {}) as Record<string, { category?: string }>;
    return Object.fromEntries(
      Object.entries(codes)
        .filter(([, v]) => CODED.includes(v?.category as ExplanationCategory))
        .map(([k, v]) => [k, v.category as ExplanationCategory])
    );
  } catch (err) {
    console.error(`Could not read ${step} explanation codes:`, err);
    return {};
  }
}

const TASKS: Record<CodeStep, string> = {
  step1:
    "Participants saw a calculus optimization scenario (a rectangular storage area with a fencing constraint) and completed a question by choosing an option, then wrote why they chose it.",
  chat:
    "Participants acted as a teaching assistant grading an AI student's worked solution to a calculus optimization problem against rubric criteria: they placed each criterion on a step of the solution and marked it pass or fail. When the tutor asked them to explain a decision, they wrote a reply.",
};

const systemFor = (step: CodeStep) => `You code short written explanations from a research study.

${TASKS[step]}

Put each explanation in exactly one category:
- "reasoning": gives a reason for the decision — why it fits the problem (a constraint, a definition, a calculation, what the solution or criterion shows). Counts even if the decision or reasoning is wrong.
- "restates": repeats, paraphrases or simply asserts the decision ("because it is the area function", "it's correct", "it meets the criterion") without a reason.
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
  step: CodeStep,
  items: CodeItem[]
): Promise<{ codedNow: number; coded: number; written: number; model: string; errors: string[] }> {
  const existing = await readCodes(step);
  const written = items.filter((a) => a.explanation.trim());
  const todo = written.filter((a) => !existing[a.key]);
  const fresh: Record<string, ExplanationCategory> = {};
  const errors: string[] = [];
  let model = "";

  if (todo.length) {
    const client = resolveGraderClient();
    model = client.label;
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const user = JSON.stringify(
        batch.map((a) => ({ id: a.key, ...a.context, explanation: a.explanation.slice(0, 1500) }))
      );
      try {
        Object.assign(fresh, parseCodes(await client.complete(systemFor(step), user)));
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  if (Object.keys(fresh).length) {
    await doc(step).set(
      {
        codes: Object.fromEntries(Object.entries(fresh).map(([k, category]) => [k, { category, model }])),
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
    model,
    errors,
  };
}
