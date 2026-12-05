import { test } from "node:test";
import assert from "node:assert/strict";
import { sittingBroken } from "./sitting";

const base = { holds: false, startedHere: false, finishedHere: false, server: null } as const;

test("the tab that started the sitting (or a reload of it) carries on", () => {
  assert.equal(sittingBroken({ ...base, holds: true, startedHere: true, server: "open" }), null);
});

test("a new tab in the same browser after the pre-test started ends the study", () => {
  assert.equal(sittingBroken({ ...base, startedHere: true }), "new tab");
});

test("another browser, with a sitting open on the server, ends the study", () => {
  assert.equal(sittingBroken({ ...base, server: "open" }), "another browser");
});

test("before the pre-test starts, or after the post-survey, coming back is fine", () => {
  assert.equal(sittingBroken({ ...base, server: "none" }), null);
  assert.equal(sittingBroken({ ...base, startedHere: true, finishedHere: true }), null);
  assert.equal(sittingBroken({ ...base, server: "done" }), null);
});

test("if the server can't be asked, only this browser's record counts", () => {
  assert.equal(sittingBroken({ ...base, server: null }), null);
});
