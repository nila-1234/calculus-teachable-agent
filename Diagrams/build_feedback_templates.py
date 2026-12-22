"""Build feedback-templates.json from the revised Calculus TA Chat Flow (30).pdf.

The 21 templates, 15 reference feedback examples, six diagnostic questions and
ECF instruction below are based on the PDF and the subsequent mandatory
ECF-feedback revision (mandatory statement first). Paragraph breaks are added
across both speakers’ feedback without changing template or example wording. Three template instructions are
reconciled with the agreed no-follow-up-question rule (1b and 2b insufficient;
3b sufficient). The missing closing quotation mark in the 3b example is restored. The PDF has one feedback
example per branch; additional criterion-specific examples are illustrative
and are generated from clearly defined sample situations, not copied from it.

Run:
    python3 build_feedback_templates.py --refresh-csv   # migrate an existing CSV
    python3 build_feedback_templates.py                 # first run / edit examples
    python3 build_feedback_templates.py --use-csv       # deliberately use edited templates

An absent CSV is seeded automatically. An obsolete CSV is not silently used or
overwritten. Existing CSVs with the same wording but older whitespace are
accepted and upgraded in the generated JSON. --refresh-csv replaces the CSV
with the new 105-row seed; save any custom
edits first. The existing JSON keys, scenario IDs, speaker values, Mermaid node
IDs and criterion IDs are retained. Additional diagnostic/ECF metadata must be
passed to the runtime LLM and feedback dispatcher; this builder cannot change
the application itself. The ECF delivery configuration and reference routing
helper specify how to bypass ordinary no-feedback outcomes without forcing probes.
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

# Preserve existing criterion IDs and legacy wording. The new FAIL probe
# needs an infinitive after "tried to"; do not reuse the past-tense phrase.
CRITERIA = {
    "derivative": {"criterion": "computes the derivative", "criterion_action": "computed the derivative", "criterion_action_infinitive": "compute the derivative"},
    "critical-value": {"criterion": "finds the critical value", "criterion_action": "found the critical value", "criterion_action_infinitive": "find the critical value"},
    "maximum-justification": {"criterion": "justifies the maximum", "criterion_action": "justified the maximum", "criterion_action_infinitive": "justify the maximum"},
    "dimensions-area": {"criterion": "computes the dimensions and area", "criterion_action": "calculated the dimensions and area", "criterion_action_infinitive": "calculate the dimensions and area"},
    "requirement-check": {"criterion": "evaluates the area requirement", "criterion_action": "evaluated the area requirement", "criterion_action_infinitive": "evaluate the area requirement"},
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
MERMAID_NODES = {
    "PA": ["a", "probe"], "SA": ["a", "sufficient"], "IA": ["a", "insufficient"],
    "PB": ["b", "probe"], "SB": ["b", "sufficient"], "IB": ["b", "insufficient"],
    "C": ["c", "insufficient_2nd"],
}
SPEAKERS = {"professor", "student"}
FIELDS = ["scenario", "feedback_type", "criterion_id", "speaker", "template", "example"]

ECF = {
    "applies_to": ["2a", "2b", "2c", "3a", "3b", "3c"],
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
        "from a previous step. Mark it as Fail if the current step introduces a "
        "new error or does not satisfy the criterion."
    ),
    "feedback_trigger": (
        "Whenever ECF is identified in the current work, Prof. Phoenix must explicitly "
        "address it, regardless of the correctness of the Pass or Fail decision, "
        "the presence or absence of an explanation, attempt number, or ordinary feedback sampling."
    ),
    "mandatory_feedback": (
        "Careful with this one: grade this step on its own. Assume the step "
        "before it is right, and check only whether this step’s work is correct."
    ),
    "speaker": "professor",
    "delivery_policy": {
        "trigger": "ecf_detected",
        "override_no_feedback": True,
        "preserve_normal_probe_sampling": True,
        "preserve_normal_diagnostic_branches": True,
        "preserve_answer_disclosure": True,
        "preserve_next_action": True,
        "once_per_grading_action": True,
        "mandatory_statement_position": "start_of_professor_feedback",
        "composition_order": [
            "mandatory_feedback_verbatim",
            "acknowledge_correct_reasoning_if_present",
            "step_specific_mathematical_evidence_if_not_already_given",
            "judgment_or_actionable_guidance_as_allowed_by_ordinary_branch",
        ],
        "no_ordinary_feedback": "standalone_professor_feedback",
        "ordinary_feedback_from_professor": "merge_into_professor_feedback",
        "ordinary_feedback_from_student": "append_separate_professor_feedback",
        "timing": (
            "If an ordinary probe is triggered, wait until the response is evaluated, "
            "then deliver the ECF feedback together with or immediately after ordinary "
            "feedback. In merged Prof. feedback, put the mandatory ECF statement first. "
            "If no ordinary feedback is triggered, deliver standalone Prof. "
            "Phoenix feedback before moving on. Never force a probe solely because ECF exists."
        ),
    },
    "composition_rules": [
        "Aim for 40–55 words total across the feedback for an ECF grading action, including the verbatim mandatory statement. This is a flexible sidebar-friendly target; preserve the entire mandatory statement and any necessary mathematical evidence.",
        "Place the mandatory opening statement in its own paragraph, followed by a blank line before additional feedback. Apply the global paragraph rule to the remaining content.",
        "Begin Prof. Phoenix's ECF feedback with the mandatory_feedback text verbatim, once per grading action. Do not place a judgment, acknowledgment, or mathematical explanation before it.",
        "After the mandatory statement, acknowledge any correct elements of the reasoning, if present, and provide concise, step-specific mathematical evidence.",
        "Conclude with the correct judgment, confirmation, or actionable guidance as permitted by the ordinary branch's answer-disclosure rules.",
        "For ECF feedback only, this composition order overrides any ordinary template that places the judgment or confirmation first. Preserve its instructional content and answer-disclosure rules.",
        "Do not paraphrase or repeat the ECF principle in the explanation that follows; the opening mandatory statement supplies that principle.",
        "When the ordinary feedback already explains the mathematical evidence, reuse it; do not restate it in the additional ECF message.",
        "If the ordinary speaker is the simulated student, retain their role and place the ECF statement at the start of a separate Prof. Phoenix message. Do not attribute the instructor's mandatory statement to the student.",
        "Do not add another free-text question, internal route label, or attempt count.",
    ],
    "standalone_template": (
        "Careful with this one: grade this step on its own. Assume the step "
        "before it is right, and check only whether this step’s work is correct.\n\n"
        "[Acknowledge correct reasoning, if present.] "
        "[Briefly cite the relevant mathematical evidence in the current step.] "
        "[Confirm the correct Pass or Fail decision.]"
    ),
    "standalone_example": (
        "Careful with this one: grade this step on its own. Assume the step "
        "before it is right, and check only whether this step’s work is correct.\n\n"
        "In this step, Charlie correctly solves 100 − 2x = 0 to obtain x = 50, "
        "which satisfies the selected criterion. Your Pass decision is correct."
    ),
    "correction_example": (
        "Careful with this one: grade this step on its own. Assume the step "
        "before it is right, and check only whether this step’s work is correct.\n\n"
        "In this step, Charlie correctly solves 100 − 2x = 0 to obtain x = 50, "
        "which satisfies the selected criterion. It should be marked Pass."
    ),
}


def ecf_delivery_plan(scenario, ecf_detected, ordinary_feedback_speaker=None):
    """Reference routing for the runtime dispatcher, not a new scenario or LLM diamond.

    Call after the existing probe/diagnostic path chooses its ordinary feedback
    speaker, or with None when it selects no ordinary feedback. Use 2a or 3a
    for a correct later attempt as well as a correct first attempt.
    """
    if scenario not in SCENARIOS:
        raise ValueError(f"Unknown scenario: {scenario}")
    if ordinary_feedback_speaker not in {None, *SPEAKERS}:
        raise ValueError(f"Unknown ordinary feedback speaker: {ordinary_feedback_speaker}")
    if scenario not in ECF["applies_to"] or not ecf_detected:
        return {"mode": "none", "speaker": None}
    modes = ECF["delivery_policy"]
    mode = {
        None: modes["no_ordinary_feedback"],
        "professor": modes["ordinary_feedback_from_professor"],
        "student": modes["ordinary_feedback_from_student"],
    }[ordinary_feedback_speaker]
    return {"mode": mode, "speaker": ECF["speaker"]}

GLOBAL_INSTRUCTIONS = [
    "Evaluate criterion placement separately from criterion satisfaction. Placement concerns the mathematical action attempted, regardless of its correctness.",
    "Apply the ECF evaluation rule before determining the correctness of a Pass or Fail decision. A carried-forward error alone does not make the current step incorrect.",
    "Detect ECF in the current mathematical work before deciding whether a Pass or Fail mark is correct. An inherited error alone does not make the current work incorrect; distinguish it from new errors.",
    "Whenever ECF is detected, Prof. Phoenix feedback is mandatory, including when ordinary feedback is not sampled or the grading decision is correct on a later attempt. Follow the ECF delivery policy; do not add a new LLM diagnostic diamond or force an extra probe.",
    "When delivering ECF feedback, always begin the Prof. Phoenix message with the mandatory ECF statement verbatim, exactly once. Do not put the judgment, acknowledgment, or evidence before the mandatory statement. This ordering overrides judgment-first ordinary feedback templates only when ECF is detected.",
    "After the mandatory ECF statement, acknowledge correct reasoning if present, cite concise mathematical evidence, then conclude with the judgment or actionable guidance permitted by the selected branch. Do not repeat the ECF principle. Reuse any evidence already provided in normal feedback rather than repeating it.",
    "If normal feedback is delivered by the simulated student, preserve the student's ordinary message and add the ECF statement separately as Prof. Phoenix. If normal feedback is delivered by Prof. Phoenix, integrate the ECF statement at the very beginning of that feedback. If no normal feedback is displayed, provide standalone Prof. Phoenix ECF feedback before moving on.",
    "On a second or later incorrect attempt, still reveal and justify the correct judgment as specified by branch c; the ECF overlay must not replace the ordinary correction or change the next action.",
    "Treat an empty, skipped, vague or incomplete explanation as insufficient; do not invent a misconception.",
    "Acknowledge correct or partially correct reasoning when present. Address only misconceptions supported by the response.",
    "Address the person directly; never refer to them as 'the TA' in generated feedback. Alex (or the active simulated student) speaks about their own work in first person.",
    "Ground feedback in the actual step, criterion, response and previous feedback. Examples illustrate style, not ground truth; never copy their numbers or conclusions into an unrelated case.",
    "Keep feedback concise, relevant and responsive. Do not repeat a question that has already been answered correctly.",
    "Write feedback for a narrow sidebar. Use short paragraphs, typically one or two sentences each. Include only the information necessary to reinforce the reasoning, address the specific error, or guide the next action. Avoid repeating reasoning, mathematical evidence, judgments, or the selected criterion when it would add no instructional value.",
    "Use these flexible word-count targets for the actual displayed message: initial probe 10–15 words; sufficient feedback 15–30 words; insufficient feedback 25–40 words; second or later incorrect-attempt correction 30–45 words; ECF feedback 40–55 words total, including the mandatory ECF statement. When ECF requires two speakers' messages, aim for this total across their feedback, without changing speaker roles.",
    "These are soft targets, not hard minimums or maximums. Never pad a short response to meet a target, truncate mathematical explanations, alter a fixed probe, omit required acknowledgments or corrections, or shorten the verbatim ECF statement. Accuracy, the selected branch's instructional purpose, and required answer-disclosure rules take priority.",
    "For every feedback message from Prof. Phoenix or the simulated student, start a new paragraph whenever the message introduces a distinct instructional idea or moves from acknowledgment to explanation, misconception correction, mathematical evidence, judgment, or guidance. Use actual blank lines (two newline characters) between paragraphs, not visible escape sequences, HTML tags, bullets, or extra headings.",
    "Keep closely related sentences together, including mathematical evidence and its immediate conclusion when they express one idea. Do not split every sentence mechanically or create empty paragraphs for optional template instructions. A short single-idea response or initial probe may remain one paragraph.",
    "For ECF, keep the mandatory opening statement in its own paragraph and leave a blank line before the mathematical evidence that follows. Apply paragraph formatting to all feedback, not just ECF.",
    "Only the initial probe is a question. Sufficient, insufficient and subsequent-attempt feedback must use statements or actionable guidance, never another question. If the next action is reselection or regrading, provide guidance appropriate to that action without inviting a free-text response.",
    "Separate user-facing feedback from workflow transitions and internal diagnostics: output only the active speaker’s feedback. Do not display branch IDs, diagnostic labels, attempt counts, or system instructions such as ‘Try again — second attempt.’",
    "Follow answer-disclosure instructions for the selected template. Branch b sufficient confirms and reveals correction; branch c reveals and explains the answer without another probe.",
    "Use the active simulated student's name, not a fixed example name. Render mathematical expressions consistently according to the application's supported format.",
]

# PDF wording retained, with paragraph breaks between instructional ideas
# and the agreed no-follow-up-question instruction reconciled in 1b, 2b and 3b.
PDF_TEMPLATES = {('1a', 'insufficient'): ('professor',
                          'Your criterion selection is correct.\n'
                          '\n'
                          '[Acknowledge any correct elements of the reasoning, if present.]\n'
                          '\n'
                          '[Address any specific misconception or clarify incomplete reasoning, if '
                          'applicable.]\n'
                          '\n'
                          '[Explain how the mathematical evidence in Step [X] aligns with the selected '
                          'criterion].'),
 ('1a', 'probe'): ('professor', 'What about Step [X] makes you think the selected criterion applies?'),
 ('1a', 'sufficient'): ('professor',
                        'Exactly! [Acknowledge the specific reasoning and reinforce the connection '
                        'between the mathematical action attempted in Step [X] and the selected '
                        'criterion].'),
 ('1b', 'insufficient'): ('professor',
                          '[Acknowledge any correct elements of the reasoning, if present.]\n'
                          '\n'
                          '[Address any specific misconception or clarify incomplete reasoning, if '
                          'applicable.]\n'
                          '\n'
                          '[Highlight the mismatch between the mathematical action attempted in Step '
                          '[X] and what the selected criterion evaluates.]\n'
                          '\n'
                          '[Provide targeted guidance toward identifying the applicable criterion '
                          'without explicitly revealing it or asking another question].'),
 ('1b', 'probe'): ('professor', 'What about Step [X] makes you think the selected criterion applies?'),
 ('1b', 'sufficient'): ('professor',
                        'Exactly! [Acknowledge the specific reasoning that demonstrates recognition of '
                        'the incorrect criterion selection.]\n'
                        '\n'
                        '[Reinforce the distinction between the mathematical action attempted in Step '
                        '[X] and what the originally selected criterion evaluates.]\n'
                        '\n'
                        'Therefore, the applicable criterion is ‘[correct criterion].’'),
 ('1c', 'insufficient_2nd'): ('professor',
                              'Step [X] attempts to [mathematical action].\n'
                              '\n'
                              '[Explain the mismatch between the mathematical action attempted and what '
                              'the currently selected criterion evaluates.]\n'
                              '\n'
                              '[If a criterion applies, explicitly identify the correct criterion and '
                              'explain why it applies.]\n'
                              '\n'
                              '[If no criterion applies, explain why none of the available criteria '
                              'evaluates the mathematical action attempted in this step].'),
 ('2a', 'insufficient'): ('professor',
                          'Your Pass decision is correct.\n'
                          '\n'
                          '[Acknowledge any correct elements of the reasoning, if present.]\n'
                          '\n'
                          '[Address any specific misconception or clarify incomplete reasoning, if '
                          'applicable.]\n'
                          '\n'
                          '[Explain how the mathematical evidence in Step [Y] demonstrates that the '
                          'selected criterion is satisfied].'),
 ('2a', 'probe'): ('professor',
                   "What in the student's work in Step [Y] shows that the criterion is satisfied?"),
 ('2a', 'sufficient'): ('professor',
                        'Exactly! [Acknowledge the specific reasoning and reinforce how the '
                        'mathematical evidence in Step [Y] demonstrates that the selected criterion is '
                        'satisfied].'),
 ('2b', 'insufficient'): ('professor',
                          '[Acknowledge any correct elements of the reasoning, if present.]\n'
                          '\n'
                          '[Address any specific misconception or clarify incomplete reasoning, if '
                          'applicable.]\n'
                          '\n'
                          '[Explain the mismatch between the mathematical evidence in Step [Y] and the '
                          "selected criterion's requirements.]\n"
                          '\n'
                          '[Provide targeted guidance without revealing the full mathematical '
                          'correction or asking another question].'),
 ('2b', 'probe'): ('professor',
                   "What in the student's work in Step [Y] shows that the criterion is satisfied?"),
 ('2b', 'sufficient'): ('professor',
                        'Exactly! [Acknowledge the specific reasoning that demonstrates recognition of '
                        'the incorrect Pass decision.]\n'
                        '\n'
                        '[Reinforce why the mathematical evidence in Step [Y] does not satisfy the '
                        'selected criterion.]\n'
                        '\n'
                        'Therefore, the step should be marked Fail.'),
 ('2c', 'insufficient_2nd'): ('professor',
                              'Step [Y] should be marked Fail.\n'
                              '\n'
                              '[Build on the previous feedback and explain the specific mathematical '
                              'error or missing requirement in Step [Y].]\n'
                              '\n'
                              "[Explain why the student's work does not satisfy the selected "
                              'criterion.]\n'
                              '\n'
                              '[Provide the correct mathematical procedure or reasoning required to '
                              'satisfy the criterion].'),
 ('3a', 'insufficient'): ('professor',
                          'Your Fail decision is correct.\n'
                          '\n'
                          '[Acknowledge any correct elements of the reasoning, if present.]\n'
                          '\n'
                          '[Address any specific misconception or clarify incomplete reasoning, if '
                          'applicable.]\n'
                          '\n'
                          '[Explain how the mathematical evidence in Step [Y] demonstrates that the '
                          'selected criterion is not satisfied.]\n'
                          '\n'
                          '[Explain what should have been done correctly].'),
 ('3a', 'probe'): ('student',
                   'Where did I go wrong when I tried to [mathematical action evaluated by the '
                   'criterion]?'),
 ('3a', 'sufficient'): ('student',
                        'Oh, I see! [Acknowledge the specific error or missing requirement identified '
                        'in the explanation, using first-person language.]\n'
                        '\n'
                        '[Explain what should have been done instead to satisfy the criterion].'),
 ('3b', 'insufficient'): ('professor',
                          '[Acknowledge any correct elements of the reasoning, if present.]\n'
                          '\n'
                          '[Address any specific misconception or clarify incomplete reasoning, if '
                          'applicable.]\n'
                          '\n'
                          '[Explain how the mathematical evidence in Step [Y] demonstrates that the '
                          'selected criterion is satisfied.]\n'
                          '\n'
                          'Therefore, Step [Y] meets the criterion.'),
 ('3b', 'probe'): ('student',
                   'Where did I go wrong when I tried to [mathematical action evaluated by the '
                   'criterion]?'),
 ('3b', 'sufficient'): ('student',
                        'Oh, I see! [Acknowledge the specific reasoning that demonstrates recognition '
                        'of the incorrect Fail decision.]\n'
                        '\n'
                        '[Explain how my work in Step [Y] satisfies the selected criterion, using '
                        'first-person language.]\n'
                        '\n'
                        'My work should therefore be marked Pass.'),
 ('3c', 'insufficient_2nd'): ('professor',
                              'Step [Y] should be marked Pass.\n'
                              '\n'
                              '[Build on the previous feedback and address any previously identified '
                              'misconception, if applicable.]\n'
                              '\n'
                              "[Explain what the student's work demonstrates using specific "
                              'mathematical evidence from Step [Y].]\n'
                              '\n'
                              '[Explain why the mathematical evidence satisfies the selected '
                              'criterion].')}

PDF_EXAMPLES = {('1a', 'insufficient'): 'Answer: “Because the derivative is equal to zero, we know the function has a '
                         'maximum.” Prof: “Your criterion selection is correct.\n'
                         '\n'
                         "You're right that the student sets the derivative equal to zero.\n"
                         '\n'
                         'However, a zero derivative alone does not establish that a critical point is '
                         'a maximum.\n'
                         '\n'
                         'In Step 3, the student sets the derivative equal to zero and solves for x, '
                         'which is why the criterion for finding the critical value applies.”',
 ('1a', 'sufficient'): 'Answer: “Because the student sets the derivative equal to zero and solves for x '
                       'to find the critical value.” Prof: “Exactly! Setting the derivative equal to '
                       'zero and solving for x are the mathematical actions associated with finding the '
                       "critical value. That's why the selected criterion applies.”",
 ('1b', 'insufficient'): "Answer: “He calculated the derivative.” Prof: “You're right! The student "
                         'calculated the derivative.\n'
                         '\n'
                         'However, the criterion you selected evaluates finding the critical value, '
                         'which requires setting the derivative equal to zero and solving for x.\n'
                         '\n'
                         'Look for a criterion that evaluates the computation of the derivative rather '
                         'than its use in finding a critical value.”',
 ('1b', 'sufficient'): "Answer: “The student only calculated the derivative. He hasn't set it equal to "
                       'zero to find the critical value yet.” Prof: “Exactly! Step 2 computes the '
                       'derivative, whereas the criterion you selected evaluates finding the critical '
                       'value.\n'
                       '\n'
                       'Therefore, the applicable criterion is ‘Correctly computes the derivative.’”',
 ('1c', 'insufficient_2nd'): 'Prof: “Step 2 computes the derivative of the area function.\n'
                             '\n'
                             'The criterion you selected evaluates finding the critical value, which '
                             'requires setting the derivative equal to zero and solving for x.\n'
                             '\n'
                             'The applicable criterion is ‘Correctly computes the derivative,’ because '
                             'Step 2 performs differentiation.”',
 ('2a', 'insufficient'): 'Answer: “Because Alex sets the derivative equal to zero.” Prof: “Your Pass '
                         'decision is correct.\n'
                         '\n'
                         "You're right that Alex sets the derivative equal to zero.\n"
                         '\n'
                         'However, setting it equal to zero is only part of finding the critical value. '
                         'Alex also correctly solves the equation to obtain x = 25, which is why Step 3 '
                         'satisfies the criterion.”',
 ('2a', 'sufficient'): 'Answer: “Because Alex correctly sets the derivative equal to zero and solves '
                       'the equation to obtain x = 25.” Prof: “Exactly! Alex correctly sets the '
                       'derivative equal to zero and solves the equation to obtain x = 25. Therefore, '
                       'Step 3 satisfies the criterion for finding the critical value.”',
 ('2b', 'insufficient'): 'Answer: “Because the derivative is equal to zero, the student has found a '
                         "maximum.” Prof: “You're right that a zero derivative can help identify a "
                         'critical point.\n'
                         '\n'
                         'However, a zero derivative alone does not establish that the point is a '
                         'maximum.\n'
                         '\n'
                         'Look at whether the student provides sufficient mathematical justification '
                         'for why this critical point represents a maximum.”',
 ('2b', 'sufficient'): "Answer: “The student found the critical value but didn't explain why it "
                       'represents a maximum.” Prof: “Exactly! Finding the critical value alone does '
                       'not establish that it represents a maximum.\n'
                       '\n'
                       'The student needs to provide mathematical justification that the area is '
                       'maximized at this value.\n'
                       '\n'
                       'Therefore, the step should be marked Fail.”',
 ('2c', 'insufficient_2nd'): 'Prof: “Step 4 should be marked Fail.\n'
                             '\n'
                             'The student identifies a critical point but does not justify why it '
                             'represents a maximum. Setting the derivative equal to zero alone is not '
                             'sufficient.\n'
                             '\n'
                             'To satisfy this criterion, the student needs to explain that the area '
                             'function is a downward-opening parabola and therefore reaches its maximum '
                             'at the critical point.”',
 ('3a', 'insufficient'): 'Answer: “Because Alex set the derivative equal to zero incorrectly.” Prof: '
                         '“Your Fail decision is correct.\n'
                         '\n'
                         'However, Alex correctly set the derivative equal to zero. The error occurs '
                         'when solving the resulting equation.\n'
                         '\n'
                         'Dividing 100 by 4 gives x = 25, which is the correct critical value.”',
 ('3a', 'sufficient'): 'Answer: “You correctly set the derivative equal to zero, but you made an '
                       'algebraic error when solving for x.” Alex: “Oh, I see! I correctly set the '
                       'derivative equal to zero, but I made a mistake when solving the equation.\n'
                       '\n'
                       'I should have divided 100 by 4 to obtain x = 25.”',
 ('3b', 'insufficient'): "Answer: “Alex didn't calculate the area, so the step is incorrect.” Prof: "
                         "“You're right that Alex has not calculated the area yet.\n"
                         '\n'
                         'However, the selected criterion evaluates finding the critical value, not '
                         'calculating the area.\n'
                         '\n'
                         'Alex correctly sets the derivative equal to zero and solves for x. Therefore, '
                         'Step 3 meets the criterion.”',
 ('3b', 'sufficient'): 'Answer: “Actually, you correctly set the derivative equal to zero and solved '
                       'for x. Your critical value is correct.” Alex: “Oh, I see! I correctly set the '
                       'derivative equal to zero and solved the equation to obtain x = 25.\n'
                       '\n'
                       'So my work does satisfy the criterion for finding the critical value and it '
                       'should be marked Pass.”',
 ('3c', 'insufficient_2nd'): 'Prof: “Step 3 should be marked Pass.\n'
                             '\n'
                             'Alex correctly sets the derivative equal to zero (100 − 4x = 0) and '
                             'solves the equation to obtain x = 25. Both the mathematical procedure and '
                             'the resulting critical value are correct, which is why Step 3 satisfies '
                             'the criterion for finding the critical value.”'}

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

# Each approved PDF example is attached to the criterion being evaluated or
# selected, not necessarily the criterion that ultimately applies in 1b/1c.
PDF_EXAMPLE_CRITERIA = {
    ("1a", "sufficient"): "critical-value",
    ("1a", "insufficient"): "critical-value",
    ("1b", "sufficient"): "critical-value",
    ("1b", "insufficient"): "critical-value",
    ("1c", "insufficient_2nd"): "critical-value",
    ("2a", "sufficient"): "critical-value",
    ("2a", "insufficient"): "critical-value",
    ("2b", "sufficient"): "maximum-justification",
    ("2b", "insufficient"): "maximum-justification",
    ("2c", "insufficient_2nd"): "maximum-justification",
    ("3a", "sufficient"): "critical-value",
    ("3a", "insufficient"): "critical-value",
    ("3b", "sufficient"): "critical-value",
    ("3b", "insufficient"): "critical-value",
    ("3c", "insufficient_2nd"): "critical-value",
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


def example_dialogue(answer, speaker, feedback):
    return f'Answer: “{answer}” {speaker}: “{feedback}”'


def make_example(sc, ft, cid):
    key = (sc, ft)
    if PDF_EXAMPLE_CRITERIA.get(key) == cid:
        return PDF_EXAMPLES[key], "PDF"
    c = CASES[cid]
    s = c["step"]
    label = c["label"]
    sp, template = PDF_TEMPLATES[key]
    if ft == "probe":
        # These step numbers are illustrative, not live solution bindings.
        return (template.replace("[X]", str(s)).replace("[Y]", str(s))
                .replace("[mathematical action evaluated by the criterion]",
                         CRITERIA[cid]["criterion_action_infinitive"])), "illustrative"
    if sc == "1a":
        if ft == "sufficient":
            result = example_dialogue(c["placement"] + ".", "Prof",
                f"Exactly! {c['placement']}, which is why this criterion applies.")
        else:
            result = example_dialogue("I'm not sure.", "Prof",
                f"Your criterion selection is correct.\n\n{c['placement']}, which is why the selected criterion applies.")
    elif sc in {"1b", "1c"}:
        # cid represents the incorrectly selected criterion. The worked step
        # intentionally demonstrates a different operation.
        ids = list(CASES)
        actual = CASES[ids[(ids.index(cid) + 1) % len(ids)]]
        mismatch = f"Step {actual['step']} {actual['action']}, whereas the criterion you selected evaluates whether the student {CRITERIA[cid]['criterion']}."
        if sc == "1c":
            result = f"Prof: “{mismatch}\n\nThe applicable criterion is ‘{actual['label']}.’”"
        elif ft == "sufficient":
            result = example_dialogue(
                f"{actual['placement']}; it is not the action evaluated by the criterion I selected.", "Prof",
                f"Exactly! {mismatch}\n\nTherefore, the applicable criterion is ‘{actual['label']}.’")
        else:
            result = example_dialogue(actual["placement"] + ".", "Prof",
                f"You're right! {mismatch}\n\nLook for a criterion that evaluates what the student actually attempted.")
    elif sc == "2a":
        if ft == "sufficient":
            result = example_dialogue(c["correct"] + ".", "Prof",
                f"Exactly! {c['correct']}, which is why Step {s} satisfies the criterion.")
        else:
            result = example_dialogue(c["partial"] + ".", "Prof",
                f"Your Pass decision is correct.\n\nYou're right that {c['partial']}.\n\nTo satisfy the criterion, {c['missing']}. {c['correct']}.")
    elif sc == "2b":
        if ft == "sufficient":
            result = example_dialogue(c["wrong"] + ".", "Prof",
                f"Exactly! {c['wrong']}.\n\nThe criterion requires correct work in this step. Therefore, the step should be marked Fail.")
        else:
            result = example_dialogue(c["wrong_reason"] + ".", "Prof",
                f"To satisfy this criterion, {c['missing']}.\n\n{c['guidance']}")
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
                f"Oh, I see! {c['student_correct']}.\n\nMy work satisfies the criterion and should be marked Pass.")
        else:
            result = example_dialogue("I'm not sure why this step is wrong.", "Prof",
                f"{c['correct']}. Therefore, Step {s} meets the criterion.")
    elif sc == "3c":
        result = f"Prof: “Step {s} should be marked Pass.\n\n{c['correct']}. This satisfies the selected criterion.”"
    else:
        raise ValueError((sc, ft, cid))
    return result, "illustrative"


def seed_rows():
    for sc in SCENARIOS:
        for ft in TYPES[sc[1]]:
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
        if sc not in SCENARIOS or ft not in TYPES[sc[1]] or cid not in CRITERIA or who not in SPEAKERS:
            errors.append(f"{where}: unknown scenario, feedback type, criterion or speaker")
            continue
        template = spoken_text(row.get("template", ""))
        example = row.get("example", "")
        if not template.strip() or not example.strip():
            errors.append(f"{where}: empty template or example")
            continue
        if ft != "probe":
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
            errors.append(f"{where}: template differs from revised PDF; run --refresh-csv to migrate or --use-csv for intentional edits")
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
        for ft in TYPES[sc[1]]:
            missing = [cid for cid in CRITERIA if cid not in templates[sc].get(ft, {}).get("examples", {})]
            if missing:
                errors.append(f"{sc}.{ft}: no row for {', '.join(missing)}")
    if errors:
        raise SystemExit("Build failed:\n  " + "\n  ".join(errors))
    return {
        "source": "Calculus TA Chat Flow (30).pdf + mandatory ECF revision (statement first) + global feedback paragraphs + flexible sidebar word targets → feedback_templates.csv → build_feedback_templates.py. Do not edit JSON by hand.",
        "criteria": CRITERIA,
        "scenarios": SCENARIOS,
        "mermaid_nodes": MERMAID_NODES,
        "diagnostics": DIAGNOSTICS,
        "ecf": ECF,
        "global_instructions": GLOBAL_INSTRUCTIONS,
        # Runtime probe renderer should substitute these exact PDF tokens.
        "probe_substitutions": {
            "[X]": "current placement step number",
            "[Y]": "current graded step number",
            "[mathematical action evaluated by the criterion]": "criteria[criterion_id].criterion_action_infinitive",
        },
        "templates": {sc: {ft: templates[sc][ft] for ft in TYPES[sc[1]]} for sc in SCENARIOS},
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
