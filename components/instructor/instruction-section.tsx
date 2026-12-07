"use client";

import { Fragment, useState, type ReactNode } from "react";
import {
  ARMS,
  CARD,
  INSUFFICIENT_TYPES,
  downloadText,
  transcriptText,
  fmtDuration,
  type ChatData,
  type TranscriptPerson,
} from "@/components/instructor/study-dashboard";
import { CheckCircledIcon, ChevronDownIcon, Cross2Icon, DownloadIcon, MagnifyingGlassIcon, PersonIcon } from "@radix-ui/react-icons";
import MathDisplay from "@/components/math-display";
import { ChartCard, MetricCard, SegmentedControl, Swatch, accuracyCell } from "@/components/instructor/dashboard-ui";
import { LESSON_SHORT_NAMES } from "@/lib/lessons/short-names";
import {
  CATEGORY_LABELS,
  plainMath,
  type ExplanationCategory,
  type Step1Attempt,
  type Step1Part,
} from "@/lib/tests/question-analysis";
import type {
  HardSpot,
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

/** Step 3, one card per AI student: grading it right first, and its two hardest decisions. */

/* ---------------------------------------------------------- control arm -- */

const short = (text: string, n = 90) => {
  const t = plainMath(text);
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};


/* ----------------------------------------------------------------- page -- */

/** Short criterion names for charts (full wording on hover). */
const SHORT_CRITERION: Record<string, string> = {
  derivative: "Compute derivative",
  "critical-value": "Find critical value",
  "dimensions-area": "Compute y and area",
  "maximum-justification": "Justify maximum",
  "requirement-check": "Evaluate requirement",
  "second-derivative": "Second derivative",
  "graph-check": "Graph verification",
};
const shortCriterion = (id: string, label: string) => SHORT_CRITERION[id] ?? plainMath(label);

const AGENT_COLOR = ARMS.find((a) => a.key === "agent")!.color;

/** A labelled bar for a share (0–1), with the % on the right. */
function ShareBar({ label, title, value, color = AGENT_COLOR }: { label: string; title?: string; value: number | null; color?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_44px] items-center gap-3 py-1" title={title}>
      <span className="truncate text-[13px] text-[#202124]">{label}</span>
      <div className="h-2 rounded-full bg-[#EDEEF0]" aria-hidden>
        {value != null && <div className="h-2 rounded-full" style={{ width: `${value * 100}%`, background: color }} />}
      </div>
      <span className="text-right text-[13px] font-semibold text-[#202124]">{pct(value)}</span>
    </div>
  );
}

/** n-weighted share of rows right on the first submit. */
const weightedRight = (rows: { n: number; rightFirst: number | null }[]) => {
  const ok = rows.filter((r) => r.rightFirst != null && r.n > 0);
  const n = ok.reduce((s, r) => s + r.n, 0);
  return n ? ok.reduce((s, r) => s + r.rightFirst! * r.n, 0) / n : null;
};

/** Step 2: four headline numbers, then each criterion's first-submit accuracy. */
function RubricSummary({ rubric }: { rubric: InstructionAnalysis["agent"]["rubric"] }) {
  const include = rubric.rows.filter((r) => r.essential);
  const exclude = rubric.rows.filter((r) => !r.essential);
  return (
    <div className="mt-3 space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Perfect first submit" value={pct(rubric.perfectFirst)} sub="every criterion right" />
        <MetricCard
          label="Mean submissions"
          value={rubric.submitsPerPerson == null ? "—" : rubric.submitsPerPerson.toFixed(1)}
          sub="per participant"
        />
        <MetricCard label="Correct inclusions" value={pct(weightedRight(include))} sub="on the first submit" />
        <MetricCard label="Correct exclusions" value={pct(weightedRight(exclude))} sub="on the first submit" />
      </div>
      <ChartCard title="Criterion-level accuracy" subtitle="Share deciding each criterion right on the first submit.">
        {[
          { title: "Criteria to include", rows: include },
          { title: "Criteria to exclude", rows: exclude },
        ].map((g, i) => (
          <div key={g.title} className={i ? "mt-4 border-t border-[#EDEEF0] pt-4" : ""}>
            <p className="mb-1 text-[13px] font-medium text-[#5F6672]">{g.title}</p>
            {g.rows.map((r) => (
              <ShareBar
                key={r.criterionId}
                label={shortCriterion(r.criterionId, r.label)}
                title={`${plainMath(r.label)} · ${r.n} ${r.n === 1 ? "person" : "people"}`}
                value={r.rightFirst}
              />
            ))}
          </div>
        ))}
      </ChartCard>
    </div>
  );
}

/** Step 3: one card per AI student, with how often grading it went right first. */
function AiStudentTiles({ students }: { students: InstructionAnalysis["agent"]["aiStudents"] }) {
  return (
    <div className="mt-3 grid gap-3 md:grid-cols-3">
      {students.map((s) => (
        <div key={s.answer} className={`${CARD} p-5`}>
          <p className="text-[15px] font-semibold text-[#202124]">{s.answer}</p>
          <p className="text-[13px] text-[#5F6672]">
            {s.failsCriteria === 0
              ? "Correct response"
              : `${s.failsCriteria} failed ${s.failsCriteria === 1 ? "criterion" : "criteria"} of ${s.totalCriteria}`}
          </p>
          <p className="mt-3 text-[28px] font-semibold leading-none text-[#202124]">{pct(s.rightFirst)}</p>
          <div className="mt-2 h-2 rounded-full bg-[#EDEEF0]" aria-hidden>
            {s.rightFirst != null && (
              <div className="h-2 rounded-full" style={{ width: `${s.rightFirst * 100}%`, background: AGENT_COLOR }} />
            )}
          </div>
          <p className="mt-1.5 text-[13px] text-[#5F6672]">
            Grading accuracy · {s.decisions} {s.decisions === 1 ? "decision" : "decisions"}
          </p>
        </div>
      ))}
    </div>
  );
}

type MatrixView = "all" | "placement" | "status";


/** Criterion × AI student: share of grading decisions right on the first try. */
function GradingMatrix({ spots, students }: { spots: HardSpot[]; students: string[] }) {
  const [view, setView] = useState<MatrixView>("all");
  // In the rubric's order (as in Step 2); any criterion not listed goes last.
  const order = Object.keys(SHORT_CRITERION);
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  const criteria = [...new Map(spots.map((s) => [s.criterionId, s.criterion])).entries()].sort(
    ([a], [b]) => rank(a) - rank(b)
  );
  const cell = (answer: string, criterionId: string) => {
    const list = spots.filter(
      (s) => s.answer === answer && s.criterionId === criterionId && (view === "all" || s.decision === view) && s.n > 0
    );
    const n = list.reduce((a, s) => a + s.n, 0);
    if (!n || list.some((s) => s.wrongFirst == null)) return { v: null, n };
    return { v: list.reduce((a, s) => a + (1 - s.wrongFirst!) * s.n, 0) / n, n };
  };
  const grid = { gridTemplateColumns: `minmax(120px,1.2fr) repeat(${students.length}, minmax(64px,1fr))` };
  return (
    <ChartCard
      title="Grading difficulty matrix"
      subtitle="Share of grading decisions right on the first try. Darker = easier."
      actions={
        <SegmentedControl
          label="Decision type"
          value={view}
          onChange={setView}
          options={[
            { value: "all", label: "All decisions" },
            { value: "placement", label: "Step identification" },
            { value: "status", label: "Pass/fail" },
          ]}
        />
      }
    >
      <div className="overflow-x-auto">
        <div className="min-w-[440px]">
          <div className="grid gap-1.5 pb-1.5 text-[12px] font-semibold text-[#5F6672]" style={grid}>
            <span>Criterion</span>
            {students.map((s) => (
              <span key={s} className="text-center">
                {s}
              </span>
            ))}
          </div>
          {criteria.map(([id, label]) => (
            <div key={id} className="grid items-center gap-1.5 py-0.5" style={grid}>
              <span className="truncate text-[13px] text-[#202124]" title={plainMath(label)}>
                {shortCriterion(id, label)}
              </span>
              {students.map((s) => {
                const { v, n } = cell(s, id);
                return (
                  <span
                    key={s}
                    title={`${s} · ${plainMath(label)}: ${v == null ? "no decisions" : `${pct(v)} right first`} (${n} ${n === 1 ? "decision" : "decisions"})`}
                    className="rounded-md py-2 text-center text-[13px] font-semibold"
                    style={accuracyCell(v)}
                  >
                    {v == null ? "—" : pct(v)}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-3 text-[12px] text-[#5F6672]">
        Step identification: which step of the answer the criterion applies to. Pass/fail: whether the answer meets it.
      </p>
    </ChartCard>
  );
}

/** How often the tutor asked for an explanation, or showed the answer, per AI student. */
function TutorAssistance({ students }: { students: InstructionAnalysis["agent"]["aiStudents"] }) {
  const ASK = "#F0B474";
  const SHOWN = "#A35A12";
  return (
    <ChartCard
      title="Tutor assistance"
      subtitle="Share of grading decisions where the tutor asked them to explain, or showed the answer."
    >
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-[#5F6672]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px]" style={{ background: ASK }} /> Asked to explain
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px]" style={{ background: SHOWN }} /> Answer shown
        </span>
      </div>
      <div className="space-y-3">
        {students.map((s) => (
          <div key={s.answer}>
            <p className="text-[14px] font-medium text-[#202124]">{s.answer}</p>
            <ShareBar label="Asked to explain" value={s.questioned} color={ASK} />
            <ShareBar label="Answer shown" value={s.revealed} color={SHOWN} />
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

/** Chat explanations: how many, from how many people, and the share that is real reasoning. */
function ExplanationQuality({ list }: { list: ChatExplanation[] }) {
  const coded = list.filter((e) => e.category);
  const count = (c: ExplanationCategory) => coded.filter((e) => e.category === c).length;
  const real = coded.length ? count("reasoning") / coded.length : null;
  return (
    <ChartCard
      title="Explanation quality"
      subtitle="What participants wrote when the tutor asked them to explain a grading decision."
    >
      <div className="grid grid-cols-3 gap-4">
        {[
          ["Explanations", String(list.length)],
          ["Participants", String(new Set(list.map((e) => e.subjectId)).size)],
          ["Real reasoning", pct(real)],
        ].map(([label, value]) => (
          <div key={label}>
            <p className="text-[13px] text-[#5F6672]">{label}</p>
            <p className="mt-0.5 text-[28px] font-semibold leading-tight text-[#202124]">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-[#EDEEF0]" aria-hidden>
        {real != null && <div style={{ width: `${real * 100}%`, background: CATEGORY_FILL.reasoning }} />}
      </div>
      <p className="mt-2 text-[13px] text-[#5F6672]">
        {coded.length
          ? CATEGORIES.map((c) => `${count(c)} ${CATEGORY_LABELS[c].toLowerCase()}`).join(" · ")
          : "Not coded yet: use “Code explanations” above."}
        {coded.length > 0 && coded.length < list.length && ` · ${list.length - coded.length} not coded yet`}
      </p>
    </ChartCard>
  );
}

/* ----------------------------------------------------------- control arm -- */

const CONTROL_COLOR = ARMS.find((a) => a.key === "lesson")!.color;

/** "Circular playground optimization", or the prompt shortened if the id has no name. */
const questionName = (q: LessonQuestionRow) => LESSON_SHORT_NAMES[q.itemId] ?? short(q.prompt, 60);
/** "L1 · Q5" */
const questionRef = (q: LessonQuestionRow) => `L${q.lesson.replace(/\D/g, "")} · Q${q.number}`;
/** Under half right on the first try reads as a miss. */
const accuracyColor = (v: number | null) => (v != null && v < 0.5 ? "#B91C1C" : "#202124");

/** A small native select, styled to match the segmented controls. */
function Select<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="appearance-none rounded-lg border border-[#E2E4E7] bg-white py-1.5 pl-3 pr-8 text-[13px] font-medium text-[#202124] hover:border-[#C9CCD1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#5F6672]" />
    </label>
  );
}

/** What a lesson question row opens to: the prompt, the numbers, and every answer given. */
function QuestionDetail({ q }: { q: LessonQuestionRow }) {
  return (
    <div className="mb-3 space-y-3 rounded-lg bg-[#FAFAF8] p-4 text-[13px] text-[#202124]">
      <MathDisplay text={q.prompt.replace(/\\underline\{\\phantom\{X+\}\}/g, "____")} />
      <p className="text-[#5F6672]">
        {[
          `${q.n} ${q.n === 1 ? "participant" : "participants"}`,
          q.kind === "short" ? "short answer" : q.kind === "choice" ? "multiple choice" : q.kind,
          `median time ${fmtDuration(q.medianSeconds)}`,
          `${q.meanTries == null ? "—" : q.meanTries.toFixed(1)} tries on average`,
          q.hintShare == null ? "no hint available" : `hint opened ${pct(q.hintShare)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {q.answers.length > 0 && (
        <div>
          <p className="text-[12px] font-semibold text-[#5F6672]">Every answer given</p>
          <ul className="mt-1 space-y-1">
            {q.answers.map((a) => (
              <li key={a.response} className="flex items-baseline gap-3">
                <span className={a.correct ? "text-[#15803D]" : "text-[#B91C1C]"} aria-label={a.correct ? "correct" : "wrong"}>
                  {a.correct ? "✓" : "✗"}
                </span>
                <span className="min-w-0 flex-1">
                  {a.response ? <MathDisplay text={a.response} /> : <span className="text-[#5F6672]">(blank)</span>}
                </span>
                <span className="text-[#5F6672]">{a.n}×</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

type LessonFilter = "both" | "Lesson 1" | "Lesson 2";

/** The control arm's most challenging questions, ranked by first-try accuracy. */
function ChallengingQuestions({ questions }: { questions: LessonQuestionRow[] }) {
  const [lesson, setLesson] = useState<LessonFilter>("both");
  const [open, setOpen] = useState<string | null>(null);
  const top = questions
    .filter((q) => q.rightFirst != null && (lesson === "both" || q.lesson === lesson))
    .sort((a, b) => a.rightFirst! - b.rightFirst! || a.lesson.localeCompare(b.lesson) || a.number - b.number)
    .slice(0, 5);
  return (
    <ChartCard
      title="Most challenging questions"
      subtitle="Ranked by first-try accuracy, lowest first. Open a question for every answer given."
      actions={
        <Select
          label="Lessons"
          value={lesson}
          onChange={setLesson}
          options={[
            { value: "both", label: "Both lessons" },
            { value: "Lesson 1", label: "Lesson 1" },
            { value: "Lesson 2", label: "Lesson 2" },
          ]}
        />
      }
    >
      {top.length === 0 ? (
        <p className="text-sm text-[#5F6672]">No lesson answers yet.</p>
      ) : (
        <ol className="-mt-2">
          {top.map((q) => {
            const key = `${q.lesson}-${q.itemId}`;
            const isOpen = open === key;
            return (
              <li key={key} className="border-b border-[#EDEEF0] last:border-b-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : key)}
                  className="flex w-full items-center gap-4 py-3 text-left hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-[#202124]">{questionName(q)}</span>
                    <span className="block text-[13px] text-[#5F6672]">{questionRef(q)}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[17px] font-semibold" style={{ color: accuracyColor(q.rightFirst) }}>
                      {pct(q.rightFirst)}
                    </span>
                    <span className="block text-[12px] text-[#5F6672]">first try · n = {q.n}</span>
                  </span>
                  <ChevronDownIcon
                    className={`h-4 w-4 shrink-0 text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : "-rotate-90"}`}
                  />
                </button>
                {isOpen && <QuestionDetail q={q} />}
              </li>
            );
          })}
        </ol>
      )}
    </ChartCard>
  );
}

type QuestionSort = "order" | "accuracy" | "time";

/** One lesson's questions: time, first-try accuracy, tries and hints; each row opens for detail. */
function QuestionPerformance({ rows }: { rows: LessonQuestionRow[] }) {
  const [sort, setSort] = useState<QuestionSort>("order");
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) =>
    sort === "accuracy"
      ? (a.rightFirst ?? 2) - (b.rightFirst ?? 2) || a.number - b.number
      : sort === "time"
        ? (b.medianSeconds ?? -1) - (a.medianSeconds ?? -1) || a.number - b.number
        : a.number - b.number
  );
  const grid = "grid grid-cols-[minmax(0,2.2fr)_56px_minmax(96px,1.3fr)_48px_52px_24px] items-center gap-3";
  return (
    <ChartCard
      title="Question performance"
      subtitle={`${rows.length} questions`}
      actions={
        <Select
          label="Sort questions"
          value={sort}
          onChange={setSort}
          options={[
            { value: "order", label: "Question order" },
            { value: "accuracy", label: "Lowest accuracy" },
            { value: "time", label: "Longest time" },
          ]}
        />
      }
    >
      <div className="overflow-x-auto">
        <div className="min-w-[560px]">
          <div className={`${grid} border-b border-[#E2E4E7] pb-2 text-[12px] font-semibold text-[#5F6672]`}>
            <span>Question</span>
            <span className="text-right">Time</span>
            <span>Accuracy</span>
            <span className="text-right">Tries</span>
            <span className="text-right">Hints</span>
            <span />
          </div>
          {sorted.map((q) => {
            const key = `${q.lesson}-${q.itemId}`;
            const isOpen = open === key;
            return (
              <div key={key} className="border-b border-[#EDEEF0] last:border-b-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : key)}
                  className={`${grid} w-full py-2.5 text-left text-[13px] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]`}
                >
                  <span className="min-w-0 truncate text-[#202124]" title={plainMath(q.prompt)}>
                    <span className="font-semibold">Q{q.number}</span> · {questionName(q)}
                  </span>
                  <span className="text-right text-[#202124]">{fmtDuration(q.medianSeconds)}</span>
                  <span>
                    <span className="block font-semibold" style={{ color: accuracyColor(q.rightFirst) }}>
                      {pct(q.rightFirst)}
                    </span>
                    <span className="mt-1 block h-1.5 rounded-full bg-[#EDEEF0]" aria-hidden>
                      {q.rightFirst != null && (
                        <span
                          className="block h-1.5 rounded-full"
                          style={{ width: `${q.rightFirst * 100}%`, background: CONTROL_COLOR }}
                        />
                      )}
                    </span>
                  </span>
                  <span className="text-right text-[#202124]">{q.meanTries == null ? "—" : q.meanTries.toFixed(1)}</span>
                  <span className="text-right text-[#202124]">
                    {q.hintShare == null ? <span className="text-[#5F6672]">—</span> : pct(q.hintShare)}
                  </span>
                  <ChevronDownIcon
                    className={`h-4 w-4 justify-self-end text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {isOpen && <QuestionDetail q={q} />}
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-3 text-[12px] text-[#5F6672]">
        Time: median. Accuracy: share right on the first try. Tries: average attempts. Hints: share who opened one; — means
        the question has no hint.
      </p>
    </ChartCard>
  );
}

/* ------------------------------------------------- participant explorer -- */

const shortPid = (id: string) => (id.length > 12 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id);
const share = (n: number, d: number) => (d ? n / d : null);
const GOOD = "#5E9C76";
const BAD = "#C0746C";

/** Two-part bar (e.g. correct / wrong), labelled inside when there's room. */
function SplitBar({ a, b, aLabel, bLabel }: { a: number; b: number; aLabel: string; bLabel: string }) {
  const total = a + b;
  if (!total) return <p className="text-[13px] text-[#5F6672]">No data yet.</p>;
  const seg = (n: number, label: string, color: string) =>
    n > 0 && (
      <div
        className="flex h-7 items-center justify-center overflow-hidden whitespace-nowrap text-[12px] font-medium text-white"
        style={{ width: `${(n / total) * 100}%`, background: color }}
        title={`${n} ${label}`}
      >
        {n / total > 0.12 ? `${n} ${label}` : ""}
      </div>
    );
  return (
    <div className="flex overflow-hidden rounded-md">
      {seg(a, aLabel, GOOD)}
      {seg(b, bLabel, BAD)}
    </div>
  );
}

type ExplorerTab = "overview" | "explanations" | "conversations";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[13px] text-[#5F6672]">{label}</p>
      <p className="mt-0.5 text-[22px] font-semibold text-[#202124]">{value}</p>
    </div>
  );
}

/** One participant's Step 3: overview, explanations and conversations. */
function ParticipantDetail({
  id,
  chat,
  coded,
  transcript,
  onClose,
}: {
  id: string;
  chat: ChatData;
  coded: ChatExplanation[];
  transcript: TranscriptPerson | undefined;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ExplorerTab>("overview");
  const [allOpen, setAllOpen] = useState(false);
  const [openConv, setOpenConv] = useState<string | null>(null);
  const e = chat.engagement.find((x) => x.subjectId === id);
  const mine = (chat.explanations ?? []).filter((x) => x.subjectId === id);
  const insufficient = mine.filter((x) => !x.sufficient);
  const byType = INSUFFICIENT_TYPES.map((t) => ({ ...t, n: insufficient.filter((x) => x.replyType === t.key).length })).filter(
    (t) => t.n > 0 || !t.onlyIfAny
  );
  const top = [...byType].sort((a, b) => b.n - a.n)[0];
  const example = top && insufficient.find((x) => x.replyType === top.key && x.reply.trim());
  const mineCoded = coded.filter((x) => x.subjectId === id);
  const conversations = transcript?.tasks.reduce((n, t) => n + t.items.length, 0) ?? 0;

  return (
    <div className={`${CARD} mt-3 p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[17px] font-semibold text-[#202124]" title={id}>
            {shortPid(id)}
          </p>
          <p className="text-[13px] text-[#5F6672]">Study completer · agent arm</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close participant"
          className="rounded-md p-1.5 text-[#5F6672] hover:bg-black/5 hover:text-[#202124] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
        >
          <Cross2Icon className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3">
        <SegmentedControl
          label="Participant view"
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Overview" },
            { value: "explanations", label: "Explanations" },
            { value: "conversations", label: "Conversations" },
          ]}
        />
      </div>

      {tab === "overview" && (
        <div className="mt-4">
          {e ? (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Total moves" value={String(e.moves)} />
                <Stat label="Typed replies" value={String(e.typedReplies)} />
                <Stat label="Median reply length" value={e.medianReplyChars == null ? "—" : `${e.medianReplyChars} chars`} />
                <Stat label="Median reply time" value={e.medianReplySeconds == null ? "—" : fmtDuration(e.medianReplySeconds)} />
              </div>
              <div className="mt-4 space-y-4 border-t border-[#EDEEF0] pt-4">
                <div>
                  <p className="mb-1.5 text-[14px] font-medium text-[#202124]">Move accuracy</p>
                  <SplitBar a={e.moves - e.wrong} b={e.wrong} aLabel="correct" bLabel="wrong" />
                </div>
                <div>
                  <p className="mb-1.5 text-[14px] font-medium text-[#202124]">Explanation sufficiency</p>
                  <SplitBar a={e.judged - e.insufficient} b={e.insufficient} aLabel="sufficient" bLabel="insufficient" />
                  <p className="mt-1.5 text-[13px] text-[#5F6672]">
                    {`${e.judged - e.insufficient} sufficient · ${e.insufficient} insufficient, as judged by the AI tutor`}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#5F6672]">No Step 3 activity logged.</p>
          )}
        </div>
      )}

      {tab === "explanations" && (
        <div className="mt-4">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Sufficient" value={String(mine.length - insufficient.length)} />
            <Stat label="Insufficient" value={String(insufficient.length)} />
          </div>
          {insufficient.length > 0 && (
            <div className="mt-4 border-t border-[#EDEEF0] pt-4">
              <p className="mb-2 text-[14px] font-medium text-[#202124]">Insufficient explanation categories</p>
              {byType.map((t) => (
                <div key={t.key} className="py-1" title={t.rule}>
                  <div className="flex items-baseline justify-between text-[13px]">
                    <span className="text-[#202124]">{t.label}</span>
                    <span className="font-semibold text-[#202124]">{t.n}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-[#EDEEF0]" aria-hidden>
                    <div className="h-2 rounded-full" style={{ width: `${(t.n / insufficient.length) * 100}%`, background: AGENT_COLOR }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {example && top && (
            <div className="mt-4 border-t border-[#EDEEF0] pt-4">
              <p className="mb-2 text-[14px] font-medium text-[#202124]">Example explanation</p>
              <blockquote className="rounded-lg bg-[#FAFAF8] px-4 py-3 text-[14px] text-[#202124]">
                &ldquo;{example.reply}&rdquo;
                <span className="mt-1 block text-[12px] text-[#5F6672]">
                  {`Judged insufficient · ${top.label} · ${example.answer}, ${plainMath(example.criterion)}`}
                </span>
              </blockquote>
            </div>
          )}
          {mine.length > 0 && (
            <div className="mt-4 border-t border-[#EDEEF0] pt-3">
              <button
                type="button"
                aria-expanded={allOpen}
                onClick={() => setAllOpen((o) => !o)}
                className="flex w-full items-center justify-between rounded-lg py-1.5 text-left text-sm font-medium text-[#202124] hover:bg-[#FAFAF8]"
              >
                {allOpen ? "Hide all explanations" : `Show all ${mine.length} explanations`}
                <ChevronDownIcon className={`h-4 w-4 text-[#5F6672] transition-transform ${allOpen ? "rotate-180" : ""}`} />
              </button>
              {allOpen && (
                <ol className="mt-1 divide-y divide-[#EDEEF0]">
                  {mine.map((x, i) => {
                    const c = mineCoded.find((k) => k.reply === x.reply && k.criterion === x.criterion && k.answer === x.answer);
                    return (
                      <li key={i} className="py-2.5 text-[13px]">
                        <div className="flex flex-wrap items-center gap-2 text-[#5F6672]">
                          <span>{`${x.answer} · ${plainMath(x.criterion)} · ${x.decision === "status" ? "pass/fail" : "which step"}`}</span>
                          {c && <CategoryPill category={c.category} />}
                          <span className={x.sufficient ? "text-[#15803D]" : "text-[#B91C1C]"}>
                            {x.sufficient ? "sufficient" : "insufficient"}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-[#202124]">
                          {x.reply || <span className="italic text-[#5F6672]">(no reply)</span>}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "conversations" && (
        <div className="mt-4">
          <div className="flex items-start justify-between gap-3">
            <Stat label="Recorded conversations" value={String(conversations)} />
            {transcript && (
              <button
                type="button"
                onClick={() => downloadText(`transcript-${id}.txt`, transcriptText(transcript))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4E7] px-3 py-1.5 text-[13px] font-medium text-[#202124] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
              >
                <DownloadIcon className="h-3.5 w-3.5" /> Transcript (.txt)
              </button>
            )}
          </div>
          <div className="mt-4 border-t border-[#EDEEF0] pt-4">
            <p className="text-[14px] font-medium text-[#202124]">Conversation browser</p>
            <p className="text-[13px] text-[#5F6672]">Every task in order; Step 3 grouped by AI student. Open one to read it.</p>
            {!transcript ? (
              <p className="mt-2 text-sm text-[#5F6672]">No transcript recorded.</p>
            ) : (
              <div className="mt-3 space-y-4">
                {transcript.tasks.map((t) => {
                  // Step 3 titles start with the AI student's name ("Alex · …").
                  const groups = new Map<string, typeof t.items>();
                  for (const it of t.items) {
                    const g = t.task === "Apply Rubric" && it.title.includes(" · ") ? it.title.split(" · ")[0] : "";
                    groups.set(g, [...(groups.get(g) ?? []), it]);
                  }
                  return (
                    <div key={t.task}>
                      <p className="text-[13px] font-semibold text-[#202124]">
                        {AGENT_STEP_LABEL[t.task] ?? t.task}
                        <span className="ml-2 font-normal text-[#5F6672]">{t.summary}</span>
                      </p>
                      {[...groups.entries()].map(([g, items]) => (
                        <div key={g} className={g ? "mt-2" : ""}>
                          {g && <p className="mt-1 text-[12px] font-semibold uppercase tracking-wide text-[#5F6672]">{g}</p>}
                          <ul className="mt-1 divide-y divide-[#EDEEF0] rounded-lg border border-[#EDEEF0]">
                            {items.map((it, i) => {
                              const key = `${t.task}-${g}-${i}`;
                              const isOpen = openConv === key;
                              const title = g ? it.title.slice(g.length + 3) : it.title;
                              return (
                                <li key={key}>
                                  <button
                                    type="button"
                                    aria-expanded={isOpen}
                                    onClick={() => setOpenConv(isOpen ? null : key)}
                                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-[13px] hover:bg-[#FAFAF8]"
                                  >
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-[#202124]">
                                        <MathDisplay className="inline" text={title} />
                                      </span>
                                      <span className="block text-[12px] text-[#5F6672]">{it.outcome}</span>
                                    </span>
                                    <span className="text-[12px] text-[#5F6672]">{`${it.turns.length} turns`}</span>
                                    <ChevronDownIcon className={`h-4 w-4 text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`} />
                                  </button>
                                  {isOpen && (
                                    <ol className="space-y-1.5 bg-[#FAFAF8] px-4 py-3 text-[13px]">
                                      {it.turns.map((turn, j) => (
                                        <li key={j} className={turn.speaker === "participant" ? "" : "pl-6"}>
                                          <span className="font-medium text-[#5F6672]">{TURN_WHO[turn.speaker]}</span>
                                          {turn.correct != null && (
                                            <span className={turn.correct ? "text-[#15803D]" : "text-[#B91C1C]"}>
                                              {turn.correct ? " ✓" : " ✗"}
                                            </span>
                                          )}
                                          <span className="text-[#5F6672]">: </span>
                                          <span className={turn.kind === "note" ? "italic text-[#5F6672]" : "text-[#202124]"}>
                                            <MathDisplay className="inline" text={turn.text} />
                                          </span>
                                        </li>
                                      ))}
                                    </ol>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const TURN_WHO: Record<string, string> = {
  participant: "Participant",
  professor: "AI professor",
  student: "AI student",
  system: "System",
};
const AGENT_STEP_LABEL: Record<string, string> = {
  Question: "Step 1 · Write the question",
  "Create Rubric": "Step 2 · Build the rubric",
  "Apply Rubric": "Step 3 · Grade the AI students",
};

type QualityAxis = "sufficient" | "reasoning";

/**
 * Step 3: does taking longer to reply go with better explanations? One dot per
 * participant: median reply time against the share of their explanations
 * judged sufficient by the tutor, or coded as real reasoning.
 */
function ReplyTimeQuality({ chat, coded }: { chat: ChatData; coded: ChatExplanation[] }) {
  const [axis, setAxis] = useState<QualityAxis>("sufficient");
  const points = chat.engagement
    .map((e) => {
      const mine = coded.filter((c) => c.subjectId === e.subjectId && c.category);
      const y =
        axis === "sufficient"
          ? e.judged
            ? (e.judged - e.insufficient) / e.judged
            : null
          : mine.length
            ? mine.filter((c) => c.category === "reasoning").length / mine.length
            : null;
      return { id: e.subjectId, x: e.medianReplySeconds, y, n: axis === "sufficient" ? e.judged : mine.length };
    })
    .filter((p): p is { id: string; x: number; y: number; n: number } => p.x != null && p.y != null);
  const most = Math.max(15, ...points.map((p) => p.x));
  const xMax = Math.ceil(most / 15) * 15;
  const xTicks = Array.from({ length: xMax / 15 + 1 }, (_, i) => i * 15);
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const label = axis === "sufficient" ? "judged sufficient by the AI tutor" : "coded as real reasoning";
  return (
    <ChartCard
      title="Reply time and explanation quality"
      subtitle={`Each dot is one participant: their median time to reply in the Step 3 chat, against the share of their explanations ${label}.`}
      actions={
        <SegmentedControl
          label="Explanation quality measure"
          value={axis}
          onChange={setAxis}
          options={[
            { value: "sufficient", label: "Judged sufficient" },
            { value: "reasoning", label: "Real reasoning" },
          ]}
        />
      }
    >
      {points.length === 0 ? (
        <p className="text-sm text-[#5F6672]">
          {axis === "reasoning" ? "Not coded yet: use “Code explanations” above." : "No explanations yet."}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-[44px_minmax(0,1fr)] gap-2">
            <div className="relative h-60 text-right text-[12px] text-[#5F6672]">
              {yTicks.map((t) => (
                <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t) * 100}%` }}>
                  {`${t * 100}%`}
                </span>
              ))}
            </div>
            <div className="relative mr-3 h-60 border-b border-l border-[#C9CCD1]">
              {yTicks.slice(1).map((t) => (
                <span key={t} aria-hidden className="absolute inset-x-0 h-px bg-[#EDEEF0]" style={{ top: `${(1 - t) * 100}%` }} />
              ))}
              {points.map((p) => (
                <span
                  key={p.id}
                  title={`${p.id}: median reply ${fmtDuration(p.x)}, ${pct(p.y)} ${label} (${p.n} ${p.n === 1 ? "explanation" : "explanations"})`}
                  className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
                  style={{ left: `${(p.x / xMax) * 100}%`, top: `${(1 - p.y) * 100}%`, background: AGENT_COLOR, opacity: 0.9 }}
                />
              ))}
            </div>
            <span />
            <div className="relative mr-3 h-4 text-[12px] text-[#5F6672]">
              {xTicks.map((t) => (
                <span key={t} className="absolute -translate-x-1/2" style={{ left: `${(t / xMax) * 100}%` }}>
                  {`${t}s`}
                </span>
              ))}
            </div>
          </div>
          <p className="mt-3 text-center text-[13px] text-[#5F6672]">Median reply time (seconds)</p>
          <p className="mt-2 text-[12px] text-[#5F6672]">
            {`Vertical axis: share of each participant's explanations ${label}. Hover a dot for the participant.`}
            {points.length < 5 &&
              ` Only ${points.length} ${points.length === 1 ? "participant" : "participants"} so far, too few to read a pattern.`}
          </p>
        </>
      )}
    </ChartCard>
  );
}

/** Agent arm, Step 3: one row per participant, opening to their overview, explanations and conversations. */
function ParticipantExplorer({
  chat,
  coded,
  transcripts,
}: {
  chat: ChatData;
  coded: ChatExplanation[];
  transcripts: TranscriptPerson[];
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const rows = chat.engagement.filter((e) => e.subjectId.toLowerCase().includes(query.trim().toLowerCase()));
  const grid = "grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_24px] items-center gap-3";
  return (
    <ChartCard title="Participant explorer" subtitle="Agent arm · Step 3 · grading the AI students, one participant at a time.">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search participant</span>
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F6672]" />
          <input
            type="search"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            placeholder="Search participant ID"
            className="h-10 w-full rounded-lg border border-[#E2E4E7] bg-white pl-9 pr-3 text-sm text-[#202124] placeholder:text-[#5F6672] focus:border-lime-600 focus:outline-none"
          />
        </label>
        <span className="text-sm text-[#5F6672]">
          {`${chat.engagement.length} ${chat.engagement.length === 1 ? "participant" : "participants"}`}
        </span>
        {transcripts.length > 0 && (
          <button
            type="button"
            onClick={() => downloadText("transcripts-all.txt", transcripts.map(transcriptText).join("\n\n" + "=".repeat(60) + "\n\n"))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E4E7] px-3 py-2 text-[13px] font-medium text-[#202124] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
          >
            <DownloadIcon className="h-3.5 w-3.5" /> All transcripts (.txt)
          </button>
        )}
      </div>
      <div className="mt-3 overflow-x-auto">
        <div className="min-w-[440px]">
          <div className={`${grid} border-b border-[#E2E4E7] pb-2 text-[12px] font-semibold text-[#5F6672]`}>
            <span>Participant</span>
            <span className="text-right">Moves correct</span>
            <span className="text-right">Typed replies</span>
            <span className="text-right">Sufficient</span>
            <span />
          </div>
          {rows.length === 0 ? (
            <p className="py-3 text-sm text-[#5F6672]">No participant matches.</p>
          ) : (
            rows.map((e) => {
              const on = selected === e.subjectId;
              return (
                <button
                  key={e.subjectId}
                  type="button"
                  aria-expanded={on}
                  onClick={() => setSelected(on ? null : e.subjectId)}
                  className={`${grid} w-full border-b border-[#EDEEF0] py-2.5 text-left text-[13px] last:border-b-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08] ${
                    on ? "bg-lime-50" : "hover:bg-[#FAFAF8]"
                  }`}
                >
                  <span className="font-mono text-[#202124]" title={e.subjectId}>
                    {shortPid(e.subjectId)}
                  </span>
                  <span className="text-right text-[#202124]">{pct(share(e.moves - e.wrong, e.moves))}</span>
                  <span className="text-right text-[#202124]">{e.typedReplies}</span>
                  <span className="text-right text-[#202124]">{pct(share(e.judged - e.insufficient, e.judged))}</span>
                  <ChevronDownIcon className={`h-4 w-4 justify-self-end text-[#5F6672] transition-transform ${on ? "rotate-180" : ""}`} />
                </button>
              );
            })
          )}
        </div>
      </div>
      {selected && (
        <ParticipantDetail
          key={selected}
          id={selected}
          chat={chat}
          coded={coded}
          transcript={transcripts.find((t) => t.id === selected)}
          onClose={() => setSelected(null)}
        />
      )}
      <p className="mt-3 text-[12px] text-[#5F6672]">
        Moves correct: share of drag and pass/fail moves that were right. Sufficient: explanations the AI tutor judged
        sufficient.
      </p>
    </ChartCard>
  );
}

/* ------------------------------------------- instruction duration card -- */

/**
 * Median time in instruction, then each part's own median as a bar. Medians
 * don't add up, so "Other" is the total minus the parts (when positive).
 */
function DurationCard({
  arm,
  total,
  parts,
  otherNote,
}: {
  arm: "agent" | "lesson";
  total: number | null;
  parts: { label: string; minutes: number | null }[];
  otherNote: string;
}) {
  const color = ARMS.find((a) => a.key === arm)!.color;
  const shown = parts.filter((p) => p.minutes != null) as { label: string; minutes: number }[];
  const sum = shown.reduce((s, p) => s + p.minutes, 0);
  const rows = total != null && total - sum > 0.05 ? [...shown, { label: "Other", minutes: total - sum }] : shown;
  const most = Math.max(0.1, ...rows.map((r) => r.minutes));
  return (
    <div className={`${CARD} mt-3 p-5`}>
      <div className="flex items-start justify-between gap-3 border-b border-[#EDEEF0] pb-3">
        <div>
          <p className="text-[17px] font-semibold text-[#202124]">Instruction duration</p>
          <p className="text-[13px] text-[#5F6672]">Median time, completers only</p>
        </div>
        <p className="text-[28px] font-semibold leading-tight text-[#202124]">{mins(total)}</p>
      </div>
      {rows.length === 0 ? (
        <p className="pt-3 text-sm text-[#5F6672]">No timings yet.</p>
      ) : (
        <div className="space-y-2.5 pt-3">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_64px] items-center gap-3">
              <span className="truncate text-sm text-[#202124]" title={r.label === "Other" ? otherNote : r.label}>
                {r.label}
              </span>
              <div className="h-2.5 rounded-full bg-[#EDEEF0]" aria-hidden>
                <div
                  className="h-2.5 rounded-full"
                  style={{ width: `max(2px, ${(r.minutes / most) * 100}%)`, background: r.label === "Other" ? "#9AA0A9" : color }}
                />
              </div>
              <span className="text-right text-sm font-semibold text-[#202124]">{mins(r.minutes)}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-[12px] text-[#5F6672]">
        {`Each part is its own median, so the parts don't add up exactly to the total. Other: ${otherNote}.`}
      </p>
    </div>
  );
}

/* ---------------------------------------------------------- Step 1 -- */

/** Scenario 5's Step 1 parts, named for the task (the label is the fill-in sentence). */
const STEP1_TASK: Record<string, { task: string; short: string }> = {
  "1": { task: "Select objective function", short: "Objective function" },
  "2": { task: "Identify optimization goal", short: "Optimization goal" },
};
const taskOf = (p: Step1Part) => STEP1_TASK[p.partId]?.task ?? plainMath(p.label);
const shortOf = (p: Step1Part) => STEP1_TASK[p.partId]?.short ?? plainMath(p.label);

/** First tries at one part: how often each option was picked. */
function ResponseDistribution({ part, attempts }: { part: Step1Part; attempts: Step1Attempt[] }) {
  const first = attempts.filter((a) => a.partId === part.partId && a.attempt === 1);
  return (
    <div className="mb-3 rounded-lg bg-[#FAFAF8] p-4">
      <p className="text-[14px] font-medium text-[#202124]">{`${shortOf(part)} — first-try responses`}</p>
      <p className="text-[12px] text-[#5F6672]">
        <MathDisplay className="inline" text={part.label.replace(/[▁]+/g, "____")} />
        {` · ${first.length} ${first.length === 1 ? "response" : "responses"}`}
      </p>
      <div className="mt-3 space-y-2">
        {part.choices.map((c) => {
          const n = first.filter((a) => a.choiceId === c.choiceId).length;
          const share = first.length ? n / first.length : 0;
          return (
            <div key={c.choiceId}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="inline-flex items-center gap-1.5 text-[#202124]">
                  {c.correct && <CheckCircledIcon className="h-3.5 w-3.5 text-[#15803D]" aria-label="correct option" />}
                  <MathDisplay className="inline" text={c.choiceText} />
                  {c.correct && <span className="text-[12px] text-[#15803D]">correct</span>}
                </span>
                <span className="font-semibold text-[#202124]">{`${pct(share)} (${n})`}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[#EDEEF0]" aria-hidden>
                <div
                  className="h-2 rounded-full"
                  style={{ width: `${share * 100}%`, background: c.correct ? AGENT_COLOR : "#9AA0A9" }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Step1TaskPerformance({ step1 }: { step1: InstructionAnalysis["agent"]["step1"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const grid = "grid grid-cols-[minmax(0,2fr)_72px_72px_24px] items-center gap-3";
  return (
    <ChartCard title="Task performance" subtitle="Open a task for the options picked on the first try.">
      <div className={`${grid} border-b border-[#E2E4E7] pb-2 text-[12px] font-semibold text-[#5F6672]`}>
        <span>Task</span>
        <span className="text-right">First try</span>
        <span className="text-right">Attempts</span>
        <span />
      </div>
      {step1.parts.map((p) => {
        const isOpen = open === p.partId;
        return (
          <div key={p.partId} className="border-b border-[#EDEEF0] last:border-b-0">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : p.partId)}
              className={`${grid} w-full py-2.5 text-left text-[13px] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]`}
            >
              <span>
                <span className="block font-medium text-[#202124]">{taskOf(p)}</span>
                <span className="block text-[12px] text-[#5F6672]">{`Part ${p.partId} · ${p.participants} ${p.participants === 1 ? "person" : "people"}`}</span>
              </span>
              <span className="text-right font-semibold" style={{ color: p.firstTryCorrect != null && p.firstTryCorrect < 0.5 ? "#B91C1C" : "#202124" }}>
                {pct(p.firstTryCorrect)}
              </span>
              <span className="text-right text-[#202124]">{p.meanTries == null ? "—" : p.meanTries.toFixed(1)}</span>
              <ChevronDownIcon className={`h-4 w-4 justify-self-end text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && <ResponseDistribution part={p} attempts={step1.attempts} />}
          </div>
        );
      })}
    </ChartCard>
  );
}

function QualityKey() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#5F6672]">
      {CATEGORIES.map((c) => (
        <span key={c} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: CATEGORY_FILL[c] }} />
          {CATEGORY_LABELS[c]}
        </span>
      ))}
    </div>
  );
}

/** A stacked bar of explanation categories, with % inside segments wide enough to hold it. */
function CategoryStack({ cats, tall }: { cats: (ExplanationCategory | null)[]; tall?: boolean }) {
  const coded = cats.filter((c): c is ExplanationCategory => c != null);
  if (!coded.length) return <div className={`${tall ? "h-6" : "h-3"} rounded-md bg-[#EDEEF0]`} />;
  return (
    <div className={`flex ${tall ? "h-6" : "h-3"} overflow-hidden rounded-md`}>
      {CATEGORIES.map((c) => {
        const n = coded.filter((x) => x === c).length;
        const s = n / coded.length;
        return n ? (
          <div
            key={c}
            title={`${CATEGORY_LABELS[c]}: ${n} (${pct(s)})`}
            className="flex items-center justify-center text-[12px] font-medium"
            style={{ width: `${s * 100}%`, background: CATEGORY_FILL[c], color: c === "blank" || c === "restates" ? "#202124" : "#FFFFFF" }}
          >
            {tall && s >= 0.1 ? pct(s) : ""}
          </div>
        ) : null;
      })}
    </div>
  );
}

function Step1Quality({ step1 }: { step1: InstructionAnalysis["agent"]["step1"] }) {
  const [open, setOpen] = useState(false);
  return (
    <ChartCard title="Explanation quality" subtitle="Every try's explanation, by AI-coded category.">
      <QualityKey />
      <div className="mt-3 space-y-3">
        {step1.parts.map((p) => {
          const cats = step1.attempts.filter((a) => a.partId === p.partId).map((a) => a.category);
          const coded = cats.filter((c) => c != null);
          const real = coded.length ? coded.filter((c) => c === "reasoning").length / coded.length : null;
          const uncoded = cats.length - coded.length;
          return (
            <div key={p.partId}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="font-medium text-[#202124]">{shortOf(p)}</span>
                <span className="text-[#5F6672]">
                  {`${pct(real)} reasoning · ${cats.length} ${cats.length === 1 ? "try" : "tries"}${uncoded ? ` · ${uncoded} not coded` : ""}`}
                </span>
              </div>
              <div className="mt-1">
                <CategoryStack cats={cats} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 border-t border-[#EDEEF0] pt-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center justify-between rounded-lg py-1.5 text-left text-sm font-medium text-[#202124] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
        >
          <span className="flex items-center gap-2">
            <PersonIcon className="h-4 w-4 text-[#5F6672]" />
            {open ? "Hide participant explanations" : "Explore participant explanations"}
          </span>
          <ChevronDownIcon className={`h-4 w-4 text-[#5F6672] transition-transform ${open ? "rotate-180" : "-rotate-90"}`} />
        </button>
        {open &&
          step1.parts.map((p) => (
            <div key={p.partId} className="mt-3">
              <p className="text-[13px] font-semibold text-[#202124]">{shortOf(p)}</p>
              <Step1Explanations attempts={step1.attempts.filter((a) => a.partId === p.partId)} />
            </div>
          ))}
      </div>
    </ChartCard>
  );
}

const ORDINAL = ["First", "Second", "Third"];

/** Does explanation quality improve with each try? Step 1 tries grouped by attempt number. */
function QualityAcrossAttempts({ attempts }: { attempts: Step1Attempt[] }) {
  const groups = [1, 2, 3].map((k) => ({
    label: k < 3 ? `${ORDINAL[k - 1]} attempt` : "Third attempt or later",
    list: attempts.filter((a) => (k < 3 ? a.attempt === k : a.attempt >= 3)),
  }));
  const shown = groups.filter((g) => g.list.length);
  return (
    <ChartCard
      title="Explanation quality across attempts"
      subtitle="Step 1 explanations grouped by try, all parts together. Share of coded explanations in each category."
    >
      {shown.length === 0 ? (
        <p className="text-sm text-[#5F6672]">No Step 1 explanations yet.</p>
      ) : (
        <>
          <div className="space-y-3">
            {shown.map((g) => {
              const coded = g.list.filter((a) => a.category).length;
              return (
                <div key={g.label}>
                  <div className="flex items-baseline justify-between text-[13px]">
                    <span className="font-medium text-[#202124]">{g.label}</span>
                    <span className="text-[#5F6672]">
                      {`${g.list.length} ${g.list.length === 1 ? "explanation" : "explanations"}${coded < g.list.length ? ` · ${g.list.length - coded} not coded` : ""}`}
                    </span>
                  </div>
                  <div className="mt-1">
                    <CategoryStack cats={g.list.map((a) => a.category)} tall />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3">
            <QualityKey />
          </div>
          {attempts.length < 20 && (
            <p className="mt-2 text-[12px] text-[#5F6672]">
              {`Only ${attempts.length} explanations so far: later attempts come only from people who got earlier ones wrong, so compare with care.`}
            </p>
          )}
        </>
      )}
    </ChartCard>
  );
}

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
        <DurationCard
          arm="agent"
          total={agent.minutes}
          parts={agent.steps.map((s) => ({ label: s.step.replace(/^Step \d · /, ""), minutes: s.minutes }))}
          otherNote="intro screens and moving between steps"
        />

        <StepHeading id="instr-step1" title="Step 1 · Write the question">
          Select a mathematical option, explain the choice, and revise after AI feedback until it&rsquo;s right.
        </StepHeading>
        <div className="mt-3 space-y-4">
          <Step1TaskPerformance step1={agent.step1} />
          <Step1Quality step1={agent.step1} />
          <QualityAcrossAttempts attempts={agent.step1.attempts} />
        </div>

        <StepHeading id="instr-step2" title="Step 2 · Build the rubric">
          Include or exclude each criterion, then submit; resubmit until every decision is right.
        </StepHeading>
        <RubricSummary rubric={agent.rubric} />

        <StepHeading id="instr-step3" title="Step 3 · Grade the AI students">
          For each AI student&rsquo;s answer, participants decide, criterion by criterion, which step it applies to and
          whether it passes.
        </StepHeading>
        {agent.aiStudents.some((x) => x.decisions) ? (
          <div className="space-y-4">
            <AiStudentTiles students={agent.aiStudents} />
            <GradingMatrix spots={agent.hardSpots} students={agent.aiStudents.map((x) => x.answer)} />
            <TutorAssistance students={agent.aiStudents} />
            <ExplanationQuality list={agent.chatExplanations} />
            {chat && <ReplyTimeQuality chat={chat} coded={agent.chatExplanations} />}
            <div id="instr-explorer" className="scroll-mt-6">
              {chat ? (
                <ParticipantExplorer chat={chat} coded={agent.chatExplanations} transcripts={transcripts} />
              ) : (
                <p className="text-sm text-[#5F6672]">No Step 3 conversations yet.</p>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-[#5F6672]">No grading yet.</p>
        )}
      </ArmBlock>

      {/* ------------------------------------------------------ control arm */}
      <ArmBlock id="instr-control" arm="lesson" title="Control arm (lessons)" n={control.participants}>
        <DurationCard
          arm="lesson"
          total={control.minutes}
          parts={control.lessons.map((l) => ({ label: l.lesson, minutes: l.minutes }))}
          otherNote="moving between lessons"
        />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile label="Right on the first try" value={pct(control.rightFirst)} note="all questions" />
          <Tile label="Hint opened" value={pct(control.hintShare)} note="of questions that have hints" />
          <Tile label="Right after a hint" value={pct(control.rightAfterHint)} note="next try after opening one" />
        </div>

        <div className="mt-6">
          <ChallengingQuestions questions={control.questions} />
        </div>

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
                {rows.length ? (
                  <QuestionPerformance rows={rows} />
                ) : (
                  <p className="text-sm text-[#5F6672]">No answers yet.</p>
                )}
              </div>
            </div>
          );
        })}
      </ArmBlock>
    </>
  );
}
