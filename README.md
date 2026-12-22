# Calculus Teachable Agent

A Next.js app for a CMU research study on learning calculus. It compares two ways of learning the same material:

- **Agent arm**: the participant plays a first-week calculus TA. They write a question for a real-world scenario, build a grading rubric, and then use the rubric to grade three AI students (Alex, Bea and Charlie), with a tutor in a chat.
- **Lesson arm** (the comparison condition): two lessons ported from course material.

The app also includes researcher tools: a study data dashboard, review pages for the test materials, and an LLM pipeline that generates new scenario modules.

## Participant flow

Participants arrive from Prolific at `/`, then go through:

1. **Screening**: `/survey/screening`.
2. **Consent**: `/consent`.
3. **Pre-survey**.
4. **Pre-test**: `/test/...`. A gate at the end ([lib/tests/pretest-gate.ts](lib/tests/pretest-gate.ts)) can end the study on `/not-eligible`. The gate stops participants who:
   - use AI (pasting or dropping text from outside the page),
   - put in minimal effort, or
   - already know the material (90% or more on the pre-test).
5. **Instruction**, depending on the arm:
   - **Agent arm**: scenario 5. The steps are `/5/question` (write the question), `/5/create-rubric`, `/5/worked-example` and `/5/grade-lines` (grade the AI students).
   - **Lesson arm**: `/lesson/1`, then `/lesson/2`.
6. **Post-test**.
7. **Post-survey**, then a Prolific completion code.

From the start of the pre-test to the post-survey, the study must be done in one sitting ([lib/sitting.ts](lib/sitting.ts)).

### Arm assignment

Arm assignment lives in [lib/condition.ts](lib/condition.ts) and [app/api/assign/route.ts](app/api/assign/route.ts).

- **Hash split:** by default, each participant is split between the arms by a hash of their subject id.
- **Forcing one arm:** a `FORCE_CONDITION` override can send everyone to one arm. It's set in both files, so change both together.
- **Previewing an arm:** add `?cond=lesson` (or `?cond=agent`) to the URL.

The arm names are deliberately neutral, so participants can't tell which group they're in.

## Researcher pages

Everything under `/instructor`:

| Route | What it's for |
|---|---|
| `/instructor` | Preview the study as a participant |
| `/instructor/full-pilot` | **Main study dashboard.** Shows completers, screen-outs, AI-use flags, arm balance, post-test effort and survey results, counting from `STUDY_START`. |
| `/instructor/analysis` | All logged events, with the pre-test and post-test auto-graded |
| `/instructor/pilot` | Results from the earlier pilot (`/pilot` flow) |
| `/instructor/tests` | Review of the pre-test and post-test materials |
| `/instructor/generate` | Instruction generator (see below) |
| `/instructor/worked-example` | Preview of the worked example |

The instructor-only API endpoints require `GRADING_EXPORT_TOKEN` ([lib/instructor-auth.ts](lib/instructor-auth.ts)). If the token isn't set, they're disabled.

## Instruction generator

New scenario modules are built by a 9-stage LLM pipeline. Each stage has its own prompt and a JSON schema that its output is checked against:

1. plan
2. scenario
3. plot data
4. student task
5. rubric
6. sample answers
7. AI student answers
8. line grading
9. assembler

The finished module is saved as `public/data/scenarios/<n>/module.json`.

- Prompts and schemas: [instruction-generator/](instruction-generator/) (its README covers the details).
- Code: [lib/instruction-generator/](lib/instruction-generator/).

## Tech stack

- [Next.js](https://nextjs.org/) 16 (App Router) + React 19, with Tailwind 4 and [Radix UI Themes](https://www.radix-ui.com/themes)
- **Firebase Firestore** (through `firebase-admin`) for logs, consents, test responses and grades
- An OpenAI-compatible **LiteLLM proxy** for all LLM calls: feedback, the tutor chat, grading and generation. Model names are in [lib/models.ts](lib/models.ts).
- [Recharts](https://recharts.org/) for plots, [KaTeX](https://katex.org/) for math

## Getting started

### Prerequisites

- Node.js 20+
- A Firebase project with Firestore, and a service account for it
- Access to a LiteLLM proxy (or an OpenAI or Anthropic API key; see below)

### Setup

```bash
npm install
```

Create `.env.local` in the project root:

```bash
# LLM proxy (required for the AI features)
LITELLM_PROXY_URL=
LITELLM_PROXY_KEY=
LITELLM_DEFAULT_MODEL=
LITELLM_GRADING_MODEL=      # optional; the test grader's model

# Direct keys: optional fallbacks for the generator and the test grader
OPENAI_API_KEY=
OPENAI_MODEL=
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=

# Firestore (service account)
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=       # keep the \n escapes; they're converted on load

# Instructor endpoints (disabled if unset)
GRADING_EXPORT_TOKEN=

# Prolific codes
NEXT_PUBLIC_PROLIFIC_COMPLETION_CODE=
NEXT_PUBLIC_PROLIFIC_SCREEN_OUT_CODE=
NEXT_PUBLIC_PILOT_PROLIFIC_COMPLETION_CODE=

# Dashboard cohort start (optional; the default is in lib/tests/cohort.ts)
STUDY_START=
```

Run the dev server and open <http://localhost:3000>:

```bash
npm run dev
```

### Scripts

All scripts read `.env.local`.

```bash
npm run build           # production build
npm run start           # run the production build
npm run lint            # eslint
npm test                # unit tests (new test files must be added to the list in package.json)
npx tsc --noEmit -p .   # type check

npm run grade:tests          # grade pre-test and post-test responses
npm run export:logs          # export logs from Firestore
npm run seed:scenarios       # seed scenario modules
npm run check:instructor     # check the instruction generator workspace
```

[scripts/](scripts/) also contains maintenance scripts that delete data (`delete-test-runs.ts`, `purge-consent-keystrokes.ts`). Run them with `npx tsx` and do a dry run first.

Firestore is on the free Spark plan, which allows 50k reads a day. One dashboard load can cost a few thousand reads.

## Project structure

```
app/                     Routes: participant flow, /instructor pages, API routes (app/api)
components/              UI: activity panels, test and survey runners, math input, dashboard (components/instructor)
lib/
  tests/                 Test definitions, answer key, scoring, pre-test gate, AI-use flags, dashboard analysis
  surveys/               Screening, consent, pre-survey and post-survey definitions, eligibility
  lessons/               Lesson arm definitions
  scenarios/             Scenario registry and types
  instruction-generator/ Multi-stage module generator
  condition.ts           Arm assignment
  logger.ts              Event logging to Firestore
instruction-generator/   Generator prompts and JSON schemas
public/data/             Scenario modules, plot data, lesson content
scripts/                 Grading, export, seeding and cleanup scripts
Diagrams/, docs/         Feedback-flow diagrams and templates
```
