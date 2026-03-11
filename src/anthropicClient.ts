import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// ─── Secrets (read from BW-sourced secrets file, never stored locally) ────────

function readSecrets(): Record<string, string> {
  const path = join(homedir(), ".openclaw", "secrets.json");
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

// ─── Client — priority: OAuth token (Claude MAX) → API key ───────────────────

function getClient(): Anthropic {
  const secrets = readSecrets();

  const oauthToken = secrets["anthropic/claude-code-token"];
  if (oauthToken) {
    return new Anthropic({
      authToken: oauthToken,
      defaultHeaders: { "anthropic-beta": "oauth-2025-04-20" },
      maxRetries: 2,
      timeout: 60_000,
    });
  }

  const apiKey = secrets["anthropic/key"];
  if (apiKey) return new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });

  throw new Error("No Anthropic credentials in ~/.openclaw/secrets.json. Run ~/.openclaw/refresh-secrets.sh");
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AnthropicOptions {
  model?: string;
  maxTokens?: number;
  systemPrompt?: string;
}

// ─── Client ───────────────────────────────────────────────────────────────────

const DEFAULT_MODEL = "claude-haiku-4-5-20251001";

/**
 * Send a prompt to Anthropic and return the response as a plain string.
 */
export async function anthropicGenerate(
  prompt: string,
  options: AnthropicOptions = {}
): Promise<string> {
  const client = getClient();
  const model = options.model ?? DEFAULT_MODEL;
  const maxTokens = options.maxTokens ?? 1024;

  const res = await client.messages.create({
    model,
    max_tokens: maxTokens,
    ...(options.systemPrompt ? { system: options.systemPrompt } : {}),
    messages: [{ role: "user", content: prompt }],
  });

  const text = res.content[0];
  if (!text || text.type !== "text" || !text.text) {
    throw new Error("Anthropic returned invalid or empty text content");
  }
  return text.text.trim();
}

/**
 * Verify the API key is valid by making a minimal API call.
 * Returns { valid, error? }.
 */
export async function anthropicHealth(): Promise<{ valid: boolean; error?: string }> {
  try {
    await anthropicGenerate("reply with the word OK only", { maxTokens: 10 });
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
