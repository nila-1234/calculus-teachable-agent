"use client";

import MathDisplay from "@/components/math-display";
import ConversationScenario from "@/components/conversation-scenario";
import MathInputField from "@/components/math-input-field";
import OptionRow, { OptionRowState } from "@/components/option-row";
import { TestItem, TestItemAnswer, TestSection } from "@/lib/tests/types";

type TestQuestionPanelProps = {
  section: TestSection;
  item: TestItem;
  answer: TestItemAnswer;
  onAnswerChange: (next: TestItemAnswer) => void;
  /** Prefix for keystroke-tracking ids, e.g. "pretest" → "pretest:2.2". */
  qidPrefix?: string;
  /** Overrides the card's label (e.g. "Q1.2" for the second part shown). */
  label?: string;
  /** Leave out the section's scenario (it is already shown above, on the same page). */
  hideScenario?: boolean;
};

const TEXTAREA_CLASS =
  "w-full resize-y rounded-xl border-2 border-stone-200 bg-white px-3 py-2 text-sm text-stone-800 placeholder:text-stone-400 transition-colors focus:outline-none focus:border-lime-600 focus:ring-4 focus:ring-lime-50";

export default function TestQuestionPanel({
  section,
  item,
  answer,
  onAnswerChange,
  qidPrefix = "test",
  label,
  hideScenario = false,
}: TestQuestionPanelProps) {
  const qid = (suffix = "") => `${qidPrefix}:${item.id}${suffix}`;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      {section.scenario && !hideScenario && (
        <div className="rounded-xl border-2 border-stone-200 bg-white p-5 shadow-sm">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-400">
            {section.title} · Scenario
          </p>
          <ConversationScenario
            text={section.scenario}
            className="text-base leading-7 text-stone-700"
          />
          {section.table && (
            <div className="mt-4 overflow-x-auto rounded-xl border-2 border-stone-200">
              <table className="w-full border-collapse text-left text-sm text-stone-700">
                <thead className="bg-stone-50">
                  <tr>
                    {section.table.columns.map((column) => (
                      <th
                        key={column}
                        className="border-b border-r border-stone-200 px-3 py-2 font-semibold last:border-r-0"
                      >
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.table.rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-b border-stone-200 last:border-b-0">
                      {row.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          className="border-r border-stone-200 px-3 py-2 last:border-r-0"
                        >
                          <MathDisplay text={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {section.tableNote && (
            <MathDisplay
              text={section.tableNote}
              className="mt-4 text-sm leading-6 text-stone-700"
            />
          )}
        </div>
      )}

      <div className="rounded-xl border-2 border-stone-200 bg-white p-5 shadow-sm">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-400">
          {label ?? (section.items.length > 1 ? `Question ${item.id}` : section.title)}
        </p>

        <MathDisplay
          text={item.prompt}
          className="text-base font-medium leading-7 text-stone-800"
        />

        {item.context && (
          <div className="mt-4 rounded-xl border-2 border-stone-100 bg-stone-50 p-4">
            {item.contextLabel && (
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-400">
                {item.contextLabel}
              </p>
            )}
            <MathDisplay
              text={item.context}
              className="text-base leading-7 text-stone-700"
            />
          </div>
        )}

        <div className="mt-4 space-y-3">
          {item.kind === "multiple-choice" && item.choices && (
            <div className="space-y-2">
              {item.choices.map((choice, index) => {
                const isSelected = answer.choiceId === choice.id;
                const state: OptionRowState = isSelected ? "selected" : "default";

                return (
                  <div key={choice.id} className="space-y-2">
                    <OptionRow
                      index={index}
                      text={choice.text}
                      state={state}
                      onClick={() =>
                        onAnswerChange({ ...answer, choiceId: choice.id })
                      }
                    />
                    {choice.allowsOtherText && isSelected && (
                      <input
                        type="text"
                        autoFocus
                        data-qid={qid(":other")}
                        placeholder="Please specify…"
                        value={answer.otherText || ""}
                        onChange={(e) =>
                          onAnswerChange({ ...answer, otherText: e.target.value })
                        }
                        className="h-11 w-full rounded-xl border-2 border-stone-200 bg-white px-3 text-sm text-stone-800 placeholder:text-stone-400 transition-colors focus:outline-none focus:border-lime-600 focus:ring-4 focus:ring-lime-50"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {item.kind === "multiple-choice" && item.explanationPrompt && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-stone-600">
                {item.explanationPrompt}
              </p>
              <textarea
                data-qid={qid(":explanation")}
                placeholder={item.placeholder || "Explain your reasoning…"}
                value={answer.explanation || ""}
                onChange={(e) =>
                  onAnswerChange({ ...answer, explanation: e.target.value })
                }
                rows={4}
                className={TEXTAREA_CLASS}
              />
            </div>
          )}

          {item.kind === "matching" && item.matchRows && item.choices && (
            <div className="space-y-3">
              {item.matchRows.map((row) => {
                const selectedForOtherRows = new Set(
                  Object.entries(answer.matches || {})
                    .filter(([rowId]) => rowId !== row.id)
                    .map(([, choiceId]) => choiceId)
                );

                return (
                  <div
                    key={row.id}
                    className="grid gap-3 rounded-xl border-2 border-stone-100 bg-stone-50 p-4 md:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)] md:items-center"
                  >
                    <MathDisplay
                      text={row.text}
                      className="text-sm leading-6 text-stone-700"
                    />
                    <select
                      aria-label={`Purpose of ${row.text}`}
                      value={answer.matches?.[row.id] || ""}
                      onChange={(e) =>
                        onAnswerChange({
                          ...answer,
                          matches: {
                            ...answer.matches,
                            [row.id]: e.target.value,
                          },
                        })
                      }
                      className="h-11 w-full rounded-xl border-2 border-stone-200 bg-white px-3 text-sm text-stone-800 transition-colors focus:border-lime-600 focus:outline-none focus:ring-4 focus:ring-lime-50"
                    >
                      <option value="">Select the purpose…</option>
                      {item.choices?.map((choice) => (
                        <option
                          key={choice.id}
                          value={choice.id}
                          disabled={selectedForOtherRows.has(choice.id)}
                        >
                          {choice.text}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}

          {item.kind === "short-answer" && (
            <MathInputField
              qid={qid()}
              value={answer.text || ""}
              onChange={(text) => onAnswerChange({ ...answer, text })}
              placeholder={item.placeholder || "Your answer…"}
              rows={3}
            />
          )}

          {item.kind === "free-response" && item.mathInput && (
            <MathInputField
              qid={qid()}
              value={answer.text || ""}
              onChange={(text) => onAnswerChange({ ...answer, text })}
              placeholder={item.placeholder || "Type your answer…"}
            />
          )}

          {item.kind === "free-response" && !item.mathInput && (
            <textarea
              data-qid={qid()}
              placeholder={item.placeholder || "Type your answer…"}
              value={answer.text || ""}
              onChange={(e) => onAnswerChange({ ...answer, text: e.target.value })}
              rows={10}
              className={TEXTAREA_CLASS}
            />
          )}

          {item.kind === "link" && (
            <input
              type="url"
              placeholder={item.placeholder || "https://…"}
              value={answer.text || ""}
              onChange={(e) => onAnswerChange({ ...answer, text: e.target.value })}
              className="h-11 w-full rounded-xl border-2 border-stone-200 bg-white px-3 text-sm text-stone-800 placeholder:text-stone-400 transition-colors focus:outline-none focus:border-lime-600 focus:ring-4 focus:ring-lime-50"
            />
          )}

          {item.note && (
            <p className="text-xs leading-5 text-stone-400">{item.note}</p>
          )}
        </div>
      </div>
    </div>
  );
}
