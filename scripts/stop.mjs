#!/usr/bin/env node
/** Claude Code Stop hook: persistent Critic child, verbatim follow-up handoff. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { loadState, saveState } from "./state.mjs";
import { loadConfig } from "./config.mjs";
import { buildCriticReviewPrompt } from "./prompts.mjs";
import { parseDecision } from "./decision.mjs";

const input = JSON.parse(readFileSync(0, "utf8"));
const { path: statePath, state } = loadState(input);
let config;
try { config = loadConfig(); } catch (error) { console.error(`[actor-critic] ${error.message}`); process.exit(0); }
const MAX_ITERATIONS = config.maxIterations;
const enabled = config.enabled && state.enabled !== false;
function respond(payload) { process.stdout.write(`${JSON.stringify(payload)}\n`); }
function fail(message) {
  // Fail open: never trap the Actor because a child process or config failed.
  state.phase = "idle";
  state.iteration = 0;
  state.lastOutcome = "error";
  state.lastError = message;
  try { saveState(statePath, state); } catch {}
  console.error(`[actor-critic] ${message}`);
  process.exit(0);
}
function runCritic(prompt, state) {
  const args = ["-p", "--output-format", "json"];
  const criticModel = config.criticModel;
  if (criticModel) args.push("--model", criticModel);
  const toolNames = { read: "Read", bash: "Bash", grep: "Grep", find: "Glob", ls: "Glob" };
  const selectedTools = [...new Set(config.criticTools.map((name) => toolNames[name]).filter(Boolean))];
  args.push("--tools", selectedTools.join(","));
  if (["low", "medium", "high", "xhigh", "max"].includes(config.criticThinkingLevel)) args.push("--effort", config.criticThinkingLevel);
  if (state.criticSessionId) args.push("--resume", state.criticSessionId);
  args.push("--", prompt);
  const env = { ...process.env };
  // Prevent accidental recursive hooks, while retaining project MCP configuration/tools.
  delete env.CLAUDE_PLUGIN_ROOT;
  const result = spawnSync(process.env.CLAUDE_BIN ?? "claude", args, {
    cwd: input.cwd ?? process.cwd(), encoding: "utf8", timeout: 600_000, maxBuffer: 16 * 1024 * 1024, env,
  });
  if (result.error || result.status !== 0) throw new Error(`Critic process failed (${result.status ?? result.error?.message}): ${(result.stderr ?? "").slice(-1000)}`);
  const response = JSON.parse(result.stdout);
  if (response.is_error || !response.session_id) throw new Error(`Critic returned an invalid response: ${(response.result ?? "").slice(0, 500)}`);
  state.criticSessionId = response.session_id;
  return String(response.result ?? "");
}
const assistant = String(input.last_assistant_message ?? "");
if (!enabled || !assistant.trim()) process.exit(0);
const digest = createHash("sha256").update(assistant).digest("hex");
// A repeated Stop event for an already reviewed output must not spend another turn.
if (state.seenAssistant === digest && state.phase === "idle") process.exit(0);
if (state.phase === "finished" || (MAX_ITERATIONS > 0 && state.iteration >= MAX_ITERATIONS)) {
  // Reset the task loop but keep the Critic's conversation for continuity across tasks.
  saveState(statePath, { ...state, phase: "idle", iteration: 0, seenAssistant: digest, lastOutcome: "max_iterations", lastError: undefined });
  if (MAX_ITERATIONS > 0 && state.iteration >= MAX_ITERATIONS) respond({ systemMessage: `[actor-critic] Maximum review iterations (${MAX_ITERATIONS}) reached; allowing the turn to stop.` });
  process.exit(0);
}

try {
  const first = state.iteration === 0;
  const queued = Array.isArray(state.clarifications) ? state.clarifications : [];
  const payload = buildCriticReviewPrompt({
    prompts: config.prompts,
    squashedOutput: assistant,
    initialTask: undefined,
    includeCriticTask: first,
    clarifications: queued.map((item) => ({ text: item.text })),
    criticLanguage: config.criticLanguage,
    actorLanguage: config.actorLanguage,
  });
  const protocol = "Protocol: this CLI integration uses text decisions, not submit_followup/finish_task tools. End with exactly one line: DECISION:FOLLOWUP:<specific actionable Actor request> if work remains, or DECISION:FINISH:<brief verified user-facing summary> when complete. Never include private review notes in the decision line.";
  const prompt = `ROLE=CRITIC${first ? "" : "\nCRITIC_PASS_2"}\n${payload.text}\n\n${protocol}`;
  const criticText = runCritic(prompt, state);
  state.clarifications = [];
  const decision = parseDecision(criticText);
  if (!decision) throw new Error(`Critic did not return a valid DECISION line: ${criticText.slice(-800)}`);
  if (decision.kind === "followup") {
    state.phase = "reviewing";
    state.iteration += 1;
    state.seenAssistant = digest;
    state.lastOutcome = "followup";
    state.lastError = undefined;
    saveState(statePath, state);
    // Only the actionable payload enters Actor context; critic review is kept private.
    const reason = config.followupFraming === "critique" ? `${config.prompts.critiqueHeader}\n${decision.text}` : decision.text;
    respond({ decision: "block", reason });
    process.exit(0);
  }
  // Keep the child session id so the Critic remains continuous across tasks.
  saveState(statePath, { ...state, phase: "idle", iteration: 0, seenAssistant: digest, lastOutcome: "finished", lastError: undefined });
  respond({ systemMessage: `[actor-critic] Critic verified completion: ${decision.text}` });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
