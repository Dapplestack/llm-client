import { ollamaGenerate, OllamaUnavailableError } from "./ollamaClient.js";
import { anthropicGenerate } from "./anthropicClient.js";
import type { OllamaOptions } from "./ollamaClient.js";
import type { AnthropicOptions } from "./anthropicClient.js";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AskParams {
  prompt: string;
  systemPrompt?: string;
  /** true = try Ollama first, fall back to Anthropic on failure (default: true) */
  preferLocal?: boolean;
  ollama?: OllamaOptions;
  anthropic?: AnthropicOptions;
}

export interface AskResult {
  response: string;
  usedProvider: "ollama" | "anthropic";
  latencyMs: number;
  fallbackTriggered: boolean;
}

// ─── Router ───────────────────────────────────────────────────────────────────

/**
 * Route a prompt to the appropriate LLM provider.
 *
 * preferLocal: true  → try Ollama first, fall back to Anthropic on any failure
 * preferLocal: false → go directly to Anthropic
 */
export async function ask(params: AskParams): Promise<AskResult> {
  const { prompt, systemPrompt, preferLocal = true, ollama = {}, anthropic = {} } = params;

  // Merge systemPrompt into options for Anthropic
  const anthropicOpts: AnthropicOptions = { ...anthropic, systemPrompt: systemPrompt ?? anthropic.systemPrompt };

  if (!preferLocal) {
    const start = Date.now();
    const response = await anthropicGenerate(prompt, anthropicOpts);
    const latencyMs = Date.now() - start;
    console.log(`[llm-client] anthropic | ${latencyMs}ms`);
    return { response, usedProvider: "anthropic", latencyMs, fallbackTriggered: false };
  }

  // Try Ollama first
  const start = Date.now();
  try {
    const fullPrompt = systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt;
    const response = await ollamaGenerate(fullPrompt, ollama);
    const latencyMs = Date.now() - start;
    console.log(`[llm-client] ollama | ${latencyMs}ms`);
    return { response, usedProvider: "ollama", latencyMs, fallbackTriggered: false };
  } catch (err) {
    if (!(err instanceof OllamaUnavailableError)) throw err;

    console.warn(`[llm-client] ollama unavailable (${err.message}) — falling back to Anthropic`);

    const response = await anthropicGenerate(prompt, anthropicOpts);
    const latencyMs = Date.now() - start;
    console.log(`[llm-client] anthropic (fallback) | ${latencyMs}ms`);
    return { response, usedProvider: "anthropic", latencyMs, fallbackTriggered: true };
  }
}
