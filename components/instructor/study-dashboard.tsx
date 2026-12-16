"use client";

/**
 * Presentation pieces for the instructor results dashboard
 * (components/instructor/study-results.tsx): the arm colours, the side menu,
 * per-section arm filters, collapsible cards, and the Student performance
 * section. Pure UI — every number comes from the /api/grading-export summary.
 */

import { Fragment, useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  BarChartIcon,
  CheckCircledIcon,
  ExclamationTriangleIcon,
  InfoCircledIcon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardIcon,
  ClockIcon,
  MagicWandIcon,
  PersonIcon,
  ReaderIcon,
  DownloadIcon,
  MagnifyingGlassIcon,
} from "@radix-ui/react-icons";
import MathDisplay from "@/components/math-display";
import { FORCED_CONDITION } from "@/lib/condition";
import type { PosttestEffort } from "@/lib/tests/posttest-effort";
import {
  ARMS,
  ArmName,
  accuracyCell,
  ArmTag,
  CARD,
  ChartCard,
  MetricCard,
  EmptyState,
  Legend,
  LegendItem,
  MUTED,
  Notice,
  INPUT,
  SegmentedControl,
  Select,
  ShortId,
  Swatch,
  armLabel,
  armMeta,
  changeColor,
  fmt1,
  signed,
  type Arm,
} from "./dashboard-ui";
import {
  GOAL_LABELS,
  SHARED_PAGE_ITEMS,
  SHARED_PAGE_LABEL,
  type Insights,
  type ItemStat,
} from "@/lib/tests/insights";
import { TYPING_TOLERANCE, instructionFlags, type AiCheck } from "@/lib/tests/ai-check";
import type { AiMinutes, AiPerformance, AiPerformanceRow } from "@/lib/tests/ai-performance";
import {
  STOP_LABELS,
  type ScreeningOutcomes,
  type ScreeningPerson,
  type Stop,
  type StopKind,
} from "@/lib/tests/screening-outcomes";
import type { ConvTurn, SurveyItemSummary } from "@/lib/tests/flow";

/* ------------------------------------------------------------------ arms -- */

// Arm colours, cards and the small shared pieces live in dashboard-ui.tsx;
// re-exported here so existing imports keep working.
export {
  ARMS,
  ArmName,
  ArmTag,
  ArmsLegend,
  CARD,
  Swatch,
  armLabel,
  armMeta,
  type Arm,
} from "./dashboard-ui";

/** Show the "preliminary results" warning while either arm has fewer completers than this. */
export const MIN_COMPLETERS = 10;

/** Prominent while the sample is small: results are preliminary and shouldn't be generalized. */
export function SmallSampleNote({ counts }: { counts: Record<Arm, number> }) {
  if (ARMS.every((a) => counts[a.key] >= MIN_COMPLETERS)) return null;
  const people = (n: number) => `${n} ${n === 1 ? "completer" : "completers"}`;
  return (
    <Notice tone="warning" title="Preliminary results">
      {`So far: ${people(counts.agent)} in the Agent arm and ${people(
        counts.lesson
      )} in the Control arm, counting only those included in the analysis. With fewer than ${MIN_COMPLETERS} per arm, these numbers describe only these participants: they shouldn’t be generalized or read as effects of the instruction.`}
    </Notice>
  );
}

/* ------------------------------------------------------------- side menu -- */

type NavNode = {
  id: string;
  label: string;
  /** Top-level items only: a small monochrome icon. */
  icon?: ComponentType<{ className?: string }>;
  children?: NavNode[];
};

/**
 * The side menu, in four groups (dashboard redesign, 2026-12-07). Items are in
 * page order: the scroll-spy relies on it. Every section and sub-section keeps
 * its anchor id.
 */
export const NAV: { group: string; items: NavNode[] }[] = [
  {
    group: "Study overview",
    items: [
      {
        id: "student-performance",
        label: "Student performance",
        icon: BarChartIcon,
        children: [{ id: "question-details", label: "Question analysis" }],
      },
      { id: "time", label: "Time analysis", icon: ClockIcon },
    ],
  },
  {
    group: "Study monitoring",
    items: [
      {
        id: "data-quality",
        label: "Data quality",
        icon: CheckCircledIcon,
        children: [
          { id: "screening", label: "Screening" },
          { id: "screened-out", label: "Out at the screener" },
          { id: "stopped-at-pretest", label: "Out at the pre-test" },
          { id: "left-the-study", label: "Left the study" },
          { id: "excluded", label: "Excluded" },
          { id: "ai-flags", label: "AI-use flags" },
          { id: "posttest-effort", label: "Post-test effort" },
        ],
      },
      { id: "participants", label: "Participants", icon: PersonIcon },
      { id: "ai-performance", label: "AI usage monitoring", icon: MagicWandIcon },
    ],
  },
  {
    group: "Detailed analysis",
    items: [
      {
        id: "instruction",
        label: "Instruction",
        icon: ReaderIcon,
        children: [
          { id: "instr-glance", label: "At a glance" },
          {
            id: "instr-agent",
            label: "Agent arm",
            children: [
              { id: "instr-step1", label: "Step 1 · question" },
              { id: "instr-step2", label: "Step 2 · rubric" },
              { id: "instr-step3", label: "Step 3 · grading" },
            ],
          },
          {
            id: "instr-control",
            label: "Control arm",
            children: [
              { id: "instr-lesson-1", label: "Lesson 1" },
              { id: "instr-lesson-2", label: "Lesson 2" },
            ],
          },
        ],
      },
      {
        id: "surveys",
        label: "Surveys",
        icon: ClipboardIcon,
        children: [
          { id: "pre-survey", label: "Pre-survey" },
          { id: "post-survey", label: "Post-survey" },
        ],
      },
    ],
  },
  { group: "Data", items: [{ id: "downloads", label: "Downloads", icon: DownloadIcon }] },
];

/** `sub`: one level in; `depth: 2`: two levels in (e.g. Step 1 under Agent arm). */
export type MenuItem = { id: string; label: string; sub?: boolean; depth?: 2 };

const flatNav = (nodes: NavNode[], level = 0): MenuItem[] =>
  nodes.flatMap((n) => [
    { id: n.id, label: n.label, ...(level ? { sub: true } : {}), ...(level === 2 ? { depth: 2 as const } : {}) },
    ...flatNav(n.children ?? [], level + 1),
  ]);

/** Every menu entry in page order (the scroll-spy's list). */
export const MENU: MenuItem[] = NAV.flatMap((g) => flatNav(g.items));

/** Does `node` or anything under it have this id? */
const contains = (node: NavNode, id: string): boolean =>
  node.id === id || (node.children ?? []).some((c) => contains(c, id));

/**
 * Sticky side menu, scrollable on its own. Highlights the section in view (the
 * most specific entry whose element crosses the top third of the viewport) and
 * smooth-scrolls on click; `onSelect` lets the page open a collapsed section.
 * Sub-sections show only under the section in view, or once opened with the
 * chevron.
 */
export function SideMenu({ onSelect }: { onSelect?: (id: string) => void }) {
  const [active, setActive] = useState<string>(MENU[0].id);
  /** Opened (true) or closed (false) by hand; otherwise open only around the active entry. */
  const [manual, setManual] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        // Sections contain their sub-sections, so the last visible entry in menu
        // order is the most specific one in view.
        const current = [...MENU].reverse().find((m) => visible.has(m.id));
        if (current) setActive(current.id);
      },
      { rootMargin: "-15% 0px -70% 0px" }
    );
    for (const m of MENU) {
      const el = document.getElementById(m.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  const go = (id: string) => {
    onSelect?.(id);
    setActive(id);
    // After any section opened by onSelect has rendered.
    requestAnimationFrame(() =>
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  };

  const isOpen = (n: NavNode) => manual[n.id] ?? contains(n, active);

  const renderNode = (n: NavNode, level: number): ReactNode => {
    const hasKids = !!n.children?.length;
    const open = hasKids && isOpen(n);
    const current = active === n.id;
    const inside = !current && contains(n, active);
    const Icon = n.icon;
    const pad = level === 0 ? "pl-2.5" : level === 1 ? "pl-9" : "pl-12";
    const size = level === 0 ? "text-sm font-medium" : level === 1 ? "text-[13.5px]" : "text-[13px]";
    return (
      <li key={n.id}>
        <div
          className={`flex items-center rounded-lg transition-colors ${
            current ? "bg-lime-100 text-lime-900" : inside ? "text-[#202124]" : "text-[#3C4043] hover:bg-[#EAEAE6]"
          }`}
        >
          <button
            type="button"
            onClick={() => go(n.id)}
            aria-current={current ? "location" : undefined}
            className={`flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pr-2 text-left ${pad} ${size} ${
              current || inside ? "font-semibold" : ""
            } rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]`}
          >
            {Icon && <Icon className={`h-4 w-4 shrink-0 ${current ? "text-[#3F6F06]" : "text-[#5F6672]"}`} />}
            <span className="min-w-0">{n.label}</span>
          </button>
          {hasKids && (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} ${n.label} sub-sections`}
              onClick={() => setManual((m) => ({ ...m, [n.id]: !open }))}
              className="mr-1 rounded-md p-1 text-[#5F6672] hover:bg-black/5 hover:text-[#202124] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
            >
              <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />
            </button>
          )}
        </div>
        {open && <ul className="mt-0.5 space-y-0.5">{n.children!.map((c) => renderNode(c, level + 1))}</ul>}
      </li>
    );
  };

  return (
    <nav
      aria-label="On this page"
      className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto lg:pr-1"
    >
      {NAV.map((g, i) => (
        <div key={g.group} className={i ? "mt-5 border-t border-[#E2E4E7] pt-4" : ""}>
          <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#5F6672]">{g.group}</p>
          <ul className="mt-1.5 space-y-0.5">{g.items.map((n) => renderNode(n, 0))}</ul>
        </div>
      ))}
    </nav>
  );
}

/* --------------------------------------------------------- section bits -- */

/** A section heading, with an optional arm-filter control on the right. */
export function SectionHeading({
  id,
  title,
  filter,
  onFilter,
}: {
  id: string;
  title: string;
  /** Pass `filter`/`onFilter` to give the section its own arm filter. */
  filter?: Arm | null;
  onFilter?: (arm: Arm | null) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={`${id}-heading`} className="text-2xl font-semibold tracking-tight text-[#202124]">
          {title}
        </h2>
      </div>
      {onFilter && (
        <SegmentedControl
          label="Show arm"
          value={filter ?? "both"}
          onChange={(v) => onFilter(v === "both" ? null : v)}
          options={[
            { value: "both", label: "Both arms" },
            { value: "agent", label: "Agent" },
            { value: "lesson", label: "Control" },
          ]}
        />
      )}
    </div>
  );
}

/** A white card whose body opens and closes; `open` is controlled by the page. */
export function Collapsible({
  id,
  title,
  meta,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  meta?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div id={id} className={`${CARD} scroll-mt-6`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-body`}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span className="text-[15px] text-[#5F6672]">
          <span className="font-semibold text-[#202124]">{title}</span>
          {meta && <> · {meta}</>}
        </span>
        <ChevronDownIcon
          className={`h-4 w-4 shrink-0 text-[#5F6672] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div id={`${id}-body`} className="border-t border-[#E2E4E7] px-5 pb-5">
          {children}
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------- student performance -- */

type ArmData = {
  completers: number;
  /** Completers whose pre- and post-test are both fully graded (the averages' n). */
  scored?: number;
  /** Each of those completers' pre and post totals. */
  scores?: { id: string; pre: number; post: number }[];
  insights: Insights;
  /** Average pre / post totals over completers with both tests, or null. */
  avgPre: number | null;
  avgPost: number | null;
};

/** "17", "17.5" — one decimal only when needed. */
const num = fmt1;
const signedNum = signed;

const pctText = (v: number) => `${Math.round(v * 100)}%`;

function Empty() {
  return <EmptyState />;
}

/** A thin bar: `value` out of `max`, in the arm's colour. */
function ScoreBar({ arm, value, max }: { arm: Arm; value: number; max: number }) {
  return (
    <div className="mt-2 h-1.5 rounded-full bg-[#EDEEF0]" aria-hidden>
      <div
        className="h-1.5 rounded-full"
        style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: armMeta(arm).color }}
      />
    </div>
  );
}

function ArmSummaryCard({ arm, d, max }: { arm: Arm; d: ArmData; max: number }) {
  const has = d.completers > 0 && d.avgPre != null && d.avgPost != null;
  // The change is taken from the rounded averages shown, so the three numbers agree.
  const change = has ? Number(num(d.avgPost!)) - Number(num(d.avgPre!)) : null;
  const scoredNote = d.scored != null && d.scored < d.completers ? ` · ${d.scored} scored` : "";
  return (
    <div className={`${CARD} p-5 sm:p-6`}>
      <div className="flex items-center justify-between gap-2">
        <ArmName arm={arm} className="text-[15px]" />
        <span className={`text-sm ${MUTED}`}>
          n = {d.completers}
          {scoredNote}
        </span>
      </div>
      {d.completers === 0 ? (
        <div className="mt-4">
          <EmptyState />
        </div>
      ) : !has ? (
        <div className="mt-4">
          <EmptyState>Scores appear once both tests are graded.</EmptyState>
        </div>
      ) : (
        <>
          <p className={`mt-4 text-sm ${MUTED}`}>Average score change</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-[36px] font-semibold leading-none" style={{ color: changeColor(change!) }}>
              {signedNum(change!)}
            </span>
            <span className={`text-base ${MUTED}`}>{Math.abs(change!) === 1 ? "point" : "points"}</span>
          </p>
          <div className="mt-5 grid grid-cols-2 gap-6 border-t border-[#EDEEF0] pt-4">
            {(
              [
                ["Pre-test", d.avgPre!],
                ["Post-test", d.avgPost!],
              ] as const
            ).map(([label, v]) => (
              <div key={label}>
                <p className={`text-[13px] ${MUTED}`}>{label}</p>
                <p className="mt-0.5 text-xl font-semibold text-[#202124]">
                  {num(v)}
                  <span className={`text-sm font-normal ${MUTED}`}> / {max}</span>
                </p>
                <ScoreBar arm={arm} value={v} max={max} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ----- performance by skill: three views of the same numbers -- */

type SkillCell = { pre: number; post: number; change: number } | null;
type SkillRow = { goal: string; label: string; byArm: Record<Arm, SkillCell> };

/**
 * One row per skill. Pre and post are % of points, rounded to one decimal; the
 * change is taken from those rounded values, so every view agrees with itself
 * (pre 76.9, post 30.8 → change −46.1, never −46.2).
 */
function skillRows(data: Record<Arm, ArmData>): SkillRow[] {
  const goals = (data.agent.insights.goals.length ? data.agent : data.lesson).insights.goals.map((g) => g.goal);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return goals.map((goal) => ({
    goal,
    label: GOAL_LABELS[goal],
    byArm: Object.fromEntries(
      ARMS.map(({ key }) => {
        const g = data[key].insights.goals.find((x) => x.goal === goal);
        if (data[key].completers === 0 || g?.preAccuracy == null || g.postAccuracy == null) return [key, null];
        const pre = r1(g.preAccuracy * 100);
        const post = r1(g.postAccuracy * 100);
        return [key, { pre, post, change: r1(post - pre) }];
      })
    ) as Record<Arm, SkillCell>,
  }));
}

/** A symmetric axis limit that fits every change, on a tidy step. */
function changeLimit(rows: SkillRow[]): number {
  const m = Math.max(0, ...rows.flatMap((r) => ARMS.map((a) => Math.abs(r.byArm[a.key]?.change ?? 0))));
  return [10, 20, 25, 50, 75, 100].find((s) => s >= m) ?? Math.ceil(m / 25) * 25;
}

const ROW_GRID = "grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3";

/** Change view: bars left (lower) or right (higher) of a zero line, per arm, grouped by skill. */
function SkillChangeChart({ rows }: { rows: SkillRow[] }) {
  const lim = changeLimit(rows);
  const ticks = [-lim, -lim / 2, 0, lim / 2, lim];
  const at = (v: number) => `${50 + (v / lim) * 50}%`;
  return (
    <div>
      <div className="space-y-5">
        {rows.map((r) => (
          <div key={r.goal}>
            <p className="text-[14px] font-medium text-[#202124]">{r.label}</p>
            <div className="mt-1.5 space-y-1">
              {ARMS.map((a) => {
                const c = r.byArm[a.key];
                return (
                  <div key={a.key} className={ROW_GRID}>
                    <span className={`text-[13px] ${MUTED}`}>{a.label}</span>
                    {/* 56 px each side is kept free for the value labels. */}
                    <div className="relative mx-14 h-7">
                      {ticks.map((t) => (
                        <span
                          key={t}
                          aria-hidden
                          className={`absolute inset-y-0 w-px ${t === 0 ? "bg-[#5F6672]" : "bg-[#EDEEF0]"}`}
                          style={{ left: at(t) }}
                        />
                      ))}
                      {c == null ? (
                        <span className={`absolute top-1/2 -translate-y-1/2 pl-2 text-[13px] ${MUTED}`} style={{ left: "50%" }}>
                          no data
                        </span>
                      ) : c.change === 0 ? (
                        <>
                          <span
                            aria-hidden
                            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
                            style={{ left: "50%", background: a.color }}
                          />
                          <span
                            className="absolute top-1/2 -translate-y-1/2 pl-3 text-[13px] font-semibold"
                            style={{ left: "50%", color: changeColor(0) }}
                          >
                            0
                          </span>
                        </>
                      ) : (
                        <>
                          <span
                            title={`${a.label}, ${r.label}: ${signedNum(c.change)} pp (${num(c.pre)}% → ${num(c.post)}%)`}
                            className="absolute top-1/2 h-4 -translate-y-1/2"
                            style={{
                              background: a.color,
                              width: `${(Math.abs(c.change) / lim) * 50}%`,
                              ...(c.change > 0
                                ? { left: "50%", borderRadius: "0 3px 3px 0" }
                                : { right: "50%", borderRadius: "3px 0 0 3px" }),
                            }}
                          />
                          <span
                            className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[13px] font-semibold"
                            style={{
                              color: changeColor(c.change),
                              ...(c.change > 0
                                ? { left: `calc(50% + ${(c.change / lim) * 50}% + 6px)` }
                                : { right: `calc(50% + ${(-c.change / lim) * 50}% + 6px)` }),
                            }}
                          >
                            {signedNum(c.change)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {/* One shared axis. */}
      <div className={`mt-3 ${ROW_GRID}`}>
        <span />
        <div className={`relative mx-14 h-4 text-[12px] ${MUTED}`}>
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(t) }}>
              {t === 0 ? "0" : signedNum(t)}
            </span>
          ))}
        </div>
      </div>
      <div className={`mt-1 ${ROW_GRID}`}>
        <span />
        <div className={`mx-14 flex justify-between text-[12px] ${MUTED}`}>
          <span>← Lower on the post-test</span>
          <span>Higher on the post-test →</span>
        </div>
      </div>
    </div>
  );
}

/** Pre vs. post view: hollow = pre-test, filled = post-test, on one 0–100% scale. */
function SkillPrePostChart({ rows }: { rows: SkillRow[] }) {
  const grid = "grid grid-cols-[64px_minmax(0,1fr)_112px] items-center gap-3";
  return (
    <div>
      <div className="space-y-5">
        {rows.map((r) => (
          <div key={r.goal}>
            <p className="text-[14px] font-medium text-[#202124]">{r.label}</p>
            <div className="mt-1.5 space-y-1">
              {ARMS.map((a) => {
                const c = r.byArm[a.key];
                const same = c != null && c.pre === c.post;
                return (
                  <div key={a.key} className={grid}>
                    <span className={`text-[13px] ${MUTED}`}>{a.label}</span>
                    <div className="relative mx-2 h-7">
                      {[0, 25, 50, 75, 100].map((t) => (
                        <span key={t} aria-hidden className="absolute inset-y-0 w-px bg-[#EDEEF0]" style={{ left: `${t}%` }} />
                      ))}
                      <span aria-hidden className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#E2E4E7]" />
                      {c && (
                        <>
                          <span
                            aria-hidden
                            className="absolute top-1/2 h-0.5 -translate-y-1/2"
                            style={{
                              left: `${Math.min(c.pre, c.post)}%`,
                              width: `${Math.abs(c.post - c.pre)}%`,
                              background: a.color,
                            }}
                          />
                          {/* Equal scores: a ring around the dot, so both stay visible. */}
                          <span
                            title={`Pre-test ${num(c.pre)}%`}
                            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white ${
                              same ? "h-[18px] w-[18px]" : "h-3.5 w-3.5"
                            }`}
                            style={{ left: `${c.pre}%`, borderColor: a.color }}
                          />
                          <span
                            title={`Post-test ${num(c.post)}%`}
                            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                              same ? "h-2 w-2" : "h-3.5 w-3.5"
                            }`}
                            style={{ left: `${c.post}%`, background: a.color }}
                          />
                        </>
                      )}
                    </div>
                    <span className="text-right text-[13px] text-[#202124]">
                      {c ? (
                        <>
                          {num(c.pre)}% → {num(c.post)}%
                        </>
                      ) : (
                        <span className={MUTED}>no data</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className={`mt-3 ${grid}`}>
        <span />
        <div className={`relative mx-2 h-4 text-[12px] ${MUTED}`}>
          {[0, 25, 50, 75, 100].map((t) => (
            <span
              key={t}
              className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
              style={{ left: `${t}%` }}
            >
              {t}%
            </span>
          ))}
        </div>
        <span />
      </div>
    </div>
  );
}

/** Table view: the same numbers, grouped under Agent and Control. */
function SkillTable({ rows }: { rows: SkillRow[] }) {
  const th = `px-3 py-2 text-right text-[12px] font-semibold ${MUTED}`;
  const cell = (v: number | undefined, unit: string) => (v == null ? "—" : `${num(v)}${unit}`);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr>
            <th rowSpan={2} className={`px-3 py-2 text-left align-bottom text-[12px] font-semibold ${MUTED}`}>
              Skill
            </th>
            {ARMS.map((a) => (
              <th key={a.key} colSpan={3} className="border-b border-[#E2E4E7] px-3 py-2 text-center text-[13px] font-semibold">
                <span className="inline-flex items-center gap-1.5 text-[#202124]">
                  <Swatch arm={a.key} />
                  {a.label}
                </span>
              </th>
            ))}
          </tr>
          <tr className="border-b border-[#E2E4E7]">
            {ARMS.map((a) => (
              <Fragment key={a.key}>
                <th className={th}>Pre-test</th>
                <th className={th}>Post-test</th>
                <th className={th}>Change</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.goal} className="border-b border-[#EDEEF0] last:border-b-0">
              <td className="px-3 py-3 text-[#202124]">{r.label}</td>
              {ARMS.map((a) => {
                const c = r.byArm[a.key];
                return (
                  <Fragment key={a.key}>
                    <td className="px-3 py-3 text-right text-[#202124]">{cell(c?.pre, "%")}</td>
                    <td className="px-3 py-3 text-right text-[#202124]">{cell(c?.post, "%")}</td>
                    <td className="px-3 py-3 text-right font-semibold" style={{ color: c ? changeColor(c.change) : undefined }}>
                      {c ? `${signedNum(c.change)} pp` : "—"}
                    </td>
                  </Fragment>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type SkillView = "change" | "prepost" | "table";

function SkillsCard({ data }: { data: Record<Arm, ArmData> }) {
  const [view, setView] = useState<SkillView>("change");
  const rows = skillRows(data);
  const anyData = rows.some((r) => ARMS.some((a) => r.byArm[a.key]));
  return (
    <ChartCard
      title="Skill-level performance"
      subtitle={
        view === "prepost"
          ? "Share of points earned on each skill's questions, pre-test and post-test."
          : "Change from pre-test to post-test, in percentage points."
      }
      actions={
        <SegmentedControl
          label="Skill view"
          value={view}
          onChange={setView}
          options={[
            { value: "change", label: "Change" },
            { value: "prepost", label: "Pre vs. post" },
            { value: "table", label: "Table" },
          ]}
        />
      }
    >
      {!anyData ? (
        <Empty />
      ) : (
        <>
          <div className="mb-4">
            <Legend>
              {ARMS.map((a) => (
                <LegendItem key={a.key} mark={<Swatch arm={a.key} />}>
                  {a.label}
                </LegendItem>
              ))}
              {view === "prepost" && (
                <>
                  <LegendItem mark={<span className="h-3 w-3 rounded-full border-2 border-[#5F6672] bg-white" />}>
                    Pre-test
                  </LegendItem>
                  <LegendItem mark={<span className="h-3 w-3 rounded-full bg-[#5F6672]" />}>Post-test</LegendItem>
                </>
              )}
            </Legend>
          </div>
          {view === "change" && <SkillChangeChart rows={rows} />}
          {view === "prepost" && <SkillPrePostChart rows={rows} />}
          {view === "table" && <SkillTable rows={rows} />}
        </>
      )}
    </ChartCard>
  );
}

function DistributionPanel({
  title,
  bands,
  data,
  which,
}: {
  title: string;
  bands: string[];
  data: Record<Arm, ArmData>;
  which: "scorePre" | "scorePost";
}) {
  const share = (arm: Arm, label: string) => {
    const list = data[arm].insights[which];
    const total = list.reduce((s, b) => s + b.count, 0);
    if (!total) return 0;
    return (list.find((b) => b.label === label)?.count ?? 0) / total;
  };
  return (
    <div>
      <p className="text-[15px] font-semibold text-[#202124]">{title}</p>
      <div className="mt-3 flex gap-2">
        <div className={`flex h-44 flex-col justify-between pb-0 text-right text-[12px] ${MUTED}`}>
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div className="flex-1">
          <div className="relative h-44 border-b border-[#C9CCD1]">
            <div className="absolute inset-x-0 top-0 border-t border-[#EDEEF0]" />
            <div className="absolute inset-x-0 top-1/2 border-t border-[#EDEEF0]" />
            <div className="absolute inset-0 flex">
              {bands.map((label) => (
                <div key={label} className="flex flex-1 items-end justify-center gap-0.5">
                  {ARMS.map((a) => {
                    const s = share(a.key, label);
                    return (
                      <div
                        key={a.key}
                        title={`${a.label} · ${label}: ${Math.round(s * 100)}%`}
                        className="w-[30%] max-w-5"
                        style={{ height: `${s * 100}%`, background: a.color }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-2 flex">
            {bands.map((label) => (
              <span key={label} className={`flex-1 text-center text-[12px] ${MUTED}`}>
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ----- score distributions: change, banded pre vs. post, paired -- */

type DistView = "change" | "bands" | "paired";

/** Each completer's post − pre, as a bar per change value and arm. */
function ScoreChangeChart({ data, max }: { data: Record<Arm, ArmData>; max: number }) {
  const step = Math.max(1, Math.round(max / 3));
  const lim = step * 3 >= max ? step * 3 : max;
  const ticks = [-3, -2, -1, 0, 1, 2, 3].map((k) => k * step);
  const at = (v: number) => `${50 + (v / lim) * 50}%`;
  const counts = new Map<string, number>();
  for (const a of ARMS)
    for (const s of data[a.key].scores ?? []) {
      const k = `${a.key}|${s.post - s.pre}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  const most = Math.max(1, ...counts.values());
  return (
    <div>
      <div className="relative mx-4 h-44 border-b border-[#C9CCD1]">
        <span aria-hidden className="absolute inset-y-0 border-l border-dashed border-[#5F6672]" style={{ left: "50%" }} />
        {[...counts.entries()].map(([k, n]) => {
          const [arm, v] = k.split("|");
          const meta = armMeta(arm as Arm);
          const dx = arm === "agent" ? -9 : 9;
          return (
            <div
              key={k}
              title={`${meta.label}: ${n} ${n === 1 ? "person" : "people"} changed by ${signed(Number(v))} points`}
              className="absolute bottom-0 flex w-4 -translate-x-1/2 flex-col items-center"
              style={{ left: `calc(${at(Number(v))} + ${dx}px)`, height: `${(n / most) * 85}%` }}
            >
              <span className="-mt-5 text-[12px] font-semibold text-[#202124]">{n}</span>
              <span className="w-full flex-1 rounded-t-sm" style={{ background: meta.color }} />
            </div>
          );
        })}
      </div>
      <div className="relative mx-4 mt-1 h-4 text-[12px] text-[#5F6672]">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: at(t) }}>
            {t === 0 ? "0" : signed(t)}
          </span>
        ))}
      </div>
      <p className="mt-2 text-center text-[12px] text-[#5F6672]">Change in total score, post − pre (points, out of {max})</p>
    </div>
  );
}

/** One line per completer, pre-test (hollow) to post-test (filled), on the 0–max scale. */
function PairedScoresChart({ data, max }: { data: Record<Arm, ArmData>; max: number }) {
  const rows = ARMS.flatMap((a) => (data[a.key].scores ?? []).map((s) => ({ ...s, arm: a.key })));
  const at = (v: number) => `${(v / max) * 100}%`;
  // Thirds when they're whole numbers (0, 7, 14, 21), else quarters.
  const parts = max % 3 === 0 ? 3 : 4;
  const ticks = Array.from({ length: parts + 1 }, (_, i) => Math.round((i / parts) * max));
  return (
    <div>
      <div className="space-y-1.5">
        {rows.map((r) => {
          const meta = armMeta(r.arm);
          const same = r.pre === r.post;
          return (
            <div key={r.id} className="grid grid-cols-[96px_minmax(0,1fr)_88px] items-center gap-3">
              <span className="truncate font-mono text-[12px] text-[#5F6672]" title={r.id}>
                {r.id.length > 12 ? `${r.id.slice(0, 4)}…${r.id.slice(-4)}` : r.id}
              </span>
              <div className="relative mx-2 h-6">
                {ticks.map((t) => (
                  <span key={t} aria-hidden className="absolute inset-y-0 w-px bg-[#EDEEF0]" style={{ left: at(t) }} />
                ))}
                <span
                  aria-hidden
                  className="absolute top-1/2 h-0.5 -translate-y-1/2"
                  style={{ left: at(Math.min(r.pre, r.post)), width: `${(Math.abs(r.post - r.pre) / max) * 100}%`, background: meta.color }}
                />
                <span
                  title={`${meta.label} · pre-test ${r.pre}`}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white ${same ? "h-[18px] w-[18px]" : "h-3.5 w-3.5"}`}
                  style={{ left: at(r.pre), borderColor: meta.color }}
                />
                <span
                  title={`${meta.label} · post-test ${r.post}`}
                  className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${same ? "h-2 w-2" : "h-3.5 w-3.5"}`}
                  style={{ left: at(r.post), background: meta.color }}
                />
              </div>
              <span className="text-right text-[13px] text-[#202124]">
                {`${r.pre} → ${r.post} `}
                <span className="font-semibold" style={{ color: changeColor(r.post - r.pre) }}>
                  {`(${signed(r.post - r.pre)})`}
                </span>
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 grid grid-cols-[96px_minmax(0,1fr)_88px] gap-3">
        <span />
        <div className="relative mx-2 h-4 text-[12px] text-[#5F6672]">
          {ticks.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full" style={{ left: at(t) }}>
              {t}
            </span>
          ))}
        </div>
        <span />
      </div>
    </div>
  );
}

function ScoreDistributions({ data, max, bands }: { data: Record<Arm, ArmData>; max: number; bands: string[] }) {
  const [view, setView] = useState<DistView>("change");
  const any = ARMS.some((a) => (data[a.key].scores ?? []).length > 0);
  return (
    <ChartCard
      title="Score distributions"
      subtitle={
        view === "change"
          ? "How much each completer's total score moved, per arm."
          : view === "bands"
            ? `Share of each arm's completers per score band, out of ${max}.`
            : "Each completer's pre-test and post-test total, side by side."
      }
      actions={
        <SegmentedControl
          label="Score view"
          value={view}
          onChange={setView}
          options={[
            { value: "change", label: "Score change" },
            { value: "bands", label: "Pre vs. post" },
            { value: "paired", label: "Paired scores" },
          ]}
        />
      }
    >
      <div className="mb-4">
        <Legend>
          {ARMS.map((a) => (
            <LegendItem key={a.key} mark={<Swatch arm={a.key} />}>
              {`${a.label} (n = ${(data[a.key].scores ?? []).length})`}
            </LegendItem>
          ))}
          {view === "paired" && (
            <>
              <LegendItem mark={<span className="h-3 w-3 rounded-full border-2 border-[#5F6672] bg-white" />}>Pre-test</LegendItem>
              <LegendItem mark={<span className="h-3 w-3 rounded-full bg-[#5F6672]" />}>Post-test</LegendItem>
            </>
          )}
        </Legend>
      </div>
      {!any ? (
        <Empty />
      ) : view === "change" ? (
        <ScoreChangeChart data={data} max={max} />
      ) : view === "bands" ? (
        <div className="grid gap-8 md:grid-cols-2">
          <DistributionPanel title="Pre-test" bands={bands} data={data} which="scorePre" />
          <DistributionPanel title="Post-test" bands={bands} data={data} which="scorePost" />
        </div>
      ) : (
        <PairedScoresChart data={data} max={max} />
      )}
    </ChartCard>
  );
}

/* ----- question-level analysis: overview, all questions, heatmap -- */

type QView = "overview" | "all" | "heatmap";
type QRank = "post" | "pre" | "drop" | "gain" | "gap";

const Q_RANKS: { value: QRank; label: string; note: string }[] = [
  { value: "post", label: "Lowest post-test scores", note: "% of points on the post-test" },
  { value: "pre", label: "Lowest pre-test scores", note: "% of points on the pre-test" },
  { value: "drop", label: "Biggest drop, pre → post", note: "change in percentage points" },
  { value: "gain", label: "Biggest gain, pre → post", note: "change in percentage points" },
  { value: "gap", label: "Biggest gap between arms (post-test)", note: "% of points on the post-test" },
];

/** Questions grouped by skill, in the skills' order. */
function bySkill(items: ItemStat[]) {
  return GOAL_ORDER.map((goal) => ({ goal, items: items.filter((i) => i.goal === goal) })).filter((g) => g.items.length);
}

/** "33.3%" — one decimal only when needed. */
const pct1 = (v: number | null | undefined) => (v == null ? "—" : `${fmt1(v * 100)}%`);
/** Post − pre in percentage points, from the same one-decimal values shown. */
const deltaPp = (s?: ItemStat) =>
  s?.preAccuracy == null || s.postAccuracy == null
    ? null
    : Math.round((Number(fmt1(s.postAccuracy * 100)) - Number(fmt1(s.preAccuracy * 100))) * 10) / 10;

function SkillRow({ label, span }: { label: string; span: string }) {
  return (
    <div className="mt-2 rounded-md bg-[#F1F1EE] px-3 py-1.5 text-[12px] font-semibold text-[#3C4043]" style={{ gridColumn: span }}>
      {label}
    </div>
  );
}

/** All questions: pre, post and change per arm, grouped by skill; a row opens to score spread and rubric. */
function QuestionPerformanceTable({
  data,
  items,
  criterionLabel,
}: {
  data: Record<Arm, ArmData>;
  items: ItemStat[];
  criterionLabel: (id: string) => string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const stat = (arm: Arm, id: string) =>
    data[arm].completers > 0 ? data[arm].insights.items.find((i) => i.itemId === id) : undefined;
  const grid = "grid grid-cols-[minmax(150px,2fr)_repeat(6,minmax(48px,0.7fr))_24px] items-center gap-x-2";
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[640px]">
        <p className="mb-2 text-[13px] text-[#5F6672]">Percentage of available marks earned</p>
        {/* Arm headers over their three columns. */}
        <div className={grid}>
          <span className="text-[12px] font-semibold text-[#5F6672]">Question</span>
          {ARMS.map((a) => (
            <span
              key={a.key}
              className="rounded-md py-1.5 text-center text-[13px] font-semibold"
              style={{ gridColumn: "span 3", background: a.tint, color: a.ink }}
            >
              {a.label}
            </span>
          ))}
          <span />
        </div>
        <div className={`${grid} mt-1 border-b border-[#E2E4E7] pb-2 text-right text-[12px] font-semibold text-[#5F6672]`}>
          <span />
          {ARMS.flatMap((a) => ["Pre", "Post", "Δ pp"].map((h) => <span key={a.key + h}>{h}</span>))}
          <span />
        </div>
        {bySkill(items).map((g) => (
          <div key={g.goal}>
            <div className={grid}>
              <SkillRow label={GOAL_LABELS[g.goal]} span="1 / -1" />
            </div>
            {g.items.map((it) => {
              const { id, name, type } = parseItemLabel(it.label);
              const isOpen = open === it.itemId;
              const armItems = { agent: stat("agent", it.itemId), lesson: stat("lesson", it.itemId) };
              const hasRubric = ARMS.some((a) => (armItems[a.key]?.detail.criteria.length ?? 0) > 0);
              return (
                <div key={it.itemId} className={`border-b border-[#EDEEF0] ${isOpen ? "bg-[#FAFAF8]" : ""}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : it.itemId)}
                    className={`${grid} w-full py-2.5 text-left text-[13px] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-[#202124]">{name}</span>
                      <span className="block text-[12px] text-[#5F6672]">{`${id}${type ? ` · ${type[0].toUpperCase()}${type.slice(1)}` : ""}`}</span>
                    </span>
                    {ARMS.flatMap((a) => {
                      const s = armItems[a.key];
                      const d = deltaPp(s);
                      return [
                        <span key={a.key + "pre"} className="text-right text-[#5F6672]">{pct1(s?.preAccuracy)}</span>,
                        <span key={a.key + "post"} className="text-right font-semibold text-[#202124]">{pct1(s?.postAccuracy)}</span>,
                        <span key={a.key + "d"} className="text-right font-semibold" style={{ color: d == null ? "#5F6672" : changeColor(d) }}>
                          {d == null ? "—" : signed(d)}
                        </span>,
                      ];
                    })}
                    <ChevronDownIcon className={`h-4 w-4 justify-self-end text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                  {isOpen && (
                    <div className={`grid gap-4 px-1 pb-4 pt-1 ${hasRubric ? "md:grid-cols-2" : ""}`}>
                      <ScoreSpread max={it.maxPoints} byArm={armItems} />
                      {hasRubric && <RubricCard byArm={armItems} criterionLabel={criterionLabel} />}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        <p className="mt-3 text-[12px] text-[#5F6672]">
          Δ = post-test minus pre-test, in percentage points. Click a question to expand its details.
        </p>
      </div>
    </div>
  );
}

/** Diverging cell colour for a change in pp: red below zero, green above, white at zero. */
function changeCell(d: number | null): { background: string; color: string } {
  if (d == null) return { background: "#F5F5F3", color: "#5F6672" };
  const t = Math.min(1, Math.abs(d) / 100);
  const end = d >= 0 ? [21, 128, 61] : [185, 28, 28];
  const mix = [255, 255, 255].map((c, i) => Math.round(c + (end[i] - c) * t * 0.85));
  return { background: `rgb(${mix.join(",")})`, color: t > 0.5 ? "#FFFFFF" : "#202124" };
}

type HeatView = "scores" | "change";

function QuestionHeatmap({ data, items }: { data: Record<Arm, ArmData>; items: ItemStat[] }) {
  const [view, setView] = useState<HeatView>("scores");
  const stat = (arm: Arm, id: string) =>
    data[arm].completers > 0 ? data[arm].insights.items.find((i) => i.itemId === id) : undefined;
  const cols = view === "scores" ? 4 : 2;
  const grid = { gridTemplateColumns: `minmax(140px,1.6fr) repeat(${cols}, minmax(64px,1fr))` };
  const cell = "rounded-md py-2 text-center text-[13px] font-semibold";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-[#5F6672]">
          {view === "scores" ? "Percentage of available marks earned" : "Post-test minus pre-test, in percentage points"}
        </p>
        <SegmentedControl
          label="Heatmap values"
          value={view}
          onChange={setView}
          options={[
            { value: "scores", label: "Scores" },
            { value: "change", label: "Score change" },
          ]}
        />
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[480px]">
          <div className="grid gap-1.5 text-center text-[12px] font-semibold text-[#5F6672]" style={grid}>
            <span className="text-left">Question</span>
            {ARMS.map((a) => (
              <span key={a.key} className="inline-flex items-center justify-center gap-1.5" style={{ gridColumn: `span ${cols / 2}` }}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
                {a.label}
              </span>
            ))}
          </div>
          {view === "scores" && (
            <div className="mt-1 grid gap-1.5 border-b border-[#E2E4E7] pb-1.5 text-center text-[12px] text-[#5F6672]" style={grid}>
              <span />
              {ARMS.flatMap((a) => ["Pre", "Post"].map((h) => <span key={a.key + h}>{h}</span>))}
            </div>
          )}
          {bySkill(items).map((g) => (
            <div key={g.goal}>
              <div className="grid" style={grid}>
                <SkillRow label={GOAL_LABELS[g.goal]} span="1 / -1" />
              </div>
              {g.items.map((it) => {
                const { id, name } = parseItemLabel(it.label);
                return (
                  <div key={it.itemId} className="grid items-center gap-1.5 py-1" style={grid}>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] text-[#202124]">{name}</span>
                      <span className="block text-[12px] text-[#5F6672]">{id}</span>
                    </span>
                    {ARMS.flatMap((a) => {
                      const s = stat(a.key, it.itemId);
                      if (view === "change") {
                        const d = deltaPp(s);
                        return [
                          <span key={a.key} className={`${cell} border border-[#E2E4E7]`} style={changeCell(d)} title={`${a.label}: ${d == null ? "no data" : `${signed(d)} pp`}`}>
                            {d == null ? "—" : `${signed(d)} pp`}
                          </span>,
                        ];
                      }
                      return [s?.preAccuracy ?? null, s?.postAccuracy ?? null].map((v, i) => (
                        <span
                          key={`${a.key}${i}`}
                          className={cell}
                          style={accuracyCell(v)}
                          title={`${a.label} ${i ? "post" : "pre"}-test: ${v == null ? "no answers" : pct1(v)}`}
                        >
                          {pct1(v)}
                        </span>
                      ));
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {/* Colour key */}
      <div className="mt-4 max-w-xs">
        <div
          className="h-3 rounded"
          style={{
            background:
              view === "scores"
                ? `linear-gradient(to right, ${accuracyCell(0).background}, ${accuracyCell(0.5).background}, ${accuracyCell(1).background})`
                : `linear-gradient(to right, ${changeCell(-100).background}, #FFFFFF, ${changeCell(100).background})`,
          }}
        />
        <div className="mt-1 flex justify-between text-[12px] text-[#5F6672]">
          {(view === "scores" ? ["0%", "25%", "50%", "75%", "100%"] : ["−100", "−50", "0", "+50", "+100"]).map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        <p className="mt-0.5 text-[12px] text-[#5F6672]">
          {view === "scores" ? "Percentage of available marks earned" : "Change in percentage points"}
        </p>
      </div>
    </div>
  );
}

function QuestionAnalysis({ data, criterionLabel }: { data: Record<Arm, ArmData>; criterionLabel: (id: string) => string }) {
  const [view, setView] = useState<QView>("overview");
  const [rank, setRank] = useState<QRank>("post");
  const items = (data.agent.insights.items.length ? data.agent : data.lesson).insights.items;
  const stat = (arm: Arm, id: string) =>
    data[arm].completers > 0 ? data[arm].insights.items.find((i) => i.itemId === id) : undefined;
  const name = (it: ItemStat) => {
    const { id, name } = parseItemLabel(it.label);
    return { id, name };
  };
  const change = (s?: ItemStat) =>
    s?.preAccuracy != null && s.postAccuracy != null ? Math.round((s.postAccuracy - s.preAccuracy) * 1000) / 10 : null;
  /** The value each arm shows in the overview, and the number the questions are ranked by. */
  const metric = (arm: Arm, id: string): number | null => {
    const s = stat(arm, id);
    if (rank === "pre") return s?.preAccuracy ?? null;
    if (rank === "drop" || rank === "gain") return change(s);
    return s?.postAccuracy ?? null;
  };
  const score = (id: string): number | null => {
    const v = ARMS.map((a) => metric(a.key, id)).filter((x): x is number => x != null);
    if (!v.length) return null;
    if (rank === "gap") return v.length === 2 ? -Math.abs(v[0] - v[1]) : null;
    if (rank === "gain") return -Math.max(...v);
    return Math.min(...v);
  };
  const ranked = items
    .map((it) => ({ it, s: score(it.itemId) }))
    .filter((x) => x.s != null && (rank !== "drop" || x.s < 0) && (rank !== "gain" || x.s < 0))
    .sort((a, b) => a.s! - b.s! || a.it.itemId.localeCompare(b.it.itemId, undefined, { numeric: true }))
    .slice(0, 5)
    .map((x) => x.it);
  const fmt = (v: number | null) =>
    v == null ? "—" : rank === "drop" || rank === "gain" ? `${signed(v)} pp` : pctText(v);
  const color = (v: number | null) =>
    v == null ? "#5F6672" : rank === "drop" || rank === "gain" ? changeColor(v) : "#202124";
  const nameCell = (it: ItemStat) => {
    const { id, name: n } = name(it);
    return (
      <span className="min-w-0">
        <span className="block truncate text-[#202124]">
          <span className="font-semibold">{id}</span> {n}
        </span>
        <span className="block text-[12px] text-[#5F6672]">{GOAL_LABELS[it.goal]}</span>
      </span>
    );
  };

  return (
    <ChartCard
      title="Question-level analysis"
      subtitle="Compare performance across matched pre-test and post-test questions."
      actions={
        <span
          tabIndex={0}
          title="The pre- and post-test are parallel versions (A and B): a question's pre and post are matching items of the same skill, not the same item. Percentages are the share of available marks earned."
          className="rounded-full p-1 text-[#5F6672] hover:text-[#202124] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
          aria-label="About matched questions"
        >
          <InfoCircledIcon className="h-4 w-4" />
        </span>
      }
    >
      <div className="-mt-1 mb-4">
        <SegmentedControl
          label="Question view"
          value={view}
          onChange={setView}
          options={[
            { value: "overview", label: "Overview" },
            { value: "all", label: "All questions" },
            { value: "heatmap", label: "Heatmap" },
          ]}
        />
        <p className="mt-2 text-[12px] text-[#5F6672]">{`${items.length} matched question pairs · parallel test versions A and B`}</p>
      </div>
      {items.length === 0 ? (
        <Empty />
      ) : view === "overview" ? (
        <>
          <Select
            label="Rank questions by"
            value={rank}
            onChange={setRank}
            options={Q_RANKS.map((r) => ({ value: r.value, label: r.label }))}
          />
          <div className="mt-3 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-[#E2E4E7] pb-2 text-[12px] font-semibold text-[#5F6672]">
            <span>Question · {Q_RANKS.find((r) => r.value === rank)!.note}</span>
            {ARMS.map((a) => (
              <span key={a.key} className="inline-flex items-center justify-end gap-1.5">
                <Swatch arm={a.key} />
                {a.label}
              </span>
            ))}
          </div>
          {ranked.length === 0 ? (
            <p className="py-3 text-sm text-[#5F6672]">
              {rank === "drop" ? "No question dropped." : rank === "gain" ? "No question improved." : "No answers yet."}
            </p>
          ) : (
            ranked.map((it) => (
              <div
                key={it.itemId}
                className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-3 border-b border-[#EDEEF0] py-2.5 text-[13px] last:border-b-0"
              >
                {nameCell(it)}
                {ARMS.map((a) => {
                  const v = metric(a.key, it.itemId);
                  return (
                    <span key={a.key} className="text-right font-semibold" style={{ color: color(v) }}>
                      {fmt(v)}
                    </span>
                  );
                })}
              </div>
            ))
          )}
        </>
      ) : view === "all" ? (
        <QuestionPerformanceTable data={data} items={items} criterionLabel={criterionLabel} />
      ) : (
        <QuestionHeatmap data={data} items={items} />
      )}
    </ChartCard>
  );
}

export function StudentPerformance({
  data,
  max,
  bands,
  criterionLabel,
}: {
  data: Record<Arm, ArmData>;
  /** Points each test is out of. */
  max: number;
  /** The score band labels, in order. */
  bands: string[];
  /** Rubric criterion names, for each question's detail. */
  criterionLabel: (id: string) => string;
}) {
  return (
    <>
      <p className={`mt-1 text-[15px] ${MUTED}`}>
        Average pre-test and post-test totals, out of {max}, for participants who finished every step.
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {ARMS.map((a) => (
          <ArmSummaryCard key={a.key} arm={a.key} d={data[a.key]} max={max} />
        ))}
      </div>

      <div className="mt-6">
        <ScoreDistributions data={data} max={max} bands={bands} />
      </div>

      <div className="mt-6">
        <SkillsCard data={data} />
      </div>

      <div id="question-details" className="mt-6 scroll-mt-6">
        <QuestionAnalysis data={data} criterionLabel={criterionLabel} />
      </div>
    </>
  );
}

export type { ArmData };

/* ------------------------------------------------------- question details -- */

const GOAL_ORDER: ItemStat["goal"][] = ["procedural", "communication", "collaboration"];

/** "Q2.2 explain concept (show work)" → { id: "Q2.2", name: "Explain concept", type: "show work" }. */
export function parseItemLabel(label: string): { id: string; name: string; type: string } {
  const m = label.match(/^(Q\S+)\s+(.*?)(?:\s*\(([^)]*)\))?$/);
  if (!m) return { id: label, name: "", type: "" };
  const raw = m[2].trim();
  const name = raw ? raw[0].toUpperCase() + raw.slice(1) : "";
  const type = (m[3] ?? raw).replace(/\bMC\b/, "multiple choice").trim().toLowerCase();
  return { id: m[1], name, type };
}

/** "+20 pp", "−100 pp", "0" — gain in percentage points. */
const gainText = (pre: number, post: number) => {
  const g = Math.round((post - pre) * 100 * 10) / 10;
  return g === 0 ? "0" : `${signedNum(g)} pp`;
};

/** Pre (hollow) → post (filled) joined by a thick line on a 0–100% track. */
function MiniDumbbell({ arm, pre, post }: { arm: Arm; pre: number; post: number }) {
  const color = armMeta(arm).color;
  const lo = Math.min(pre, post) * 100;
  const hi = Math.max(pre, post) * 100;
  return (
    <div className="relative mx-1.5 mt-2 h-3">
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#e1e1dc]" />
      <div
        className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full"
        style={{ left: `${lo}%`, width: `${hi - lo}%`, background: color }}
      />
      <span
        className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white"
        style={{ left: `${pre * 100}%`, borderColor: color }}
      />
      <span
        className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: `${post * 100}%`, background: color }}
      />
    </div>
  );
}

function ArmCell({ arm, item }: { arm: Arm; item: ItemStat | undefined }) {
  if (!item || item.preAccuracy == null || item.postAccuracy == null) {
    return <span className="text-[15px] text-[#5F6672]">—</span>;
  }
  return (
    <div className="pr-2">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="text-[#5F6672]">
          {pctText(item.preAccuracy)} → {pctText(item.postAccuracy)}
        </span>
        <span className="font-semibold text-[#202124]">
          {gainText(item.preAccuracy, item.postAccuracy)}
        </span>
      </div>
      <MiniDumbbell arm={arm} pre={item.preAccuracy} post={item.postAccuracy} />
    </div>
  );
}

/** Dots for one point value: up to 4 shown, then one dot plus a count. */
function Dots({ n, arm, filled }: { n: number; arm: Arm; filled: boolean }) {
  if (n === 0) return null;
  const color = armMeta(arm).color;
  const dot = (key: number) => (
    <span
      key={key}
      className={`h-2.5 w-2.5 rounded-full ${filled ? "" : "border-2 bg-white"}`}
      style={filled ? { background: color } : { borderColor: color }}
    />
  );
  return n > 4 ? (
    <span className="inline-flex items-center gap-0.5">
      {dot(0)}
      <span className="text-[11px] text-[#5F6672]">×{n}</span>
    </span>
  ) : (
    <>{Array.from({ length: n }, (_, i) => dot(i))}</>
  );
}

function ScoreSpread({ max, byArm }: { max: number; byArm: Record<Arm, ItemStat | undefined> }) {
  const values = Array.from({ length: max + 1 }, (_, i) => i);
  return (
    <div className={`${CARD} p-5`}>
      <p className="text-[15px] text-[#5F6672]">
        <span className="font-semibold text-[#202124]">Score spread</span> · out of {max}
      </p>
      <div className="mt-3 space-y-3">
        {ARMS.map((a) => {
          const item = byArm[a.key];
          const responses = item?.detail.responses ?? [];
          const count = (test: "pretest" | "posttest", v: number) =>
            responses.filter((r) => r.testId === test && r.points === v).length;
          return (
            <div key={a.key} className="grid grid-cols-[84px_1fr] items-start gap-2">
              <span className="inline-flex items-center gap-2 pt-2 text-[13px] text-[#202124]">
                <Swatch arm={a.key} />
                {a.label}
              </span>
              {responses.length === 0 ? (
                <p className="pt-2 text-[13px] text-[#5F6672]">No completers yet</p>
              ) : (
                <div>
                  <div className="flex gap-1.5">
                    {values.map((v) => (
                      <div
                        key={v}
                        title={`${v} pt: ${count("pretest", v)} pre, ${count("posttest", v)} post`}
                        className="flex h-9 min-w-0 flex-1 flex-wrap items-center justify-center gap-0.5 rounded-md bg-[#EDEEF0] px-0.5"
                      >
                        <Dots n={count("pretest", v)} arm={a.key} filled={false} />
                        <Dots n={count("posttest", v)} arm={a.key} filled />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 flex gap-1.5">
                    {values.map((v) => (
                      <span key={v} className="flex-1 text-center text-[11px] text-[#5F6672]">
                        {v} pt
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RubricCard({
  byArm,
  criterionLabel,
}: {
  byArm: Record<Arm, ItemStat | undefined>;
  criterionLabel: (id: string) => string;
}) {
  const label = (id: string) => {
    const l = criterionLabel(id);
    return l ? l[0].toUpperCase() + l.slice(1) : id;
  };
  return (
    <div className={`${CARD} p-5`}>
      <p className="text-[15px] text-[#5F6672]">
        <span className="font-semibold text-[#202124]">Rubric</span> · % who met each point, pre + post
      </p>
      <div className="mt-3 space-y-4">
        {ARMS.map((a) => {
          const criteria = byArm[a.key]?.detail.criteria ?? [];
          if (criteria.length === 0) {
            return (
              <p key={a.key} className="text-[13px] text-[#5F6672]">
                {a.label}: no completers yet
              </p>
            );
          }
          return (
            <div key={a.key} className="space-y-3">
              <p className="inline-flex items-center gap-2 text-[13px] font-semibold text-[#202124]">
                <Swatch arm={a.key} />
                {a.label}
              </p>
              {criteria.map((c) => {
                const met = Math.round(c.metRate * c.n);
                return (
                  <div key={c.id}>
                    <div className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="text-[#202124]">{label(c.id)}</span>
                      <span className="whitespace-nowrap">
                        <span className="font-semibold text-[#202124]">
                          {Math.round(c.metRate * 100)}%
                        </span>{" "}
                        <span className="text-[#5F6672]">
                          ({met}/{c.n})
                        </span>
                      </span>
                    </div>
                    <div className="mt-1 h-1 rounded-full bg-[#ecece8]">
                      <div
                        className="h-1 rounded-full"
                        style={{ width: `max(4px, ${c.metRate * 100}%)`, background: a.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const Q_GRID = "grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_24px] items-center gap-x-6";

/**
 * Every test question, grouped by assessment goal, with each arm's pre → post
 * (% of max marks) side by side. A row expands to its score spread and rubric.
 * `byArm` holds each arm's completer-only insights (null when it has none).
 */
export function QuestionList({
  items,
  byArm,
  criterionLabel,
}: {
  /** All questions, for ordering and labels. */
  items: ItemStat[];
  byArm: Record<Arm, Insights | null>;
  criterionLabel: (id: string) => string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const find = (arm: Arm, itemId: string) =>
    byArm[arm]?.items.find((i) => i.itemId === itemId);
  const groups = GOAL_ORDER.map((goal) => ({
    goal,
    items: items.filter((i) => i.goal === goal),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-[#5F6672]">
          % of max marks, pre-test → post-test. Click a question for its rubric and score spread.
        </p>
        <div className="flex items-center gap-4 text-[13px] text-[#5F6672]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-[#5F6672]" /> Pre
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#5F6672]" /> Post
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className={`${Q_GRID} mt-3 border-b border-[#E2E4E7] px-3 pb-2 text-[13px] font-semibold text-[#5F6672]`}>
            <span>Question</span>
            {ARMS.map((a) => (
              <span key={a.key} className="inline-flex items-center gap-2">
                <Swatch arm={a.key} />
                {a.label}
              </span>
            ))}
            <span />
          </div>

          {groups.map((g, gi) => (
            <div
              key={g.goal}
              className={gi > 0 ? "mt-3 border-t border-[#d6d6d0] pt-3" : "pt-1"}
            >
              <p className="px-3 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-wider text-[#5F6672]">
                {GOAL_LABELS[g.goal]}
              </p>
              {g.items.map((item) => {
                const { id, name, type } = parseItemLabel(item.label);
                const isOpen = open === item.itemId;
                const armItems: Record<Arm, ItemStat | undefined> = {
                  agent: find("agent", item.itemId),
                  lesson: find("lesson", item.itemId),
                };
                const hasRubric = ARMS.some(
                  (a) => (armItems[a.key]?.detail.criteria.length ?? 0) > 0
                );
                return (
                  <div
                    key={item.itemId}
                    className={`rounded-xl ${isOpen ? "bg-[#FAFAF8]" : ""}`}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : item.itemId)}
                      className={`${Q_GRID} min-h-14 w-full rounded-xl px-3 py-2 text-left hover:bg-[#FAFAF8]`}
                    >
                      <span className="text-[15px] text-[#202124]">
                        <span className="font-semibold">{id}</span> {name}
                        {type && <span className="text-[#5F6672]"> · {type}</span>}
                      </span>
                      {ARMS.map((a) => (
                        <ArmCell key={a.key} arm={a.key} item={armItems[a.key]} />
                      ))}
                      <ChevronDownIcon
                        className={`h-4 w-4 text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                    {isOpen && (
                      <div
                        className={`grid gap-4 px-3 pb-4 pt-1 ${hasRubric ? "md:grid-cols-2" : ""}`}
                      >
                        <ScoreSpread max={item.maxPoints} byArm={armItems} />
                        {hasRubric && (
                          <RubricCard byArm={armItems} criterionLabel={criterionLabel} />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ time -- */

/** Light range-bar tints per arm (fastest → slowest). */
const RANGE_TINT: Record<Arm, string> = { agent: "#f8d9b8", lesson: "#c5d5f2" };

/** "45s" / "1m 16s". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const r = Math.round(seconds);
  const m = Math.floor(r / 60);
  return m > 0 ? `${m}m ${r % 60}s` : `${r}s`;
}

const medianOf = (values: number[]): number | null => {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

type PhaseSummary = { key: string; label: string; medianMin: number | null; n: number }[];

/** What the Time section needs from one arm (null when the arm has no completers). */
export type ArmTime = {
  completers: number;
  totalMedianMin: number | null;
  phases: PhaseSummary;
  insights: Insights;
} | null;

const PHASE_ROWS: { label: string; key: Record<Arm, string>; note?: string }[] = [
  { label: "Pre-survey", key: { agent: "pre_survey", lesson: "pre_survey" } },
  { label: "Pre-test", key: { agent: "pretest", lesson: "pretest" } },
  {
    label: "Instruction",
    key: { agent: "instruction_agent", lesson: "lesson" },
    note: "Differs by arm",
  },
  { label: "Post-test", key: { agent: "posttest", lesson: "posttest" } },
  { label: "Post-survey", key: { agent: "post_survey", lesson: "post_survey" } },
];

const phaseMedian = (t: ArmTime, key: string) => {
  const p = t?.phases.find((x) => x.key === key);
  return p && p.n > 0 && p.medianMin != null ? p.medianMin : null;
};

/** "Lesson 1 · 5.0 min · Lesson 2 · 3.3 min" / "Step 1 · 2.1 min · Step 2 · …", named as in Instruction. */
const STEP_SHORT: Record<string, string> = { Question: "Step 1", "Create Rubric": "Step 2", "Apply Rubric": "Step 3" };
function instructionBreakdown(arm: Arm, t: ArmTime): string | null {
  if (!t) return null;
  const prefix = arm === "agent" ? "agent_" : "lesson_";
  const parts = t.phases
    .filter((p) => p.key.startsWith(prefix) && p.n > 0 && p.medianMin != null)
    .map((p) => `${STEP_SHORT[p.label] ?? p.label} · ${p.medianMin!.toFixed(1)} min`);
  return parts.length ? `${parts.join(" · ")} (full split under Instruction)` : null;
}

function TotalCard({ arm, t }: { arm: Arm; t: ArmTime }) {
  const has = t && t.completers > 0 && t.totalMedianMin != null;
  return (
    <MetricCard
      arm={arm}
      label={armMeta(arm).label}
      value={has ? `${Math.round(t!.totalMedianMin!)} min` : "—"}
      sub={
        has
          ? `median total, screening not included · n = ${t!.completers}`
          : "No completers yet"
      }
    />
  );
}

function PhaseCard({ arms, data }: { arms: Arm[]; data: Record<Arm, ArmTime> }) {
  const scale = Math.max(
    0.1,
    ...PHASE_ROWS.flatMap((r) => arms.map((a) => phaseMedian(data[a], r.key[a]) ?? 0))
  );
  return (
    <div className={`${CARD} px-6 py-2`}>
      {PHASE_ROWS.map((row, i) => (
        <div
          key={row.label}
          className={`grid grid-cols-[160px_minmax(0,1fr)] items-center gap-4 py-4 ${
            i < PHASE_ROWS.length - 1 ? "border-b border-[#EDEEF0]" : ""
          }`}
        >
          <div>
            <p className="text-[15px] text-[#202124]">{row.label}</p>
            {row.note && <p className="text-[12px] text-[#5F6672]">{row.note}</p>}
          </div>
          <div className="space-y-2">
            {arms.map((a) => {
              const m = phaseMedian(data[a], row.key[a]);
              const breakdown = row.note ? instructionBreakdown(a, data[a]) : null;
              return (
                <div key={a}>
                  <div className="grid grid-cols-[minmax(0,1fr)_64px] items-center gap-3">
                    <div className="h-3.5 rounded-[4px] bg-[#EDEEF0]">
                      {m != null && (
                        <div
                          className="h-3.5 rounded-[4px]"
                          title={`${armMeta(a).label}: ${m.toFixed(1)} min`}
                          style={{ width: `${(m / scale) * 100}%`, background: armMeta(a).color }}
                        />
                      )}
                    </div>
                    <span className="text-right text-[13px] font-semibold text-[#202124]">
                      {m == null ? "—" : `${m.toFixed(1)} min`}
                    </span>
                  </div>
                  {breakdown && <p className="mt-1 text-[12px] text-[#5F6672]">{breakdown}</p>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

type Spread = { min: number; median: number; max: number } | null;

const spreadFrom = (secs: number[]): Spread =>
  secs.length ? { min: Math.min(...secs), median: medianOf(secs)!, max: Math.max(...secs) } : null;

/** Answer times for one question in one arm (both tests unless `test` is given). */
function itemSeconds(t: ArmTime, itemId: string, test?: "pretest" | "posttest"): number[] {
  return (
    t?.insights.items
      .find((i) => i.itemId === itemId)
      ?.detail.responses.filter((r) => (!test || r.testId === test) && r.seconds != null)
      .map((r) => r.seconds as number) ?? []
  );
}

/** Question 1's page times in one arm: its parts share a page and have no time of their own. */
function sharedPageSeconds(t: ArmTime, test?: "pretest" | "posttest"): number[] {
  return (t?.insights.sharedPage ?? []).filter((p) => !test || p.testId === test).map((p) => p.seconds);
}

function SpreadLine({ arm, s, scale }: { arm: Arm; s: Spread; scale: number }) {
  const pos = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_52px] items-center gap-2">
      <div className="relative h-3">
        <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded bg-[#EDEEF0]" />
        {s && (
          <>
            <div
              className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
              style={{
                left: pos(s.min),
                width: `max(2px, calc(${pos(s.max)} - ${pos(s.min)}))`,
                background: RANGE_TINT[arm],
              }}
            />
            <span
              title={`${armMeta(arm).label}: ${fmtDuration(s.min)}–${fmtDuration(s.max)}, median ${fmtDuration(s.median)}`}
              className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
              style={{ left: pos(s.median), background: armMeta(arm).color }}
            />
          </>
        )}
      </div>
      <span className="text-right text-[12px] text-[#5F6672]">{s ? fmtDuration(s.median) : "—"}</span>
    </div>
  );
}

function Axis({ minutes }: { minutes: number }) {
  return (
    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_52px] gap-2">
      <div className="relative h-4 text-[11px] text-[#5F6672]">
        {/* Every minute up to 6, then a tidy step so labels never collide. */}
        {(() => {
          const step = minutes <= 6 ? 1 : minutes <= 12 ? 2 : minutes <= 30 ? 5 : 10;
          return Array.from({ length: Math.floor(minutes / step) + 1 }, (_, i) => i * step).map((m) => (
            <span
              key={m}
              className="absolute -translate-x-1/2 first:translate-x-0"
              style={{ left: `${(m / minutes) * 100}%` }}
            >
              {m === 0 ? "0" : `${m}m`}
            </span>
          ));
        })()}
      </div>
      <span />
    </div>
  );
}

const T_GRID = "grid grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)] gap-x-8";

function QuestionTimeCard({
  items,
  arms,
  data,
}: {
  items: ItemStat[];
  arms: Arm[];
  data: Record<Arm, ArmTime>;
}) {
  // Question 1's parts share one page: one row for the page, none per part.
  const sources = [
    ...items
      .filter((item) => !SHARED_PAGE_ITEMS.has(item.itemId))
      .map((item) => ({
        key: item.itemId,
        ...parseItemLabel(item.label),
        seconds: (a: Arm, test?: "pretest" | "posttest") => itemSeconds(data[a], item.itemId, test),
      })),
    ...(items.some((item) => SHARED_PAGE_ITEMS.has(item.itemId))
      ? [
          {
            key: "shared-page",
            id: "Q1",
            name: SHARED_PAGE_LABEL.replace(/^Q1 · /, ""),
            seconds: (a: Arm, test?: "pretest" | "posttest") => sharedPageSeconds(data[a], test),
          },
        ]
      : []),
  ];
  const rows = sources.map(({ key, id, name, seconds }) => {
    const spreads = Object.fromEntries(
      arms.map((a) => [a, { pre: spreadFrom(seconds(a, "pretest")), post: spreadFrom(seconds(a, "posttest")) }])
    ) as Record<Arm, { pre: Spread; post: Spread }>;
    // Sort key: median over every answer time shown (both tests, visible arms).
    return { key, id, name, spreads, sortKey: medianOf(arms.flatMap((a) => seconds(a))) ?? -1 };
  });
  rows.sort((a, b) => b.sortKey - a.sortKey);

  const longest = Math.max(
    0,
    ...rows.flatMap((r) => arms.flatMap((a) => [r.spreads[a].pre?.max ?? 0, r.spreads[a].post?.max ?? 0]))
  );
  const minutes = Math.max(3, Math.ceil(longest / 60));
  const scale = minutes * 60;

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[680px]">
        <div className={`${T_GRID} border-b border-[#EDEEF0] py-3 text-[13px] font-semibold text-[#5F6672]`}>
          <span>Question</span>
          <span>Pre-test</span>
          <span>Post-test</span>
        </div>
        {rows.map(({ key, id, name, spreads }) => {
          return (
            <div key={key} className={`${T_GRID} items-center border-b border-[#EDEEF0] py-2.5`}>
              <span className="text-[14px] text-[#202124]">
                <span className="font-semibold">{id}</span> {name}
              </span>
              {(["pre", "post"] as const).map((test) => (
                <div key={test} className="space-y-0.5">
                  {arms.map((a) => (
                    <SpreadLine key={a} arm={a} s={spreads[a][test]} scale={scale} />
                  ))}
                </div>
              ))}
            </div>
          );
        })}
        <div className={`${T_GRID} items-start pb-3`}>
          <div className="mt-2 flex items-center gap-3 text-[12px] text-[#5F6672]">
            {arms.map((a) => (
              <span key={a} className="inline-flex items-center gap-1.5">
                <Swatch arm={a} className="h-2.5 w-2.5" />
                {armMeta(a).label}
              </span>
            ))}
          </div>
          <Axis minutes={minutes} />
          <Axis minutes={minutes} />
        </div>
      </div>
    </div>
  );
}

/**
 * The Time section body: total-time cards, time per phase, and time per
 * question (pre and post separately). `filter` hides the other arm.
 */
export function TimeOverview({
  data,
  items,
  filter,
}: {
  data: Record<Arm, ArmTime>;
  /** All questions, for labels. */
  items: ItemStat[];
  filter: Arm | null;
}) {
  const arms: Arm[] = filter ? [filter] : ARMS.map((a) => a.key);
  // Time per question is a dropdown, closed by default (like Question details).
  const [questionsOpen, setQuestionsOpen] = useState(false);
  return (
    <>
      <p className="mt-1 text-sm text-[#5F6672]">
        Median times for participants who finished every step.
      </p>

      <div className={`mt-6 grid gap-4 ${arms.length > 1 ? "md:grid-cols-2" : ""}`}>
        {arms.map((a) => (
          <TotalCard key={a} arm={a} t={data[a]} />
        ))}
      </div>

      <h3 className="mt-10 text-[20px] font-semibold text-[#202124]">Time per phase</h3>
      <div className="mt-3">
        <PhaseCard arms={arms} data={data} />
      </div>

      <div className="mt-8">
        <Collapsible
          id="time-per-question"
          title="Time per question on tests"
          meta={`${items.length} questions`}
          open={questionsOpen}
          onToggle={() => setQuestionsOpen((o) => !o)}
        >
          <p className="pt-4 text-[13px] text-[#5F6672]">
            Bar = fastest to slowest, dot = median. Longest first.
          </p>
          <div className="mt-3">
            <QuestionTimeCard items={items} arms={arms} data={data} />
          </div>
        </Collapsible>
      </div>
    </>
  );
}

/* ---------------------------------------------------------- data quality -- */

function CsvLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      download
      className="text-sm font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]"
    >
      {children}
    </a>
  );
}

/** Short names for the open-ended survey questions. */
const SURVEY_BOX_NAMES: Record<string, string> = {
  learned: "What did you learn",
  difficult: "What was confusing or difficult",
  comments: "Other comments",
};

/** Drops \( \) math delimiters so criterion names read as plain text. */
const plainMath = (s: string) => s.replace(/\\[()]/g, "").replace(/\s+/g, " ").trim();

/**
 * Where an answer was given, in plain words, from the keystroke tracker's
 * answer id: "Pre-test Q2.1 (explanation)", "Post-survey · What did you
 * learn", "Step 3 chat with Prof. Phoenix (AI tutor) · <criterion> (reply 2)".
 */
export function whereAnswered(step: string, qid: string): string {
  const [base, seg] = qid.split("#");
  const parts = base.split(":");
  const reply = seg ? ` (reply ${Number(seg) + 1})` : "";
  const [head, ...rest] = parts;
  if (head === "pretest" || head === "posttest") {
    const [item, sub] = rest;
    return `${head === "pretest" ? "Pre-test" : "Post-test"} Q${item}${sub ? ` (${sub})` : ""}`;
  }
  if (head === "pre" || head === "post") {
    const name = SURVEY_BOX_NAMES[rest[0]] ?? rest[0];
    return `${head === "pre" ? "Pre-survey" : "Post-survey"} · ${name}`;
  }
  if (head === "screening") return rest[0] === "q1a" ? "Screening Q5" : `Screening · ${rest[0]}`;
  if (head === "discussion") {
    const [speaker, ...criterion] = rest;
    const who = speaker === "Prof. Phoenix" ? "Prof. Phoenix (AI tutor)" : `AI student ${speaker}`;
    return `Step 3 chat with ${who} · ${plainMath(criterion.join(":"))}${reply}`;
  }
  if (head === "question") return `Step 1 · write the question, part ${rest[0]} ${rest[1] ?? ""}`.trim();
  if (step.startsWith("lesson-")) return `Lesson ${step.slice(7)} · ${plainMath(rest.join(":") || head)}`;
  return plainMath([step, base].filter(Boolean).join(" · "));
}

/** Plain-language "why" for one person who didn't continue past screening. */
function whyText(p: ScreeningPerson): string {
  if (p.outcome === "not-finished") return "Left after opening screening";
  const parts = p.failedItems.map((item) => {
    switch (item) {
      case "ceiling-q5-correct": {
        const g = p.ceilingCheck?.status === "graded" ? ` (${p.ceilingCheck.points}/${p.ceilingCheck.maxPoints})` : "";
        return `Too advanced: ${p.ceilingHits.join(" / ") || "over the ceiling"} and Q5 already fully correct${g}`;
      }
      case "highest-math":
        return `Too advanced: highest math is ${p.highestMath || "Calculus II or beyond"}`;
      case "calculus-courses":
        return `Too advanced: ${p.calculusCourses || "3 or more"} calculus courses`;
      case "algebra_check":
        return "Not ready: algebra check wrong";
      case "power_rule_check":
        return "Not ready: power-rule check wrong";
      case "q1a":
        // The exact flags as logged; older records only have the paste count.
        return p.q5AiFlags.length
          ? `Possible AI use in Q5: ${p.q5AiFlags.join("; ")}`
          : `Possible AI use: ${p.q5PastedChars} characters pasted into one answer, ${p.q5Keystrokes} ${
              p.q5Keystrokes === 1 ? "key" : "keys"
            } pressed`;
      default:
        return item;
    }
  });
  return parts.length ? parts.join(" · ") : p.reasons.join(" · ") || "Screened out";
}

/** "pretest:2.1:explanation" → "Q2.1 explanation"; "pretest:1b" → "Q1b". */
function boxLabel(qid: string): string {
  const [, item = qid, part] = qid.split(":");
  return `Q${item}${part ? ` ${part}` : ""}`;
}

/** The exact reasons behind a stop after the screener, one line each. */
function stopDetails(stop: Stop): string[] {
  const lines: string[] = [];
  if (stop.kinds.includes("ai-use")) {
    for (const f of stop.aiFields) {
      lines.push(
        f.outsidePastedChars > 0
          ? `${boxLabel(f.qid)}: ${f.outsidePastedChars} characters pasted from outside the page`
          : f.untypedChars > 0
            ? `${boxLabel(f.qid)}: ${f.untypedChars} characters not typed, pasted or keypad-entered`
            : `${boxLabel(f.qid)}: ${f.insertedChars} characters pasted or dropped in`
      );
    }
  }
  if (stop.kinds.includes("low-effort") && stop.minutes != null) {
    lines.push(
      `${stop.minutes.toFixed(1)} min on the pre-test, written explanations averaging ${Math.round(
        stop.writtenAvgChars ?? 0
      )} characters`
    );
  }
  if (stop.kinds.includes("too-advanced") && stop.scorePoints != null && stop.scoreMax) {
    lines.push(
      `${stop.scorePoints}/${stop.scoreMax} (${Math.round((stop.scorePoints / stop.scoreMax) * 100)}%) on the pre-test`
    );
  }
  if (stop.kinds.includes("left-and-returned")) {
    lines.push(`Left during ${stop.stage}`);
  }
  return lines.length ? lines : stop.reasons;
}

/** The pre-test gate's reasons (leaving the study is its own section). */
const STOP_CARDS: { kind: StopKind; subtitle: string }[] = [
  { kind: "ai-use", subtitle: "Pasted from outside the page, or untyped text" },
  { kind: "low-effort", subtitle: "Under 5 min and short explanations" },
  { kind: "too-advanced", subtitle: "90%+ on the pre-test" },
];

/** People stopped after the screener, with the exact details of each stop. */
function StopTable({ people, showReason }: { people: ScreeningPerson[]; showReason: boolean }) {
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full min-w-[620px] border-collapse text-left text-sm">
        <thead>
          <tr className="bg-[#FAFAF8] text-[12px] text-[#5F6672]">
            <th className="px-5 py-2.5 font-semibold">Participant</th>
            <th className="px-3 py-2.5 font-semibold">Arm</th>
            {showReason && <th className="px-3 py-2.5 font-semibold">Reason</th>}
            <th className="px-5 py-2.5 font-semibold">Details</th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.subjectId} className="border-t border-[#EDEEF0] align-top">
              <td className="px-5 py-3"><ShortId id={p.subjectId} /></td>
              <td className="px-3 py-3 text-[#3C4043]">{armLabel(p.arm)}</td>
              {showReason && (
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    {p.stop!.kinds.map((k) => (
                      <Pill key={k} tone={k === "ai-use" ? "red" : k === "too-advanced" ? "amber" : "grey"}>
                        {STOP_LABELS[k]}
                      </Pill>
                    ))}
                  </div>
                </td>
              )}
              <td className="px-5 py-3 text-[#202124]">
                {stopDetails(p.stop!).map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Pill({ tone, children }: { tone: "red" | "grey" | "amber"; children: ReactNode }) {
  const cls =
    tone === "red"
      ? "bg-[#ECEEF1] text-[#202124]"
      : tone === "amber"
        ? "bg-[#f6ecd9] text-[#7a5410]"
        : "bg-[#EEEEEB] text-[#3C4043]";
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium ${cls}`}>{children}</span>;
}

const REASON_CARDS: {
  group: "high" | "low" | "ai";
  title: string;
  subtitle: string;
  /** `old`: a retired rule, shown only while someone was screened out by it. */
  checks: { item: string; label: string; old?: boolean }[];
}[] = [
  {
    group: "high",
    title: "Too advanced",
    subtitle: "Above the ceiling",
    // Calc II+ / 3+ courses alone no longer screens out: only when Q5 is
    // already fully correct. The old self-report rows count earlier runs.
    checks: [
      { item: "ceiling-q5-correct", label: "Calc II+ / 3+ courses and Q5 fully correct" },
      { item: "highest-math", label: "Calculus II or beyond (old rule)", old: true },
      { item: "calculus-courses", label: "3+ calculus courses (old rule)", old: true },
    ],
  },
  {
    group: "low",
    title: "Not ready",
    subtitle: "Below the floor",
    checks: [
      { item: "algebra_check", label: "Algebra check wrong" },
      { item: "power_rule_check", label: "Power-rule check wrong" },
    ],
  },
  {
    group: "ai",
    title: "Possible AI use",
    subtitle: "In the worked-problem answer (Q5)",
    // The paste check reads screening Q5 (item q1a): the worked optimization
    // problem, i.e. the Q1a of the participant's pre-test version.
    checks: [
      {
        item: "q1a",
        label: "Pasted from outside the page, text not typed, or AI-style formatting",
      },
    ],
  },
];

const GREY_BAR = "#b9b9b2";

/** Lower-case a label for use mid-sentence, keeping acronyms: "Possible AI use" → "possible AI use". */
const midSentence = (label: string) =>
  label
    .split(" ")
    .map((w) => (/^[A-Z]{2,}/.test(w) ? w : w.toLowerCase()))
    .join(" ");

function FunnelRow({
  label,
  total,
  base,
  split,
}: {
  label: string;
  total: number;
  base: number;
  /** Per-arm counts; the rest of `total` (no arm yet) is drawn grey. */
  split?: Record<Arm, number>;
}) {
  const w = (n: number) => `${base ? (n / base) * 100 : 0}%`;
  const unassigned = split ? Math.max(0, total - split.agent - split.lesson) : total;
  return (
    <div className="grid grid-cols-[170px_minmax(0,1fr)_40px] items-center gap-4">
      <span className="text-[15px] text-[#202124]">{label}</span>
      <div className="flex h-7 overflow-hidden rounded-md bg-[#EDEEF0]">
        {split &&
          ARMS.map((a) =>
            split[a.key] > 0 ? (
              <div
                key={a.key}
                title={`${a.label}: ${split[a.key]}`}
                style={{ width: w(split[a.key]), background: a.color }}
              />
            ) : null
          )}
        {unassigned > 0 && (
          <div
            title={split ? `No arm yet: ${unassigned}` : `${total}`}
            style={{ width: w(unassigned), background: GREY_BAR }}
          />
        )}
      </div>
      <span className="text-right text-lg font-semibold text-[#202124]">{total}</span>
    </div>
  );
}

function SplitLegend({ split, total }: { split: Record<Arm, number>; total: number }) {
  const unassigned = Math.max(0, total - split.agent - split.lesson);
  return (
    <div className="ml-[186px] mt-1.5 flex flex-wrap gap-4 text-[13px] text-[#5F6672]">
      {ARMS.map((a) => (
        <span key={a.key} className="inline-flex items-center gap-1.5">
          <Swatch arm={a.key} className="h-2.5 w-2.5" />
          {a.label} <span className="font-semibold text-[#202124]">{split[a.key]}</span>
        </span>
      ))}
      {unassigned > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: GREY_BAR }} />
          No arm yet <span className="font-semibold text-[#202124]">{unassigned}</span>
        </span>
      )}
    </div>
  );
}

function DropNote({ children }: { children: ReactNode }) {
  return <p className="ml-[186px] mt-1.5 text-[13px] text-[#5F6672]">↳ {children}</p>;
}

/**
 * The Data quality section body. Screening covers everyone who opened it;
 * AI-use flags cover eligible participants only, limited to `filter`'s arm.
 */
export function DataQuality({
  outcomes,
  aiCheck,
  completed,
  excluded = [],
  showExcluded = false,
  excludedList,
  filter,
  screeningHref,
  flaggedHref,
}: {
  /** screening.csv, and answers.csv limited to eligible participants' flagged answers. */
  screeningHref: string;
  flaggedHref: string;
  outcomes: ScreeningOutcomes;
  /** Keystroke check over the section's arm (or everyone). */
  aiCheck: AiCheck;
  /** Full-flow completers, in total and per arm. */
  completed: { total: number } & Record<Arm, number>;
  /**
   * Participants left out of the analysis (lib/tests/exclusions.ts). Those who
   * completed the study add a final funnel step: included in the analysis.
   */
  excluded?: { id: string; arm: string | null; label: string; completed: boolean }[];
  /** Excluded participants count in the AI-use flags too (only via ?excluded=1). */
  showExcluded?: boolean;
  /** "Excluded from analysis", shown between screening and the AI-use flags. */
  excludedList?: ReactNode;
  filter: Arm | null;
}) {
  const [whoOpen, setWhoOpen] = useState(false);
  const [stopsOpen, setStopsOpen] = useState(false);
  const [leftOpen, setLeftOpen] = useState(false);
  const [reasonOpen, setReasonOpen] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const people = outcomes.people;
  const eligible = people.filter((p) => p.outcome === "eligible");
  const eligibleSplit: Record<Arm, number> = {
    agent: eligible.filter((p) => p.arm === "agent").length,
    lesson: eligible.filter((p) => p.arm === "lesson").length,
  };
  const out = people.filter((p) => p.outcome === "screened-out");
  const notContinued = people.filter((p) => p.outcome !== "eligible");
  const notFinishedN = outcomes.started - outcomes.finished;
  // Stopped after the screener: at the pre-test gate, or for leaving and coming back.
  const stopped = people.filter((p) => p.stop);
  const gateStopped = stopped.filter((p) => p.stop!.kinds.some((k) => k !== "left-and-returned"));
  const leftAndReturned = stopped.filter((p) => p.stop!.kinds.includes("left-and-returned"));
  const passedGate = eligible.filter((p) => !gateStopped.includes(p));
  // Passed every check so far but not finished (C17): still going, or gone
  // without a stop (there's no last-activity time to tell the two apart).
  const unfinished = passedGate.filter((p) => !leftAndReturned.includes(p) && p.furthest !== "Post-survey done");
  const unfinishedAt = [
    { label: "before finishing the pre-test", steps: ["Finished screening", "Consented", "Pre-survey done"] },
    { label: "in instruction", steps: ["Pre-test done", "Instruction started"] },
    { label: "at the post-survey", steps: ["Post-test done"] },
  ]
    .map(({ label, steps }) => ({ label, n: unfinished.filter((p) => steps.includes(p.furthest)).length }))
    .filter(({ n }) => n > 0)
    .map(({ label, n }) => `${n} ${label}`)
    .join(" · ");
  const passedSplit: Record<Arm, number> = {
    agent: passedGate.filter((p) => p.arm === "agent").length,
    lesson: passedGate.filter((p) => p.arm === "lesson").length,
  };
  const countBy = (list: ScreeningPerson[]) =>
    STOP_CARDS.map(({ kind }) => ({ kind, n: list.filter((p) => p.stop!.kinds.includes(kind)).length }))
      .filter(({ n }) => n > 0)
      .map(({ kind, n }) => `${n} ${midSentence(STOP_LABELS[kind])}`)
      .join(" · ");

  // AI-use flags (lib/tests/ai-check instructionFlags): instruction answers of
  // completers who weren't stopped; excluded people left out.
  const completerIds = new Set(people.filter((p) => p.furthest === "Post-survey done").map((p) => p.subjectId));
  const scope = {
    completers: completerIds,
    stopped: new Set(stopped.map((p) => p.subjectId)),
    excludedIds: new Set(showExcluded ? [] : excluded.map((x) => x.id)),
  };
  const armOf = new Map(people.map((p) => [p.subjectId, p.arm]));
  const checked = aiCheck.people.filter(
    (p) => completerIds.has(p.subjectId) && !scope.stopped.has(p.subjectId) && !scope.excludedIds.has(p.subjectId)
  );
  const flaggedAnswers = instructionFlags(aiCheck.flagged, scope);
  const flaggedPeople = [...new Set(flaggedAnswers.map((a) => a.subjectId))].map((id) => ({
    id,
    answers: flaggedAnswers.filter((a) => a.subjectId === id),
  }));

  return (
    <>
      {/* ---------------------------------------------------- Screening */}
      <div id="screening" className="mt-6 scroll-mt-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-[20px] font-semibold text-[#202124]">Screening</h3>
            <p className="mt-0.5 text-sm text-[#5F6672]">
              Everyone who opened screening, and how many made it through.
            </p>
          </div>
          {people.length > 0 && (
            <CsvLink href={screeningHref}>Download CSV</CsvLink>
          )}
        </div>
        {filter && (
          <p className="mt-2 text-[13px] text-[#5F6672]">
            Screening always covers everyone: arms are assigned when instruction
            starts, so people who stopped earlier have none.
          </p>
        )}

        <div className={`${CARD} mt-4 p-6`}>
          <FunnelRow label="Opened screening" total={outcomes.started} base={outcomes.started} />
          {notFinishedN > 0 && <DropNote>{notFinishedN} did not finish screening</DropNote>}
          <div className="mt-4">
            <FunnelRow label="Finished screening" total={outcomes.finished} base={outcomes.started} />
          </div>
          {out.length > 0 && <DropNote>{out.length} screened out</DropNote>}
          <div className="mt-4">
            <FunnelRow
              label="Eligible"
              total={eligible.length}
              base={outcomes.started}
              split={eligibleSplit}
            />
            <SplitLegend split={eligibleSplit} total={eligible.length} />
          </div>
          {gateStopped.length > 0 && (
            <>
              <DropNote>
                {gateStopped.length} stopped at the pre-test: {countBy(gateStopped)}
              </DropNote>
              <div className="mt-4">
                <FunnelRow
                  label="Passed the pre-test checks"
                  total={passedGate.length}
                  base={outcomes.started}
                  split={passedSplit}
                />
                <SplitLegend split={passedSplit} total={passedGate.length} />
              </div>
            </>
          )}
          {leftAndReturned.length > 0 && (
            <DropNote>
              {leftAndReturned.length} left the study
            </DropNote>
          )}
          {unfinished.length > 0 && (
            <DropNote>
              {`${unfinished.length} haven’t finished yet (still going, or left without coming back): ${unfinishedAt}`}
            </DropNote>
          )}
          <div className="mt-4">
            <FunnelRow
              label="Completed the study"
              total={completed.total}
              base={outcomes.started}
              split={{ agent: completed.agent, lesson: completed.lesson }}
            />
            <SplitLegend
              split={{ agent: completed.agent, lesson: completed.lesson }}
              total={completed.total}
            />
          </div>
          {(() => {
            // After completing, some runs are excluded from the analysis (AI
            // use, timing out, minimal effort): the last step of the funnel.
            const out = excluded.filter((x) => x.completed);
            if (!out.length) return null;
            const byReason = new Map<string, number>();
            for (const x of out) byReason.set(x.label, (byReason.get(x.label) ?? 0) + 1);
            const included: Record<Arm, number> = {
              agent: Math.max(0, completed.agent - out.filter((x) => x.arm === "agent").length),
              lesson: Math.max(0, completed.lesson - out.filter((x) => x.arm === "lesson").length),
            };
            const total = Math.max(0, completed.total - out.length);
            return (
              <>
                <DropNote>
                  {out.length} excluded after completing:{" "}
                  {[...byReason]
                    .map(([label, n]) => `${n} ${midSentence(label)}`)
                    .join(" · ")}
                </DropNote>
                <div className="mt-4">
                  <FunnelRow
                    label="Included in analysis"
                    total={total}
                    base={outcomes.started}
                    split={included}
                  />
                  <SplitLegend split={included} total={total} />
                </div>
              </>
            );
          })()}
        </div>

      </div>

      {/* ------------------------------------ Screened out at the screener */}
      {/* ------------------------------------------- arm balance */}
      {(() => {
        const agent = eligible.filter((p) => p.arm === "agent").length;
        const control = eligible.filter((p) => p.arm === "lesson").length;
        const n = agent + control;
        const counts = `Assigned so far: Agent ${agent} · Control ${control}.`;
        if (FORCED_CONDITION) {
          return (
            <div className="mt-4">
              <Notice tone="warning" title={`Arm assignment is forced to ${armLabel(FORCED_CONDITION)}`}>
                {`Every new participant goes to the ${armLabel(FORCED_CONDITION)} arm (team setting FORCE_CONDITION in lib/condition.ts and app/api/assign/route.ts), so the arms will not balance until it is set back to null. ${counts}`}
              </Notice>
            </div>
          );
        }
        // Random assignment: say so, and warn on a lopsided split once there are enough people.
        const lopsided = n >= 10 && Math.min(agent, control) / n < 0.35;
        return (
          <div className="mt-4">
            <Notice tone={lopsided ? "warning" : "info"} title={lopsided ? "Arms look unbalanced" : "Arm balance"}>
              {`${counts} Assignment is random, so the arms should be roughly equal.${lopsided ? " Check the assignment setting." : ""}`}
            </Notice>
          </div>
        );
      })()}

      {/* ------------------------------------------- Participant screening */}
      {/* One block for the three screen-out stages (2026-12-07 mockup). The
          anchors screened-out / stopped-at-pretest / left-the-study stay on
          their cards for the side menu. */}
      <div className="mt-10">
        <h3 className="text-[20px] font-semibold text-[#202124]">Participant screening</h3>
        <p className="mt-0.5 text-sm text-[#5F6672]">Who was turned away or left, at each stage, and why.</p>

        <div className={`${CARD} mt-4 grid divide-y divide-[#EDEEF0] sm:grid-cols-3 sm:divide-x sm:divide-y-0`}>
          {[
            {
              label: "At the screener",
              n: notContinued.length,
              sub: `${out.length} screened out · ${notContinued.length - out.length} didn’t finish`,
            },
            { label: "At the pre-test", n: gateStopped.length, sub: "stopped by the pre-test checks" },
            { label: "Left the study", n: leftAndReturned.length, sub: "after starting the pre-test" },
          ].map((t) => (
            <div key={t.label} className="px-5 py-4">
              <p className="text-sm font-medium text-[#5F6672]">{t.label}</p>
              <p className="mt-1 text-[30px] font-semibold leading-tight text-[#202124]">{t.n}</p>
              <p className="text-[13px] text-[#5F6672]">{t.sub}</p>
            </div>
          ))}
        </div>

        {/* ------------------------------------------- at the screener */}
        <div id="screened-out" className={`${CARD} mt-4 scroll-mt-6 p-5 sm:p-6`}>
          <div className="flex items-baseline justify-between gap-3">
            <h4 className="text-[17px] font-semibold text-[#202124]">Screener outcomes</h4>
            <span className="text-sm text-[#5F6672]">
              {`${notContinued.length} ${notContinued.length === 1 ? "participant" : "participants"}`}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-[#5F6672]">
            Turned away by the screening questions, or left before finishing them. Reasons as logged at the time.
          </p>
          <ul className="mt-4 space-y-1">
            {[
              ...REASON_CARDS.map((card) => ({
                key: card.group as string,
                title: card.title,
                subtitle: card.subtitle,
                n: out.filter((p) => p.groups.includes(card.group)).length,
                checks: card.checks
                  .map((c) => ({ ...c, n: out.filter((p) => p.failedItems.includes(c.item)).length }))
                  .filter((c) => !c.old || c.n > 0),
              })),
              {
                key: "not-finished",
                title: "Didn’t finish screening",
                subtitle: "Opened screening, then left",
                n: notContinued.length - out.length,
                checks: [],
              },
            ].map((r) => {
              const share = notContinued.length ? r.n / notContinued.length : 0;
              const isOpen = reasonOpen === r.key;
              const canOpen = r.checks.length > 0;
              return (
                <li key={r.key}>
                  <button
                    type="button"
                    aria-expanded={canOpen ? isOpen : undefined}
                    disabled={!canOpen}
                    onClick={() => setReasonOpen(isOpen ? null : r.key)}
                    className="w-full rounded-lg py-2 text-left enabled:hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-[15px] font-medium text-[#202124]">
                        {r.title}
                        <span className="ml-2 text-[13px] font-normal text-[#5F6672]">{r.subtitle}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-sm">
                        <span className="font-semibold text-[#202124]">{r.n}</span>
                        <span className="w-12 text-right text-[#5F6672]">{`${(share * 100).toFixed(1)}%`}</span>
                        <ChevronDownIcon
                          className={`h-4 w-4 text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""} ${
                            canOpen ? "" : "invisible"
                          }`}
                        />
                      </span>
                    </span>
                    <span className="mt-1.5 block h-2 rounded-full bg-[#EDEEF0]" aria-hidden>
                      <span className="block h-2 rounded-full bg-[#7C8594]" style={{ width: `${share * 100}%` }} />
                    </span>
                  </button>
                  {isOpen && (
                    <div className="mb-2 space-y-1 rounded-lg bg-[#FAFAF8] px-4 py-3">
                      {r.checks.map((c) => (
                        <div key={c.item} className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="text-[#202124]">{c.label}</span>
                          <span className="font-semibold text-[#202124]">{c.n}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 flex items-center gap-1.5 text-[13px] text-[#5F6672]">
            <InfoCircledIcon className="h-3.5 w-3.5 shrink-0" />
            One person can fail several checks, so the reasons can add up to more than the total.
          </p>

          <div className="mt-4 border-t border-[#EDEEF0] pt-3">
            <button
              type="button"
              aria-expanded={whoOpen}
              onClick={() => setWhoOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-3 rounded-lg py-1.5 text-left text-sm font-medium text-[#202124] hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
            >
              <span className="flex items-center gap-2">
                <PersonIcon className="h-4 w-4 text-[#5F6672]" />
                {whoOpen ? "Hide participant records" : "View participant records"}
              </span>
              <ChevronDownIcon className={`h-4 w-4 text-[#5F6672] transition-transform ${whoOpen ? "rotate-180" : "-rotate-90"}`} />
            </button>
            {whoOpen &&
              (notContinued.length === 0 ? (
                <p className="pt-3 text-sm text-[#5F6672]">Everyone who opened screening passed it.</p>
              ) : (
                <div id="who-didnt-continue" className="-mx-5 mt-2 overflow-x-auto sm:-mx-6">
                  <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="bg-[#FAFAF8] text-[12px] text-[#5F6672]">
                        <th className="px-5 py-2.5 font-semibold sm:px-6">Participant</th>
                        <th className="px-3 py-2.5 font-semibold">Outcome</th>
                        <th className="px-5 py-2.5 font-semibold sm:px-6">Why</th>
                      </tr>
                    </thead>
                    <tbody>
                      {notContinued.map((p) => (
                        <tr key={p.subjectId} className="border-t border-[#EDEEF0] align-top">
                          <td className="px-5 py-3 sm:px-6"><ShortId id={p.subjectId} /></td>
                          <td className="px-3 py-3">
                            {p.outcome === "screened-out" ? (
                              <Pill tone="red">Screened out</Pill>
                            ) : (
                              <Pill tone="grey">Did not finish</Pill>
                            )}
                          </td>
                          <td className="px-5 py-3 text-[#202124] sm:px-6">{whyText(p)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        </div>

        {/* ------------------------------ at the pre-test, and left the study */}
        {[
          {
            id: "stopped-at-pretest",
            title: "Pre-test screening",
            people: gateStopped,
            none: "No participants screened out.",
            some: `Stopped by the pre-test checks: ${countBy(gateStopped)}`,
            open: stopsOpen,
            setOpen: setStopsOpen,
            body: (
              <>
                <div className="space-y-1 py-3">
                  {STOP_CARDS.map((card) => (
                    <div key={card.kind} className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="text-[#202124]">
                        {STOP_LABELS[card.kind]}
                        <span className="ml-2 text-[#5F6672]">{card.subtitle}</span>
                      </span>
                      <span className="font-semibold text-[#202124]">
                        {gateStopped.filter((p) => p.stop!.kinds.includes(card.kind)).length}
                      </span>
                    </div>
                  ))}
                  <p className="pt-1 text-[12px] text-[#5F6672]">One person can be stopped for two reasons at once.</p>
                </div>
                <StopTable people={gateStopped} showReason />
              </>
            ),
          },
          {
            id: "left-the-study",
            title: "Left the study",
            people: leftAndReturned,
            none: "No one left after starting the pre-test.",
            some: "Started the pre-test, then left and came back in a new tab or browser. The study is one sitting, so it ended there.",
            open: leftOpen,
            setOpen: setLeftOpen,
            body: <StopTable people={leftAndReturned} showReason={false} />,
          },
        ].map((s) => {
          const any = s.people.length > 0;
          return (
            <div key={s.id} id={s.id} className={`${CARD} mt-4 scroll-mt-6`}>
              <button
                type="button"
                disabled={!any}
                aria-expanded={any ? s.open : undefined}
                onClick={() => s.setOpen((o: boolean) => !o)}
                className="flex w-full items-center gap-3 rounded-xl px-5 py-4 text-left enabled:hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]"
              >
                {any ? (
                  <ExclamationTriangleIcon className="h-4 w-4 shrink-0 text-[#A16207]" />
                ) : (
                  <CheckCircledIcon className="h-4 w-4 shrink-0 text-[#5F6672]" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold text-[#202124]">{s.title}</span>
                  <span className="block text-[13px] text-[#5F6672]">{any ? s.some : s.none}</span>
                </span>
                <span className="text-[22px] font-semibold text-[#202124]">{s.people.length}</span>
                <ChevronDownIcon
                  className={`h-4 w-4 text-[#5F6672] transition-transform ${s.open ? "rotate-180" : ""} ${any ? "" : "invisible"}`}
                />
              </button>
              {any && s.open && <div className="border-t border-[#EDEEF0] px-5 pb-5">{s.body}</div>}
            </div>
          );
        })}

        {/* ------------------------------------------- rules */}
        <div className="mt-4">
          <Collapsible
            id="screening-rules"
            title="Screening rules and methodology"
            meta="current and earlier eligibility criteria"
            open={rulesOpen}
            onToggle={() => setRulesOpen((o) => !o)}
          >
            <div className="space-y-4 pt-4 text-sm leading-6 text-[#202124]">
              <div>
                <p className="font-semibold">At the screener</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  <li>
                    <b className="font-medium">Too advanced:</b>{" "}reports Calculus II or beyond, or 3+ calculus courses,{" "}
                    <i>and</i>{" "}answers the worked problem (Q5) fully correctly. Earlier runs screened out on either
                    self-report alone (the &ldquo;old rule&rdquo; rows).
                  </li>
                  <li>
                    <b className="font-medium">Not ready:</b>{" "}the algebra check or the power-rule check is wrong.
                  </li>
                  <li>
                    <b className="font-medium">Possible AI use:</b>{" "}in Q5, text pasted from outside the page, more than
                    3 characters that weren&rsquo;t typed, or AI-style formatting.
                  </li>
                </ul>
              </div>
              <div>
                <p className="font-semibold">At the pre-test (checked on &ldquo;Finish test&rdquo;)</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  <li>
                    <b className="font-medium">AI use:</b>{" "}a paste or drop of more than 3 characters from outside the
                    page (even if deleted), or more than 3 characters that weren&rsquo;t typed. Copying from the page is
                    allowed.
                  </li>
                  <li>
                    <b className="font-medium">Minimal effort:</b>{" "}under 5 minutes <i>and</i>{" "}the three written
                    explanations averaging under 30 characters.
                  </li>
                  <li>
                    <b className="font-medium">Already knew the material:</b>{" "}90% or more on the pre-test&rsquo;s own
                    questions (19 of 21). If grading fails twice, the participant is let through.
                  </li>
                </ul>
              </div>
              <div>
                <p className="font-semibold">One sitting</p>
                <p className="mt-1">
                  From &ldquo;Start the test&rdquo; to the post-survey, closing the study and coming back in a new tab
                  or browser ends it. A reload is fine.
                </p>
              </div>
              <p className="text-[13px] text-[#5F6672]">
                Every stop sends the participant to the screen-out page, with the Prolific screen-out code for real
                Prolific participants.
              </p>
            </div>
          </Collapsible>
        </div>
      </div>

      {/* ---------------------------------------------------- AI-use flags */}
      {excludedList}

      <div id="ai-flags" className="mt-10 scroll-mt-6">
        <h3 className="text-[20px] font-semibold text-[#202124]">AI-use flags</h3>
        <p className="mt-0.5 text-sm text-[#5F6672]">
          {`Completers included in the analysis who showed AI use in the instruction. An answer is flagged for a paste from outside the page (copying the problem statement or their own work is fine). Answers from before Dec 4 can’t tell where a paste came from, so they use the earlier rule (more than one paste, or more characters than keys pressed). Excluded participants and AI use in the post-test are under AI usage monitoring.`}
        </p>
        <div className="mt-1">
          <CsvLink href={flaggedHref}>Download flagged answers (CSV)</CsvLink>
        </div>

        {flaggedPeople.length === 0 ? (
          <div className={`${CARD} mt-4 flex items-center gap-4 p-6`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lime-100 text-[#3F6F06]">
              <CheckIcon className="h-5 w-5" />
            </span>
            <div>
              <p className="text-base font-semibold text-[#202124]">
                No AI-use flags in the instruction
              </p>
              <p className="text-sm text-[#5F6672]">
                {checked.length} {checked.length === 1 ? "completer" : "completers"} checked.
              </p>
            </div>
          </div>
        ) : (
          <div className={`${CARD} mt-4 overflow-x-auto`}>
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr className="text-[12px] text-[#5F6672]">
                  <th className="px-5 py-2.5 font-semibold">Participant</th>
                  <th className="px-3 py-2.5 font-semibold">Arm</th>
                  <th className="px-5 py-2.5 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody>
                {flaggedPeople.map(({ id, answers }) => {
                  const reasons = answers.map((a) => {
                    const where = whereAnswered(a.step, a.qid);
                    const typed = a.keypresses + a.keypadChars;
                    const pasteFlag = a.outsidePastes != null ? a.flagPaste : a.flagPaste || a.flagTooShort;
                    if (a.flagWording && !pasteFlag) {
                      return `AI-style wording (${a.wording.join(", ")}) in ${where}`;
                    }
                    if (a.outsidePastes != null) {
                      return `${a.outsidePastedChars} chars pasted from outside the page in ${where}`;
                    }
                    if (a.flagPaste) {
                      // A paste that was deleted again: say so, so it isn't read
                      // as pasted work (the final answer was typed).
                      const kept = a.chars > typed + TYPING_TOLERANCE;
                      return `${a.pastes} pastes (${a.pastedChars} chars) in ${where}${
                        kept
                          ? ""
                          : ` — pasted text likely deleted again: the final answer (${a.chars} chars) fits the ${typed} keys typed`
                      }`;
                    }
                    return `${a.chars - typed} more characters than keys in ${where} (${a.chars} vs ${typed})`;
                  });
                  return (
                    <tr key={id} className="border-t border-[#EDEEF0] align-top">
                      <td className="px-5 py-3"><ShortId id={id} /></td>
                      <td className="px-3 py-3">
                        <ArmTag arm={armOf.get(id) ?? null} />
                      </td>
                      <td className="px-5 py-3 text-[#202124]">
                        {answers.length > 1 && (
                          <span className="font-semibold">{answers.length} answers flagged · </span>
                        )}
                        {reasons.join(" · ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* --------------------------------------------------------------- surveys -- */

/** One arm's completer survey summaries (null when the arm has no completers). */
export type ArmSurveys = { pre: SurveyItemSummary[]; post: SurveyItemSummary[] } | null;

/** Shorter headings for the background questions. */
const SHORT_PROMPTS: Record<string, string> = {
  age: "Age",
  education: "Highest education completed",
  field: "Primary field of study or work",
  "home-language": "Language(s) spoken at home · select all that apply",
  "learned-real-world": "Learned real-world uses of calculus in a course",
  "used-real-world": "Personally used calculus on a real-world problem",
  "ai-frequency": "How often they use AI tools for learning",
};

const ARM_PILL: Record<Arm, { bg: string; ink: string }> = {
  agent: { bg: "#fbe9d6", ink: "#8a4a0c" },
  lesson: { bg: "#e3ebf8", ink: "#1f4a94" },
};

const rating = (v: number) => v.toFixed(1);
const ratingChange = (d: number) => {
  const r = Math.round(d * 10) / 10;
  return r === 0 ? "0.0" : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`;
};
/** Position on the 1–5 rating track (the surveys' scale since 2026-12-15; earlier runs used 1–7). */
const onScale = (v: number, max = 5) => `${((v - 1) / (max - 1)) * 100}%`;

function surveyGrid(arms: Arm[]) {
  return arms.length > 1
    ? "grid grid-cols-[minmax(0,1fr)_210px_210px] gap-x-7"
    : "grid grid-cols-[minmax(0,1fr)_210px] gap-x-7";
}

function ArmHeaderRow({ arms, grid }: { arms: Arm[]; grid: string }) {
  return (
    <div className={`${grid} border-b border-[#f2f2ee] pb-2 text-[13px] font-semibold text-[#5F6672]`}>
      <span />
      {arms.map((a) => (
        <span key={a} className="inline-flex items-center gap-2">
          <Swatch arm={a} className="h-2.5 w-2.5" />
          {armMeta(a).label}
        </span>
      ))}
    </div>
  );
}

function GroupLabel({ first, children }: { first?: boolean; children: ReactNode }) {
  return (
    <p
      className={`pb-1 text-[12px] font-semibold uppercase tracking-wider text-[#5F6672] ${
        first ? "pt-4" : "mt-2 border-t border-[#d6d6d0] pt-6"
      }`}
    >
      {children}
    </p>
  );
}

const itemFor = (s: SurveyItemSummary[] | undefined, id: string) => s?.find((i) => i.id === id);

function AttitudeCell({ arm, pre, post }: { arm: Arm; pre?: number | null; post?: number | null }) {
  if (pre == null || post == null) return <span className="text-[#5F6672]">—</span>;
  const color = armMeta(arm).color;
  const lo = Math.min(pre, post);
  const hi = Math.max(pre, post);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="text-[#5F6672]">
          {rating(pre)} → {rating(post)}
        </span>
        <span className="font-semibold" style={{ color: changeColor(post - pre) }}>
          {ratingChange(post - pre)}
        </span>
      </div>
      <div className="relative mx-1.5 mt-2 h-3">
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#e1e1dc]" />
        <div
          className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full"
          style={{ left: onScale(lo), width: `calc(${onScale(hi)} - ${onScale(lo)})`, background: color }}
        />
        <span
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white"
          style={{ left: onScale(pre), borderColor: color }}
        />
        <span
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ left: onScale(post), background: color }}
        />
      </div>
    </div>
  );
}

function MedianDotCell({ arm, item }: { arm: Arm; item?: SurveyItemSummary }) {
  const m = item?.likertMedian;
  const max = item?.likertMax ?? 7;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_32px] items-center gap-2">
      <div className="relative h-3">
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#e1e1dc]" />
        {m != null && (
          <span
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: onScale(m, max), background: armMeta(arm).color }}
          />
        )}
      </div>
      <span className="text-right text-[13px] font-semibold text-[#202124]">
        {m == null ? "—" : rating(m)}
      </span>
    </div>
  );
}

function MedianRows({
  ids,
  which,
  arms,
  data,
  grid,
}: {
  ids: string[];
  which: "pre" | "post";
  arms: Arm[];
  data: Record<Arm, ArmSurveys>;
  grid: string;
}) {
  return (
    <>
      {ids.map((id) => {
        const prompt = arms.map((a) => itemFor(data[a]?.[which], id)?.prompt).find(Boolean) ?? id;
        return (
          <div key={id} className={`${grid} items-center border-b border-[#f2f2ee] py-3 last:border-b-0`}>
            <span className="text-[14px] text-[#202124]">{prompt}</span>
            {arms.map((a) => (
              <MedianDotCell key={a} arm={a} item={itemFor(data[a]?.[which], id)} />
            ))}
          </div>
        );
      })}
    </>
  );
}

function ChoiceQuestion({
  id,
  arms,
  data,
  grid,
}: {
  id: string;
  arms: Arm[];
  data: Record<Arm, ArmSurveys>;
  grid: string;
}) {
  const [all, setAll] = useState(false);
  const items = Object.fromEntries(arms.map((a) => [a, itemFor(data[a]?.pre, id)])) as Record<
    Arm,
    SurveyItemSummary | undefined
  >;
  const any = arms.map((a) => items[a]).find(Boolean);
  if (!any) return null;
  const labels = (any.choices ?? []).map((c) => c.label);
  const countOf = (a: Arm, label: string) =>
    items[a]?.choices?.find((c) => c.label === label)?.count ?? 0;
  const chosen = labels.filter((l) => arms.some((a) => countOf(a, l) > 0));
  const shown = all ? labels : chosen;
  const hidden = labels.length - chosen.length;

  return (
    <div className="border-b border-[#f2f2ee] py-3 last:border-b-0">
      <p className="text-[14px] font-semibold text-[#202124]">
        {SHORT_PROMPTS[id] ?? any.prompt}
      </p>
      <div className="mt-1 space-y-1">
        {shown.map((label) => (
          <div key={label} className={`${grid} items-center`}>
            <span className="text-[14px] text-[#202124]">{label}</span>
            {arms.map((a) => {
              const item = items[a];
              const n = item?.n ?? 0;
              const c = countOf(a, label);
              return (
                <div key={a} className="grid grid-cols-[minmax(0,1fr)_32px] items-center gap-2">
                  <div className="h-2 rounded-full bg-[#EDEEF0]">
                    {n > 0 && c > 0 && (
                      <div
                        className="h-2 rounded-full"
                        style={{ width: `${(c / n) * 100}%`, background: armMeta(a).color }}
                      />
                    )}
                  </div>
                  <span className="text-right text-[13px] text-[#202124]">{n > 0 ? c : "—"}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {hidden > 0 && (
        <p className="mt-1.5 text-[12px] text-[#5F6672]">
          {all ? (
            <button
              type="button"
              onClick={() => setAll(false)}
              className="font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]"
            >
              Show only chosen options
            </button>
          ) : (
            <>
              + {hidden} {hidden === 1 ? "option" : "options"} with no answers ·{" "}
              <button
                type="button"
                onClick={() => setAll(true)}
                className="font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]"
              >
                Show all
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function OpenQuestion({ id, arms, data }: { id: string; arms: Arm[]; data: Record<Arm, ArmSurveys> }) {
  const [all, setAll] = useState(false);
  const prompt = arms.map((a) => itemFor(data[a]?.post, id)?.prompt).find(Boolean) ?? id;
  const answers = arms
    .flatMap((a) =>
      (itemFor(data[a]?.post, id)?.responses ?? [])
        .filter((r) => r.text.trim())
        .map((r) => ({ ...r, arm: a }))
    )
    .sort((x, y) => y.at.localeCompare(x.at));
  const shown = all ? answers : answers.slice(0, 3);
  return (
    <div className="border-b border-[#f2f2ee] py-3 last:border-b-0">
      <p className="text-[14px] text-[#202124]">
        <span className="font-semibold">{prompt}</span>
        <span className="text-[#5F6672]">
          {" "}
          · {answers.length} {answers.length === 1 ? "answer" : "answers"}
        </span>
      </p>
      <div className="mt-2 space-y-2">
        {shown.map((r, i) => (
          <div key={i} className="flex items-start gap-3 rounded-[10px] bg-[#FAFAF8] px-4 py-2.5">
            <span
              className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold"
              style={{ background: ARM_PILL[r.arm].bg, color: ARM_PILL[r.arm].ink }}
            >
              {armMeta(r.arm).label}
            </span>
            <span className="text-[14px] text-[#202124]">“{r.text.trim()}”</span>
          </div>
        ))}
      </div>
      {answers.length > 3 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-2 text-[13px] font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]"
        >
          {all ? "Show fewer" : `Show all ${answers.length}`}
        </button>
      )}
    </div>
  );
}

/**
 * The Surveys section body: attitudes before → after (questions in both
 * surveys), then the pre- and post-survey dropdowns. Medians throughout;
 * `filter` hides the other arm's column.
 */
export function SurveysOverview({
  data,
  filter,
  preOpen,
  postOpen,
  onTogglePre,
  onTogglePost,
  counts,
}: {
  data: Record<Arm, ArmSurveys>;
  filter: Arm | null;
  /** Completers per arm (the survey medians' n). */
  counts?: Record<Arm, number>;
  preOpen: boolean;
  postOpen: boolean;
  onTogglePre: () => void;
  onTogglePost: () => void;
}) {
  const arms: Arm[] = filter ? [filter] : ARMS.map((a) => a.key);
  const grid = surveyGrid(arms);

  // Question ids by kind, from whichever arm has data.
  const anyArm = ARMS.map((a) => data[a.key]).find(Boolean);
  const pre = anyArm?.pre ?? [];
  const post = anyArm?.post ?? [];
  const postIds = new Set(post.map((i) => i.id));
  const paired = pre.filter((i) => i.kind === "likert" && postIds.has(i.id)).map((i) => i.id);
  const pairedSet = new Set(paired);
  const preChoice = pre.filter((i) => i.kind === "choice" || i.kind === "multi").map((i) => i.id);
  const preLikert = pre.filter((i) => i.kind === "likert" && !pairedSet.has(i.id)).map((i) => i.id);
  const postLikert = post.filter((i) => i.kind === "likert" && !pairedSet.has(i.id)).map((i) => i.id);
  const postOpenIds = post.filter((i) => i.kind === "open").map((i) => i.id);

  return (
    <>
      <p className="mt-1 text-sm text-[#5F6672]">
        {`Ratings on a 1–5 scale, shown as medians. Completers only${
          counts ? `: ${arms.map((a) => `${armLabel(a)} n = ${counts[a]}`).join(" · ")}` : ""
        }.${counts && arms.some((a) => counts[a] > 0 && counts[a] < 5) ? " With so few people, a median is close to a single answer." : ""}`}
      </p>

      {!anyArm ? (
        <p className="mt-4 text-sm text-[#5F6672]">No completers yet</p>
      ) : (
        <>
          <div className={`${CARD} mt-5 overflow-x-auto px-6 py-5`}>
            <div className="min-w-[620px]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-[20px] font-semibold text-[#202124]">Attitudes before → after</h3>
                  <p className="mt-0.5 text-[13px] text-[#5F6672]">
                    The {paired.length} questions asked in both surveys · median rating.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[13px] text-[#5F6672]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full border-2 border-[#5F6672]" /> Pre-survey
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#5F6672]" /> Post-survey
                  </span>
                </div>
              </div>
              <div className={`${grid} mt-4 border-b border-[#f2f2ee] pb-2 text-[13px] font-semibold text-[#5F6672]`}>
                <span>Question</span>
                {arms.map((a) => (
                  <span key={a} className="inline-flex items-center gap-2">
                    <Swatch arm={a} className="h-2.5 w-2.5" />
                    {armMeta(a).label}
                  </span>
                ))}
              </div>
              {paired.map((id) => {
                const prompt = itemFor(pre, id)?.prompt ?? id;
                return (
                  <div key={id} className={`${grid} items-center border-b border-[#f2f2ee] py-3.5 last:border-b-0`}>
                    <span className="text-[14px] text-[#202124]">{prompt}</span>
                    {arms.map((a) => (
                      <AttitudeCell
                        key={a}
                        arm={a}
                        pre={itemFor(data[a]?.pre, id)?.likertMedian}
                        post={itemFor(data[a]?.post, id)?.likertMedian}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <Collapsible
              id="pre-survey"
              title="Pre-survey"
              meta="participant background and motivation"
              open={preOpen}
              onToggle={onTogglePre}
            >
              <div className="overflow-x-auto pt-4">
                <div className="min-w-[620px]">
                  <ArmHeaderRow arms={arms} grid={grid} />
                  <GroupLabel first>About the participants</GroupLabel>
                  {preChoice.map((id) => (
                    <ChoiceQuestion key={id} id={id} arms={arms} data={data} grid={grid} />
                  ))}
                  {preLikert.length > 0 && (
                    <>
                      <GroupLabel>Motivation · median rating</GroupLabel>
                      <MedianRows ids={preLikert} which="pre" arms={arms} data={data} grid={grid} />
                    </>
                  )}
                </div>
              </div>
            </Collapsible>

            <Collapsible
              id="post-survey"
              title="Post-survey"
              meta="views on the instruction and open feedback"
              open={postOpen}
              onToggle={onTogglePost}
            >
              <div className="overflow-x-auto pt-4">
                <div className="min-w-[620px]">
                  <ArmHeaderRow arms={arms} grid={grid} />
                  {postLikert.length > 0 && (
                    <>
                      <GroupLabel first>About the instruction · median rating</GroupLabel>
                      <MedianRows ids={postLikert} which="post" arms={arms} data={data} grid={grid} />
                    </>
                  )}
                  {postOpenIds.length > 0 && (
                    <>
                      <GroupLabel first={postLikert.length === 0}>Open-ended feedback</GroupLabel>
                      {postOpenIds.map((id) => (
                        <OpenQuestion key={id} id={id} arms={arms} data={data} />
                      ))}
                    </>
                  )}
                </div>
              </div>
            </Collapsible>
          </div>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------- participants -- */

type ResponseRow = { itemId: string; label: string; answer: string; points: number | null; maxPoints: number };

/** One completer, as the Participants list needs it. */
export type ParticipantRow = {
  id: string;
  arm: string | null;
  pre: number | null;
  post: number | null;
  max: number | null;
  totalMin: number | null;
  preSurvey: { label: string; value: string }[];
  postSurvey: { label: string; value: string }[];
  preTest: ResponseRow[];
  postTest: ResponseRow[];
  instruction: { id: string; name: string; answer: string }[];
};

const TABS = ["Pre-survey", "Pre-test", "Instruction", "Post-test", "Post-survey"] as const;
type Tab = (typeof TABS)[number];

function ScorePill({ points, max }: { points: number | null; max: number }) {
  const style =
    points == null
      ? { background: "#EEEEEB", color: "#5F6672" }
      : points >= max
        ? { background: "#eef5e2", color: "#2c4d07" }
        : points <= 0
          ? { background: "#f1e3e3", color: "#8a2b2b" }
          : { background: "#fbf1c2", color: "#5c4a00" };
  return (
    <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold" style={style}>
      {points == null ? "—" : points}/{max}
    </span>
  );
}

function AnswerRows({
  rows,
}: {
  rows: { key: string; id?: string; name: string; answer: string; pill?: ReactNode }[];
}) {
  if (rows.length === 0) {
    return <p className="px-5 py-4 text-sm text-[#5F6672]">Nothing recorded for this step.</p>;
  }
  return (
    <>
      {rows.map((r) => (
        <div
          key={r.key}
          className="grid grid-cols-[minmax(0,210px)_minmax(0,1fr)_auto] items-start gap-4 border-b border-[#f2f2ee] px-5 py-3 last:border-b-0"
        >
          <span className="text-[14px] text-[#202124]">
            {r.id && <span className="font-semibold">{r.id} </span>}
            <MathDisplay inline text={r.name} />
          </span>
          {/* Answers and prompts can contain \( … \) math; keep line breaks. */}
          <MathDisplay
            className="whitespace-pre-wrap break-words text-[14px] text-[#3C4043]"
            text={r.answer || "—"}
          />
          <span>{r.pill}</span>
        </div>
      ))}
    </>
  );
}

function ParticipantDetailView({ p }: { p: ParticipantRow }) {
  const [tab, setTab] = useState<Tab>("Post-test");
  const testRows = (rows: ResponseRow[]) =>
    rows.map((r) => {
      const { id, name } = parseItemLabel(r.label);
      return {
        key: r.itemId,
        id,
        name,
        answer: r.answer,
        pill: <ScorePill points={r.points} max={r.maxPoints} />,
      };
    });
  const surveyRows = (lines: { label: string; value: string }[]) =>
    lines.map((l, i) => ({ key: `${i}`, name: l.label, answer: l.value }));
  const rows =
    tab === "Pre-survey"
      ? surveyRows(p.preSurvey)
      : tab === "Post-survey"
        ? surveyRows(p.postSurvey)
        : tab === "Pre-test"
          ? testRows(p.preTest)
          : tab === "Post-test"
            ? testRows(p.postTest)
            : p.instruction.map((r, i) => ({ key: `${i}`, id: r.id, name: r.name, answer: r.answer }));

  return (
    <div className="bg-[#FAFAF8] px-5 pb-5 pt-4">
      <div role="tablist" aria-label="Step" className="inline-flex flex-wrap rounded-xl bg-[#EEEEEB] p-1">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`rounded-lg px-3.5 py-1.5 text-sm transition-colors ${
              tab === t ? "bg-white font-semibold text-[#202124] shadow-sm" : "text-[#3C4043] hover:text-[#202124]"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" className={`${CARD} mt-4`}>
        <AnswerRows rows={rows} />
      </div>
    </div>
  );
}

const P_GRID = "grid grid-cols-[minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,1.3fr)_minmax(0,0.8fr)_24px] items-center gap-4";

/**
 * Everyone who finished the study: one row each (ID, arm, total pre → post,
 * total time). A row opens inline to that participant's answers, step by step.
 */
export function ParticipantsList({ people }: { people: ParticipantRow[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = [...people]
    .filter((p) => !q || p.id.toLowerCase().includes(q))
    .sort((a, b) => a.id.localeCompare(b.id));

  return (
    <>
      <p className="mt-1 text-sm text-[#5F6672]">
        Completers included in the analysis (excluded participants are listed under Data quality). Open a participant to
        see their answers.
      </p>
      <label className="relative mt-4 block max-w-[360px]">
        <span className="sr-only">Search by participant ID</span>
        <MagnifyingGlassIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F6672]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by participant ID"
          className={`${INPUT} pl-10`}
        />
      </label>

      <div className={`${CARD} mt-4 overflow-x-auto`}>
        <div className="min-w-[640px]">
          <div className={`${P_GRID} rounded-t-[14px] bg-[#FAFAF8] px-5 py-3 text-[13px] font-semibold text-[#5F6672]`}>
            <span>Participant</span>
            <span>Arm</span>
            <span>Total score (pre → post)</span>
            <span>Time</span>
            <span />
          </div>
          {shown.length === 0 ? (
            <p className="border-t border-[#EDEEF0] px-5 py-4 text-sm text-[#5F6672]">
              {people.length === 0 ? "No completers yet" : "No participant matches that ID."}
            </p>
          ) : (
            shown.map((p) => {
              const isOpen = open === p.id;
              const gain = p.pre != null && p.post != null ? p.post - p.pre : null;
              return (
                <div key={p.id} className="border-t border-[#EDEEF0]">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : p.id)}
                    className={`${P_GRID} w-full px-5 py-4 text-left hover:bg-[#FAFAF8] ${isOpen ? "bg-[#FAFAF8]" : ""}`}
                  >
                    <ShortId id={p.id} className="text-[14px] font-semibold" />
                    <span>
                      <ArmTag arm={p.arm} />
                    </span>
                    <span className="text-[14px] text-[#202124]">
                      {p.pre != null && p.post != null ? (
                        <>
                          {p.pre} → {p.post} / {p.max}
                          <span className="ml-2 font-semibold" style={{ color: changeColor(gain!) }}>
                            {signedNum(gain!)}
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </span>
                    <span className="text-[14px] text-[#202124]">
                      {p.totalMin == null ? "—" : `${Math.round(p.totalMin)} min`}
                    </span>
                    <ChevronDownIcon
                      className={`h-4 w-4 text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {isOpen && <ParticipantDetailView p={p} />}
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------- downloads -- */

const DOWNLOAD_CARDS: { format: string; name: string; row: string; summary: string }[] = [
  {
    format: "participants",
    name: "Participants",
    row: "One row per completer",
    summary:
      "Arm, test version, demographics, survey ratings, pre/post scores by skill, gains, phase times, AI-flag yes/no.",
  },
  {
    format: "answers",
    name: "Answers",
    row: "One row per answer",
    summary:
      "Each participant × question × test: score, time, rubric points, paste and keystroke counts, flagged, answer text.",
  },
  {
    format: "screening",
    name: "Screening",
    row: "One row per person screened",
    summary:
      "Everyone who opened screening: arm, outcome, every check result, and their Q1a score and criteria.",
  },
];

/** The three study CSVs as cards, the two extras as links, and when it was generated. */
export function DownloadsPanel({
  hrefFor,
  generatedAt,
}: {
  hrefFor: (format: string) => string;
  generatedAt: string;
}) {
  return (
    <>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {DOWNLOAD_CARDS.map((c) => (
          <a
            key={c.format}
            href={hrefFor(c.format)}
            download
            className={`${CARD} block p-5 transition-colors hover:border-lime-600`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-[17px] font-semibold text-[#202124]">
                {c.name} <span className="text-[12px] font-medium text-[#5F6672]">CSV</span>
              </p>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef5e2] text-[#3F6F06]">
                <DownloadIcon className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-[14px] text-[#3C4043]">{c.row}</p>
            <p className="mt-2 text-[13px] leading-5 text-[#5F6672]">{c.summary}</p>
          </a>
        ))}
      </div>
      <p className="mt-4 text-sm text-[#5F6672]">
        More:{" "}
        <a href={hrefFor("json")} download className="ml-2 font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]">
          Full results (JSON)
        </a>
        <a href={hrefFor("events")} download className="ml-4 font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]">
          Raw event log (CSV)
        </a>
        <a href={hrefFor("explanations")} download className="ml-4 font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]">
          Step 1 explanations (CSV)
        </a>
      </p>
      <p className="mt-3 text-xs text-[#5F6672]">Generated {new Date(generatedAt).toLocaleString()}</p>
    </>
  );
}

/* ---------------------------------------------------- excluded (quality) -- */

export type ExcludedRow = {
  id: string;
  label: string;
  reason: string;
  approved: string;
  arm: string | null;
  completed: boolean;
};

/** Data quality: who is left out of the analysis, and why. */
export function ExcludedList({ rows, shown }: { rows: ExcludedRow[]; shown: boolean }) {
  return (
    <div id="excluded" className="mt-10 scroll-mt-6">
      <h3 className="text-[20px] font-semibold text-[#202124]">Excluded from analysis</h3>
      <p className="mt-0.5 text-sm text-[#5F6672]">
        Their data is kept, and they still count in the funnel above and in the exports.{" "}
        {shown
          ? "They are included in the figures on this page right now."
          : "They are left out of every figure on this page except this list and AI usage monitoring."}
      </p>
      <div className="mt-3">
        <Notice title="How exclusions are decided">
          {`There are no automatic thresholds: the research team reviews each case and approves it, and the evidence is written in the Evidence column. Timed out: far longer than the study allows (for example hours in one sitting). Minimal effort: very fast tests with near-empty explanations. Clear AI use: substantial text pasted from outside the page, across several answers.`}
        </Notice>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-[#5F6672]">Nobody is excluded.</p>
      ) : (
        <div className={`${CARD} mt-4 overflow-x-auto`}>
          <table className="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-[#FAFAF8] text-[12px] text-[#5F6672]">
                <th className="px-5 py-2.5 font-semibold">Participant</th>
                <th className="px-3 py-2.5 font-semibold">Arm</th>
                <th className="px-3 py-2.5 font-semibold">Why</th>
                <th className="px-5 py-2.5 font-semibold">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-[#EDEEF0] align-top">
                  <td className="px-5 py-3"><ShortId id={r.id} /></td>
                  <td className="px-3 py-3">
                    <ArmTag arm={r.arm} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <span className="rounded-full bg-[#EEEEEB] px-2.5 py-0.5 text-[13px] font-medium text-[#202124]">
                      {r.label}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-[#202124]">
                    {r.reason}
                    <span className="block text-[12px] text-[#5F6672]">Approved {r.approved}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------- AI use after the pre-test -- */

export type AiPerfData = AiPerformance;
export type AiPerfRow = AiPerformanceRow;

const EXCLUDED_LABEL: Record<string, string> = {
  "timed-out": "Timed out",
  "minimal-effort": "Minimal effort",
  "ai-use": "Clear AI use",
};

const TIME_ROWS: { key: keyof AiMinutes; label: string }[] = [
  { key: "pretest", label: "Pre-test" },
  { key: "instruction", label: "Instruction" },
  { key: "posttest", label: "Post-test" },
  { key: "total", label: "Total" },
];

const fmtMin = (m: number) => `${m < 10 ? m.toFixed(1) : Math.round(m)} min`;

/** Where one participant used AI, grouped as Instruction / Post-test. */
function WhereCell({ where }: { where: AiPerfRow["where"] }) {
  const groups = (["instruction", "posttest"] as const)
    .map((s) => ({ s, items: where.filter((w) => w.section === s) }))
    .filter((g) => g.items.length);
  return (
    <div className="space-y-1.5">
      {groups.map((g) => (
        <div key={g.s}>
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5F6672]">
            {g.s === "instruction" ? "Instruction" : "Post-test"}
          </span>
          {g.items.map((w) => (
            <span key={`${w.step}::${w.qid}`} className="block text-[13px] text-[#202124]">
              {whereAnswered(w.step, w.qid)}
              {w.oldRule && <span className="ml-1.5 text-[12px] text-[#5F6672]">(old rule)</span>}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Time per phase: one dot per AI user (arm colour, hover for ID and minutes)
 * and a tick per arm for the median of completers who used no AI.
 */
function AiTimeChart({ rows, baseline }: AiPerfData) {
  const arms = ARMS.filter((a) => rows.some((r) => r.arm === a.key) || baseline[a.key]);
  const values = [
    ...rows.flatMap((r) => TIME_ROWS.map((t) => r.minutes[t.key])),
    ...Object.values(baseline).flatMap((b) => TIME_ROWS.map((t) => b[t.key])),
  ].filter((v): v is number => v != null);
  if (!values.length) return null;
  // Round the scale up to a tidy step so the ticks land on whole numbers.
  const step = Math.max(...values) > 60 ? 15 : Math.max(...values) > 20 ? 10 : 5;
  const max = Math.max(step, Math.ceil(Math.max(...values) / step) * step);
  const pos = (m: number) => `${(m / max) * 100}%`;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);

  return (
    <div className="pt-4">
      <p className="text-[13px] text-[#5F6672]">
        {`Each dot is one flagged participant (hover for the ID). Ticks show the median of the same arm’s completers who didn’t use AI: ${arms
          .map((a) => `${a.label} ${baseline[a.key]?.n ? `n = ${baseline[a.key].n}` : "none yet"}`)
          .join(" · ")}.`}
      </p>
      <div className="mt-4 space-y-3">
        {TIME_ROWS.map((t) => (
          <div key={t.key} className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3">
            <span className="text-[13px] text-[#202124]">{t.label}</span>
            <div className="relative h-5">
              <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[#e1e1dc]" />
              {arms.map((a) => {
                const m = baseline[a.key]?.[t.key];
                return m == null ? null : (
                  <span
                    key={`tick-${a.key}`}
                    title={`${a.label} median, no AI: ${fmtMin(m)}`}
                    className="absolute top-1/2 h-5 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-sm"
                    style={{ left: pos(m), background: a.color, opacity: 0.55 }}
                  />
                );
              })}
              {rows.map((r) => {
                const m = r.minutes[t.key];
                const meta = ARMS.find((a) => a.key === r.arm);
                return m == null ? null : (
                  <span
                    key={r.subjectId}
                    title={`${r.subjectId} (${meta?.label ?? "no arm"}): ${fmtMin(m)}`}
                    className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
                    style={{ left: pos(m), background: meta?.color ?? "#8a8a82" }}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-[96px_minmax(0,1fr)] gap-3">
        <span />
        <div className="relative h-4 text-[11px] text-[#5F6672]">
          {ticks.map((m) => (
            <span
              key={m}
              className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
              style={{ left: pos(m) }}
            >
              {m}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-1 text-right text-[11px] text-[#5F6672]">minutes</p>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-[#5F6672]">
        {arms.map((a) => (
          <span key={a.key} className="flex items-center gap-1.5">
            {rows.some((r) => r.arm === a.key) && (
              <>
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: a.color }} />
                {`${a.label}, used AI`}
              </>
            )}
            {baseline[a.key]?.n ? (
              <>
                <span className="ml-2 inline-block h-3 w-[3px] rounded-sm" style={{ background: a.color, opacity: 0.55 }} />
                {`${a.label} median, no AI`}
              </>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  );
}

/** "5cbc…3471": long IDs shortened, the full one on hover and in the row's details. */

const median = (v: number[]) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Flagged vs. unflagged completers within one arm: total time and score change. */
function ArmComparisonCard({ arm, data }: { arm: Arm; data: AiPerfData }) {
  const flagged = data.rows.filter((r) => r.arm === arm);
  const oldOnly = flagged.filter((r) => !r.excluded && r.where.every((w) => w.oldRule)).length;
  const base = data.baseline[arm];
  const unflaggedN = base?.n ?? 0;
  const ok = flagged.length > 0 && unflaggedN > 0;
  const flaggedTime = median(flagged.map((r) => r.minutes.total).filter((v): v is number => v != null));
  const flaggedGains = flagged.map((r) => r.gain).filter((g): g is number => g != null);
  const flaggedGain = flaggedGains.length ? flaggedGains.reduce((a, b) => a + b, 0) / flaggedGains.length : null;
  const line = (label: string, f: string, u: string) => (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-4 border-t border-[#EDEEF0] py-2 text-sm">
      <span className={MUTED}>{label}</span>
      <span className="text-right font-semibold text-[#202124]">{f}</span>
      <span className="text-right font-semibold text-[#202124]">{u}</span>
    </div>
  );
  return (
    <div className={`${CARD} p-5`}>
      <ArmName arm={arm} />
      <p className={`mt-1 text-[13px] ${MUTED}`}>
        {`${flagged.length} flagged${oldOnly ? ` (${oldOnly} on the old rule only)` : ""} · ${unflaggedN} unflagged`}
      </p>
      {ok ? (
        <div className="mt-3">
          <div className={`grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 pb-1 text-[12px] ${MUTED}`}>
            <span />
            <span className="text-right">Flagged</span>
            <span className="text-right">Unflagged</span>
          </div>
          {line(
            "Median total time",
            flaggedTime == null ? "—" : `${Math.round(flaggedTime)} min`,
            base!.total == null ? "—" : `${Math.round(base!.total)} min`
          )}
          {line(
            "Average score change",
            flaggedGain == null ? "—" : `${signed(flaggedGain)} pts`,
            base!.gain == null ? "—" : `${signed(base!.gain)} pts`
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-[#3C4043]">
          Comparison unavailable
          <span className={`block text-[13px] ${MUTED}`}>Needs at least one flagged and one unflagged completer.</span>
        </p>
      )}
    </div>
  );
}

type AuditFilter = "all" | "retained" | "excluded";

/** One row per flagged participant; the row opens to show where and what. */
function AuditLog({ rows }: { rows: AiPerfRow[] }) {
  const [filter, setFilter] = useState<AuditFilter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const shown = rows.filter((r) => filter === "all" || (filter === "excluded") === !!r.excluded);
  const grid = "grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_56px_minmax(0,1fr)_28px] items-center gap-3";
  return (
    <ChartCard
      title="Participant audit log"
      subtitle="Everyone flagged after the pre-test. Open a row for where it happened."
      actions={
        <SegmentedControl
          label="Show participants"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: `All (${rows.length})` },
            { value: "retained", label: `Retained (${rows.filter((r) => !r.excluded).length})` },
            { value: "excluded", label: `Excluded (${rows.filter((r) => r.excluded).length})` },
          ]}
        />
      }
    >
      <div className="overflow-x-auto">
        <div className="min-w-[520px]">
          <div className={`${grid} border-b border-[#E2E4E7] pb-2 text-[12px] font-semibold ${MUTED}`}>
            <span>Participant</span>
            <span>Arm</span>
            <span className="text-right">Flags*</span>
            <span>Status</span>
            <span />
          </div>
          {shown.length === 0 ? (
            <p className={`py-4 text-sm ${MUTED}`}>No one in this group.</p>
          ) : (
            shown.map((r) => {
              const isOpen = open === r.subjectId;
              return (
                <div key={r.subjectId} className="border-b border-[#EDEEF0] last:border-b-0">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : r.subjectId)}
                    className={`${grid} w-full py-3 text-left text-sm hover:bg-[#FAFAF8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08]`}
                  >
                    <ShortId id={r.subjectId} />
                    <span>
                      <ArmTag arm={r.arm} />
                    </span>
                    <span className="text-right font-semibold text-[#202124]">{r.where.length}</span>
                    <span className={r.excluded ? "font-medium text-[#202124]" : "text-[#3C4043]"}>
                      {r.excluded ? `Excluded · ${EXCLUDED_LABEL[r.excluded] ?? r.excluded}` : "Retained"}
                      {!r.excluded && r.where.every((w) => w.oldRule) && (
                        <span
                          className="ml-1.5 whitespace-nowrap rounded-full bg-[#EEEEEB] px-2 py-0.5 text-[11px] font-medium text-[#3C4043]"
                          title="Flagged only by the earlier rule (before Dec 4: more than one paste, or more characters than keys). Possible AI use, not confirmed."
                        >
                          possible · old rule
                        </span>
                      )}
                    </span>
                    <ChevronDownIcon
                      className={`h-4 w-4 justify-self-end text-[#5F6672] transition-transform ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {isOpen && (
                    <div className="mb-3 grid gap-4 rounded-lg bg-[#FAFAF8] p-4 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                      <div className="space-y-2">
                        <p>
                          <span className={`block text-[12px] ${MUTED}`}>Participant ID</span>
                          <span className="break-all font-mono text-[13px]">{r.subjectId}</span>
                        </p>
                        <p>
                          <span className={`block text-[12px] ${MUTED}`}>Pre → post</span>
                          {r.pre != null && r.post != null ? (
                            <>
                              {`${r.pre} → ${r.post} / ${r.max} `}
                              <span className="font-semibold" style={{ color: changeColor(r.gain ?? 0) }}>
                                {`(${signed(r.gain ?? 0)})`}
                              </span>
                            </>
                          ) : (
                            "—"
                          )}
                        </p>
                        <p>
                          <span className={`block text-[12px] ${MUTED}`}>Total time</span>
                          {r.minutes.total == null ? "—" : `${Math.round(r.minutes.total)} min`}
                        </p>
                      </div>
                      <div>
                        <span className={`block text-[12px] ${MUTED}`}>Where they used AI</span>
                        <div className="mt-1">
                          <WhereCell where={r.where} />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
      <p className={`mt-3 text-[12px] ${MUTED}`}>
        * Flags: answers in the instruction or the post-test with a paste from outside the page (answers before Dec 4:
        the earlier rule, marked &ldquo;old rule&rdquo;). Excluded participants appear only here and under Data quality ›
        Excluded.
      </p>
    </ChartCard>
  );
}

/**
 * AI usage monitoring: participants who used AI after the pre-test
 * (instruction or post-test), by the AI-use flags rule. Excluded people are
 * shown here, marked. Layout from the 2026-12-07 mockup.
 */
export function AiPerformanceSection({ data }: { data: AiPerfData }) {
  const { rows } = data;
  const [phasesOpen, setPhasesOpen] = useState(false);
  const excludedN = rows.filter((r) => r.excluded).length;
  // Flagged only by the pre-Dec-4 rule: weaker evidence, shown as "possible".
  const oldOnly = rows.filter((r) => !r.excluded && r.where.every((w) => w.oldRule)).length;
  const stages = (["instruction", "posttest"] as const).map((s) => ({
    label: s === "instruction" ? "Instruction" : "Post-test",
    n: rows.filter((r) => r.where.some((w) => w.section === s)).length,
  }));
  return (
    <>
      <p className={`mt-1 text-[15px] ${MUTED}`}>
        Completers who used AI after the pre-test, where it happened, and how their time and scores compare. From Dec 4,
        using AI in the pre-test ends the study, so it isn&rsquo;t counted here.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <MetricCard
          label="Flagged"
          value={rows.length}
          sub={oldOnly ? `completers · ${oldOnly} possible (old rule only)` : "completers"}
        />
        <MetricCard label="Retained" value={rows.length - excludedN} sub="still in the analysis" />
        <MetricCard label="Excluded" value={excludedN} sub="left out of the analysis" />
      </div>

      {rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState>No one has used AI after the pre-test.</EmptyState>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <ChartCard title="Flagged activity by stage" subtitle="Flagged participants with at least one flag in each stage.">
            <div className="space-y-2.5">
              {stages.map((s) => (
                <div key={s.label} className="grid grid-cols-[96px_minmax(0,1fr)_32px] items-center gap-3">
                  <span className="text-sm text-[#202124]">{s.label}</span>
                  <div className="h-2.5 rounded-full bg-[#EDEEF0]" aria-hidden>
                    <div
                      className="h-2.5 rounded-full bg-[#5F6672]"
                      style={{ width: `${rows.length ? (s.n / rows.length) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="text-right text-sm font-semibold text-[#202124]">{s.n}</span>
                </div>
              ))}
            </div>
          </ChartCard>

          <ChartCard
            title="Time and performance comparison"
            subtitle="Flagged vs. unflagged completers within each arm. Unflagged excludes anyone excluded from the analysis."
          >
            <div className="grid gap-4 md:grid-cols-2">
              {ARMS.map((a) => (
                <ArmComparisonCard key={a.key} arm={a.key} data={data} />
              ))}
            </div>
            <div className="mt-4">
              <Collapsible
                id="ai-time-phases"
                title="Time per phase"
                meta="one dot per flagged participant"
                open={phasesOpen}
                onToggle={() => setPhasesOpen((o) => !o)}
              >
                <AiTimeChart {...data} />
              </Collapsible>
            </div>
          </ChartCard>

          <AuditLog rows={rows} />
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------- chat logs -- */

export type ChatData = {
  participants: number;
  engagement: {
    subjectId: string;
    moves: number;
    wrong: number;
    typedReplies: number;
    quickReplies: number;
    medianReplyChars: number | null;
    medianReplySeconds: number | null;
    insufficient: number;
    judged: number;
  }[];
  explanations?: {
    subjectId: string;
    at: string;
    answer: string;
    criterionId: string;
    criterion: string;
    decision: "placement" | "status";
    moveRight: boolean | null;
    reply: string;
    replyType: "didnt-know" | "assumed-correct" | "reasoning" | "owned-mistake";
    sufficient: boolean;
    aiNextType: string | null;
    aiNext: string | null;
  }[];
};

type Explanation = NonNullable<ChatData["explanations"]>[number];

/** The rows of "What they wrote": insufficient explanations only, with clearer names. */
export const INSUFFICIENT_TYPES: { key: Explanation["replyType"]; label: string; rule: string; onlyIfAny?: boolean }[] = [
  { key: "didnt-know", label: "Said they didn't know or guessed", rule: "“not sure”, “no idea”, “guess”, “don’t know”…" },
  { key: "assumed-correct", label: "Assumed the AI student was right", rule: "“I assume…”, “answered correctly”, “the correct answer”…" },
  { key: "reasoning", label: "Attempted to explain, but insufficiently", rule: "gave a reason the AI judged incomplete or off-target" },
  { key: "owned-mistake", label: "Owned the mistake", rule: "“I made a mistake”, “wrong section”…", onlyIfAny: true },
];

/** Rows grouped by participant, with an "All participants" group first once there are several. */
function groupsOf(rows: Explanation[]): { key: string; label: string; pooled: boolean; rows: Explanation[] }[] {
  const ids = [...new Set(rows.map((r) => r.subjectId))].sort();
  const per = ids.map((id) => ({ key: id, label: id, pooled: false, rows: rows.filter((r) => r.subjectId === id) }));
  return ids.length > 1
    ? [{ key: "__all", label: "All participants", pooled: true, rows }, ...per]
    : per;
}

/** A full-width row naming the participant a block of rows belongs to. */
function GroupRow({ label, pooled, rows, span }: { label: string; pooled: boolean; rows: Explanation[]; span: number }) {
  const bad = rows.filter((r) => !r.sufficient).length;
  return (
    <tr className="border-t border-[#d6d6d0] bg-[#f4f4f2]">
      <td colSpan={span} className="px-5 py-2">
        <span className={pooled ? "text-[13px] font-semibold text-[#202124]" : "font-mono text-[13px] font-semibold text-[#202124]"}>
          {label}
        </span>
        <span className="ml-3 text-[12px] text-[#5F6672]">
          {bad} of {rows.length} judged insufficient
        </span>
      </td>
    </tr>
  );
}

/**
 * Why explanations were judged insufficient: by reply type, by criterion and
 * decision, and every judged explanation in order — each grouped by
 * participant, with the pooled totals first once there are several.
 */
function ExplanationsTables({ rows }: { rows: Explanation[] }) {
  if (rows.length === 0) return <p className="mt-3 text-sm text-[#5F6672]">No judged explanations yet.</p>;
  const insufficient = rows.filter((r) => !r.sufficient).length;
  const groups = groupsOf(rows);
  const people = groups.filter((g) => !g.pooled).length;

  return (
    <>
      <p className="mt-0.5 text-sm text-[#5F6672]">
        {insufficient} of {rows.length} explanations were judged insufficient, from {people}{" "}
        {people === 1 ? "participant" : "participants"}. Each table is grouped by participant.
        Replies are sorted into types by simple keyword rules, so every type can be checked against
        the quotes below.
      </p>

      {/* 1. Why: the explanations judged insufficient, by reply type */}
      <h4 className="mt-5 text-[15px] font-semibold text-[#202124]">What they wrote</h4>
      <p className="mt-0.5 text-[13px] text-[#5F6672]">
        Only the explanations judged insufficient, sorted by what the reply said.
      </p>
      <div className={`${CARD} mt-2 overflow-x-auto`}>
        <table className="w-full min-w-[620px] border-collapse text-sm">
          <thead>
            <tr className="bg-[#FAFAF8] text-[12px] text-[#5F6672]">
              <th className="px-5 py-2.5 text-left font-semibold">What the reply said</th>
              <th className="px-3 py-2.5 text-right font-semibold">Judged insufficient</th>
              <th className="px-5 py-2.5 text-left font-semibold">Examples</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.key}>
                <GroupRow label={g.label} pooled={g.pooled} rows={g.rows} span={3} />
                {INSUFFICIENT_TYPES.map((t) => {
                  const list = g.rows.filter((r) => !r.sufficient && r.replyType === t.key);
                  // "Owned the mistake" is shown only if one is ever judged insufficient,
                  // so no insufficient explanation goes uncounted.
                  if (t.onlyIfAny && !list.length) return null;
                  return (
                    <tr key={t.key} className="border-t border-[#EDEEF0] align-top">
                      <td className="px-5 py-3">
                        <span className="text-[#202124]">{t.label}</span>
                        <span className="mt-0.5 block text-[12px] text-[#5F6672]">{t.rule}</span>
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-[#202124]">
                        {list.length || <span className="font-normal text-[#5F6672]">–</span>}
                      </td>
                      <td className="px-5 py-3 text-[13px] text-[#3C4043]">
                        {[...new Set(list.map((r) => r.reply.trim()))]
                          .slice(0, 2)
                          .map((q) => `“${q}”`)
                          .join("  ·  ") || <span className="text-[#5F6672]">–</span>}
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {rows.some((r) => r.sufficient) && (
        <p className="mt-2 text-[12px] text-[#5F6672]">
          {rows.filter((r) => r.sufficient).length} explanation
          {rows.filter((r) => r.sufficient).length === 1 ? " was" : "s were"} judged sufficient and
          {rows.filter((r) => r.sufficient).length === 1 ? " is" : " are"} not counted here; see Every
          explanation, by person, above.
        </p>
      )}

    </>
  );
}

/** One participant's transcript as plain text, for download. */
export function transcriptText(person: TranscriptPerson): string {
  const who: Record<ConvTurn["speaker"], string> = {
    participant: "Participant",
    professor: "AI professor",
    student: "AI student",
    system: "System",
  };
  const lines = [`Transcript · participant ${person.id}`, ""];
  for (const task of person.tasks) {
    lines.push(`=== ${task.task} ===`, task.summary, "");
    for (const item of task.items) {
      lines.push(`--- ${item.title} ---`);
      if (item.outcome) lines.push(`(${item.outcome})`);
      for (const t of item.turns) {
        const mark = t.correct === true ? " ✓" : t.correct === false ? " ✗" : "";
        const kind = t.kind === "note" ? " [note]" : t.kind === "action" ? " [move]" : "";
        lines.push(`${who[t.speaker]}${kind}${mark}: ${t.text}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n");
}

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** A download per participant (and all at once), instead of the full transcripts on the page. */
function TranscriptDownloads({ people }: { people: TranscriptPerson[] }) {
  if (!people.length) return <p className="mt-3 text-sm text-[#5F6672]">No agent-arm completers yet.</p>;
  return (
    <div className={`${CARD} mt-3`}>
      <div className="flex items-center justify-between gap-3 border-b border-[#EDEEF0] px-5 py-3">
        <span className="text-sm text-[#5F6672]">
          {people.length} {people.length === 1 ? "participant" : "participants"}
        </span>
        <button
          type="button"
          onClick={() =>
            downloadText(
              "transcripts-all.txt",
              people.map(transcriptText).join("\n\n" + "=".repeat(60) + "\n\n")
            )
          }
          className="text-sm font-medium text-[#3F6F06] underline underline-offset-2 hover:text-[#2F5404]"
        >
          Download all
        </button>
      </div>
      <ul className="divide-y divide-[#EDEEF0]">
        {people.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <ShortId id={p.id} />
            <span className="text-[13px] text-[#5F6672]">
              {p.tasks.reduce((n, t) => n + t.items.length, 0)} conversations
            </span>
            <button
              type="button"
              onClick={() => downloadText(`transcript-${p.id}.txt`, transcriptText(p))}
              className="inline-flex items-center gap-1.5 font-medium text-[#3F6F06] hover:text-[#2F5404]"
            >
              <DownloadIcon className="h-3.5 w-3.5" /> Download
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type TranscriptPerson = {
  id: string;
  /** The agent instruction's tasks, in order, each with its conversations. */
  tasks: {
    task: string;
    summary: string;
    items: { title: string; outcome: string; turns: ConvTurn[] }[];
  }[];
};

/**
 * Agent-arm chats in Apply Rubric: how participants engage, why explanations
 * were judged insufficient, and transcripts to download.
 */
export function ChatLogsSection({
  chat,
  transcripts,
}: {
  chat: ChatData;
  transcripts: TranscriptPerson[];
}) {
  return (
    <>
      <p className="mt-1 text-sm text-[#5F6672]">
        The Apply Rubric conversations with the AI professor and student, agent arm, completers
        only ({chat.participants} {chat.participants === 1 ? "participant" : "participants"}).
      </p>

      <h3 id="chat-engagement" className="mt-8 scroll-mt-6 text-[20px] font-semibold text-[#202124]">
        How they engage
      </h3>
      <p className="mt-0.5 text-sm text-[#5F6672]">
        How many replies they typed, how long those replies usually were, and how long they take
        to answer the AI.
      </p>
      {chat.engagement.length === 0 ? (
        <p className="mt-3 text-sm text-[#5F6672]">No conversations yet.</p>
      ) : (
        <div className={`${CARD} mt-3 overflow-x-auto`}>
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-[#FAFAF8] text-[12px] text-[#5F6672]">
                <th className="px-5 py-2.5 font-semibold">Participant</th>
                <th className="px-3 py-2.5 font-semibold">Moves (wrong)</th>
                <th className="px-3 py-2.5 font-semibold">Typed replies</th>
                <th className="px-3 py-2.5 font-semibold">Median reply</th>
                <th className="px-3 py-2.5 font-semibold">Median time to reply</th>
                <th className="px-5 py-2.5 font-semibold">Judged insufficient</th>
              </tr>
            </thead>
            <tbody>
              {chat.engagement.map((e) => (
                <tr key={e.subjectId} className="border-t border-[#EDEEF0]">
                  <td className="px-5 py-3"><ShortId id={e.subjectId} /></td>
                  <td className="px-3 py-3 text-[#202124]">
                    {e.moves} ({e.wrong})
                  </td>
                  <td className="px-3 py-3 text-[#202124]">
                    {e.typedReplies}
                  </td>
                  <td className="px-3 py-3 text-[#202124]">
                    {e.medianReplyChars == null ? "—" : `${Math.round(e.medianReplyChars)} chars`}
                  </td>
                  <td className="px-3 py-3 text-[#202124]">{fmtDuration(e.medianReplySeconds)}</td>
                  <td className="px-5 py-3 text-[#202124]">
                    {e.insufficient} of {e.judged}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 id="chat-explanations" className="mt-8 scroll-mt-6 text-[20px] font-semibold text-[#202124]">
        Explanations
      </h3>
      <ExplanationsTables rows={chat.explanations ?? []} />

      <h3 id="chat-transcripts" className="mt-8 scroll-mt-6 text-[20px] font-semibold text-[#202124]">
        Transcripts
      </h3>
      <p className="mt-0.5 text-sm text-[#5F6672]">
        Download a participant&rsquo;s full conversation as a text file: every task in order, each
        move marked ✓ or ✗.
      </p>
      <TranscriptDownloads people={transcripts} />
    </>
  );
}

/* ------------------------------------------------------ post-test effort -- */

/**
 * Data quality: the pre-test's minimal-effort rule applied to the post-test,
 * as a flag for review (nothing is excluded automatically).
 */
export function PosttestEffortCard({ data }: { data: PosttestEffort }) {
  return (
    <div id="posttest-effort" className="mt-10 scroll-mt-6">
      <h3 className="text-[20px] font-semibold text-[#202124]">Post-test effort</h3>
      <p className="mt-0.5 text-sm text-[#5F6672]">
        {`Completers whose post-test took under ${data.maxMinutes} minutes AND whose three written explanations averaged under ${data.minAvgChars} characters: the pre-test's minimal-effort rule, applied after instruction. A flag to review, not an exclusion; a rushed post-test would otherwise read as a drop in learning.`}
      </p>
      {data.flagged.length === 0 ? (
        <p className="mt-3 text-sm text-[#5F6672]">{`None of ${data.checked} completers flagged.`}</p>
      ) : (
        <div className={`${CARD} mt-4 overflow-x-auto`}>
          <table className="w-full min-w-[520px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-[#FAFAF8] text-[12px] text-[#5F6672]">
                <th className="px-5 py-2.5 font-semibold">Participant</th>
                <th className="px-3 py-2.5 font-semibold">Arm</th>
                <th className="px-3 py-2.5 text-right font-semibold">Post-test time</th>
                <th className="px-5 py-2.5 text-right font-semibold">Explanations (avg chars)</th>
              </tr>
            </thead>
            <tbody>
              {data.flagged.map((r) => (
                <tr key={r.subjectId} className="border-t border-[#EDEEF0]">
                  <td className="px-5 py-3">
                    <ShortId id={r.subjectId} />
                    {r.excluded && (
                      <span className="ml-2 text-[12px] text-[#5F6672]">{`already excluded · ${EXCLUDED_LABEL[r.excluded] ?? r.excluded}`}</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <ArmTag arm={r.arm} />
                  </td>
                  <td className="px-3 py-3 text-right text-[#202124]">{r.minutes == null ? "—" : `${r.minutes.toFixed(1)} min`}</td>
                  <td className="px-5 py-3 text-right text-[#202124]">{Math.round(r.avgChars)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-[#EDEEF0] px-5 py-2.5 text-[12px] text-[#5F6672]">
            {`${data.flagged.length} of ${data.checked} completers flagged.`}
          </p>
        </div>
      )}
    </div>
  );
}
