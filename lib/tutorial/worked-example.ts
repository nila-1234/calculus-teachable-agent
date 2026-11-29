/**
 * The professor's worked example shown before Alex on the Apply Rubric step —
 * a scripted click-through, no free typing and no AI. DEMO ONLY for now: it is
 * shown on /instructor/worked-example, not in the participant flow.
 *
 * Everything a participant reads is in this file, so the example can be swapped
 * by editing text only. Math goes in \( … \).
 *
 * Design (team meeting, Nov 2026): one error up front, correct logic after it —
 * grade each step on its own, assuming the previous step is right. The function
 * is the screening power-rule check, which every participant has already solved.
 */

export type WorkedCriterion = { id: string; label: string };

export type WorkedStep = {
  text: string;
  /** The criterion that belongs on this step. */
  criterionId: string;
  /** The correct call for that criterion on this step. */
  status: "pass" | "fail";
};

/** One scripted beat: the professor speaks, then the participant does `action`. */
export type WorkedBeat =
  | {
      kind: "say";
      /** The professor's line. */
      professor: string;
      /** Step highlighted while this beat is shown (0-based), if any. */
      step?: number;
    }
  | {
      kind: "place";
      step: number;
      professor: string;
      /** Shown when the right criterion is chosen. */
      correct: string;
      /** Shown when another criterion is chosen (if wrong choices are allowed). */
      hint: string;
    }
  | {
      kind: "mark";
      step: number;
      professor: string;
      correct: string;
      hint: string;
    };

export type WorkedExample = {
  studentName: string;
  professorName: string;
  /** Short task text shown above the solution. */
  intro: string;
  question: string;
  steps: WorkedStep[];
  /** Criteria offered in each step's dropdown. */
  criteria: WorkedCriterion[];
  beats: WorkedBeat[];
  /** Closing line, before the participant moves on to Alex. */
  outro: string;
};

export const WORKED_EXAMPLE: WorkedExample = {
  studentName: "Sam",
  professorName: "Prof. Phoenix",
  intro:
    "Before you grade on your own, let's grade one short answer together. Follow my instructions and click the choices as we go.",
  question: "Find the critical point of \\(f(x) = x^5 + 7\\).",
  steps: [
    {
      text: "\\(f'(x) = 5x^5\\)",
      criterionId: "derivative",
      status: "fail",
    },
    {
      text: "\\(5x^5 = 0 \\Rightarrow x = 0\\)",
      criterionId: "critical-value",
      status: "pass",
    },
  ],
  criteria: [
    { id: "derivative", label: "Correctly computes the derivative" },
    { id: "critical-value", label: "Solves \\(f'(x)=0\\) to find the critical value of \\(x\\)" },
  ],
  beats: [
    {
      kind: "say",
      professor:
        "Sam answered this question in two steps. We'll grade them one at a time: first decide which rubric criterion each step is about, then whether the step meets it.",
    },
    {
      kind: "place",
      step: 0,
      professor: "Look at step 1. Which criterion does it apply to? Choose it in the dropdown under the step.",
      correct: "Yes — step 1 is where Sam takes the derivative.",
      hint: "Not quite. Step 1 is where Sam takes the derivative of \\(f(x)\\). Which criterion is about that?",
    },
    {
      kind: "mark",
      step: 0,
      professor: "Now, does step 1 meet that criterion? Click Pass or Fail.",
      correct:
        "Right — it fails. By the power rule, the derivative of \\(x^5\\) is \\(5x^4\\), not \\(5x^5\\).",
      hint: "Check the power rule: what is the derivative of \\(x^5\\)? Compare it with what Sam wrote.",
    },
    {
      kind: "place",
      step: 1,
      professor: "Step 2. Which criterion does it apply to?",
      correct: "Yes — step 2 sets the derivative to zero and solves for \\(x\\).",
      hint: "Not quite. Step 2 sets the derivative equal to zero and solves it. Which criterion is about that?",
    },
    {
      kind: "mark",
      step: 1,
      professor:
        "Does step 2 meet it? Careful: grade this step on its own. Assume the step before it is right, and check only whether this step's work is correct.",
      correct:
        "Right — it passes. Step 1 was wrong, but step 2 correctly solves the equation Sam had: \\(5x^5 = 0\\) does give \\(x = 0\\). An earlier mistake doesn't make a later step wrong.",
      hint:
        "Look only at step 2. Starting from \\(5x^5 = 0\\), is \\(x = 0\\) the correct solution? Don't count the mistake from step 1 again.",
    },
  ],
  outro:
    "That's how you'll grade: one step at a time, judging each step on its own. Next, you'll grade Alex's answer the same way.",
};
