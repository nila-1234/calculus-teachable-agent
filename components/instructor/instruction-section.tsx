"use client";

import { Fragment, useState, type ReactNode } from "react";
import {
  ARMS,
  CARD,
  ChatLogsSection,
  Collapsible,
  fmtDuration,
  type ChatData,
  type TranscriptPerson,
} from "@/components/instructor/study-dashboard";
import { ChartCard, Swatch } from "@/components/instructor/dashboard-ui";
import {
  CATEGORY_LABELS,
  plainMath,
  type ExplanationCategory,
  type Step1Attempt,
} from "@/lib/tests/question-analysis";
import type {
  ChatExplanation,
  InstructionAnalysis,
  LessonQuestionRow,
} from "@/lib/tests/instruction-analysis";

/**
 * The Instruction section: what each arm did during instruction (completers).
 * Layout decided 2026-12-06 — an at-a-glance comparison, then the agent arm
 * (Steps 1–3) and the control arm (lessons), each a few headline numbers and
 * one row per question, with detail collapsed. Data: lib/tests/instruction-analysis.ts.
 */

const CATEGORIES: ExplanationCategory[] = ["reasoning", "restates", "off-topic", "blank"];
const CATEGORY_FILL: Record<ExplanationCategory, string> = {
  reasoning: "#5f8f1f",
  restates: "#c8a24a",
  "off-topic": "#b65c5c",
  blank: "#c9c9c2",
};
const CATEGORY_TONE: Record<ExplanationCategory, string> = {
  reasoning: "bg-[#e6f0d8] text-[#3f5f12]",
  restates: "bg-[#f6ecd9] text-[#7a5410]",
  "off-topic": "bg-[#f1e3e3] text-[#8a2b2b]",
  blank: "bg-[#ecebe6] text-stone-700",
};

const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const mins = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1)} min`);
const TH = "px-3 py-2.5 font-semibold";
const TD = "px-3 py-2.5";

/* ------------------------------------------------------------------ bits -- */

function Tile({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className={`${CARD} p-4`}>
      <p className="text-[12px] text-[#5e5e57]">{label}</p>
      <p className="mt-1 text-[22px] font-bold leading-none text-stone-900">{value}</p>
      {note && <p className="mt-1 text-[12px] text-[#6b6b63]">{note}</p>}
    </div>
  );
}

/**
 * Median time in instruction as one bar, split into its parts (each drawn at
 * that part's own median). Medians don't add up, so the bar spans the larger
 * of the total and the parts' sum; any rest of the total is grey "other".
 */
function TimeBar({
  arm,
  total,
  parts,
  otherLabel,
}: {
  arm: "agent" | "lesson";
  total: number | null;
  parts: { label: string; minutes: number | null }[];
  otherLabel: string;
}) {
  const meta = ARMS.find((a) => a.key === arm)!;
  const known = parts.filter((p): p is { label: string; minutes: number } => p.minutes != null && p.minutes > 0);
  const sum = known.reduce((s, p) => s + p.minutes, 0);
  const span = Math.max(total ?? 0, sum);
  if (!span) return <p className="mt-4 text-sm text-[#5e5e57]">No timing yet.</p>;
  const other = total != null && total > sum ? total - sum : 0;
  // Shades of the arm's colour, darkest first.
  const shade = (i: number) => `color-mix(in srgb, ${meta.color} ${100 - i * 28}%, white)`;
  const segments = [
    ...known.map((p, i) => ({ label: p.label, minutes: p.minutes, color: shade(i) })),
    ...(other > 0.05 ? [{ label: otherLabel, minutes: other, color: "#d9d9d3" }] : []),
  ];
  return (
    <div className={`${CARD} mt-4 p-5`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] text-[#5e5e57]">Time in instruction (median)</p>
        <p className="text-[22px] font-bold leading-none text-stone-900">{mins(total)}</p>
      </div>
      <div className="mt-3 flex h-8 overflow-hidden rounded-md">
        {segments.map((seg) => (
          <div
            key={seg.label}
            title={`${seg.label}: ${mins(seg.minutes)}`}
            className="flex items-center justify-center overflow-hidden whitespace-nowrap text-[12px] font-semibold text-stone-900"
            style={{ width: `${(seg.minutes / span) * 100}%`, background: seg.color }}
          >
            {seg.minutes / span > 0.12 ? mins(seg.minutes) : ""}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-[#5e5e57]">
        {segments.map((seg) => (
          <span key={seg.label} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: seg.color }} />
            {seg.label} <span className="font-semibold text-stone-900">{mins(seg.minutes)}</span>
          </span>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-[#6b6b63]">
        Each part is its own median, so the parts don&rsquo;t add up exactly to the total.
      </p>
    </div>
  );
}

/** One arm: its heading, then everything in it indented behind a bar in the arm's colour. */
function ArmBlock({ id, arm, title, n, children }: { id: string; arm: "agent" | "lesson"; title: string; n: number; children?: ReactNode }) {
  const meta = ARMS.find((a) => a.key === arm)!;
  return (
    <div className="mt-12">
      <h3 id={id} className="flex scroll-mt-6 items-center gap-2 text-xl font-semibold text-stone-900">
        <span className="h-3 w-3 rounded-[3px]" style={{ background: meta.color }} />
        {title} <span className="text-base font-normal text-[#5e5e57]">· {n} {n === 1 ? "completer" : "completers"}</span>
      </h3>
      <div className="mt-1 border-l-[3px] pl-5 sm:pl-7" style={{ borderColor: meta.tint }}>
        {children}
      </div>
    </div>
  );
}

function StepHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div id={id} className="mt-8 scroll-mt-6">
      <h4 className="text-lg font-semibold text-stone-900">{title}</h4>
      {children && <p className="mt-0.5 text-sm text-[#5e5e57]">{children}</p>}
    </div>
  );
}

/** Explanation quality as one stacked bar, with counts on hover. */
function QualityBar({ categories }: { categories: (ExplanationCategory | null)[] }) {
  const coded = categories.filter((c): c is ExplanationCategory => c != null);
  const uncoded = categories.length - coded.length;
  if (!categories.length) return <span className="text-[#b9b9b2]">—</span>;
  return (
    <div className="min-w-[140px]">
      <div className="flex h-2.5 overflow-hidden rounded bg-[#f1f1ee]">
        {CATEGORIES.map((c) => {
          const n = coded.filter((x) => x === c).length;
          return n ? (
            <div
              key={c}
              title={`${CATEGORY_LABELS[c]}: ${n}`}
              style={{ width: `${(n / categories.length) * 100}%`, background: CATEGORY_FILL[c] }}
            />
          ) : null;
        })}
      </div>
      <p className="mt-1 text-[11px] text-[#6b6b63]">
        {coded.length ? `${pct(coded.filter((c) => c === "reasoning").length / coded.length)} real reasoning` : ""}
        {uncoded ? `${coded.length ? " · " : ""}${uncoded} not coded` : ""}
      </p>
    </div>
  );
}

function QualityLegend() {
  return (
    <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-[#5e5e57]">
      {CATEGORIES.map((c) => (
        <span key={c} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: CATEGORY_FILL[c] }} />
          {CATEGORY_LABELS[c]}
        </span>
      ))}
    </div>
  );
}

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

/* --------------------------------------------------------- at a glance -- */

/**
 * At a glance (2026-12-07 mockup): median instruction time as one bar per arm,
 * then each arm's experience — right on the first try, and the closest thing
 * to "help used" on each side.
 */
function Glance({ g, n }: { g: InstructionAnalysis["glance"]; n: Record<"agent" | "lesson", number> }) {
  const time = { agent: g.agent.minutes, lesson: g.control.minutes };
  const most = Math.max(0, ...Object.values(time).map((v) => v ?? 0));
  const exp = {
    agent: { first: g.agent.rightFirst, help: g.agent.helpUsed, helpLabel: "Answer revealed", helpNote: "of Step 3 grading decisions where the tutor showed the answer" },
    lesson: { first: g.control.rightFirst, help: g.control.helpUsed, helpLabel: "Hints opened", helpNote: "of lesson questions with a hint opened" },
  } as const;
  return (
    <div className="mt-4 space-y-4">
      <ChartCard title="Instruction duration" subtitle="Median minutes in instruction, completers only.">
        <div className="space-y-2.5">
          {ARMS.map((a) => {
            const m = time[a.key];
            return (
              <div key={a.key} className="grid grid-cols-[72px_minmax(0,1fr)_72px] items-center gap-3">
                <span className="text-sm text-[#202124]">{a.label}</span>
                <div className="h-2.5 rounded-full bg-[#EDEEF0]" aria-hidden>
                  {m != null && most > 0 && (
                    <div className="h-2.5 rounded-full" style={{ width: `${(m / most) * 100}%`, background: a.color }} />
                  )}
                </div>
                <span className="text-right text-sm font-semibold text-[#202124]">{mins(m)}</span>
              </div>
            );
          })}
        </div>
      </ChartCard>

      <div className="grid gap-4 md:grid-cols-2">
        {ARMS.map((a) => {
          const e = exp[a.key];
          return (
            <div key={a.key} className={`${CARD} p-5`}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-[#202124]">
                  <Swatch arm={a.key} />
                  {`${a.label} experience`}
                </span>
                <span className="text-sm text-[#5F6672]">{`n = ${n[a.key]}`}</span>
              </div>
              {n[a.key] === 0 ? (
                <p className="mt-4 text-sm text-[#5F6672]">No completers yet</p>
              ) : (
                <>
                  <div className="mt-4">
                    <p className="text-sm text-[#5F6672]">First-try correctness</p>
                    <p className="mt-0.5 text-[28px] font-semibold leading-tight text-[#202124]">{pct(e.first)}</p>
                  </div>
                  <div className="mt-4 border-t border-[#EDEEF0] pt-4">
                    <p className="text-sm text-[#5F6672]">{e.helpLabel}</p>
                    <p className="mt-0.5 text-[28px] font-semibold leading-tight text-[#202124]">{pct(e.help)}</p>
                    <p className="mt-0.5 text-[13px] text-[#5F6672]">{e.helpNote}</p>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[13px] leading-5 text-[#5F6672]">
        The arms practise different things, so compare these with care. <b className="font-semibold text-[#3C4043]">First-try correctness</b>:
        Agent counts Step 1 choices and Step 3 grading decisions; Control counts lesson questions.{" "}
        <b className="font-semibold text-[#3C4043]">Answer revealed</b> and <b className="font-semibold text-[#3C4043]">hints opened</b>{" "}
        are the closest match on each side. The agent tutor&rsquo;s questions aren&rsquo;t counted: they&rsquo;re automatic (after
        every wrong first try, and at random after some right ones).
      </p>
    </div>
  );
}

/* ------------------------------------------------------------ agent arm -- */

/** Every Step 1 try for one part, grouped by participant, tries in order. */
function Step1Explanations({ attempts }: { attempts: Step1Attempt[] }) {
  const people = [...new Set(attempts.map((a) => a.subjectId))];
  if (!people.length) return <p className="py-3 text-sm text-[#5e5e57]">No tries yet.</p>;
  return (
    <div className="space-y-3 py-3">
      {people.map((id) => {
        const tries = attempts.filter((a) => a.subjectId === id).sort((a, b) => a.attempt - b.attempt);
        return (
          <div key={id} className="rounded-lg border border-[#ecece8] bg-white">
            <p className="border-b border-[#ecece8] px-4 py-2 text-[13px]">
              <span className="font-mono font-semibold text-stone-900">{id}</span>{" "}
              <span className="text-[#6b6b63]">
                · {tries.length} {tries.length === 1 ? "try" : "tries"}
              </span>
            </p>
            <ol className="divide-y divide-[#ecece8]">
              {tries.map((a) => (
                <li key={a.attempt} className="grid grid-cols-[52px_minmax(0,1fr)] gap-3 px-4 py-2.5 text-[13px]">
                  <span className="pt-0.5 text-[#6b6b63]">Try {a.attempt}</span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={a.correct ? "text-lime-700" : "text-[#8a2b2b]"}>{a.correct ? "✓" : "✗"}</span>
                      <span className="font-mono text-stone-900">{a.choiceText}</span>
                      <CategoryPill category={a.category} />
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-stone-800">
                      {a.explanation || <span className="italic text-[#6b6b63]">(no explanation)</span>}
                    </p>
                    {a.feedback && (
                      <p className="mt-1 border-l-2 border-[#e1e1dc] pl-3 text-[12px] text-[#5e5e57]">AI feedback: {a.feedback}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </div>
  );
}

function Step1Table({ step1 }: { step1: InstructionAnalysis["agent"]["step1"] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className={`${CARD} mt-3 overflow-x-auto`}>
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead>
          <tr className="bg-[#fafaf8] text-[12px] text-[#5e5e57]">
            <th className="px-5 py-2.5 font-semibold">Part</th>
            <th className={TH}>Right on 1st try</th>
            <th className={TH}>Tries</th>
            <th className={TH}>Most common wrong choice</th>
            <th className={TH}>Explanation quality</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody>
          {step1.parts.map((part) => {
            const attempts = step1.attempts.filter((a) => a.partId === part.partId);
            const isOpen = open === part.partId;
            return (
              <Fragment key={part.partId}>
                <tr className="border-t border-[#ecece8] align-top">
                  <td className="px-5 py-2.5 text-stone-900">{part.label}</td>
                  <td className={`${TD} font-semibold text-stone-900`}>{pct(part.firstTryCorrect)}</td>
                  <td className={TD}>{part.meanTries == null ? "—" : part.meanTries.toFixed(1)}</td>
                  <td className={`${TD} font-mono text-[13px]`}>
                    {part.wrongChoices[0] ? `${part.wrongChoices[0].choiceText} (${part.wrongChoices[0].n}×)` : "—"}
                  </td>
                  <td className={TD}>
                    <QualityBar categories={attempts.map((a) => a.category)} />
                  </td>
                  <td className={TD}>
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? null : part.partId)}
                      className="whitespace-nowrap text-[13px] font-medium text-lime-700 hover:text-lime-800"
                    >
                      {isOpen ? "Hide" : `Explanations by person (${new Set(attempts.map((a) => a.subjectId)).size})`}
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="bg-[#fafaf8]">
                    <td colSpan={6} className="px-5">
                      <Step1Explanations attempts={attempts} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function RubricTable({ rubric }: { rubric: InstructionAnalysis["agent"]["rubric"] }) {
  return (
    <div className={`${CARD} mt-3 overflow-x-auto`}>
      <table className="w-full min-w-[560px] border-collapse text-left text-sm">
        <thead>
          <tr className="bg-[#fafaf8] text-[12px] text-[#5e5e57]">
            <th className="px-5 py-2.5 font-semibold">Criterion</th>
            <th className={TH}>Belongs in the rubric?</th>
            <th className={TH}>Decided right on 1st submit</th>
          </tr>
        </thead>
        <tbody>
          {[...rubric.rows]
            .sort((a, b) => (a.rightFirst ?? 1) - (b.rightFirst ?? 1))
            .map((r) => (
              <tr key={r.criterionId} className="border-t border-[#ecece8]">
                <td className="px-5 py-2.5 text-stone-900">{r.label}</td>
                <td className={TD}>{r.essential ? "Yes (include)" : "No (exclude)"}</td>
                <td className={`${TD} font-semibold text-stone-900`}>
                  {pct(r.rightFirst)} <span className="font-normal text-[#6b6b63]">of {r.n}</span>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

/** Step 3, one card per AI student: grading it right first, and its two hardest decisions. */
function AiStudentCards({ students }: { students: InstructionAnalysis["agent"]["aiStudents"] }) {
  if (!students.some((s) => s.decisions)) return <p className="mt-3 text-sm text-[#5e5e57]">No grading yet.</p>;
  return (
    <div className="mt-3 grid gap-4 md:grid-cols-3">
      {students.map((s) => (
        <div key={s.answer} className={`${CARD} p-5`}>
          <p className="text-[15px] font-semibold text-stone-900">{s.answer}</p>
          <p className="text-[12px] text-[#6b6b63]">
            {s.failsCriteria === 0
              ? "Fully correct answer"
              : `Answer with mistakes: fails ${s.failsCriteria} of ${s.totalCriteria} criteria`}
          </p>
          <p className="mt-3 text-[26px] font-bold leading-none text-stone-900">{pct(s.rightFirst)}</p>
          <p className="mt-1 text-[12px] text-[#5e5e57]">of grading decisions right on the 1st try</p>
          <p className="mt-2 text-[12px] text-[#6b6b63]">
            Tutor asked them to explain {pct(s.questioned)} · answer shown {pct(s.revealed)}
          </p>
          <div className="mt-3 border-t border-[#ecece8] pt-3">
            <p className="text-[12px] font-semibold text-stone-900">Hardest decisions</p>
            {s.hardest.length === 0 ? (
              <p className="mt-1 text-[13px] text-[#5e5e57]">None got wrong yet.</p>
            ) : (
              <ul className="mt-1 space-y-1.5 text-[13px]">
                {s.hardest.map((h) => (
                  <li key={`${h.criterionId}-${h.decision}`}>
                    <span className="text-stone-900">{h.criterion}</span>
                    <span className="text-[#5e5e57]"> · {h.decision === "status" ? "pass or fail" : "which step"}</span>
                    <span className="block text-[12px] text-[#8a2b2b]">
                      {Math.round((h.wrongFirst ?? 0) * h.n)} of {h.n} wrong on the 1st try
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Step 3 explanations, one dropdown per participant, in the order they wrote them. */
function ChatExplanationList({ list }: { list: ChatExplanation[] }) {
  if (!list.length) return <p className="pt-4 text-sm text-[#5e5e57]">No explanations yet.</p>;
  const people = [...new Set(list.map((e) => e.subjectId))];
  return (
    <div className="space-y-2 pt-4">
      {people.map((id) => {
        const mine = list.filter((e) => e.subjectId === id);
        const reasoning = mine.filter((e) => e.category === "reasoning").length;
        return (
          <details key={id} className="rounded-lg border border-[#ecece8] bg-white">
            <summary className="cursor-pointer px-4 py-2.5 text-[13px]">
              <span className="font-mono font-semibold text-stone-900">{id}</span>{" "}
              <span className="text-[#6b6b63]">
                · {mine.length} {mine.length === 1 ? "explanation" : "explanations"} · {reasoning} real reasoning ·{" "}
                {mine.filter((e) => !e.sufficient).length} judged insufficient by the AI
              </span>
            </summary>
            <ol className="divide-y divide-[#ecece8] border-t border-[#ecece8]">
              {mine.map((e) => (
                <li key={e.key} className="px-4 py-2.5 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[#6b6b63]">
                      {e.answer} · {e.criterion} · {e.decision === "status" ? "pass/fail" : "which step"}
                      {e.moveRight != null && (e.moveRight ? " · move ✓" : " · move ✗")}
                    </span>
                    <CategoryPill category={e.category} />
                    <span className="text-[12px] text-[#6b6b63]">AI judged: {e.sufficient ? "sufficient" : "insufficient"}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-stone-800">
                    {e.reply || <span className="italic text-[#6b6b63]">(no reply)</span>}
                  </p>
                </li>
              ))}
            </ol>
          </details>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------- control arm -- */

const short = (text: string, n = 90) => {
  const t = plainMath(text);
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function LessonTable({ rows }: { rows: LessonQuestionRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead>
          <tr className="bg-[#fafaf8] text-[12px] text-[#5e5e57]">
            <th className="px-5 py-2.5 font-semibold">#</th>
            <th className={TH}>Question</th>
            <th className={TH}>Type</th>
            <th className={TH}>Time</th>
            <th className={TH}>Right on 1st try</th>
            <th className={TH}>Tries</th>
            <th className={TH}>Hint opened</th>
            <th className={TH}>Most common wrong answer</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => {
            const key = `${q.lesson}-${q.itemId}`;
            const isOpen = open === key;
            return (
              <Fragment key={key}>
                <tr
                  className="cursor-pointer border-t border-[#ecece8] align-top hover:bg-[#fafaf8]"
                  onClick={() => setOpen(isOpen ? null : key)}
                  title="Click for every answer given"
                >
                  <td className="px-5 py-2.5 text-[#6b6b63]">{q.number}</td>
                  <td className={`${TD} text-stone-900`}>{short(q.prompt)}</td>
                  <td className={TD}>{q.kind === "short" ? "Short answer" : q.kind === "choice" ? "Choice" : q.kind || "—"}</td>
                  <td className={TD}>{fmtDuration(q.medianSeconds)}</td>
                  <td className={`${TD} font-semibold text-stone-900`}>{pct(q.rightFirst)}</td>
                  <td className={TD}>{q.meanTries == null ? "—" : q.meanTries.toFixed(1)}</td>
                  <td className={TD}>{q.hintShare == null ? <span className="text-[#b9b9b2]">no hint</span> : pct(q.hintShare)}</td>
                  <td className={`${TD} text-[13px]`}>{q.topWrong ? `${short(q.topWrong.response, 40)} (${q.topWrong.n}×)` : "—"}</td>
                </tr>
                {isOpen && (
                  <tr className="bg-[#fafaf8]">
                    <td colSpan={8} className="px-5 py-3">
                      <p className="text-[13px] text-stone-800">{plainMath(q.prompt)}</p>
                      <ul className="mt-2 space-y-0.5 text-[13px]">
                        {q.answers.map((a) => (
                          <li key={a.response} className="flex gap-3">
                            <span className={a.correct ? "text-lime-700" : "text-[#8a2b2b]"}>{a.correct ? "✓" : "✗"}</span>
                            <span className="flex-1 text-stone-800">{a.response || "(blank)"}</span>
                            <span className="text-[#5e5e57]">{a.n}×</span>
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ----------------------------------------------------------------- page -- */

export function InstructionSection({
  instruction,
  chat,
  transcripts,
  codeUrl,
  csvHref,
  onCoded,
}: {
  instruction: InstructionAnalysis;
  chat?: ChatData;
  transcripts: TranscriptPerson[];
  /** POST here to AI-code the explanations not coded yet. */
  codeUrl: string;
  csvHref: string;
  onCoded: () => void;
}) {
  const { agent, control, glance } = instruction;
  const [coding, setCoding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDetailOpen, setChatDetailOpen] = useState(false);
  const [lessonOpen, setLessonOpen] = useState<Record<string, boolean>>({});
  const uncoded =
    agent.step1.attempts.filter((a) => !a.category).length + agent.chatExplanations.filter((e) => !e.category).length;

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

  const hardest = [...control.questions]
    .filter((q) => q.rightFirst != null)
    .sort((a, b) => (a.rightFirst ?? 1) - (b.rightFirst ?? 1))
    .slice(0, 5);

  return (
    <>
      <p className="mt-1 text-sm text-[#5e5e57]">
        What each arm did during instruction. Completers only. Explanation categories come from AI coding, run when
        you click the button.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void code()}
          disabled={coding || uncoded === 0}
          className="rounded-lg bg-lime-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-lime-700 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500"
        >
          {coding ? "Coding…" : uncoded === 0 ? "All explanations coded" : `Code explanations (${uncoded} not coded yet)`}
        </button>
        <a href={csvHref} download className="text-sm font-medium text-lime-700 underline underline-offset-2 hover:text-lime-800">
          Step 1 explanations (CSV)
        </a>
        {message && <span className="text-sm text-[#5e5e57]">{message}</span>}
      </div>

      {/* ------------------------------------------------------ at a glance */}
      <div id="instr-glance" className="mt-8 scroll-mt-6">
        <h3 className="text-lg font-semibold text-stone-900">At a glance</h3>
        <Glance g={glance} n={{ agent: agent.participants, lesson: control.participants }} />
      </div>

      {/* -------------------------------------------------------- agent arm */}
      <ArmBlock id="instr-agent" arm="agent" title="Agent arm" n={agent.participants}>
        <TimeBar
          arm="agent"
          total={agent.minutes}
          parts={agent.steps.map((s) => ({ label: s.step, minutes: s.minutes }))}
          otherLabel="Other (intro screens, moving between steps)"
        />

        <StepHeading id="instr-step1" title="Step 1 · Write the question">
          Pick an option for each part, explain why, get AI feedback, try again until right.
        </StepHeading>
        <Step1Table step1={agent.step1} />
        <QualityLegend />

        <StepHeading id="instr-step2" title="Step 2 · Build the rubric">
          Include or exclude each criterion. {pct(agent.rubric.perfectFirst)} got every criterion right on the first
          submit; {agent.rubric.submitsPerPerson == null ? "—" : agent.rubric.submitsPerPerson.toFixed(1)} submits per
          person.
        </StepHeading>
        <RubricTable rubric={agent.rubric} />

        <StepHeading id="instr-step3" title="Step 3 · Grade the AI students">
          For each AI student&rsquo;s answer, participants decide, criterion by criterion, which step it applies to and
          whether it passes. How often they got those decisions right on the first try, and which ones were hardest.
        </StepHeading>
        <AiStudentCards students={agent.aiStudents} />
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <span className="text-[13px] font-semibold text-stone-900">Their explanations in the chat</span>
          <QualityBar categories={agent.chatExplanations.map((e) => e.category)} />
        </div>
        <div className="mt-3 space-y-3">
          <Collapsible
            id="instr-step3-explanations"
            title="Every explanation, by person"
            meta={`${new Set(agent.chatExplanations.map((e) => e.subjectId)).size} people · ${agent.chatExplanations.length} explanations`}
            open={chatOpen}
            onToggle={() => setChatOpen((o) => !o)}
          >
            <ChatExplanationList list={agent.chatExplanations} />
          </Collapsible>
          {chat && (
            <Collapsible
              id="chat-logs"
              title="Engagement, judged explanations and transcripts"
              meta="per participant"
              open={chatDetailOpen}
              onToggle={() => setChatDetailOpen((o) => !o)}
            >
              <ChatLogsSection chat={chat} transcripts={transcripts} />
            </Collapsible>
          )}
        </div>
      </ArmBlock>

      {/* ------------------------------------------------------ control arm */}
      <ArmBlock id="instr-control" arm="lesson" title="Control arm (lessons)" n={control.participants}>
        <TimeBar
          arm="lesson"
          total={control.minutes}
          parts={control.lessons.map((l) => ({ label: l.lesson, minutes: l.minutes }))}
          otherLabel="Other (moving between lessons)"
        />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile label="Right on the first try" value={pct(control.rightFirst)} note="all questions" />
          <Tile label="Hint opened" value={pct(control.hintShare)} note="of questions that have hints" />
          <Tile label="Right after a hint" value={pct(control.rightAfterHint)} note="next try after opening one" />
        </div>

        <StepHeading id="instr-hardest" title="Hardest 5, across both lessons">
          Lowest share right on the first try.
        </StepHeading>
        {hardest.length === 0 ? (
          <p className="mt-3 text-sm text-[#5e5e57]">No lesson answers yet.</p>
        ) : (
          <ol className={`${CARD} mt-3 divide-y divide-[#ecece8]`}>
            {hardest.map((q) => (
              <li key={`${q.lesson}-${q.itemId}`} className="flex items-baseline gap-3 px-5 py-2.5 text-sm">
                <span className="w-12 shrink-0 font-semibold text-stone-900">{pct(q.rightFirst)}</span>
                <span className="flex-1 text-stone-800">
                  <span className="text-[#6b6b63]">
                    {q.lesson} Q{q.number} ·{" "}
                  </span>
                  {short(q.prompt, 120)}
                </span>
                <span className="shrink-0 text-[12px] text-[#6b6b63]">{q.topWrong ? `wrong: ${short(q.topWrong.response, 30)}` : ""}</span>
              </li>
            ))}
          </ol>
        )}

        {["Lesson 1", "Lesson 2"].map((lesson) => {
          const rows = control.questions.filter((q) => q.lesson === lesson);
          const answered = rows.reduce((t, q) => t + q.n, 0);
          const rightFirst = answered ? rows.reduce((t, q) => t + (q.rightFirst ?? 0) * q.n, 0) / answered : null;
          const withHints = rows.filter((q) => q.hintShare != null);
          const hintN = withHints.reduce((t, q) => t + q.n, 0);
          const hintShare = hintN ? withHints.reduce((t, q) => t + (q.hintShare ?? 0) * q.n, 0) / hintN : null;
          const minutes = control.lessons.find((l) => l.lesson === lesson)?.minutes ?? null;
          return (
            <div key={lesson}>
              <StepHeading id={`instr-${lesson.toLowerCase().replace(/\s+/g, "-")}`} title={lesson}>
                {mins(minutes)} (median) · {pct(rightFirst)} right on the first try · hint opened on {pct(hintShare)} of
                questions that have hints
              </StepHeading>
              <div className="mt-3">
                <Collapsible
                  id={`instr-${lesson.toLowerCase().replace(/\s+/g, "-")}-questions`}
                  title="Every question"
                  meta={`${rows.length} questions`}
                  open={!!lessonOpen[lesson]}
                  onToggle={() => setLessonOpen((o) => ({ ...o, [lesson]: !o[lesson] }))}
                >
                  {rows.length ? (
                    <LessonTable rows={rows} />
                  ) : (
                    <p className="pt-4 text-sm text-[#5e5e57]">No answers yet.</p>
                  )}
                </Collapsible>
              </div>
            </div>
          );
        })}
      </ArmBlock>
    </>
  );
}
