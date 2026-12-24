"use client";

import { useEffect, useRef, useState } from "react";
import { ReaderIcon } from "@radix-ui/react-icons";
import MathDisplay from "@/components/math-display";
import { GLOSSARY } from "@/lib/glossary";
import { logEvent } from "@/lib/logger";

/**
 * A book icon fixed to the top-right corner: opens the definitions in
 * lib/glossary (the critical point) in a pop-up, at any time. Each opening and
 * closing is logged (definition_opened / definition_closed, with the seconds it
 * stayed open and how it was closed), so we can see who looks things up, when,
 * and for how long.
 */
export default function DefinitionButton({ scenarioId }: { scenarioId?: string | number }) {
  const [open, setOpen] = useState(false);
  // When (and on which page) the pop-up was opened; null while it is closed.
  const opened = useRef<{ at: number; path: string } | null>(null);
  const scenario = scenarioId ?? "instruction";

  const show = () => {
    if (opened.current) return;
    const path = typeof window !== "undefined" ? window.location.pathname : "";
    opened.current = { at: Date.now(), path };
    setOpen(true);
    logEvent("definition_opened", scenario, {
      terms: GLOSSARY.map((g) => g.term),
      path,
    });
  };

  /** how: "close_button" | "outside_click" | "escape" | "left_page". */
  const logClosed = (how: string) => {
    const was = opened.current;
    if (!was) return;
    opened.current = null;
    logEvent("definition_closed", scenario, {
      seconds: Math.round((Date.now() - was.at) / 100) / 10,
      how,
      path: was.path,
    });
  };
  const hide = (how: string) => {
    logClosed(how);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide("escape");
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Still open when the participant leaves the instruction pages: count it as closed.
  useEffect(() => () => logClosed("left_page"), []); // eslint-disable-line react-hooks/exhaustive-deps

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
          onClick={() => hide("outside_click")}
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
                onClick={() => hide("close_button")}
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
