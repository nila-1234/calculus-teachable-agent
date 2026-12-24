# TA feedback flow

Chatbot logic and wording for feedback on the TA's three actions: associating a rubric criterion with a step, marking a step PASS, or marking it FAIL.
Source of truth: the revised flow on the FigJam board "Calculus TA Chat Flow" (Dec 2026): the detail cards in sections `192:*`, the overview in `201:3143`, the template table `201:3078` and the example table `201:3021`. The previous version (PDF 30 plus the mandatory-ECF overlay) is in `updated flow v3/` and in git history.

In the app this is **discussion mode 3**, the default on /grade-lines.
Mode 2 (`?discussionMode=2`) is still the older "Are you sure?" flow in `docs/step_placement_discussion_flow.mmd` and `docs/evaluation_discussion_flow.mmd`, kept so the pilot logs can be replayed.

| File | What it is | Edit it? |
|---|---|---|
| `feedback_flow.mmd` | The decision flow: which branch runs, who speaks, and the ECF branch | Yes, when the logic changes (then update `lib/feedback-flow.ts` to match) |
| `build_feedback_templates.py` | Holds the board's templates, examples, diagnostic questions, ECF rules and global writing rules; seeds the CSV and writes the JSON | Yes, for wording (it is the source); then run it |
| `feedback_templates.csv` | One row per template × criterion (110 rows), seeded by the build | Only for deliberate edits, built with `--use-csv` |
| `feedback-templates.json` | Generated; also written to `lib/`, which is what the app reads | No |
| `feedback-templates.ts` | Reference copy of the lookup helper. The live one is `lib/feedback-templates.ts` | No, edit the `lib/` one |

## How they fit together

Scenarios: `1a`, `1b`, `1c` for criterion association, `2x` for PASS, `3x` for FAIL. `a` is a correct 1st attempt (sampled: 10% / 10% / 50%), `b` a wrong 1st attempt (probed), `c` a wrong 2nd or later attempt (the answer is revealed; repeats until right). Every template names the step as `[X]`.
Each feedback node is one template, for example `templates["1b"]["sufficient"]` in the JSON: speaker, template text, and one example per criterion (`example_sources` says whether it is the PDF's own example or an illustrative one about a hypothetical problem).
`1c` has a second template, `none_applies`: a fixed sentence for a step that no criterion applies to, since there is no criterion to reveal.
How much each branch gives away: `1b` hints at what the applicable criterion evaluates and never names it; `2b` and `3b` state the correct mark; `c` states the answer. Insufficient, `c` and ECF feedback demonstrate the mathematics (expressions, values, rules, intermediate steps) when the step has any.
Only the probes are questions. Most other templates are bracketed instructions for the LLM ("[Acknowledge any correct elements of the reasoning, if present.]") around a few fixed sentences.
`diagnostics` holds the six questions the LLM uses to judge the TA's explanation (1a, 1b, 2a, 2b, 3a, 3b). `global_instructions` are the writing rules for every generated message (paragraphs, word targets, no follow-up questions, address the TA as "you").

### ECF (error carried forward)

ECF is a special condition on FAIL, not an overlay any more. The answer key flags the step (`rubricFit[criterion].ecf: true` in the module; settable in the instructor module editor). Such a step is graded on its own: assume the step before it is right. Charlie's steps 3, 5 and 6 are flagged, so step 3 (solving 100 − 2x = 0 correctly) is a Pass.

- The TA marks a flagged step **FAIL** (any attempt): no probe. Prof. Phoenix opens with the mandatory statement ("Careful with this one: grade this step on its own. …"), demonstrates the step with the student's previously obtained result, and ends "Therefore, Step [X] should be marked Pass." The TA marks again; another FAIL repeats the message.
- The TA marks it **PASS**: the ordinary `2a` branch (sampled probe or nothing). No ECF message, also after an earlier FAIL.
- Criterion association: not applicable.

Code puts the statement in, verbatim; the LLM fills the rest of `ecf.template`.

### Board inconsistencies

Places where the board contradicts itself, and what the build uses:

- `1b` sufficient: the detail card (`192:2144`) still ends with the old line "Therefore, the applicable criterion is ‘[correct criterion].’" and has no "Exactly!". The table and the card's own example give a hint without naming the criterion, so that is used.
- `3b` sufficient: the card says "Oh I see! I did [action] correctly and …"; the table says "Oh, so I did [action] correctly! …". The table is used.
- PASS probe: the template reads "shows that [mathematical requirement evaluated by the selected criterion] is satisfied?" but its example reads "shows that the critical value of x was found correctly?". Code replaces the slot together with "is satisfied" by one clause per criterion (`criteria[].criterion_requirement`), which gives the example's sentence. The `2a` card's example is still the old probe.
- `2b` and `3b` insufficient: the examples end "…, so Step 3 should be marked Fail." rather than the template's fixed "Therefore, Step [X] should be marked Fail." The examples here end with the fixed sentence.
- `1b` on a step that no criterion applies to: the board has no template (the hint describes "the applicable criterion"). `feedback-write` asks for a check instead of a hint there.
- "Select ‘None applies’" (`1c.none_applies`) names the dropdown option; in drag mode the button reads "No, go to step N".
- Length: the board gives no word targets, and the new templates ask for worked demonstrations. The targets were widened (probe 10–20, sufficient 20–45, insufficient 40–70, second attempt 45–75, ECF 50–75 words); adjust them in `GLOBAL_INSTRUCTIONS` and `WORD_TARGETS` (`feedback-write`).
- The six diagnostic questions were not changed on the board and still say `[Y]`.

## Changing wording

1. Edit the templates or examples in `build_feedback_templates.py` (and the matching table on the board).
2. Run `python3 Diagrams/build_feedback_templates.py --refresh-csv`. It reseeds the CSV and writes the JSON here and to `lib/feedback-templates.json`. Without `--refresh-csv` it builds from the existing CSV and fails if that CSV's wording differs from the script (use `--use-csv` to keep deliberate CSV edits).

## In the app

| Piece | File |
|---|---|
| Decision tree (which branch, what to say, the ECF branch) | `lib/feedback-flow.ts`, tested in `lib/feedback-flow.test.ts` |
| Templates: picks one and fills step numbers, the PASS probe's requirement, the FAIL probe's action and the student name | `lib/feedback-templates.ts` |
| LLM judges whether the TA's explanation is sufficient (the scenario's diagnostic question) | `app/api/feedback-diagnose/route.ts` |
| LLM writes the bracketed parts, including those of the ECF message after its statement | `app/api/feedback-write/route.ts` |
| Wiring | `components/grade-lines-activity.tsx` (mode 3 branches) |

Probes and `1c.none_applies` are filled entirely by code for scenario 5. Everything else goes through `feedback-write`, which gets the template, the TA's explanation, the discussion so far, the example as a style guide, the global writing rules, and (for criterion association) the criteria that apply to the selected step.
An empty explanation is judged insufficient without asking the LLM.

Mode 3 logs under its own event names: `grade_lines_placement_feedback_transition`, `grade_lines_status_feedback_transition`, `grade_lines_feedback_message` (with `feedback_type: "ecf"` for ECF messages; `ecf_mode` is no longer logged) and `grade_lines_feedback_diagnosis`.

## Preview the flow

Paste `feedback_flow.mmd` into https://mermaid.live. Keep text after every `%%`: a bare `%%` line is drawn as a node.
