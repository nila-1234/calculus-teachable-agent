// Which provider lib/openai.ts talks to: Vertex AI when VERTEX_PROJECT_ID is
// set, otherwise the LiteLLM proxy.
export const USE_VERTEX = Boolean(process.env.VERTEX_PROJECT_ID?.trim());

// Gemini models go by their official names. Vertex's OpenAI-compatible
// endpoint wants them as "google/<name>".
function gemini(name: string): string {
  return USE_VERTEX ? `google/${name}` : name;
}

// The one model for all of the app's chat calls (discussion replies, feedback,
// placement).
export const DEFAULT_MODEL = gemini("gemini-3.8-flash");

export const MODELS = {
  GEMINI_FAST: DEFAULT_MODEL,
  // Claude is not on Vertex: these are only reachable through the WInE
  // LiteLLM proxy (AWS Bedrock), hence the wine- prefix. The test grader's
  // default (lib/tests/grading-model.ts) is CLAUDE_SONNET; Sonnet 4.5 was
  // retired by the provider as Legacy, and the proxy now refuses it.
  CLAUDE_SONNET: "wine-claude-sonnet-5-5",
  CLAUDE_HAIKU: "wine-claude-haiku-4-5",
  CLAUDE_OPUS: "wine-claude-opus-4-5",
} as const;
