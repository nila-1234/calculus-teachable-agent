"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowRightIcon,
  CheckCircledIcon,
  CheckIcon,
  Cross2Icon,
  CrossCircledIcon,
} from "@radix-ui/react-icons";
import Button from "@/components/button";
import MathDisplay from "@/components/math-display";
import type { WorkedBeat, WorkedExample } from "@/lib/tutorial/worked-example";
import { logEvent } from "@/lib/logger";



/**
 * The professor's worked-example click-through (see lib/tutorial/worked-example).
 * Scripted: each beat is a professor line, then one action from the participant
 * (pick the criterion for a step, or mark it Pass / Fail) with fixed feedback.
 * Every start, choice and finish is logged (worked_example_* events), so
 * engagement can be analysed once it is in the study. On instructor pages
 * logEvent drops everything, so the demo itself records nothing.
 */

/** A chat line: the professor's talk, or a system note (what to do / right / wrong). */
type Turn =
  | { who: "professor"; text: string }
  | { who: "system"; text: string; tone: "info" | "ok" | "err" };

/** The opening lines of a beat: the professor's talk (if any), then the instruction. */
const beatTurns = (beat: WorkedBeat): Turn[] => [
  ...(beat.professor ? [{ who: "professor" as const, text: beat.professor }] : []),
  { who: "system" as const, text: beat.instruction, tone: "info" as const },
];

/** Every option can be clicked; a wrong pick gets the professor's hint and a retry. */
export default function WorkedExampleDemo({
  example,
  logScenario = "worked-example",
  onFinish,
}: {
  example: WorkedExample;
  /** Scenario id the events are filed under (the scenario's id in the study). */
  logScenario?: string | number;
  /** In the study: continue to grading. Without it (instructor preview), Restart. */
  onFinish?: () => void;
}) {
  const LOG_SCENARIO = logScenario;
  const { beats, steps, criteria } = example;
  const [beatIndex, setBeatIndex] = useState(0);
  // Whether the current beat's action has been done (correctly).
  const [beatDone, setBeatDone] = useState(beats[0]?.kind === "say");
  const [placed, setPlaced] = useState<Record<number, string>>({});
  const [marked, setMarked] = useState<Record<number, "pass" | "fail">>({});
  // System feedback under each step (like the grading page's inline notes).
  const [notes, setNotes] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [turns, setTurns] = useState<Turn[]>(beats[0] ? beatTurns(beats[0]) : []);

  useEffect(() => {
    logEvent("worked_example_started", LOG_SCENARIO, { student: example.studentName });
  }, [example.studentName, LOG_SCENARIO]);

  // Keep the newest message in view, like a chat.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [turns]);

  const finished = beatIndex >= beats.length;
  const beat: WorkedBeat | undefined = beats[beatIndex];
  const activeStep = beat && beat.kind !== "say" ? beat.step : beat?.step;


  const next = () => {
    const i = beatIndex + 1;
    setBeatIndex(i);
    if (i < beats.length) {
      setBeatDone(beats[i].kind === "say");
      setTurns((t) => [...t, ...beatTurns(beats[i])]);
    } else {
      setTurns((t) => [
        ...t,
        { who: "professor", text: example.outro },
        {
          who: "system",
          text: onFinish ? example.finishInstruction : "Click Restart to go through it again.",
          tone: "info",
        },
      ]);
      logEvent("worked_example_completed", LOG_SCENARIO, { student: example.studentName });
    }
  };

  /** The professor's explanation or hint, then the system note (in the chat and under the step). */
  const feedback = (step: number, ok: boolean, note: string, say?: string) => {
    setNotes((n) => ({ ...n, [step]: { ok, text: note } }));
    // As in the grading chat: the professor speaks first, then the system note.
    setTurns((t) => [
      ...t,
      ...(say ? [{ who: "professor" as const, text: say }] : []),
      { who: "system", text: note, tone: ok ? "ok" : "err" },
    ]);
  };

  const choose = (step: number, criterionId: string) => {
    if (!beat || beat.kind !== "place" || beat.step !== step || beatDone) return;
    const ok = criterionId === steps[step].criterionId;
    logEvent("worked_example_action", LOG_SCENARIO, {
      beat: beatIndex,
      action: "place",
      step: step + 1,
      choice: criterionId,
      expected: steps[step].criterionId,
      correct: ok,
    });
    feedback(step, ok, ok ? beat.correct : example.wrongPlace, ok ? beat.explain : beat.hint);
    if (ok) {
      setPlaced((p) => ({ ...p, [step]: criterionId }));
      setBeatDone(true);
    }
  };

  const mark = (step: number, status: "pass" | "fail") => {
    if (!beat || beat.kind !== "mark" || beat.step !== step || beatDone) return;
    const ok = status === steps[step].status;
    logEvent("worked_example_action", LOG_SCENARIO, {
      beat: beatIndex,
      action: "mark",
      step: step + 1,
      choice: status,
      expected: steps[step].status,
      correct: ok,
    });
    feedback(step, ok, ok ? beat.correct : example.wrongMark, ok ? beat.explain : beat.hint);
    if (ok) {
      setMarked((m) => ({ ...m, [step]: status }));
      setBeatDone(true);
    }
  };

  const restart = () => {
    logEvent("worked_example_started", LOG_SCENARIO, { student: example.studentName, restart: true });
    setBeatIndex(0);
    setBeatDone(beats[0]?.kind === "say");
    setPlaced({});
    setMarked({});
    setNotes({});
    setTurns(beats[0] ? beatTurns(beats[0]) : []);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {/* The student's answer, one card per step */}
      <div className="rounded-2xl border-2 border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-bold text-stone-800">{example.studentName}</h3>
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
            Worked example
          </span>
        </div>
        <p className="mt-1 text-sm leading-6 text-stone-500">{example.intro}</p>
        <div className="mt-3 rounded-xl bg-stone-50 p-3 text-sm text-stone-700">
          <MathDisplay text={example.question} className="text-sm text-stone-700" />
        </div>

        <ol className="mt-4 space-y-3">
          {steps.map((s, i) => {
            const isActive = !finished && activeStep === i;
            const canPlace = isActive && beat?.kind === "place" && !beatDone;
            const canMark = isActive && beat?.kind === "mark" && !beatDone;
            const placedId = placed[i];
            const status = marked[i];
            return (
              <li
                key={i}
                className={`rounded-xl border-2 p-3 transition-colors ${
                  isActive ? "border-lime-500 bg-lime-50/40" : "border-stone-100"
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-bold text-stone-600">
                    {i + 1}
                  </span>
                  <MathDisplay text={s.text} className="text-base text-stone-800" />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 pl-9">
                  <select
                    aria-label={`Criterion for step ${i + 1}`}
                    value={placedId ?? ""}
                    disabled={!canPlace}
                    onChange={(e) => e.target.value && choose(i, e.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-lg border-2 border-stone-200 bg-white px-2 text-sm text-stone-700 disabled:bg-stone-50 disabled:text-stone-500"
                  >
                    <option value="">Which criterion does this step show?</option>
                    {criteria.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label.replace(/\\\(|\\\)/g, "")}
                      </option>
                    ))}
                  </select>
                  {(["pass", "fail"] as const).map((st) => {
                    const chosen = status === st;
                    const blocked = !canMark;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={blocked && !chosen}
                        onClick={() => mark(i, st)}
                        className={`inline-flex h-9 items-center gap-1 rounded-lg border-2 px-3 text-xs font-bold transition-colors disabled:cursor-not-allowed ${
                          chosen
                            ? st === "pass"
                              ? "border-green-600 bg-green-50 text-green-700"
                              : "border-red-600 bg-red-50 text-red-700"
                            : "border-stone-200 bg-white text-stone-500 enabled:hover:border-stone-400 disabled:opacity-50"
                        }`}
                      >
                        {st === "pass" ? <CheckIcon /> : <Cross2Icon />}
                        {st === "pass" ? "Pass" : "Fail"}
                      </button>
                    );
                  })}
                </div>

                {/* System feedback, as on the grading page (not the professor). */}
                {notes[i] && (
                  <div className="mt-2.5 ml-9 flex items-center gap-1.5 border-t border-stone-200 pt-2.5 text-xs text-stone-600">
                    {notes[i].ok ? (
                      <CheckIcon className="shrink-0 text-green-700" />
                    ) : (
                      <Cross2Icon className="shrink-0 text-red-700" />
                    )}
                    {/* The confirmation only — what to do next is said in the chat. */}
                    <span className="font-semibold">
                      {notes[i].text.replace(/\s*(Click|Choose|Try) .*$/, "")}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* The professor's side: the same look as the grading page's discussion panel
          (components/discussion-panel) — header, a name above every message,
          professor in blue. Short right/wrong feedback is the system's, shown
          under the step; the participant's clicks are not chat messages. */}
      <div className="flex max-h-[34rem] flex-col self-start overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:sticky lg:top-4">
        <div className="border-b border-stone-200 px-5 py-4">
          <span className="text-xs font-bold uppercase tracking-wider text-sky-600">
            Discussion
          </span>
          <h3 className="text-base font-bold text-stone-800">{example.professorName}</h3>
          <div className="mt-0.5 text-xs text-stone-500">
            Worked example · {example.studentName}&apos;s answer
          </div>
        </div>

        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {turns.map((t, i) =>
            t.who === "professor" ? (
              <div key={i} className="flex flex-col items-start">
                <span className="mb-1 px-1 text-[11px] font-semibold text-stone-500">
                  {example.professorName}
                </span>
                <div className="max-w-[85%] rounded-xl rounded-tl-none bg-sky-50 px-3.5 py-2.5 text-sm leading-6 text-sky-900">
                  <MathDisplay text={t.text} emphasis />
                </div>
              </div>
            ) : (
              // System note, styled like the grading chat's "Placement confirmed…" line.
              <div
                key={i}
                className={`flex items-start gap-1.5 px-1 text-xs font-medium ${
                  t.tone === "ok"
                    ? "text-green-700"
                    : t.tone === "err"
                      ? "text-red-700"
                      : "text-stone-500"
                }`}
              >
                {t.tone === "ok" ? (
                  <CheckCircledIcon className="mt-0.5 shrink-0" />
                ) : t.tone === "err" ? (
                  <CrossCircledIcon className="mt-0.5 shrink-0" />
                ) : (
                  <ArrowRightIcon className="mt-0.5 shrink-0" />
                )}
                <span>{t.text}</span>
              </div>
            )
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-stone-200 p-3">
          {finished ? (
            onFinish ? (
              <Button onClick={onFinish}>Continue to grading</Button>
            ) : (
              <Button onClick={restart} variant="secondary">
                Restart
              </Button>
            )
          ) : (
            <Button onClick={next} disabled={!beatDone}>
              {beatIndex === beats.length - 1 ? "Finish" : "Next"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
