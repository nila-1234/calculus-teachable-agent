# TA feedback flow

Chatbot logic and wording for feedback on the TA's three actions: associating a rubric criterion with a step, marking a step PASS, or marking it FAIL.
Source of truth: Figma board "Calculus TA Chat Flow" (export "Calculus TA Chat Flow (25).pdf").

In the app this is **discussion mode 3**, the default on /grade-lines.
Mode 2 (`?discussionMode=2`) is still the older "Are you sure?" flow in `docs/step_placement_discussion_flow.mmd` and `docs/evaluation_discussion_flow.mmd`, kept so the pilot logs can be replayed.

| File | What it is | Edit it? |
|---|---|---|
| `feedback_flow.mmd` | The decision flow: which branch runs and who speaks | Yes, when the logic changes (then update `lib/feedback-flow.ts` to match) |
| `feedback_templates.csv` | Every template and example response, copied verbatim from the Figma tables | Yes, when the wording changes |
| `build_feedback_templates.py` | Turns the CSV into the JSON and checks that no template is missing | Run it |
| `feedback-templates.json` | Generated from the CSV; also written to `lib/`, which is what the app reads | No |
| `feedback-templates.ts` | Reference copy of the lookup helper. The live one is `lib/feedback-templates.ts` | No, edit the `lib/` one |

The CSV columns the build reads are `scenario`, `feedback_type`, `criterion_id`, `Feedback source` (`Prof` / `Alex`) and `Feedback template`, plus `Example response`. The other columns are for people reading it.
There is one row per template and example. The Figma tables give one example per template, for "Finds critical value". The probes have no example, so their row leaves `criterion_id` and `Example response` blank. Templates span several lines, and the app keeps the line breaks.

## How they fit together

`feedback_flow.mmd` has one row per action. Each row's feedback sits in subgraphs named by scenario: `1a`, `1b`, `1c` for criterion association, `2x` for PASS, `3x` for FAIL.
Each feedback node in a subgraph is one template, for example `templates["1b"]["sufficient"]` in the JSON. The template entry gives the speaker, the template text and the example response.
2b also has ECF Feedback, `templates["2b"]["ecf_recognized"]`. It is used when the TA spots an error carried forward (the step's own work is right, but it builds on a wrong earlier result) and still keeps the wrong PASS.
Criteria without their own example get the "Finds critical value" example, labelled as written for another criterion, so the LLM can follow its style.
The build maps the CSV's criterion ids (`computes_derivative`, ...) to scenario 5's rubric option ids (`derivative`, `critical-value`, `dimensions-area`, `maximum-justification`, `requirement-check`), and `Prof` / `Alex` to the app's `professor` / `student`.

## Changing wording

1. Edit `feedback_templates.csv` (and the matching Figma table).
2. Run `python3 Diagrams/build_feedback_templates.py`. It writes the JSON here and to `lib/feedback-templates.json`. The build fails if a branch is missing a row, or if criteria disagree on a template or speaker.

## In the app

| Piece | File |
|---|---|
| Decision tree (which branch, what to say) | `lib/feedback-flow.ts`, tested in `lib/feedback-flow.test.ts` |
| Templates: picks one and fills step numbers, criterion and student name | `lib/feedback-templates.ts` |
| LLM judges whether the TA's explanation is sufficient (and, for 2b, whether it is ECF) | `app/api/feedback-diagnose/route.ts` |
| LLM fills the bracketed gaps code can't | `app/api/feedback-write/route.ts` |
| Wiring | `components/grade-lines-activity.tsx` (mode 3 branches) |

Probes are filled entirely by code: criterion-association probes for any criterion, and PASS / FAIL probes for scenario 5's criteria. Everything else goes through `feedback-write`, which gets the template, the TA's explanation, the Figma example as a style guide, and (for criterion association) the criteria that apply to the selected step.
Other scenarios use the same templates, but the LLM also phrases the criterion in PASS / FAIL probes.
`[Student name]` is filled with the name of the student whose answer is being graded (Alex, Bea, Charlie).

Mode 3 logs under its own event names: `grade_lines_placement_feedback_transition`, `grade_lines_status_feedback_transition`, `grade_lines_feedback_message` and `grade_lines_feedback_diagnosis`.

## Preview the flow

Paste `feedback_flow.mmd` into https://mermaid.live.
