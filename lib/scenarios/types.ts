export type Choice = {
  id: string;
  text: string;
  correct?: boolean;
  feedback: string;
};

export type QuestionPart = {
  id: string;
  label: string;
  options: readonly Choice[];
};

export type RubricOption = {
  id: string;
  label: string;
  correct: boolean;
  feedback: string;
};

export type SampleAnswer = {
  title: string;
  text: string;
};

export type FinalAiAnswer = {
  id: string;
  label: string;
  steps: string[];
  // step: the 1-based step the criterion is judged on, or null when no step of the answer
  // addresses it (always pass: false). A null criterion is meant to be left unselected.
  // ecf: the step carries forward an earlier error. It is graded on its own (assume the step
  // before it is right), and Prof. Phoenix addresses that on every PASS / FAIL call for it.
  rubricFit: Record<
    string,
    { pass: boolean; step: number | null; feedback: string; ecf?: boolean }
  >;
};

export type QuestionSchema = {
  SCENARIO_PLACEHOLDER: string;
  QUESTION_PLACEHOLDER: string;
  PLOT_DATA_SRC: string;
  SCENARIO_IMAGE_SRC?: string;
  QUESTION_PARTS: readonly QuestionPart[];
  RUBRIC_OPTIONS: readonly RubricOption[];
  SAMPLE_ANSWERS: {
    correct: SampleAnswer;
    incorrect?: SampleAnswer;
  };
  FINAL_AI_ANSWERS: readonly FinalAiAnswer[];
};

export type ScenarioModule = {
  id: number;
  schema: QuestionSchema;
};