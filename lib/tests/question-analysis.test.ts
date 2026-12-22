import { test } from "node:test";
import assert from "node:assert/strict";
import type { LogDoc } from "./report";
import { applyCodes, attemptKey, buildStep1Analysis, plainMath } from "./question-analysis";

const t = (s: number) => new Date(Date.UTC(2026, 11, 6, 10, 0, s)).toISOString();
const ev = (subject_id: string, event: string, scenario_id: string, data: Record<string, unknown> = {}, s = 0) =>
  ({ event, subject_id, scenario_id, timestamp: t(s), data }) as LogDoc;

const fullRun = (id: string) => [
  ev(id, "screening_completed", "screening"),
  ev(id, "survey_completed", "pre"),
  ev(id, "test_completed", "pretest"),
  ev(id, "condition_assigned", "instruction", { condition: "agent" }),
  ev(id, "grade_lines_completed", "5"),
  ev(id, "test_completed", "posttest"),
  ev(id, "survey_completed", "post"),
];
const submit = (id: string, part: string, choice: string, correct: boolean, s: number) =>
  ev(id, "question_part_submitted", "5", { part_id: part, selected_choice_id: choice, is_correct: correct }, s);
const exchange = (id: string, part: string, explanation: string, feedback: string, s: number) =>
  ev(id, "ai_exchange", "5", {
    route: "question-feedback",
    request: { responses: [{ partId: part, explanation }] },
    response: { feedbackByPart: { [part]: feedback } },
  }, s);

const docs: LogDoc[] = [
  ...fullRun("A"),
  submit("A", "1", "f2", false, 10),
  exchange("A", "1", "area is x times y", "Not quite: two variables.", 12),
  submit("A", "1", "f1", true, 30),
  exchange("A", "1", "y = 100 - 2x from the fence, so one variable", "Correct!", 32),
  submit("A", "2", "a1", true, 50),
  // No exchange logged for this try: the explanation box's last text is used.
  ev("A", "question_explanation_blur", "5", { part_id: "2", explanation: "find where A' = 0" }, 45),
  ...fullRun("B"),
  submit("B", "1", "f1", true, 10),
  exchange("B", "1", "", "Correct!", 11),
  // Not a completer: left out.
  submit("C", "1", "f3", false, 10),
];

test("one record per try, with explanation, feedback and correctness", () => {
  const a = buildStep1Analysis(docs);
  assert.equal(a.participants, 2);
  const mine = a.attempts.filter((x) => x.subjectId === "A");
  assert.deepEqual(
    mine.map((x) => [x.partId, x.attempt, x.choiceId, x.correct, x.explanation]),
    [
      ["1", 1, "f2", false, "area is x times y"],
      ["1", 2, "f1", true, "y = 100 - 2x from the fence, so one variable"],
      ["2", 1, "a1", true, "find where A' = 0"],
    ]
  );
  assert.equal(mine[0].feedback, "Not quite: two variables.");
  assert.equal(mine[0].choiceText, "A(x)=x·y");
  // A blank explanation is coded without AI.
  assert.equal(a.attempts.find((x) => x.subjectId === "B")!.category, "blank");
});

test("per-part accuracy, tries, wrong choices and explanation effort", () => {
  const part1 = buildStep1Analysis(docs).parts.find((p) => p.partId === "1")!;
  assert.equal(part1.participants, 2);
  assert.equal(part1.firstTryCorrect, 0.5);
  assert.equal(part1.meanTries, 1.5);
  assert.deepEqual(part1.wrongChoices.map((w) => [w.choiceId, w.n]), [["f2", 1]]);
  assert.equal(part1.blankShare, 1 / 3);
  assert.equal(part1.medianCharsFirstWrong, "area is x times y".length);
});

test("stored codes fill in categories by each try's key", () => {
  const a = buildStep1Analysis(docs);
  const key = attemptKey("A", "1", 1, "area is x times y");
  const coded = applyCodes(a, { [key]: "restates" });
  assert.equal(coded.attempts.find((x) => x.key === key)!.category, "restates");
  assert.notEqual(attemptKey("A", "1", 1, "area is x times y!"), key);
});

test("plainMath turns the scenario's LaTeX into readable text", () => {
  assert.equal(plainMath("\\(A(x)=x^{2}\\)"), "A(x)=x²");
});

test("a slow AI reply stays with its own try, not the next one", () => {
  // The pilot case: try 2's feedback was logged after try 3 was submitted.
  const withChoice = (id: string, part: string, choice: string, explanation: string, feedback: string, s: number) =>
    ev(id, "ai_exchange", "5", {
      route: "question-feedback",
      request: { responses: [{ partId: part, selectedChoiceId: choice, explanation }] },
      response: { feedbackByPart: { [part]: feedback } },
    }, s);
  const run = [
    ...fullRun("S"),
    submit("S", "1", "f2", false, 10),
    withChoice("S", "1", "f2", "x times y", "About x·y.", 12),
    submit("S", "1", "f3", false, 20),
    submit("S", "1", "f4", false, 25),
    withChoice("S", "1", "f3", "", "About 2x+y.", 27),
    withChoice("S", "1", "f4", "", "About x².", 30),
  ];
  const tries = buildStep1Analysis(run).attempts.filter((x) => x.subjectId === "S");
  assert.deepEqual(
    tries.map((x) => [x.choiceId, x.feedback]),
    [
      ["f2", "About x·y."],
      ["f3", "About 2x+y."],
      ["f4", "About x²."],
    ]
  );
});

test("new flow: a wrong try isn't asked to explain; the explanation follows the right choice", () => {
  const sub2 = (choice: string, correct: boolean, s: number) =>
    ev("N", "question_part_submitted", "5", {
      part_id: "1",
      selected_choice_id: choice,
      is_correct: correct,
      flow: "explain-after-correct",
    }, s);
  const a = buildStep1Analysis([
    ...fullRun("N"),
    sub2("f2", false, 10),
    sub2("f1", true, 20),
    ev("N", "question_explanation_submitted", "5", { part_id: "1", selected_choice_id: "f1", explanation: "one variable after substituting y" }, 40),
  ]);
  assert.deepEqual(
    a.attempts.map((x) => [x.attempt, x.correct, x.explanationAsked, x.explanation]),
    [
      [1, false, false, ""],
      [2, true, true, "one variable after substituting y"],
    ]
  );
  // Only the try that was asked counts towards blanks.
  assert.equal(a.parts.find((p) => p.partId === "1")!.blankShare, 0);
});
