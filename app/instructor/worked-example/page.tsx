"use client";

import { useState } from "react";
import AppHeader from "@/components/app-header";
import WorkedExampleDemo, {
  type WrongChoiceMode,
} from "@/components/instructor/worked-example-demo";
import { WORKED_EXAMPLE } from "@/lib/tutorial/worked-example";

/**
 * Instructor demo of the professor's worked example (Apply Rubric tutorial).
 * Not part of the participant flow, and nothing here is logged. The wording
 * lives in lib/tutorial/worked-example.ts.
 */
export default function WorkedExamplePage() {
  const [mode, setMode] = useState<WrongChoiceMode>("hint");
  // Remounting the demo restarts it when the mode changes.
  const [run, setRun] = useState(0);

  return (
    <main className="flex min-h-screen flex-col bg-stone-100">
      <AppHeader />
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
          Instructor workspace · demo
        </p>
        <h1 className="mt-2 text-3xl font-bold text-stone-800">
          Worked example: grading with the professor
        </h1>
        <p className="mt-2 max-w-3xl text-base leading-6 text-stone-500">
          A proposed tutorial before Alex on the Apply Rubric step: a short,
          scripted click-through where Prof. Phoenix grades the first two steps
          of an answer with the participant — one error up front, correct logic
          after it. Not shown to participants yet; nothing on this page is
          recorded.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-stone-400">
            Wrong choices
          </span>
          {(
            [
              ["hint", "Allowed, with a hint"],
              ["disabled", "Not clickable"],
            ] as [WrongChoiceMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setMode(key);
                setRun((r) => r + 1);
              }}
              className={`rounded-lg border-2 px-3 py-1.5 text-sm font-semibold transition-colors ${
                mode === key
                  ? "border-lime-600 bg-lime-50 text-lime-800"
                  : "border-stone-200 bg-white text-stone-600 hover:border-stone-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-6">
          <WorkedExampleDemo key={`${mode}-${run}`} example={WORKED_EXAMPLE} wrongChoices={mode} />
        </div>
      </div>
    </main>
  );
}
