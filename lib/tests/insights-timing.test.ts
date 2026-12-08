import { test } from "node:test";
import assert from "node:assert/strict";
import { SHARED_PAGE_ITEMS, testItemTimes } from "./insights";
import type { LogDoc } from "./report";

const at = (sec: number) => new Date(Date.UTC(2026, 11, 1, 12, 0, sec)).toISOString();
const answered = (item: string, sec: number, data: Record<string, unknown> = {}): LogDoc =>
  ({
    subject_id: "p1",
    scenario_id: "pretest",
    event: "test_item_answered",
    timestamp: at(sec),
    data: { item_id: item, ...data },
  }) as LogDoc;
const started = (sec: number): LogDoc =>
  ({ subject_id: "p1", scenario_id: "pretest", event: "test_started", timestamp: at(sec), data: {} }) as LogDoc;

test("Question 1's parts are the shared page", () => {
  assert.deepEqual([...SHARED_PAGE_ITEMS].sort(), ["1b", "1c", "1e", "1f"]);
});

test("current runs: each page's logged time; Question 1 as one page, no per-part times", () => {
  const page = { page_seconds: 240, page_questions: 4 };
  const { byKey, sharedPage } = testItemTimes([
    started(0),
    // All four parts logged at the same moment, as at "Next".
    answered("1b", 240, page),
    answered("1f", 240, page),
    answered("1c", 240, page),
    answered("1e", 240, page),
    answered("2.1", 330, { page_seconds: 90, page_questions: 1 }),
    answered("2.2", 500, { page_seconds: 170, page_questions: 1 }),
  ]);
  assert.deepEqual(sharedPage, [{ subjectId: "p1", testId: "pretest", seconds: 240 }]);
  assert.equal(byKey.get("p1::pretest::2.1"), 90);
  assert.equal(byKey.get("p1::pretest::2.2"), 170);
  for (const part of ["1b", "1c", "1e", "1f"]) assert.equal(byKey.has(`p1::pretest::${part}`), false);
});

test("older runs (no page times, no test_started): gaps for Q2+, no time for Question 1", () => {
  const { byKey, sharedPage } = testItemTimes([
    answered("1b", 200),
    answered("1c", 200),
    answered("1e", 200),
    answered("1f", 200),
    answered("2.1", 260),
    answered("2.2", 400),
  ]);
  assert.deepEqual(sharedPage, []);
  assert.equal(byKey.get("p1::pretest::2.1"), 60);
  assert.equal(byKey.get("p1::pretest::2.2"), 140);
  assert.equal(byKey.size, 2);
});

test("older runs with test_started: Question 1's page time is the gap to its first part", () => {
  const { sharedPage } = testItemTimes([started(0), answered("1b", 200), answered("1c", 200)]);
  assert.deepEqual(sharedPage, [{ subjectId: "p1", testId: "pretest", seconds: 200 }]);
});

test("times over 30 minutes (walked away) are dropped", () => {
  const { byKey } = testItemTimes([answered("2.2", 4000, { page_seconds: 3600, page_questions: 1 })]);
  assert.equal(byKey.size, 0);
});

test("older runs: the ~0 gap between two Question 1 parts is never taken as the page time", () => {
  const { sharedPage } = testItemTimes([answered("1c", 200), answered("1e", 200.001), answered("2.1", 260)]);
  assert.deepEqual(sharedPage, []);
});
