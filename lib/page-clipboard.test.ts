import { test } from "node:test";
import assert from "node:assert/strict";
import { foundIn, isLongPaste, normalize } from "./page-clipboard";

const problem =
  "A farmer has 60 m of fencing to build a rectangular pen against a wall.\nFind the dimensions that maximize the area.";

test("normalises whitespace, zero-width characters and case", () => {
  assert.equal(normalize("  Find​ the\n\n DIMENSIONS  "), "find the dimensions");
});

test("text from the problem statement is found, despite line breaks and case", () => {
  assert.equal(foundIn("60 m of fencing to build a rectangular pen", [problem]), true);
  assert.equal(foundIn("against a wall. find the dimensions", [problem]), true);
});

test("rendered math copied with odd symbols still matches by letters and digits", () => {
  assert.equal(foundIn("A(x) = x · (60 − 2x)", ["Area: A(x)=x(60-2x) square metres"]), true);
});

test("text from outside the page is not found", () => {
  assert.equal(
    foundIn("To maximize the area, set A'(x) = 60 - 4x = 0, so x = 15 m.", [problem, "my own answer"]),
    false
  );
});

test("own earlier answers count as the page", () => {
  assert.equal(foundIn("y = 60 - 2x", ["x is the width so y = 60 - 2x"]), true);
});

test("only pastes longer than 3 characters can be flags", () => {
  assert.equal(isLongPaste("x²"), false);
  assert.equal(isLongPaste(" √π "), false);
  assert.equal(isLongPaste("slope"), true);
});
