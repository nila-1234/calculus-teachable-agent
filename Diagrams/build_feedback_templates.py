"""Build feedback-templates.json from the Calculus TA Chat Flow board (revised flow, Dec 2026).

The 22 templates, 15 reference feedback examples, six diagnostic questions and
the ECF special condition below follow the revised flow on the FigJam board
"Calculus TA Chat Flow" (sections 192:* / 201:*). Compared with the PDF (30) version:

- every template names the step as [X];
- insufficient and second-attempt feedback demonstrates the mathematics;
- 1b (wrong criterion, 1st attempt) gives a hint and never names the criterion;
- 2b / 3b (wrong mark, 1st attempt) state the correct mark;
- 1c has a fixed sentence for a step that no criterion applies to (1c.none_applies);
- ECF is no longer an overlay: it is one professor message, probe skipped, when
  the TA marks FAIL on a step the answer key flags as ECF.

Where the board's detail cards and its template table disagree, the table wins
(see README, "Board inconsistencies"). The PDF has one feedback example per
branch; the other criterion-specific examples are illustrative and generated
from clearly defined sample situations, not copied from it. Constants keep
their PDF_ prefix; the source is now the board.

Run:
    python3 build_feedback_templates.py --refresh-csv   # migrate an existing CSV
    python3 build_feedback_templates.py                 # first run / edit examples
    python3 build_feedback_templates.py --use-csv       # deliberately use edited templates

An absent CSV is seeded automatically. An obsolete CSV is not silently used or
overwritten. --refresh-csv replaces the CSV with the new 110-row seed; save any
custom edits first. Scenario IDs, speaker values, Mermaid node IDs and criterion
IDs are retained; CN (1c.none_applies) is new.
"""

import argparse
import csv
import json
from pathlib import Path

HERE = Path(__file__).parent
SRC = HERE / "feedback_templates.csv"
OUT = HERE / "feedback-templates.json"
# The app reads this copy (lib/feedback-templates.ts).
APP_OUT = HERE.parent / "lib" / "feedback-templates.json"

# Preserve existing criterion IDs and legacy wording. The FAIL probe needs an
# infinitive after "tried to"; the PASS probe needs a clause for what must hold
# ("... shows that <criterion_requirement>?").
CRITERIA = {
    "derivative": {"criterion": "computes the derivative", "criterion_action": "computed the derivative", "criterion_action_infinitive": "compute the derivative", "criterion_requirement": "the derivative was computed correctly"},
    "critical-value": {"criterion": "finds the critical value", "criterion_action": "found the critical value", "criterion_action_infinitive": "find the critical value", "criterion_requirement": "the critical value of x was found correctly"},
    "maximum-justification": {"criterion": "justifies the maximum", "criterion_action": "justified the maximum", "criterion_action_infinitive": "justify the maximum", "criterion_requirement": "the maximum was justified correctly"},
    "dimensions-area": {"criterion": "computes the dimensions and area", "criterion_action": "calculated the dimensions and area", "criterion_action_infinitive": "calculate the dimensions and area", "criterion_requirement": "the dimensions and area were calculated correctly"},
    "requirement-check": {"criterion": "evaluates the area requirement", "criterion_action": "evaluated the area requirement", "criterion_action_infinitive": "evaluate the area requirement", "criterion_requirement": "the area requirement was evaluated correctly"},
}

SCENARIOS = {
    "1a": {"sample_rate": 0.10, "then": "move_on"},
    "1b": {"sample_rate": 1.0, "then": "try_again"},
    "1c": {"sample_rate": 1.0, "then": "try_again"},
    "2a": {"sample_rate": 0.10, "then": "move_on"},
    "2b": {"sample_rate": 1.0, "then": "try_again"},
    "2c": {"sample_rate": 1.0, "then": "try_again"},
    "3a": {"sample_rate": 0.50, "then": "move_on"},
    "3b": {"sample_rate": 1.0, "then": "try_again"},
    "3c": {"sample_rate": 1.0, "then": "try_again"},
}
TYPES = {"a": ["probe", "sufficient", "insufficient"], "b": ["probe", "sufficient", "insufficient"], "c": ["insufficient_2nd"]}
# 1c only: the fixed sentence for a step that no rubric criterion applies to.
EXTRA_TYPES = {"1c": ["none_applies"]}


def types_for(sc):
    return TYPES[sc[1]] + EXTRA_TYPES.get(sc, [])


MERMAID_NODES = {
    "PA": ["a", "probe"], "SA": ["a", "sufficient"], "IA": ["a", "insufficient"],
    "PB": ["b", "probe"], "SB": ["b", "sufficient"], "IB": ["b", "insufficient"],
    "C": ["c", "insufficient_2nd"],
    # Criterion association only.
    "CN": ["c", "none_applies"],
}
SPEAKERS = {"professor", "student"}
FIELDS = ["scenario", "feedback_type", "criterion_id", "speaker", "template", "example"]

ECF_STATEMENT = (
    "Careful with this one: grade this step on its own. Assume the step before "
    "it is right, and check only whether this step’s work is correct."
)

# ECF · special condition (FAIL column only, probe skipped). Not an overlay any more.
ECF = {
    # The scenarios it replaces: a wrong FAIL on a flagged step, on any attempt.
    "applies_to": ["3b", "3c"],
    "condition": (
        "The TA marks FAIL on a step that the answer key flags as ECF: the step's work is "
        "mathematically correct relative to an incorrect result obtained in an earlier step."
    ),
    "probe": "skipped",
    "then": "try_again",
    "detection_rule": (
        "Before evaluating a Pass or Fail decision, identify whether the current "
        "step actually uses an erroneous result or assumption inherited from an "
        "earlier step. Do not treat every later step or every incorrect result as ECF. "
        "Distinguish the inherited error from any new error introduced by the current step."
    ),
    "evaluation_rule": (
        "Grade each step on its own. Assume the step before it is correct, "
        "and evaluate whether the current step's work satisfies the selected criterion. "
        "Do not mark a step as Fail solely because it carries forward an error "
        "from a previous step. Mark it as Fail if the current step introduces "
        "a new error or does not satisfy the criterion."
    ),
    "rules": [
        "Evaluate each step locally rather than globally.",
        "Apply ECF when the current step is mathematically correct relative to a previously obtained incorrect result.",
        "Do not penalize the student again for an error already made in an earlier step.",
        "Do not apply ECF if the current step introduces a new mathematical error.",
        "Use the student's previously obtained result when demonstrating the mathematical procedure, rather than replacing it with the globally correct result.",
        "Explicitly reveal Pass as the correct judgment.",
        "Require the TA to re-mark the step.",
        "Provide no additional feedback once the TA correctly selects Pass.",
    ],
    "mandatory_feedback": ECF_STATEMENT,
    "speaker": "professor",
    "template": (
        ECF_STATEMENT + "\n\n"
        "[Demonstrate how the student correctly performs the mathematical reasoning or procedure in "
        "Step [X] using the previously obtained result. Include specific expressions, values, "
        "mathematical rules, and necessary intermediate calculations when applicable.]\n\n"
        "[Explain why the student's work in Step [X] satisfies the selected criterion despite the "
        "error carried forward from an earlier step.]\n\n"
        "Therefore, Step [X] should be marked Pass."
    ),
    "example": (
        "Prof: “" + ECF_STATEMENT + "\n\n"
        "Using the derivative from Step 2, rearranging 100 − 2x = 0 gives 2x = 100. "
        "Dividing both sides by 2 gives x = 50.\n\n"
        "The student correctly solves the equation using the previously obtained derivative. "
        "Therefore, Step 3 should be marked Pass.”"
    ),
}


def ecf_applies(action, correct, ecf_flagged):
    """Reference routing: ECF replaces 3b / 3c when a flagged step is marked FAIL."""
    return action == "fail" and not correct and bool(ecf_flagged)


GLOBAL_INSTRUCTIONS = [
    'Evaluate criterion placement separately from criterion satisfaction. Placement concerns the mathematical action attempted, regardless of its correctness.',
    'Apply the ECF evaluation rule before determining the correctness of a Pass or Fail decision. A carried-forward error alone does not make the current step incorrect; a new error in the current step does.',
    "When a step uses a result carried forward from an earlier step, demonstrate the mathematics with the student's previously obtained result, not the globally correct one.",
    "ECF feedback is given only when a step that is correct relative to a carried-forward error is marked Fail. Prof. Phoenix skips the probe, opens with the mandatory ECF statement verbatim in its own paragraph, demonstrates the step's work, and states that the step should be marked Pass. A correct Pass on such a step gets no ECF message.",
    'When a template asks you to demonstrate the mathematical reasoning or procedure, use the specific expressions, values and rules from this step and show the necessary intermediate calculations. Leave the demonstration out when the step has no calculation to show.',
    "Follow each template's answer disclosure. Criterion association, first attempt (1b): give a short hint about what the applicable criterion evaluates, never its label, and prompt the person to revise the selection. PASS and FAIL, first attempt (2b, 3b): state the correct mark. Second or later attempt (c): state the answer and explain it without another probe.",
    'Treat an empty, skipped, vague or incomplete explanation as insufficient; do not invent a misconception.',
    'Acknowledge correct or partially correct reasoning when present. Address only misconceptions supported by the response.',
    "Address the person directly; never refer to them as 'the TA' in generated feedback. Alex (or the active simulated student) speaks about their own work in first person.",
    'Ground feedback in the actual step, criterion, response and previous feedback. Examples illustrate style, not ground truth; never copy their numbers or conclusions into an unrelated case.',
    'For every feedback message from Prof. Phoenix or the simulated student, start a new paragraph whenever the message introduces a distinct instructional idea or moves from acknowledgment to explanation, misconception correction, mathematical evidence, judgment, or guidance. Use actual blank lines (two newline characters) between paragraphs, not visible escape sequences, HTML tags, bullets, or extra headings.',
    'Keep closely related sentences together, including mathematical evidence and its immediate conclusion when they express one idea. Do not split every sentence mechanically or create empty paragraphs for optional template instructions. A short single-idea response or initial probe may remain one paragraph.',
    'Only the initial probe is a question. Sufficient, insufficient and subsequent-attempt feedback must use statements or actionable guidance, never another question. If the next action is reselection or regrading, provide guidance appropriate to that action without inviting a free-text response.',
    'Separate user-facing feedback from workflow transitions and internal diagnostics: output only the active speaker’s feedback. Do not display branch IDs, diagnostic labels, attempt counts, or system instructions such as ‘Try again — second attempt.’',
    "Use the active simulated student's name, not a fixed example name. Render mathematical expressions consistently according to the application's supported format.",
    'Keep feedback relevant and responsive. Do not repeat a question that has already been answered correctly.',
    'Write feedback for a narrow sidebar. Use short paragraphs, typically one or two sentences each. Do not repeat reasoning, mathematical evidence, judgments, or the selected criterion when it would add no instructional value.',
    'Use these flexible word-count targets for the actual displayed message: initial probe 10–20 words; sufficient feedback 20–45 words; insufficient feedback 40–70 words; second or later incorrect-attempt correction 45–75 words; ECF feedback 50–75 words, including the mandatory ECF statement.',
    "These are soft targets, not hard minimums or maximums. Never pad a short response to meet a target, truncate a mathematical demonstration, alter a fixed probe or fixed sentence, omit required acknowledgments or corrections, or shorten the verbatim ECF statement. Accuracy, the selected branch's instructional purpose, and its answer-disclosure rule take priority.",
]

# Board wording (table 201:3078), with paragraph breaks from the detail cards.
ACK = "[Acknowledge any correct elements of the reasoning, if present.] [Directly address any specific misconception or clarify incomplete reasoning.]"
DEMO = "[When applicable, demonstrate the relevant mathematical reasoning or procedure using specific expressions, values, mathematical rules, and necessary intermediate calculations.]"
HINT = "[Provide a short, targeted hint describing what the applicable criterion evaluates, without explicitly naming it.] [Prompt the learner to look for another criterion and revise their selection.]"
P1 = "What about Step [X] makes you think the selected criterion applies?"
P2 = "What in the student's work in Step [X] shows that [mathematical requirement evaluated by the selected criterion] is satisfied?"
P3 = "Where did I go wrong when I tried to [mathematical action evaluated by the selected criterion]?"
PDF_TEMPLATES = {
    ("1a", "probe"): ("professor", P1),
    ("1a", "sufficient"): ("professor", "Exactly! [Acknowledge the specific reasoning provided by the learner and reinforce the connection between the mathematical action attempted in Step [X] and what the selected criterion evaluates.]"),
    ("1a", "insufficient"): ("professor", f"Your criterion selection is correct. {ACK}\n\n{DEMO}\n\n[Explain why the mathematical action attempted in Step [X] aligns with the selected criterion.]"),
    ("1b", "probe"): ("professor", P1),
    ("1b", "sufficient"): ("professor", f"Exactly! [Acknowledge the specific reasoning that demonstrates recognition of the incorrect criterion selection.] [Reinforce the distinction between the mathematical action attempted in Step [X] and what the selected criterion evaluates.]\n\n{HINT}"),
    ("1b", "insufficient"): ("professor", f"{ACK} [Explain the distinction between the mathematical action attempted in Step [X] and what the selected criterion evaluates, using specific mathematical evidence from the student's work when applicable.]\n\n{HINT}"),
    ("1c", "insufficient_2nd"): ("professor", f"[Address any specific misconception, if applicable.] [Explain the mismatch between the mathematical action attempted in Step [X] and what the selected criterion evaluates.]\n\n{DEMO}\n\n[Explicitly identify the correct criterion and briefly explain why it applies to Step [X].]"),
    ("1c", "none_applies"): ("professor", "None of the available criteria applies to Step [X]. Select ‘None applies’ and move on to the next step."),
    ("2a", "probe"): ("professor", P2),
    ("2a", "sufficient"): ("professor", "Exactly! [Acknowledge the specific reasoning provided by the learner and reinforce how the mathematical evidence in Step [X] demonstrates that the selected criterion is satisfied.]"),
    ("2a", "insufficient"): ("professor", f"Your Pass decision is correct. {ACK}\n\n{DEMO}\n\n[Explain how the mathematical evidence in Step [X] demonstrates that the selected criterion is satisfied.]"),
    ("2b", "probe"): ("professor", P2),
    ("2b", "sufficient"): ("professor", "Exactly! [Acknowledge the specific reasoning provided by the learner and reinforce how the mathematical evidence in Step [X] demonstrates that the selected criterion is not satisfied.]\n\nTherefore, Step [X] should be marked Fail."),
    ("2b", "insufficient"): ("professor", f"{ACK}\n\n{DEMO}\n\n[Explain why the student's work in Step [X] does not satisfy the selected criterion.]\n\nTherefore, Step [X] should be marked Fail."),
    ("2c", "insufficient_2nd"): ("professor", f"Step [X] should be marked Fail.\n\n[Address any specific misconception, if identifiable, and explain what is incorrect or missing in the student's work.]\n\n{DEMO}\n\n[Explain why the student's work in Step [X] does not satisfy the selected criterion.]"),
    ("3a", "probe"): ("student", P3),
    ("3a", "sufficient"): ("student", "Oh, I see! [Acknowledge the specific error or missing requirement identified by the learner, demonstrating understanding of why the original work was incorrect or incomplete.]\n\n[Explain how the work should have been performed or completed correctly, using first-person language and relevant mathematical expressions or calculations when applicable.]"),
    ("3a", "insufficient"): ("professor", f"Your Fail decision is correct. {ACK}\n\n[Identify the actual error or missing requirement in the student's work in Step [X].]\n\n{DEMO}\n\n[Explain why the student's work in Step [X] does not satisfy the selected criterion.]"),
    ("3b", "probe"): ("student", P3),
    ("3b", "sufficient"): ("student", "Oh, so I did [mathematical action evaluated by the selected criterion] correctly! [Acknowledge the specific reasoning provided by the learner and demonstrate understanding of why the original work is correct, using first-person language.]\n\nMy work in Step [X] should be marked Pass."),
    ("3b", "insufficient"): ("professor", f"{ACK}\n\n{DEMO}\n\n[Explain why the student's work in Step [X] satisfies the selected criterion.]\n\nTherefore, Step [X] should be marked Pass."),
    ("3c", "insufficient_2nd"): ("professor", f"Step [X] should be marked Pass.\n\n[Address any specific misconception, if identifiable, and explain what the student performs correctly.]\n\n{DEMO}\n\n[Explain why the student's work in Step [X] satisfies the selected criterion.]"),
}

D100 = "The derivative of 100x is 100, and applying the power rule to −2x² gives (−2 × 2)x^(2−1) = −4x."
SOLVE = "Rearranging 100 − 4x = 0 gives 4x = 100. Dividing both sides by 4 gives x = 25"
def ex(answer, who, feedback):
    return f"Answer: “{answer}” {who}: “{feedback}”"
PDF_EXAMPLES = {
    ("1a", "sufficient"): ex("The student differentiates the area function A(x) = 100x − 2x² to obtain its derivative.", "Prof", "Exactly! The student differentiates the area function to obtain A'(x). This is the mathematical action evaluated by the selected criterion."),
    ("1a", "insufficient"): ex("Because the student simplifies the area function by reducing the exponent.", "Prof", f"Your criterion selection is correct. However, the student is differentiating the area function, not simply simplifying it.\n\n{D100}\n\nThis is why the criterion for computing the derivative applies to Step 2."),
    ("1b", "sufficient"): ex("Actually, the student already computed the derivative in Step 2. Here, the student is setting the derivative equal to zero and solving for x.", "Prof", "Exactly! Step 3 uses the derivative rather than computes it.\n\nLook for a criterion that evaluates finding the critical value of x and revise your selection."),
    ("1b", "insufficient"): ex("Because setting the derivative equal to zero is part of computing the derivative.", "Prof", "Computing the derivative and setting it equal to zero are two different mathematical actions. The derivative, 100 − 4x, was already computed in Step 2. In Step 3, the student uses it to solve for x.\n\nLook for a criterion that evaluates finding the critical value rather than computing the derivative and revise your selection."),
    ("1c", "insufficient_2nd"): f"Prof: “Step 2 computes the derivative rather than finds the critical value of x. Finding the critical value requires setting the derivative equal to zero and solving for x.\n\nHere, the derivative of 100x is 100, and using the power rule, the derivative of −2x² is (−2 × 2)x^(2−1) = −4x. Combining both terms gives A'(x) = 100 − 4x.\n\nTherefore, the applicable criterion is “Correctly computes the derivative.””",
    ("2a", "sufficient"): ex("The student correctly sets the derivative equal to zero and solves the equation by dividing 100 by 4 to obtain x = 25.", "Prof", "Exactly! The student correctly sets the derivative equal to zero and solves the equation to obtain x = 25.\n\nBoth the mathematical procedure and the resulting critical value are correct, which is why Step 3 satisfies the criterion."),
    ("2a", "insufficient"): ex("Because the student sets the derivative equal to zero. That's enough to find the critical value.", "Prof", f"Your Pass decision is correct. You're right that the student sets the derivative equal to zero. However, setting it equal to zero is only the first part of finding the critical value.\n\n{SOLVE}.\n\nThe student correctly performs both parts, which is why Step 3 satisfies the criterion."),
    ("2b", "sufficient"): ex("Actually, I just noticed that the student correctly sets the derivative equal to zero but makes an algebraic error. Dividing 100 by 4 gives 25, not 50.", "Prof", "Exactly! The student correctly sets the derivative equal to zero but solves the equation incorrectly. The critical value should be x = 25, not x = 50.\n\nTherefore, Step 3 should be marked Fail."),
    ("2b", "insufficient"): ex("The student correctly sets the derivative equal to zero, which is what the criterion requires.", "Prof", f"You're right that the student correctly sets the derivative equal to zero. However, the criterion also requires solving the equation correctly to find the critical value.\n\n{SOLVE}, not x = 50.\n\nThe student makes an algebraic error.\n\nTherefore, Step 3 should be marked Fail."),
    ("2c", "insufficient_2nd"): f"Prof: “Step 3 should be marked Fail.\n\nThe student correctly sets the derivative equal to zero but makes an algebraic error when solving the equation.\n\n{SOLVE}.\n\nThe student obtains x = 50 instead of x = 25, so the criterion is not satisfied.”",
    ("3a", "sufficient"): ex("You correctly set the derivative equal to zero, but you made an algebraic error when solving the equation. Rearranging gives 4x = 100, so dividing both sides by 4 gives x = 25, not x = 50.", "Alex", "Oh, I see! I correctly set the derivative equal to zero, but I made a mistake when solving the equation.\n\nI should have divided 100 by 4 to obtain x = 25 instead of x = 50."),
    ("3a", "insufficient"): ex("You shouldn't have set the derivative equal to zero. You should have differentiated the function again to find the critical value.", "Prof", f"Your Fail decision is correct. However, setting the derivative equal to zero is the correct approach to finding the critical value in this problem.\n\nThe error occurs when solving the equation.\n\n{SOLVE}, not x = 50.\n\nThe student incorrectly solves the equation, which is why Step 3 does not satisfy the selected criterion."),
    ("3b", "sufficient"): ex("Actually, you didn't make a mistake. The derivative of 100x is 100, and applying the power rule to −2x² gives −4x. Your derivative is correct.", "Alex", "Oh, so I did compute the derivative correctly! I correctly differentiated both terms and obtained A'(x) = 100 − 4x.\n\nMy work in Step 2 should be marked Pass."),
    ("3b", "insufficient"): ex("You reduced the exponent correctly, but you shouldn't have multiplied the coefficient by the exponent.", "Prof", f"You're right that the exponent was reduced correctly. However, the power rule also requires multiplying the coefficient by the original exponent.\n\n{D100} Combining both terms gives A'(x) = 100 − 4x.\n\nThe student correctly computes the derivative.\n\nTherefore, Step 2 should be marked Pass."),
    ("3c", "insufficient_2nd"): "Prof: “Step 2 should be marked Pass.\n\nThe student correctly applies the differentiation rules to both terms.\n\nThe derivative of 100x is 100. Using the power rule, the derivative of −2x² is (−2 × 2)x^(2−1) = −4x.\n\nCombining both terms gives A'(x) = 100 − 4x, which satisfies the selected criterion.”",
}


DIAGNOSTICS = {'1a': 'Does the explanation correctly and sufficiently justify why the selected criterion applies to '
       'Step [X]?',
 '1b': 'Does the explanation demonstrate recognition of the incorrect criterion selection and correctly '
       'explain why the selected criterion does not apply?',
 '2a': "Does the explanation correctly and sufficiently justify why the student's work in Step [Y] "
       'satisfies the selected criterion?',
 '2b': 'Does the explanation demonstrate recognition of the incorrect Pass decision and correctly '
       "justify why the student's work in Step [Y] does not satisfy the selected criterion?",
 '3a': "Does the explanation correctly and sufficiently justify why the student's work in Step [Y] does "
       'not satisfy the selected criterion?',
 '3b': 'Does the explanation demonstrate recognition of the incorrect Fail decision and correctly '
       "justify why the student's work in Step [Y] satisfies the selected criterion?"}

# Each board example is attached to the criterion being evaluated or selected,
# not necessarily the criterion that ultimately applies in 1b/1c.
PDF_EXAMPLE_CRITERIA = {
    ("1a", "sufficient"): "derivative", ("1a", "insufficient"): "derivative",
    ("1b", "sufficient"): "derivative", ("1b", "insufficient"): "derivative",
    ("1c", "insufficient_2nd"): "critical-value",
    ("2a", "sufficient"): "critical-value", ("2a", "insufficient"): "critical-value",
    ("2b", "sufficient"): "critical-value", ("2b", "insufficient"): "critical-value",
    ("2c", "insufficient_2nd"): "critical-value",
    ("3a", "sufficient"): "critical-value", ("3a", "insufficient"): "critical-value",
    ("3b", "sufficient"): "derivative", ("3b", "insufficient"): "derivative",
    ("3c", "insufficient_2nd"): "derivative",
}

# Illustrative cases for the remaining criterion slots. They are NOT additional
# approved PDF examples or claims about the contents of the live solution.
# Each uses a consistent hypothetical area problem: A(x)=100x−2x²,
# y=100−2x, with a hypothetical minimum area of 1,000 square units.
CASES = {
    "derivative": {
        "step": 2, "label": "Correctly computes the derivative",
        "action": "differentiates the area function",
        "placement": "The step differentiates the area function",
        "correct": "Alex differentiates 100x − 2x² to obtain 100 − 4x",
        "partial": "Alex differentiates the area function",
        "missing": "the exponent and coefficient must also follow the power rule",
        "wrong": "Alex writes 100 − 2x instead of differentiating −2x² correctly",
        "fix": "apply the power rule to −2x² to obtain −4x",
        "wrong_reason": "The exponent does not change during differentiation",
        "student_wrong": "I differentiated −2x² incorrectly",
        "student_correct": "I differentiated the area function to obtain 100 − 4x",
        "guidance": "Check how the power rule changes the coefficient and exponent of −2x².",
    },
    "critical-value": {
        "step": 3, "label": "Finds the critical value",
        "action": "sets the derivative equal to zero and solves for x",
        "placement": "The step sets the derivative equal to zero and solves for x",
        "correct": "Alex solves 100 − 4x = 0 to obtain x = 25",
        "partial": "Alex sets the derivative equal to zero",
        "missing": "the equation must also be solved correctly",
        "wrong": "Alex sets 100 − 4x = 0 but solves it as x = 50",
        "fix": "divide 100 by 4 to obtain x = 25",
        "wrong_reason": "Setting the derivative equal to zero is enough without solving it",
        "student_wrong": "I made an algebraic error when solving for x",
        "student_correct": "I solved 100 − 4x = 0 to obtain x = 25",
        "guidance": "Check the algebra by dividing both sides of 4x = 100 by 4.",
    },
    "maximum-justification": {
        "step": 4, "label": "Justifies the maximum",
        "action": "checks whether the critical point is a maximum",
        "placement": "The step examines whether the critical point is a maximum",
        "correct": "Alex uses the negative second derivative to justify the maximum",
        "partial": "Alex examines the critical point",
        "missing": "the justification must distinguish a maximum from a minimum",
        "wrong": "Alex states that a zero first derivative alone proves a maximum",
        "fix": "use the negative second derivative or another valid maximum justification",
        "wrong_reason": "A zero first derivative proves that the function has a maximum",
        "student_wrong": "I did not justify why the critical point is a maximum",
        "student_correct": "I used the negative second derivative to justify the maximum",
        "guidance": "Look for mathematical evidence that distinguishes a maximum from a minimum.",
    },
    "dimensions-area": {
        "step": 5, "label": "Computes the dimensions and area",
        "action": "calculates the dimensions and area",
        "placement": "The step substitutes the critical value to calculate the dimensions and area",
        "correct": "Alex substitutes x = 25 into y = 100 − 2x, gets y = 50, and calculates area = 1,250",
        "partial": "Alex substitutes x = 25 to find the dimensions",
        "missing": "both dimensions and their product must be calculated correctly",
        "wrong": "Alex correctly obtains 25 and 50 but multiplies them to get 1,000",
        "fix": "multiply 25 by 50 to obtain 1,250",
        "wrong_reason": "Finding the dimensions is enough; the area need not be computed",
        "student_wrong": "I multiplied the dimensions incorrectly",
        "student_correct": "I obtained dimensions of 25 and 50 and calculated area = 1,250",
        "guidance": "Check the area by multiplying the two calculated dimensions.",
    },
    "requirement-check": {
        "step": 6, "label": "Evaluates the area requirement",
        "action": "compares the computed area with the required minimum",
        "placement": "The step compares the computed area to the minimum required area",
        "correct": "Alex compares the area of 1,250 with the minimum of 1,000 and correctly concludes it meets the requirement",
        "partial": "Alex compares the computed area with the minimum",
        "missing": "the comparison must support the correct conclusion",
        "wrong": "Alex compares 1,250 with the minimum of 1,000 but concludes the area is too small",
        "fix": "recognize that 1,250 is greater than 1,000, so the minimum is met",
        "wrong_reason": "Any area greater than the required minimum fails the requirement",
        "student_wrong": "I reversed the conclusion of the comparison",
        "student_correct": "I compared 1,250 with 1,000 and correctly concluded that the minimum is met",
        "guidance": "Compare the computed area with the required minimum and make sure the conclusion follows from that comparison.",
    },
}


# What the applicable criterion evaluates, as a hint that doesn't quote its label (1b).
HINTS = {
    "derivative": "differentiating the area function",
    "critical-value": "finding the critical value of x",
    "maximum-justification": "justifying that the critical point is a maximum",
    "dimensions-area": "calculating the dimensions and the area",
    "requirement-check": "comparing the computed area with the required minimum",
}


def example_dialogue(answer, speaker, feedback):
    return f'Answer: “{answer}” {speaker}: “{feedback}”'


def fill_code_slots(template, cid, step):
    """What lib/feedback-templates.ts fills by code, for the illustrative probes."""
    c = CRITERIA[cid]
    return (template
            .replace("[mathematical requirement evaluated by the selected criterion] is satisfied", c["criterion_requirement"])
            .replace("[mathematical action evaluated by the selected criterion]", c["criterion_action_infinitive"])
            .replace("[X]", str(step)).replace("[Y]", str(step)))


def make_example(sc, ft, cid):
    key = (sc, ft)
    if PDF_EXAMPLE_CRITERIA.get(key) == cid:
        return PDF_EXAMPLES[key], "PDF"
    c = CASES[cid]
    s = c["step"]
    sp, template = PDF_TEMPLATES[key]
    if ft in {"probe", "none_applies"}:
        # Filled entirely by code. These step numbers are illustrative, not live solution bindings.
        return fill_code_slots(template, cid, s), "illustrative"
    if sc == "1a":
        if ft == "sufficient":
            result = example_dialogue(c["placement"] + ".", "Prof",
                f"Exactly! {c['placement']}. This is the mathematical action evaluated by the selected criterion.")
        else:
            result = example_dialogue("I'm not sure.", "Prof",
                f"Your criterion selection is correct.\n\n{c['correct']}.\n\nThis is why the selected criterion applies to Step {s}.")
    elif sc in {"1b", "1c"}:
        # cid represents the incorrectly selected criterion. The worked step
        # intentionally demonstrates a different operation.
        ids = list(CASES)
        actual_id = ids[(ids.index(cid) + 1) % len(ids)]
        actual = CASES[actual_id]
        mismatch = f"Step {actual['step']} {actual['action']}, whereas the criterion you selected evaluates whether the student {CRITERIA[cid]['criterion']}."
        hint = f"Look for a criterion that evaluates {HINTS[actual_id]} and revise your selection."
        if sc == "1c":
            result = f"Prof: “{mismatch}\n\n{actual['correct']}.\n\nTherefore, the applicable criterion is ‘{actual['label']}.’”"
        elif ft == "sufficient":
            result = example_dialogue(
                f"{actual['placement']}; it is not the action evaluated by the criterion I selected.", "Prof",
                f"Exactly! {mismatch}\n\n{hint}")
        else:
            result = example_dialogue("I'm not sure.", "Prof", f"{mismatch}\n\n{hint}")
    elif sc == "2a":
        if ft == "sufficient":
            result = example_dialogue(c["correct"] + ".", "Prof",
                f"Exactly! {c['correct']}, which is why Step {s} satisfies the criterion.")
        else:
            result = example_dialogue(c["partial"] + ".", "Prof",
                f"Your Pass decision is correct. You're right that {c['partial']}. However, {c['missing']}.\n\n{c['correct']}, which is why Step {s} satisfies the criterion.")
    elif sc == "2b":
        if ft == "sufficient":
            result = example_dialogue(c["wrong"] + ".", "Prof",
                f"Exactly! {c['wrong']}.\n\nTherefore, Step {s} should be marked Fail.")
        else:
            result = example_dialogue(c["wrong_reason"] + ".", "Prof",
                f"To satisfy this criterion, {c['missing']}.\n\n{c['wrong']}. The student should {c['fix']}.\n\nTherefore, Step {s} should be marked Fail.")
    elif sc == "2c":
        result = f"Prof: “Step {s} should be marked Fail.\n\n{c['wrong']}.\n\nTo satisfy the criterion, the student should {c['fix']}.”"
    elif sc == "3a":
        if ft == "sufficient":
            result = example_dialogue(c["wrong"] + ".", "Alex",
                f"Oh, I see! {c['student_wrong']}.\n\nI should have worked differently: {c['fix']}.")
        else:
            result = example_dialogue("I think there is a mistake, but I'm not sure where.", "Prof",
                f"Your Fail decision is correct.\n\n{c['wrong']}.\n\nTo satisfy the criterion, Alex should {c['fix']}.")
    elif sc == "3b":
        if ft == "sufficient":
            result = example_dialogue(c["correct"] + ".", "Alex",
                f"Oh, so I did {CRITERIA[cid]['criterion_action_infinitive']} correctly! {c['student_correct']}.\n\nMy work in Step {s} should be marked Pass.")
        else:
            result = example_dialogue("I'm not sure why this step is wrong.", "Prof",
                f"{c['correct']}.\n\nTherefore, Step {s} should be marked Pass.")
    elif sc == "3c":
        result = f"Prof: “Step {s} should be marked Pass.\n\n{c['correct']}. This satisfies the selected criterion.”"
    else:
        raise ValueError((sc, ft, cid))
    return result, "illustrative"


def seed_rows():
    for sc in SCENARIOS:
        for ft in types_for(sc):
            speaker, template = PDF_TEMPLATES[sc, ft]
            for cid in CRITERIA:
                example, _ = make_example(sc, ft, cid)
                yield dict(scenario=sc, feedback_type=ft, criterion_id=cid,
                           speaker=speaker, template=template, example=example)


def spoken_text(template):
    """Drop optional enclosing quotation marks in CSV templates."""
    for q_open, q_close in [("“", "”"), ('"', '"')]:
        if len(template) >= 2 and template.startswith(q_open) and template.endswith(q_close):
            return template[1:-1]
    return template


def placeholders(template):
    """Extract balanced top-level placeholders, preserving nested [X]/[Y]."""
    result, start, depth = [], 0, 0
    for i, char in enumerate(template):
        if char == "[":
            if depth == 0:
                start = i + 1
            depth += 1
        elif char == "]":
            depth -= 1
            if depth < 0:
                raise ValueError("Unmatched closing bracket")
            if depth == 0:
                item = template[start:i]
                if item not in result:
                    result.append(item)
    if depth:
        raise ValueError("Unmatched opening bracket")
    return result


def build(rows, *, allow_custom_templates=False):
    templates = {sc: {} for sc in SCENARIOS}
    errors = []
    for i, row in enumerate(rows, start=2):
        sc, ft, cid, who = (row.get(k, "") for k in ("scenario", "feedback_type", "criterion_id", "speaker"))
        where = f"line {i} ({sc}.{ft}.{cid})"
        if sc not in SCENARIOS or ft not in types_for(sc) or cid not in CRITERIA or who not in SPEAKERS:
            errors.append(f"{where}: unknown scenario, feedback type, criterion or speaker")
            continue
        template = spoken_text(row.get("template", ""))
        example = row.get("example", "")
        if not template.strip() or not example.strip():
            errors.append(f"{where}: empty template or example")
            continue
        if ft not in {"probe", "none_applies"}:
            # Check only the speaker's feedback, not the answer to the probe.
            feedback = example.rsplit(" Prof: “", 1)[-1] if " Prof: “" in example else example.rsplit(" Alex: “", 1)[-1]
            if "?" in template or "?" in feedback:
                errors.append(f"{where}: feedback contains a follow-up question; use a statement or actionable guidance")
        pdf_speaker, pdf_template = PDF_TEMPLATES[sc, ft]
        if who != pdf_speaker:
            errors.append(f"{where}: speaker contradicts the confirmed flow")
        # Accept prior CSVs whose only difference is paragraph whitespace. The
        # canonical paragraph formatting is applied in the generated JSON.
        if " ".join(template.split()) == " ".join(pdf_template.split()):
            template = pdf_template
        if template != pdf_template and not allow_custom_templates:
            errors.append(f"{where}: template differs from the revised flow; run --refresh-csv to migrate or --use-csv for intentional edits")
        try:
            slots = placeholders(template)
        except ValueError as exc:
            errors.append(f"{where}: {exc}")
            continue
        entry = templates[sc].setdefault(ft, {
            "speaker": who, "template": template, "placeholders": slots,
            "examples": {}, "example_sources": {},
        })
        if (entry["template"], entry["speaker"]) != (template, who):
            errors.append(f"{where}: template or speaker differs from the other criteria")
        if cid in entry["examples"]:
            errors.append(f"{where}: duplicate row")
        seeded, source = make_example(sc, ft, cid)
        if " ".join(example.split()) == " ".join(seeded.split()):
            example = seeded
        entry["examples"][cid] = example
        entry["example_sources"][cid] = source if example == seeded else "edited CSV"
    for sc in SCENARIOS:
        for ft in types_for(sc):
            missing = [cid for cid in CRITERIA if cid not in templates[sc].get(ft, {}).get("examples", {})]
            if missing:
                errors.append(f"{sc}.{ft}: no row for {', '.join(missing)}")
    if errors:
        raise SystemExit("Build failed:\n  " + "\n  ".join(errors))
    return {
        "source": "Calculus TA Chat Flow board, revised flow (FigJam, Dec 2026: sections 192:* / 201:*) → build_feedback_templates.py → feedback_templates.csv. Do not edit JSON by hand.",
        "criteria": CRITERIA,
        "scenarios": SCENARIOS,
        "mermaid_nodes": MERMAID_NODES,
        "diagnostics": DIAGNOSTICS,
        "ecf": ECF,
        "global_instructions": GLOBAL_INSTRUCTIONS,
        # Runtime probe renderer should substitute these exact PDF tokens.
        "probe_substitutions": {
            "[X]": "the step the action is on (criterion association: the step the criterion was put on)",
            "[mathematical action evaluated by the selected criterion]": "criteria[criterion_id].criterion_action_infinitive",
            "[mathematical requirement evaluated by the selected criterion] is satisfied": "criteria[criterion_id].criterion_requirement",
        },
        "templates": {sc: {ft: templates[sc][ft] for ft in types_for(sc)} for sc in SCENARIOS},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--refresh-csv", action="store_true", help="replace CSV with the revised PDF seed")
    mode.add_argument("--use-csv", action="store_true", help="accept intentionally edited template wording in existing CSV")
    args = parser.parse_args()
    seed = args.refresh_csv or not SRC.exists()
    if seed:
        rows = list(seed_rows())
    else:
        with SRC.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            if not set(FIELDS).issubset(reader.fieldnames or []):
                raise SystemExit("Build failed: CSV is missing required columns")
            rows = list(reader)
    out = build(rows, allow_custom_templates=args.use_csv)
    if seed:
        with SRC.open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows(rows)
        print(f"Wrote {SRC.name}: {len(rows)} rows")
    for path in (OUT, APP_OUT):
        path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT.name}: {sum(len(t) for t in out['templates'].values())} templates, {len(rows)} examples")


if __name__ == "__main__":
    main()
