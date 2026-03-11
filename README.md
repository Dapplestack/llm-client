# llm-client

A lightweight TypeScript library that routes prompts between a local Ollama instance and Anthropic's API. Tries Ollama first for low-latency, zero-cost inference; falls back to Anthropic automatically on any failure.

---

## What it does

- **Routes prompts** to Ollama (local) or Anthropic (cloud) via a single `ask()` call
- **Auto-fallback**: if Ollama is unreachable or errors, the request transparently retries on Anthropic
- **Health check** script verifies both providers before you start building
- **Zero runtime dependencies** beyond the Anthropic SDK — Ollama is accessed over plain HTTP

---

## Architecture

```
ask(prompt)
    │
    ├─ preferLocal: true (default)
    │      └─ Ollama  ──✓──► return response
    │              │
    │              └─ OllamaUnavailableError ──► Anthropic ──► return response
    │
    └─ preferLocal: false
           └─ Anthropic ──► return response
```

---

## PART 1 — Expose Ollama on M1 MacBook (network access)

> Run these commands **on the M1 MacBook** that hosts Ollama.

By default Ollama only listens on `127.0.0.1:11434`. To allow other machines on your LAN to reach it, set the bind address:

```bash
# macOS: set OLLAMA_HOST via launchctl (persists across reboots)
launchctl setenv OLLAMA_HOST "0.0.0.0:11434"

# Then restart Ollama
pkill ollama
ollama serve &
```

Verify it's listening on all interfaces:

```bash
lsof -i :11434 | grep LISTEN
# Should show: 0.0.0.0:11434 (not 127.0.0.1)
```

Test from another machine:

```bash
curl http://192.168.1.132:11434/api/tags
# Should return JSON with your installed models
```

---

## PART 2 — macOS Firewall (allow port 11434)

> Run on the **M1 MacBook**.

If macOS Firewall is enabled (System Settings → Network → Firewall), you need to allow incoming connections on port 11434. The easiest way is to allow the `ollama` binary directly:

```bash
# Allow ollama through the application firewall
sudo /usr/libexec/ApplicationFirewall/socketfilterfw --add $(which ollama)
sudo /usr/libexec/ApplicationFirewall/socketfilterfw --unblockapp $(which ollama)
```

Alternatively, if you prefer to open the port via `pf` (packet filter):

```bash
# Add to /etc/pf.conf (or a file included from it)
pass in proto tcp from any to any port 11434
```

After any firewall change, verify from a LAN machine:

```bash
curl http://192.168.1.132:11434/api/tags
```

---

## Install (this machine)

```bash
cd ~/Projects/llm-client
npm install
```

---

## Configure

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

`.env` variables (no API keys — those come from BW):

| Variable | Required | Description |
|---|---|---|
| `OLLAMA_HOST` | Yes | URL of your Ollama instance, e.g. `http://192.168.1.132:11434` |
| `OLLAMA_MODEL` | Yes | Model name, e.g. `llama3.1:8b` |

Anthropic credentials are read automatically from `~/.openclaw/secrets.json` (populated by `~/.openclaw/refresh-secrets.sh` from BitWarden). Never put API keys in `.env`.

---

## Health check

Run once after setup to verify both providers are reachable:

```bash
npm run health
```

Expected output:

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  llm-client health check
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Ollama
  ✅ Ollama reachable at http://192.168.1.132:11434
  ✅ llama3.1:8b available
  ✅ Ollama response: PONG (412ms)

Anthropic
  ✅ Anthropic API key valid (843ms)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  ✅ All checks passed
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

---

## Usage

### Import in any project

```typescript
import { ask } from "../llm-client/src/index.js";
// or after publishing: import { ask } from "llm-client";
```

### Basic call (auto-routes, Ollama preferred)

```typescript
const result = await ask({ prompt: "Summarise this job post in one sentence." });

console.log(result.response);
// "A React developer is needed for a 3-month e-commerce project."

console.log(result.usedProvider);   // "ollama" or "anthropic"
console.log(result.latencyMs);      // e.g. 412
console.log(result.fallbackTriggered); // true if Ollama failed and Anthropic was used
```

### With system prompt

```typescript
const result = await ask({
  prompt: "Write a short cover letter for this job.",
  systemPrompt: "You are a professional freelancer writing concise Upwork proposals.",
});
```

### Force Anthropic (skip Ollama)

```typescript
const result = await ask({
  prompt: "Analyse this contract clause.",
  preferLocal: false,
});
```

### Override model or timeout

```typescript
const result = await ask({
  prompt: "Hello",
  ollama: { model: "mistral:7b", timeoutMs: 60_000 },
  anthropic: { model: "claude-sonnet-4-6", maxTokens: 2048 },
});
```

### Direct client access

```typescript
import { ollamaGenerate, anthropicGenerate, ollamaHealth } from "../llm-client/src/index.js";

// Low-level Ollama call
const text = await ollamaGenerate("What is 2+2?");

// Health check programmatically
const health = await ollamaHealth();
if (!health.reachable) console.error("Ollama is down");
```

---

## AskParams reference

```typescript
interface AskParams {
  prompt: string;
  systemPrompt?: string;
  preferLocal?: boolean;       // default: true
  ollama?: {
    model?: string;            // overrides OLLAMA_MODEL
    timeoutMs?: number;        // default: 30000
  };
  anthropic?: {
    model?: string;            // default: claude-haiku-4-5-20251001
    maxTokens?: number;        // default: 1024
    systemPrompt?: string;     // merged with top-level systemPrompt
  };
}

interface AskResult {
  response: string;
  usedProvider: "ollama" | "anthropic";
  latencyMs: number;
  fallbackTriggered: boolean;
}
```

---

## Security notes

- **LAN only**: Ollama is exposed on your local network (`0.0.0.0:11434`). Never forward port 11434 through your router to the public internet — there is no authentication on the Ollama API.
- **API key**: `ANTHROPIC_API_KEY` in `.env` is for local development only. Do not commit `.env` to version control (it is in `.gitignore`).
- **No data leaves the LAN** when using Ollama (`preferLocal: true` and Ollama is up). Anthropic is only contacted on fallback or when `preferLocal: false`.
