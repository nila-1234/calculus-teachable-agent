"use client";

import type { ReactNode } from "react";
import { ChevronDownIcon, InfoCircledIcon, ExclamationTriangleIcon } from "@radix-ui/react-icons";

/**
 * Shared look of the study dashboard: colour tokens and the small building
 * blocks every section uses (cards, metric tiles, notices, legends, segmented
 * controls, empty states). study-dashboard.tsx re-exports the arm helpers, so
 * older imports keep working.
 *
 * Colour roles (dashboard redesign, 2026-12-07):
 *  - categorical: orange = Agent, blue = Control, and nothing else uses them;
 *  - semantic: green = a positive change, red = a negative one, grey = none.
 * Orange is too light for text (2.6:1 on white), so it only colours marks;
 * text in an arm's colour uses its `ink`.
 */

export const COLORS = {
  text: "#202124",
  /** Secondary text: #6B7280 from the brief, darkened to pass WCAG AA on the page background. */
  muted: "#5F6672",
  page: "#F5F5F3",
  card: "#FFFFFF",
  border: "#E2E4E7",
  divider: "#EDEEF0",
  brand: "#5B9D08",
  positive: "#15803D",
  negative: "#B91C1C",
  neutral: "#5F6672",
} as const;

export type Arm = "agent" | "lesson";

/** Display order and colours. Agent is always listed first. */
export const ARMS: { key: Arm; label: string; color: string; tint: string; ink: string }[] = [
  { key: "agent", label: "Agent", color: "#E88B26", tint: "#FBE9D6", ink: "#8A4A0C" },
  { key: "lesson", label: "Control", color: "#3266C2", tint: "#DFE8F8", ink: "#1D4385" },
];

export const armLabel = (key: string | null | undefined) =>
  ARMS.find((a) => a.key === key)?.label ?? "—";

export const armMeta = (key: Arm) => ARMS.find((a) => a.key === key)!;

/** Page styling shared by every section: a white card, 12 px corners. */
export const CARD = "rounded-xl border border-[#E2E4E7] bg-white";

/** Secondary text class, for captions, sample sizes, legends and axes. */
export const MUTED = "text-[#5F6672]";

export function Swatch({ arm, className = "" }: { arm: Arm; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-3 w-3 shrink-0 rounded-[3px] ${className}`}
      style={{ background: armMeta(arm).color }}
    />
  );
}

/** A small arm tag (e.g. on a participant row). */
export function ArmTag({ arm }: { arm: string | null }) {
  const meta = ARMS.find((a) => a.key === arm);
  if (!meta) {
    return <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-bold text-stone-600">—</span>;
  }
  return (
    <span className="rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: meta.tint, color: meta.ink }}>
      {meta.label}
    </span>
  );
}

/** Swatch + arm name, for card titles and legends. */
export function ArmName({ arm, className = "" }: { arm: Arm; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold text-[#202124] ${className}`}>
      <Swatch arm={arm} />
      {armMeta(arm).label}
    </span>
  );
}

/* ---------------------------------------------------------------- numbers -- */

/** Rounded to one decimal, ".0" dropped: "17", "17.5". */
export const fmt1 = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};

/** Signed, with a true minus sign: "+2", "−5.5", "0". */
export const signed = (n: number) => {
  const r = Math.round(n * 10) / 10;
  if (r === 0) return "0";
  return `${r > 0 ? "+" : "−"}${fmt1(Math.abs(r))}`;
};

/** Green, red or grey for a change, after the same rounding as its label. */
export const changeColor = (n: number) => {
  const r = Math.round(n * 10) / 10;
  return r > 0 ? COLORS.positive : r < 0 ? COLORS.negative : COLORS.neutral;
};

/* ------------------------------------------------------------ containers -- */

/** A titled card for a chart or table; `actions` sits top-right (e.g. a segmented control). */
export function ChartCard({
  title,
  subtitle,
  actions,
  children,
  className = "",
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`${CARD} p-5 sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[17px] font-semibold text-[#202124]">{title}</h3>
          {subtitle && <p className={`mt-0.5 text-sm ${MUTED}`}>{subtitle}</p>}
        </div>
        {actions}
      </div>
      <div className="mt-5">{children}</div>
    </div>
  );
}

/** A metric tile: a label, a big number, and an optional line underneath. */
export function MetricCard({
  label,
  value,
  sub,
  arm,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  arm?: Arm;
}) {
  return (
    <div className={`${CARD} px-5 py-4`}>
      <p className={`flex items-center gap-2 text-sm font-medium ${MUTED}`}>
        {arm && <Swatch arm={arm} />}
        {label}
      </p>
      <p className="mt-1 text-[32px] font-semibold leading-tight text-[#202124]">{value}</p>
      {sub && <p className={`mt-0.5 text-[13px] ${MUTED}`}>{sub}</p>}
    </div>
  );
}

/** A notice: `info` is quiet grey, `warning` is amber and stands out. */
export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "warning";
  title?: ReactNode;
  children?: ReactNode;
}) {
  const warn = tone === "warning";
  const Icon = warn ? ExclamationTriangleIcon : InfoCircledIcon;
  return (
    <div
      role={warn ? "status" : undefined}
      className={`flex gap-3 rounded-xl border px-4 py-3 text-sm leading-6 ${
        warn ? "border-[#F0D9A8] bg-[#FDF6E7] text-[#5C4210]" : "border-[#E2E4E7] bg-[#EEEEEB] text-[#3C4043]"
      }`}
    >
      <Icon className={`mt-1 h-4 w-4 shrink-0 ${warn ? "text-[#A16207]" : "text-[#5F6672]"}`} />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

/** "Live · updated 4:17 PM", with a green dot (red when the last refresh failed). */
export function StatusIndicator({
  live,
  updatedAt,
  refreshing,
  error,
}: {
  live: boolean;
  updatedAt: string | null;
  refreshing?: boolean;
  error?: string | null;
}) {
  return (
    <p className={`flex items-center gap-2 text-sm ${MUTED}`}>
      <span aria-hidden className={`h-2 w-2 rounded-full ${error ? "bg-[#B91C1C]" : "bg-[#5B9D08]"}`} />
      <span>
        <span className="font-medium text-[#202124]">{live ? "Live" : "Loaded"}</span>
        {updatedAt && <span title="Last updated">{` · ${updatedAt}`}</span>}
        {refreshing && " · updating…"}
        {error && (
          <span className="text-[#B91C1C]" title={error}>
            {" "}
            · refresh failed
          </span>
        )}
      </span>
    </p>
  );
}

/** One legend entry: a swatch (or any mark) and its label. */
export function LegendItem({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {mark}
      {children}
    </span>
  );
}

export function Legend({ children }: { children: ReactNode }) {
  return <div className={`flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] ${MUTED}`}>{children}</div>;
}

/** The two arms as a legend. */
export function ArmsLegend() {
  return (
    <Legend>
      {ARMS.map((a) => (
        <LegendItem key={a.key} mark={<Swatch arm={a.key} />}>
          {a.label}
        </LegendItem>
      ))}
    </Legend>
  );
}

/** A small segmented control (radio group) for switching between views. */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** Accessible name of the group. */
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-[#EEEEEB] p-0.5 text-[13px]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#5B9D08] ${
              on ? "bg-white text-[#202124] shadow-sm" : "text-[#5F6672] hover:text-[#202124]"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A quiet "nothing here yet" line. */
export function EmptyState({ children = "No completers yet" }: { children?: ReactNode }) {
  return <p className={`text-sm ${MUTED}`}>{children}</p>;
}

/**
 * Sequential cell colour for an accuracy share (0–1): light = hard, dark =
 * easy. Used by the difficulty matrix and the question heatmap.
 */
export function accuracyCell(v: number | null): { background: string; color: string } {
  if (v == null) return { background: "#F5F5F3", color: "#5F6672" };
  const light = [232, 240, 236];
  const dark = [47, 98, 77];
  const mix = light.map((c, i) => Math.round(c + (dark[i] - c) * v));
  return { background: `rgb(${mix.join(",")})`, color: v > 0.55 ? "#FFFFFF" : "#202124" };
}

/** Text inputs (search boxes): one height, radius and focus style. */
export const INPUT =
  "h-10 w-full rounded-lg border border-[#E2E4E7] bg-white px-3 text-sm text-[#202124] placeholder:text-[#5F6672] focus:border-[#5B9D08] focus:outline-none";

/** A native select styled like the segmented controls: one size everywhere. */
export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
  wide,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  /** Fill the container's width. */
  wide?: boolean;
}) {
  return (
    <label className={`relative ${wide ? "flex w-full" : "inline-flex"} items-center`}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={`h-9 appearance-none rounded-lg border border-[#E2E4E7] bg-white pl-3 pr-8 text-[13px] font-medium text-[#202124] hover:border-[#C9CCD1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#5B9D08] ${
          wide ? "w-full" : ""
        }`}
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

/** A participant ID, shortened to "5cbc…3471" with the full ID on hover. */
export function ShortId({ id, className = "" }: { id: string; className?: string }) {
  return (
    <span className={`whitespace-nowrap font-mono text-[13px] text-[#202124] ${className}`} title={id}>
      {id.length > 12 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id}
    </span>
  );
}
