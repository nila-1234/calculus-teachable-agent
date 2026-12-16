"use client";

import { useEffect, useState } from "react";
import { ReaderIcon } from "@radix-ui/react-icons";
import MathDisplay from "@/components/math-display";
import { GLOSSARY } from "@/lib/glossary";
import { logEvent } from "@/lib/logger";

/**
 * A book icon fixed to the top-right corner: opens the definitions in
 * lib/glossary (the critical point) in a pop-up, at any time. Each opening is
 * logged, so we can see who looks things up and when.
 */
export default function DefinitionButton({ scenarioId }: { scenarioId?: string | number }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const show = () => {
    setOpen(true);
    logEvent("definition_opened", scenarioId ?? "instruction", {
      terms: GLOSSARY.map((g) => g.term),
      path: typeof window !== "undefined" ? window.location.pathname : "",
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-label="Open definitions"
        title="Definitions"
        className="fixed right-4 top-20 z-40 flex h-11 items-center justify-center gap-2 rounded-full border-2 border-stone-200 bg-white px-4 text-sm font-semibold text-lime-700 shadow-md transition-colors hover:border-lime-600 hover:bg-lime-50"
      >
        <ReaderIcon width={20} height={20} />
        Definitions
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-end bg-stone-900/30 p-4 pt-20"
          onClick={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Definitions"
            className="w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-lime-700">
                <ReaderIcon /> Definitions
              </span>
            </div>
            <div className="mt-2 space-y-4">
              {GLOSSARY.map((g) => (
                <div key={g.term}>
                  <h3 className="text-base font-bold text-stone-800">{g.term}</h3>
                  <MathDisplay
                    text={g.definition}
                    emphasis
                    className="mt-1 text-sm leading-6 text-stone-700"
                  />
                  {g.note && (
                    <MathDisplay
                      text={g.note}
                      emphasis
                      className="mt-2 rounded-xl bg-stone-50 p-3 text-sm leading-6 text-stone-600"
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border-2 border-stone-200 bg-white px-4 py-1.5 text-sm font-semibold text-stone-600 transition-colors hover:border-stone-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
