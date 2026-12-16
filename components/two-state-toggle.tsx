"use client";

import { negativeButton, positiveButton } from "@/lib/ui-colors";

type TwoStateToggleProps<T extends string> = {
  value?: T | "";
  onChange: (value: T) => void;
  disabled?: boolean;
  positive: { value: T; label: string };
  negative: { value: T; label: string };
};

export default function TwoStateToggle<T extends string>({
  value,
  onChange,
  disabled = false,
  positive,
  negative,
}: TwoStateToggleProps<T>) {
  const isPositive = value === positive.value;
  const isNegative = value === negative.value;

  return (
    <div className="inline-flex shrink-0 gap-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(positive.value)}
        className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs ${positiveButton(isPositive)} ${
          disabled && isPositive ? "!opacity-100" : ""
        }`}
      >
        {positive.label}
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange(negative.value)}
        className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs ${negativeButton(isNegative)} ${
          disabled && isNegative ? "!opacity-100" : ""
        }`}
      >
        {negative.label}
      </button>
    </div>
  );
}
