"use client";

import { useSyncExternalStore } from "react";
import AppHeader from "@/components/app-header";
import CompletionCode from "@/components/completion-code";
import { SCREEN_OUT_CODE, getProlificPid, prolificSubmissionUrl } from "@/lib/prolific";
import { isPreviewActive } from "@/lib/preview";

const subscribeNothing = () => () => {};

/** Real Prolific participants need the code; preview shows it for review. */
function readShowCode(): boolean {
  return Boolean(getProlificPid()) || isPreviewActive();
}

/**
 * The dead end for a participant whose study stops early. Two pages use it:
 *
 *  - /not-eligible: screened out at the screening questions, before consent.
 *  - /study-ended:  stopped after the pre-test (lib/tests/pretest-gate.ts).
 *
 * There is no way forward from here by design. The wording is short and warm,
 * and never says why: it does not read as a verdict on the person.
 *
 * Both use the same Prolific screen-out code (one screen-out code per study on
 * Prolific, paid at the reduced rate). Anyone recruited directly has nothing to
 * submit and sees only the thank-you. The code lives in the URL / localStorage,
 * so it is read client-side via useSyncExternalStore (server snapshot false) to
 * avoid a hydration mismatch.
 */
export default function ScreenOutPage({
  title,
  message,
}: {
  title: string;
  /** Shown to Prolific participants, above the code. */
  message: string;
}) {
  const showCode = useSyncExternalStore(subscribeNothing, readShowCode, () => false);

  return (
    <main className="flex min-h-screen flex-col bg-stone-100">
      <AppHeader />

      <div className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 py-16 sm:px-6">
        <div className="w-full rounded-2xl border-2 border-stone-200 bg-white p-10 text-center shadow-sm">
          <h1 className="text-2xl font-bold text-stone-800">{title}</h1>

          <p className="mt-4 text-base leading-7 text-stone-600">
            {showCode ? message : "You may now close this page."}
          </p>

          {showCode && (
            <div className="mx-auto mt-2 max-w-md">
              <CompletionCode
                code={SCREEN_OUT_CODE}
                label="Your screen-out code"
                envVar="NEXT_PUBLIC_PROLIFIC_SCREEN_OUT_CODE"
                submitUrl={prolificSubmissionUrl(SCREEN_OUT_CODE)}
              />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
