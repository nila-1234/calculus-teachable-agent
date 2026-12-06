"use client";

import { useState, type ReactNode } from "react";
import { CARD, Collapsible } from "@/components/instructor/study-dashboard";
import {
  CATEGORY_LABELS,
  type ExplanationCategory,
  type Step1Analysis,
  type Step1Attempt,
  type Step1Part,
} from "@/lib/tests/question-analysis";

/**
 * Agent arm, Step 1 ("Create the question"): how participants chose each part
 * of the question and what they wrote to explain the choice. Data from
 * lib/tests/question-analysis.ts; categories from the on-demand AI coding
 * (lib/tests/question-codes.ts, /api/step1-codes).
 */

const CATEGORIES: ExplanationCategory[] = ["reasoning", "restates", "off-topic", "blank"];

const CATEGORY_TONE: Record<ExplanationCategory, string> = {
  reasoning: "bg-[#e6f0d8] text-[#3f5f12]",
  restates: "bg-[#f6ecd9] text-[#7a5410]",
  "off-topic": "bg-[#f1e3e3] text-[#8a2b2b]",
  blank: "bg-[#ecebe6] text-stone-700",
};

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const chars = (v: number | null) => (v == null ? "—" : `${Math.round(v)} chars`);

function CategoryPill({ category }: { category: ExplanationCategory | null }) {
  if (!category)
    return (
      <span className="whitespace-nowrap rounded-full border border-dashed border-[#c9c9c2] px-2.5 py-0.5 text-[12px] text-[#6b6b63]">
        Not coded yet
      </span>
    );
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium ${CATEGORY_TONE[category]}`}>
      {CATEGORY_LABELS[category]}
    </span>
  );
}

function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div>
      <p className="text-[12px] text-[#5e5e57]">{label}</p>
      <p className="mt-0.5 text-[17px] font-semibold text-stone-900">{value}</p>
      {note && <p className="text-[12px] text-[#6b6b63]">{note}</p>}
    </div>
  );
}

/** Accuracy, effort and categories for one part of the question. */
function PartCard({ part, attempts }: { part: Step1Part; attempts: Step1Attempt[] }) {
  const counts = CATEGORIES.map((c) => ({ c, n: attempts.filter((a) => a.category === c).length }));
  const coded = counts.reduce((s, x) => s + x.n, 0);
  return (
    <div className={`${CARD} p-5`}>
      <p className="text-[12px] font-semibold uppercase tracking-wider text-[#6b6b63]">Part {part.partId}</p>
      <p className="mt-1 text-[15px] font-semibold text-stone-900">{part.label}</p>

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Right on the first try" value={pct(part.firstTryCorrect)} note={`${part.participants} participants`} />
        <Stat label="Tries per person" value={part.meanTries == null ? "—" : part.meanTries.toFixed(1)} note="average" />
        <Stat label="Left blank" value={pct(part.blankShare)} note="of all tries" />
        <Stat label="Explanation length" value={chars(part.medianChars)} note="median, written ones" />
      </div>

      <div className="mt-4 grid gap-4 border-t border-[#ecece8] pt-4 md:grid-cols-2">
        <div>
          <p className="text-[13px] font-semibold text-stone-900">Most common wrong choices</p>
          {part.wrongChoices.length === 0 ? (
            <p className="mt-1 text-[13px] text-[#5e5e57]">No wrong choices.</p>
          ) : (
            <ul className="mt-1 space-y-0.5 text-[13px] text-stone-800">
              {part.wrongChoices.map((w) => (
                <li key={w.choiceId} className="flex justify-between gap-3">
                  <span className="font-mono">{w.choiceText}</span>
                  <span>{w.n}×</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[13px] text-[#5e5e57]">
            First-try explanations: {chars(part.medianCharsFirstRight)} when right,{" "}
            {chars(part.medianCharsFirstWrong)} when wrong (median).
          </p>
        </div>
        <div>
          <p className="text-[13px] font-semibold text-stone-900">
            Explanation quality{" "}
            <span className="font-normal text-[#5e5e57]">
              · {coded} of {attempts.length} tries coded
            </span>
          </p>
          <div className="mt-2 space-y-1.5">
            {counts.map(({ c, n }) => (
              <div key={c} className="grid grid-cols-[150px_minmax(0,1fr)_28px] items-center gap-2 text-[13px]">
                <span className="text-stone-800">{CATEGORY_LABELS[c]}</span>
                <div className="h-2.5 rounded bg-[#f1f1ee]">
                  <div
                    className="h-2.5 rounded bg-lime-600"
                    style={{ width: `${coded ? (n / coded) * 100 : 0}%` }}
                  />
                </div>
                <span className="text-right text-stone-900">{n}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Every explanation for one part, grouped by the option chosen. */
function ExplanationBrowser({ part, attempts }: { part: Step1Part; attempts: Step1Attempt[] }) {
  const [open, setOpen] = useState(false);
  const groups = part.choices
    .map((choice) => ({ choice, list: attempts.filter((a) => a.choiceId === choice.choiceId) }))
    .filter((g) => g.list.length > 0);
  return (
    <Collapsible
      id={`step1-browser-${part.partId}`}
      title={`Part ${part.partId}: every explanation, by choice`}
      meta={`${attempts.length} ${attempts.length === 1 ? "try" : "tries"}`}
      open={open}
      onToggle={() => setOpen((o) => !o)}
    >
      {groups.length === 0 ? (
        <p className="pt-4 text-sm text-[#5e5e57]">No tries yet.</p>
      ) : (
        <div className="space-y-5 pt-4">
          {groups.map(({ choice, list }) => (
            <div key={choice.choiceId}>
              <p className="text-[14px] font-semibold text-stone-900">
                <span className={choice.correct ? "text-lime-700" : "text-[#8a2b2b]"}>
                  {choice.correct ? "✓ Right" : "✗ Wrong"}
                </span>{" "}
                · <span className="font-mono">{choice.choiceText}</span>{" "}
                <span className="font-normal text-[#5e5e57]">· {list.length}</span>
              </p>
              <ul className="mt-2 divide-y divide-[#ecece8] rounded-lg border border-[#ecece8]">
                {list.map((a) => (
                  <li key={`${a.subjectId}-${a.attempt}`} className="px-4 py-3 text-[13px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-stone-900">{a.subjectId}</span>
                      <span className="text-[#6b6b63]">try {a.attempt}</span>
                      <CategoryPill category={a.category} />
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-stone-800">
                      {a.explanation || <span className="italic text-[#6b6b63]">(no explanation)</span>}
                    </p>
                    {a.feedback && (
                      <p className="mt-1.5 border-l-2 border-[#e1e1dc] pl-3 text-[12px] text-[#5e5e57]">
                        AI feedback: {a.feedback}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Collapsible>
  );
}

export function Step1Section({
  step1,
  codeUrl,
  csvHref,
  onCoded,
}: {
  step1: Step1Analysis;
  /** POST here to AI-code the explanations not coded yet. */
  codeUrl: string;
  csvHref: string;
  /** Reload the dashboard after coding, to show the new codes. */
  onCoded: () => void;
}) {
  const [coding, setCoding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const uncoded = step1.attempts.filter((a) => !a.category).length;

  const code = async () => {
    setCoding(true);
    setMessage(null);
    try {
      const res = await fetch(codeUrl, { method: "POST" });
      const body = (await res.json()) as { codedNow?: number; errors?: string[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setMessage(
        `Coded ${body.codedNow ?? 0} explanation${body.codedNow === 1 ? "" : "s"}.${
          body.errors?.length ? ` Some batches failed: ${body.errors[0]}` : ""
        }`
      );
      onCoded();
    } catch (err) {
      setMessage(`Coding failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCoding(false);
    }
  };

  return (
    <>
      <p className="mt-1 text-sm text-[#5e5e57]">
        Step 1 of the agent arm: participants complete the question by choosing an option for each part,
        explain their choice, get AI feedback, and try again until the choice is right. Completers only (
        {step1.participants} {step1.participants === 1 ? "participant" : "participants"}).
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void code()}
          disabled={coding || uncoded === 0}
          className="rounded-lg bg-lime-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-lime-700 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500"
        >
          {coding ? "Coding…" : uncoded === 0 ? "All explanations coded" : `Code explanations (${uncoded} not coded yet)`}
        </button>
        <a
          href={csvHref}
          download
          className="text-sm font-medium text-lime-700 underline underline-offset-2 hover:text-lime-800"
        >
          Download explanations (CSV)
        </a>
        {message && <span className="text-sm text-[#5e5e57]">{message}</span>}
      </div>
      <p className="mt-2 text-[12px] text-[#6b6b63]">
        Coding sorts each written explanation into real reasoning, restates the choice, or off-topic/unclear (blank
        ones need no AI). It runs only when you click, codes each explanation once, and keeps the result.
      </p>

      <h3 id="step1-parts" className="mt-8 scroll-mt-6 text-lg font-semibold text-stone-900">
        By part
      </h3>
      {step1.attempts.length === 0 ? (
        <p className="mt-3 text-sm text-[#5e5e57]">No Step 1 answers yet.</p>
      ) : (
        <div className="mt-3 space-y-4">
          {step1.parts.map((part) => (
            <PartCard key={part.partId} part={part} attempts={step1.attempts.filter((a) => a.partId === part.partId)} />
          ))}
        </div>
      )}

      <h3 id="step1-explanations" className="mt-8 scroll-mt-6 text-lg font-semibold text-stone-900">
        What they wrote
      </h3>
      <p className="mt-0.5 text-sm text-[#5e5e57]">
        Every explanation side by side, grouped by the option chosen, with its category and the AI&rsquo;s feedback.
      </p>
      <div className="mt-3 space-y-3">
        {step1.parts.map((part) => (
          <ExplanationBrowser
            key={part.partId}
            part={part}
            attempts={step1.attempts.filter((a) => a.partId === part.partId)}
          />
        ))}
      </div>
    </>
  );
}
