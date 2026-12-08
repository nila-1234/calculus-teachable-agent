/**
 * The professor's worked example shown before Alex on the Apply Rubric step —
 * a scripted click-through, no free typing and no AI. In the study it is its own
 * page, /[id]/worked-example (scenario 5), between Create Rubric and grading;
 * /instructor/worked-example previews it on its own.
 *
 * Everything a participant reads is in this file, so the example can be swapped
 * by editing text only. Math goes in \( … \); **bold** marks math vocabulary (derivative, critical point…), not instructions.
 *
 * Design (team meeting, Nov 2026): one error up front, correct logic after it —
 * grade each step on its own, assuming the previous step is right. The function
 * makes the follow-through visible: Sam's wrong derivative leads to different
 * critical points (0 and 4, instead of ±2), yet step 2's algebra is correct.
 */

export type WorkedCriterion = { id: string; label: string };

export type WorkedStep = {
  text: string;
  /** The criterion that belongs on this step. */
  criterionId: string;
  /** The correct call for that criterion on this step. */
  status: "pass" | "fail";
};

/**
 * One scripted beat. As in the grading page's chat, two voices appear:
 * the professor (`professor`, `explain`, `hint` — blue bubbles) and the system
 * (`instruction`, `correct`, and the example's `wrongPlace` / `wrongMark` —
 * small notes saying what to do next or whether the click was right).
 */
export type WorkedBeat =
  | {
      kind: "say";
      /** The professor's talk. */
      professor: string;
      /** System: what to do next. */
      instruction: string;
      /** Step highlighted while this beat is shown (0-based), if any. */
      step?: number;
    }
  | {
      kind: "place" | "mark";
      step: number;
      /** The professor's talk before the action, if any. */
      professor?: string;
      /** System: what to do now. */
      instruction: string;
      /** System: confirmation after the right click. */
      correct: string;
      /** The professor's explanation after the right click, if any. */
      explain?: string;
      /** The professor's hint after a wrong click. */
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
  /** System feedback under the step after a wrong choice. */
  wrongPlace: string;
  wrongMark: string;
  /** Closing line, before the participant moves on to Alex. */
  outro: string;
  finishInstruction: string;
};

export const WORKED_EXAMPLE: WorkedExample = {
  studentName: "Sam",
  professorName: "Prof. Phoenix",
  intro:
    "Before you grade on your own, let's grade one short answer together. Follow my instructions and click the choices as we go.",
  question: "Find the critical points of \\(f(x) = x^3 - 12x\\).",
  steps: [
    {
      // The error: the derivative of −12x is −12, not −12x.
      text: "\\(f'(x) = 3x^2 - 12x\\)",
      criterionId: "derivative",
      status: "fail",
    },
    {
      // Correct algebra for the equation Sam had — though the true critical
      // points (from 3x² − 12 = 0) are x = ±2.
      text: "\\(3x^2 - 12x = 0 \\Rightarrow 3x(x - 4) = 0 \\Rightarrow x = 0 \\text{ or } x = 4\\)",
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
        "Sam answered this question in two steps. Let's grade them together, one step at a time: for each step, decide which **rubric criterion** it shows, then whether the step meets that criterion.",
      instruction: "Click Next to start with step 1.",
    },
    {
      kind: "place",
      step: 0,
      instruction: "Choose the criterion that step 1 shows, in the dropdown under the step.",
      correct: "Placement confirmed. Click Next.",
      explain: "Yes — step 1 is where Sam takes the **derivative**.",
      hint: "Not quite. In step 1, Sam takes the **derivative** of \\(f(x)\\). Which criterion is about that?",
    },
    {
      kind: "mark",
      step: 0,
      instruction: "Does step 1 meet the criterion? Click Pass or Fail.",
      correct: "Call confirmed. Click Next.",
      explain:
        "Step 1 fails. The **derivative** of \\(x^3\\) is \\(3x^2\\), but the **derivative** of \\(-12x\\) is \\(-12\\), not \\(-12x\\). The correct **derivative** is \\(f'(x) = 3x^2 - 12\\).",
      hint: "Check each term. What is the **derivative** of \\(-12x\\)? Compare it with what Sam wrote.",
    },
    {
      kind: "place",
      step: 1,
      instruction: "Choose the criterion that step 2 shows, in the dropdown under the step.",
      correct: "Placement confirmed. Click Next.",
      explain:
        "Yes — step 2 sets the **derivative** equal to zero and solves for \\(x\\) to find the **critical value**.",
      hint: "Not quite. Step 2 sets the **derivative** equal to zero and solves it. Which criterion is about that?",
    },
    {
      kind: "mark",
      step: 1,
      professor:
        "Careful with this one: grade this step on its own. Assume the step before it is right, and check only whether this step's work is correct.",
      instruction: "Does step 2 meet the criterion? Click Pass or Fail.",
      correct: "Call confirmed. Click Finish.",
      explain:
        "Step 2 passes. Because of the mistake in step 1, these aren't the true **critical points** (with \\(f'(x) = 3x^2 - 12\\) they would be \\(x = \\pm 2\\)). But step 2 correctly solves the equation Sam had from step 1: \\(3x^2 - 12x = 0\\) does give \\(x = 0\\) or \\(x = 4\\). The mistake was already counted in step 1, so we don't count it again here.",
      hint:
        "Look only at step 2. Starting from the equation Sam had, \\(3x^2 - 12x = 0\\), are \\(x = 0\\) and \\(x = 4\\) the correct solutions? Don't count the mistake from step 1 again.",
    },
  ],
  wrongPlace: "That isn't the criterion for this step. Choose again.",
  wrongMark: "That call was wrong. Try again.",
  /** System: what to do at the end. */
  finishInstruction: "Click Continue to grading to grade Alex's answer.",
  outro:
    "That's how you'll grade: one step at a time, judging each step on its own. Next, you'll grade Alex's answer the same way. As you go, Alex or I may ask you to explain why you placed or marked a step — so be ready to say what you saw in the student's work.",
};

/** The page intro above the worked example, in the grading page's story. */
export const WORKED_EXAMPLE_INTRO = {
  eyebrow: "Your task",
  title: "Step 3 · Evaluate AI student answers",
  paragraphs: [
    "Before applying your rubric to real student answers, test it with sample solutions. You asked AI to role-play as students and generate several responses.",
    "You are the grader here. Before you grade on your own, Prof. Phoenix will walk you through one short answer from Sam. For each step, choose the rubric criterion it applies to, then mark whether the step passes or fails that criterion. If you pick something else, the professor will give you a hint so you can try again.",
  ],
};

/** The scenario whose rubric the example uses (its criteria are scenario 5's). */
export const WORKED_EXAMPLE_SCENARIO = 5;
