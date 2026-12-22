# TA feedback flow

Chatbot logic and wording for feedback on the TA's three actions: associating a rubric criterion with a step, marking a step PASS, or marking it FAIL.
Source of truth: "Calculus TA Chat Flow (30).pdf", plus the mandatory-ECF revision (statement first), paragraph formatting and sidebar word targets. The originals of this version are in `updated flow v3/`.

In the app this is **discussion mode 3**, the default on /grade-lines.
Mode 2 (`?discussionMode=2`) is still the older "Are you sure?" flow in `docs/step_placement_discussion_flow.mmd` and `docs/evaluation_discussion_flow.mmd`, kept so the pilot logs can be replayed.

| File | What it is | Edit it? |
|---|---|---|
| `feedback_flow.mmd` | The decision flow: which branch runs, who speaks, and the ECF overlay | Yes, when the logic changes (then update `lib/feedback-flow.ts` to match) |
| `build_feedback_templates.py` | Holds the PDF templates, examples, diagnostic questions, ECF rules and global writing rules; seeds the CSV and writes the JSON | Yes, for wording (it is the source); then run it |
| `feedback_templates.csv` | One row per template × criterion (105 rows), seeded by the build | Only for deliberate edits, built with `--use-csv` |
| `feedback-templates.json` | Generated; also written to `lib/`, which is what the app reads | No |
| `feedback-templates.ts` | Reference copy of the lookup helper. The live one is `lib/feedback-templates.ts` | No, edit the `lib/` one |

## How they fit together

Scenarios: `1a`, `1b`, `1c` for criterion association, `2x` for PASS, `3x` for FAIL. `a` is a correct 1st attempt (sampled: 10% / 10% / 50%), `b` a wrong 1st attempt (probed), `c` a wrong 2nd or later attempt (the answer is revealed; repeats until right).
Each feedback node is one template, for example `templates["1b"]["sufficient"]` in the JSON: speaker, template text, and one example per criterion (`example_sources` says whether it is the PDF's own example or an illustrative one about a hypothetical problem).
Only the probes are questions. Most other templates are bracketed instructions for the LLM ("[Acknowledge any correct elements of the reasoning, if present.]") around a few fixed sentences.
`diagnostics` holds the six questions the LLM uses to judge the TA's explanation (1a, 1b, 2a, 2b, 3a, 3b). `global_instructions` are the writing rules for every generated message (paragraphs, word targets, no follow-up questions, address the TA as "you").

### ECF (error carried forward)

ECF is an overlay on PASS / FAIL, not a branch. The answer key flags the step (`rubricFit[criterion].ecf: true` in the module; settable in the instructor module editor). Such a step is graded on its own: assume the step before it is right. Charlie's steps 3, 5 and 6 are flagged, so step 3 (solving 100 − 2x = 0 correctly) is a Pass.
On every PASS / FAIL call for a flagged step, Prof. Phoenix's message opens with the mandatory statement ("Careful with this one: grade this step on its own. …"), once:

- the professor's own feedback: the statement goes first, then the feedback in ECF order (judgment last);
- the student's feedback (3a / 3b sufficient): a separate professor message follows it;
- no ordinary feedback (an unsampled correct mark, or a correct later attempt): a standalone professor message.

ECF never adds a probe. Code puts the statement in, verbatim; the LLM writes what follows.

## Changing wording

1. Edit the templates or examples in `build_feedback_templates.py` (and the matching PDF table).
2. Run `python3 Diagrams/build_feedback_templates.py --refresh-csv`. It reseeds the CSV and writes the JSON here and to `lib/feedback-templates.json`. Without `--refresh-csv` it builds from the existing CSV and fails if that CSV's wording differs from the script (use `--use-csv` to keep deliberate CSV edits).

## In the app

| Piece | File |
|---|---|
| Decision tree (which branch, what to say, ECF overlay) | `lib/feedback-flow.ts`, tested in `lib/feedback-flow.test.ts` |
| Templates: picks one and fills step numbers, the FAIL probe's action and the student name | `lib/feedback-templates.ts` |
| LLM judges whether the TA's explanation is sufficient (the scenario's diagnostic question) | `app/api/feedback-diagnose/route.ts` |
| LLM writes the bracketed parts, and the text after the ECF statement | `app/api/feedback-write/route.ts` |
| Wiring | `components/grade-lines-activity.tsx` (mode 3 branches) |

Probes are filled entirely by code for scenario 5. Everything else goes through `feedback-write`, which gets the template, the TA's explanation, the discussion so far, the example as a style guide, the global writing rules, and (for criterion association) the criteria that apply to the selected step.
An empty explanation is judged insufficient without asking the LLM.

Mode 3 logs under its own event names: `grade_lines_placement_feedback_transition`, `grade_lines_status_feedback_transition`, `grade_lines_feedback_message` (with `feedback_type: "ecf"` and `ecf_mode` for ECF messages) and `grade_lines_feedback_diagnosis`.

## Preview the flow

Paste `feedback_flow.mmd` into https://mermaid.live.
