import "dotenv/config";
import { ollamaHealth, ollamaGenerate, OllamaUnavailableError } from "../src/ollamaClient.js";
import { anthropicHealth } from "../src/anthropicClient.js";

// Read from .env only — no hardcoded fallbacks.
// ollamaClient will throw a clear error if OLLAMA_HOST or OLLAMA_MODEL are not set.
const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "(not set)";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "(not set)";

function ok(msg: string)      { console.log(`  ✅ ${msg}`); }
function fail(msg: string)    { console.log(`  ❌ ${msg}`); }
function section(title: string) { console.log(`\n${title}`); }

async function main() {
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  llm-client health check");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  let allPassed = true;

  // ── 1. Ollama reachability ────────────────────────────────────────────────
  section("Ollama");
  const health = await ollamaHealth();

  if (health.reachable) {
    ok(`Ollama reachable at ${OLLAMA_HOST}`);
  } else {
    fail(`Ollama not reachable at ${OLLAMA_HOST}${health.error ? ` — ${health.error}` : ""}`);
    allPassed = false;
  }

  if (health.modelAvailable) {
    ok(`${OLLAMA_MODEL} available`);
  } else {
    const listed = health.models.length > 0
      ? ` (found: ${health.models.join(", ")})`
      : " (no models found)";
    fail(`${OLLAMA_MODEL} not available${listed}`);
    allPassed = false;
  }

  // ── 2. Ollama PONG test ──────────────────────────────────────────────────
  if (health.reachable && health.modelAvailable) {
    const ollamaStart = Date.now();
    try {
      const response = await ollamaGenerate(
        "Reply with the word PONG only. Do not add any other text.",
        { timeoutMs: 30_000 }
      );
      const ollamaLatencyMs = Date.now() - ollamaStart;
      const passed = response.toUpperCase().includes("PONG");
      if (passed) {
        ok(`Ollama response: ${response.trim()} (${ollamaLatencyMs}ms)`);
      } else {
        fail(`Ollama PONG test failed — got: "${response.trim()}" (${ollamaLatencyMs}ms)`);
        allPassed = false;
      }
    } catch (err) {
      fail(`Ollama PONG test error: ${err instanceof OllamaUnavailableError ? err.message : String(err)}`);
      allPassed = false;
    }
  }

  // ── 3. Anthropic ─────────────────────────────────────────────────────────
  section("Anthropic");
  const anthropicStart = Date.now();
  const anthropicResult = await anthropicHealth();
  const anthropicLatencyMs = Date.now() - anthropicStart;

  if (anthropicResult.valid) {
    ok(`Anthropic reachable (${anthropicLatencyMs}ms)`);
  } else {
    fail(`Anthropic check failed — ${anthropicResult.error}`);
    allPassed = false;
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  if (allPassed) {
    console.log("  ✅ All checks passed");
  } else {
    console.log("  ❌ Some checks failed — see above");
  }
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error("Health check crashed:", err);
  process.exit(1);
});
