import "dotenv/config";

// ─── Error type ───────────────────────────────────────────────────────────────

export class OllamaUnavailableError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "OllamaUnavailableError";
  }
}

// ─── Config ───────────────────────────────────────────────────────────────────

function getConfig() {
  const host = process.env.OLLAMA_HOST;
  const model = process.env.OLLAMA_MODEL;
  if (!host) throw new OllamaUnavailableError("OLLAMA_HOST is not set in .env");
  if (!model) throw new OllamaUnavailableError("OLLAMA_MODEL is not set in .env");
  return { host, model };
}

// ─── Client ───────────────────────────────────────────────────────────────────

export interface OllamaOptions {
  model?: string;
  timeoutMs?: number;
}

/**
 * Send a prompt to the local Ollama instance.
 * Throws OllamaUnavailableError on any network or API failure.
 */
export async function ollamaGenerate(
  prompt: string,
  options: OllamaOptions = {}
): Promise<string> {
  const { host, model: defaultModel } = getConfig();
  const model = options.model ?? defaultModel;
  const timeoutMs = options.timeoutMs ?? 30_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${host}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt, stream: false }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new OllamaUnavailableError(
        `Ollama returned HTTP ${res.status}: ${await res.text().catch(() => "")}`
      );
    }

    const data = (await res.json()) as { response?: string; error?: string };

    if (data.error) {
      throw new OllamaUnavailableError(`Ollama error: ${data.error}`);
    }
    if (typeof data.response !== "string") {
      throw new OllamaUnavailableError("Ollama response missing 'response' field");
    }

    return data.response.trim();
  } catch (err) {
    if (err instanceof OllamaUnavailableError) throw err;
    // Network errors, aborts, etc.
    throw new OllamaUnavailableError(
      `Ollama request failed: ${err instanceof Error ? err.message : String(err)}`,
      err
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Check if Ollama is reachable and the configured model is installed.
 * Returns { reachable, modelAvailable, models }.
 */
export async function ollamaHealth(): Promise<{
  reachable: boolean;
  modelAvailable: boolean;
  models: string[];
  error?: string;
}> {
  const { host, model } = getConfig();
  try {
    const res = await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return { reachable: false, modelAvailable: false, models: [], error: `HTTP ${res.status}` };
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    const models = (data.models ?? []).map((m) => m.name);
    const modelAvailable = models.some((m) => m === model || m.startsWith(model.split(":")[0]));
    return { reachable: true, modelAvailable, models };
  } catch (err) {
    return {
      reachable: false,
      modelAvailable: false,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
