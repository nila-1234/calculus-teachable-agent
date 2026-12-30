import OpenAI from "openai";
import { GoogleAuth } from "google-auth-library";
import { USE_VERTEX } from "@/lib/models";

// One OpenAI-compatible client for the app's chat calls.
//
// Vertex AI (when VERTEX_PROJECT_ID is set): Gemini through Vertex's
// OpenAI-compatible endpoint, signed in with a service account. Give the
// service-account key either as a file path (VERTEX_CREDENTIALS_FILE, for
// local work) or as the file's JSON itself (VERTEX_CREDENTIALS_JSON, for a
// host like Vercel that has no file to point at). Access tokens last an hour,
// so the client asks for a current one before each request; google-auth
// caches it and refreshes it as it nears expiry.
//
// LiteLLM proxy (otherwise): LITELLM_PROXY_URL and LITELLM_PROXY_KEY.
//
// Either way a dead endpoint fails after 30 s (one retry) instead of the SDK
// default of 10 minutes with two retries, which left the UI waiting forever.

const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 1;

function vertexClient(projectId: string): OpenAI {
  const location = process.env.VERTEX_LOCATION?.trim() || "global";
  const host =
    location === "global"
      ? "aiplatform.googleapis.com"
      : `${location}-aiplatform.googleapis.com`;

  const json = process.env.VERTEX_CREDENTIALS_JSON?.trim();
  const auth = new GoogleAuth({
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    ...(json
      ? { credentials: JSON.parse(json) }
      : { keyFile: process.env.VERTEX_CREDENTIALS_FILE?.trim() }),
  });

  return new OpenAI({
    baseURL: `https://${host}/v1/projects/${projectId}/locations/${location}/endpoints/openapi`,
    apiKey: async () => {
      const token = await auth.getAccessToken();
      if (!token) throw new Error("Vertex AI: no access token from the service account.");
      return token;
    },
    timeout: TIMEOUT_MS,
    maxRetries: MAX_RETRIES,
  });
}

const projectId = process.env.VERTEX_PROJECT_ID?.trim();

const client =
  USE_VERTEX && projectId
    ? vertexClient(projectId)
    : new OpenAI({
        // Keep route modules buildable without local credentials. Requests
        // still fail at runtime until a provider is configured.
        apiKey: process.env.LITELLM_PROXY_KEY ?? "litellm-not-configured",
        baseURL: process.env.LITELLM_PROXY_URL ?? "http://127.0.0.1:1",
        timeout: TIMEOUT_MS,
        maxRetries: MAX_RETRIES,
      });

export default client;
