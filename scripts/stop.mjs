#!/usr/bin/env node
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.mjs";
import {
  buildCriticReviewPrompt,
  formatCritiqueMessage,
  resolveCompletionMessage,
} from "./prompts.mjs";
import { commitReviewState, loadState } from "./state.mjs";
import { currentIterationText } from "./transcript.mjs";

if (process.env.ACTOR_CRITIC_CHILD === "1") process.exit(0);
const input = JSON.parse(readFileSync(0, "utf8"));
const { path: statePath, state } = loadState(input);
/** @type {import("./runtime-types.d.ts").ActorCriticConfig} */
let config;
try {
  config = loadConfig(process.env, state.runtimeOverrides ?? {});
} catch (error) {
  console.error(`[actor-critic] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(0);
}
const MAX_CRITIC_ROUNDS = config.maxCriticRounds;
const enabled = config.enabled && state.enabled !== false;
/** @param {unknown} payload */
function respond(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}
/** @param {string} message */
function fail(message) {
  console.error(`[actor-critic] ${message}`);
  process.exit(0);
}
/** @param {string} prompt @param {import("./runtime-types.d.ts").RuntimeState} state */
async function runCritic(prompt, state) {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-"));
  chmodSync(dir, 0o700);
  const handoffPath = join(dir, "handoff.jsonl");
  const configPath = join(dir, "mcp.json");
  const serverPath = fileURLToPath(new URL("./handoff-server.mjs", import.meta.url));
  writeFileSync(
    configPath,
    JSON.stringify({
      mcpServers: { "actor-critic": { command: process.execPath, args: [serverPath] } },
    }),
    { mode: 0o600 },
  );
  const args = [
    "-p",
    "--bare",
    "--strict-mcp-config",
    "--mcp-config",
    configPath,
    "--output-format",
    "json",
  ];
  if (config.criticModel) args.push("--model", config.criticModel);
  /** @type {Record<string, string>} */
  const toolNames = { read: "Read", bash: "Bash", grep: "Grep", find: "Glob", ls: "Glob" };
  const selectedTools = [
    ...new Set(config.criticTools.map((name) => toolNames[name]).filter(Boolean)),
  ];
  args.push(
    "--tools",
    selectedTools.join(","),
    "--allowedTools",
    [...selectedTools, "mcp__actor-critic__submit_followup", "mcp__actor-critic__finish_task"].join(
      ",",
    ),
  );
  if (
    typeof config.criticThinkingLevel === "string" &&
    ["low", "medium", "high", "xhigh", "max"].includes(config.criticThinkingLevel)
  )
    args.push("--effort", config.criticThinkingLevel);
  if (state.criticSessionId) args.push("--resume", state.criticSessionId);
  args.push("--", prompt);
  const env = /** @type {NodeJS.ProcessEnv} */ ({
    ...process.env,
    ACTOR_CRITIC_HANDOFF_FILE: handoffPath,
    ACTOR_CRITIC_CHILD: "1",
  });
  delete env.CLAUDE_PLUGIN_ROOT;
  try {
    const output = await new Promise((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, {
        cwd: input.cwd ?? process.cwd(),
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      /** @type {string[]} */
      const stdout = [];
      /** @type {string[]} */
      const stderr = [];
      let cancelled = false;
      let settled = false;
      /** @type {NodeJS.Timeout | undefined} */
      let killTimer;
      /** @type {import("node:fs").FSWatcher | undefined} */
      let watcher;
      const timeout = setTimeout(abort, 600_000);
      const onSignal = () => abort();
      const cleanup = () => {
        clearTimeout(timeout);
        clearTimeout(killTimer);
        watcher?.close();
        process.removeListener("SIGTERM", onSignal);
        process.removeListener("SIGINT", onSignal);
      };
      /** @template T @param {(value: T) => void} fn @param {T} value */
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(value);
      };
      function abort() {
        if (cancelled) return;
        cancelled = true;
        child.kill("SIGTERM");
        killTimer = setTimeout(() => child.kill("SIGKILL"), 2000);
        killTimer.unref();
      }
      try {
        watcher = watch(dirname(statePath), (_event, filename) => {
          if (filename !== basename(statePath)) return;
          const current = loadState(input).state;
          if (current.generation !== state.generation || current.enabled === false) abort();
        });
      } catch {}
      process.once("SIGTERM", onSignal);
      process.once("SIGINT", onSignal);
      child.stdout.setEncoding("utf8").on("data", (chunk) => stdout.push(chunk));
      child.stderr.setEncoding("utf8").on("data", (chunk) => stderr.push(chunk));
      child.once("error", (error) => finish(reject, error));
      child.once("close", (code, signal) => {
        if (cancelled)
          return finish(reject, new Error("Critic review was cancelled or timed out."));
        if (code !== 0)
          return finish(
            reject,
            new Error(`Critic process failed (${code ?? signal}): ${stderr.join("").slice(-1000)}`),
          );
        finish(resolve, stdout.join(""));
      });
    });
    const response = JSON.parse(output);
    if (response.is_error || !response.session_id)
      throw new Error(
        `Critic returned an invalid response: ${(response.result ?? "").slice(0, 500)}`,
      );
    let handoffText = "";
    try {
      handoffText = readFileSync(handoffPath, "utf8");
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
    }
    const calls = handoffText
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    if (calls.length !== 1)
      throw new Error(`Critic must call exactly one handoff tool; got ${calls.length}`);
    state.criticSessionId = response.session_id;
    state.criticInitialized = true;
    return calls[0];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const assistant = currentIterationText(input);
if (!enabled || !assistant.trim()) process.exit(0);
if (state.phase === "finished") process.exit(0);

try {
  let snapshot = state;
  let batch = snapshot.clarifications;
  let consumedIds = batch.map((item) => item.id);
  let firstTaskReview = !snapshot.taskReviewed;
  let priorReview = "";
  let decision;

  for (let drain = 0; drain < 8; drain += 1) {
    const first = !snapshot.criticInitialized;
    const output = priorReview
      ? `${assistant}\n\nPrior Critic review context:\n${priorReview}`
      : assistant;
    const payload = buildCriticReviewPrompt({
      prompts: config.prompts,
      squashedOutput: output,
      initialTask: firstTaskReview ? snapshot.initialTask : undefined,
      includeCriticTask: first,
      includeTask: firstTaskReview,
      clarifications: batch.map(({ text }) => ({ text })),
      criticLanguage: config.criticLanguage,
      actorLanguage: config.actorLanguage,
    });
    const prompt = `ROLE=CRITIC${first ? "" : "\nCRITIC_PASS_2"}\n${payload.text}`;
    const handoff = await runCritic(prompt, snapshot);
    decision =
      handoff.name === "submit_followup"
        ? { kind: "followup", prompt: handoff.arguments.prompt, review: handoff.arguments.review }
        : handoff.name === "finish_task"
          ? { kind: "finish", summary: handoff.arguments.summary }
          : undefined;
    if (
      !decision ||
      (decision.kind === "followup" && typeof decision.prompt !== "string") ||
      (decision.kind === "finish" &&
        decision.summary !== undefined &&
        typeof decision.summary !== "string")
    )
      throw new Error("Critic returned a missing or invalid structured handoff.");

    const nextState =
      decision.kind === "followup" &&
      MAX_CRITIC_ROUNDS > 0 &&
      snapshot.iteration >= MAX_CRITIC_ROUNDS
        ? {
            ...snapshot,
            phase: "idle",
            iteration: 0,
            initialTask: undefined,
            taskId: null,
            taskReviewed: false,
            lastOutcome: "max_iterations",
            lastError: undefined,
          }
        : decision.kind === "followup"
          ? {
              ...snapshot,
              phase: "reviewing",
              taskReviewed: true,
              iteration: snapshot.iteration + 1,
              lastOutcome: "followup",
              lastError: undefined,
            }
          : {
              ...snapshot,
              phase: "idle",
              iteration: 0,
              initialTask: undefined,
              taskId: null,
              taskReviewed: false,
              lastOutcome: "finished",
              lastError: undefined,
            };
    const committed = commitReviewState(statePath, snapshot, nextState, consumedIds);
    if (committed.committed) {
      const showCriticOutput = config.displayMode === "both";
      if (nextState.lastOutcome === "max_iterations") {
        respond({
          systemMessage: `[actor-critic] Maximum follow-up iterations (${MAX_CRITIC_ROUNDS}) reached; allowing the turn to stop.`,
        });
      } else if (decision.kind === "followup") {
        const reason =
          config.followupFormat === "critique"
            ? formatCritiqueMessage(config.prompts, decision.prompt)
            : decision.prompt;
        respond({
          decision: "block",
          reason,
          ...(showCriticOutput && decision.review !== undefined
            ? { systemMessage: decision.review }
            : {}),
        });
      } else {
        respond(
          showCriticOutput
            ? { systemMessage: resolveCompletionMessage(config.prompts, decision.summary) }
            : {},
        );
      }
      process.exit(0);
    }
    if (committed.reason !== "new_clarification") process.exit(0);

    priorReview =
      decision.review ?? decision.summary ?? "The previous review returned a follow-up.";
    const previousIds = new Set(consumedIds);
    const latest = loadState(input).state;
    if (latest.generation !== snapshot.generation || latest.enabled === false) process.exit(0);
    batch = latest.clarifications.filter((item) => !previousIds.has(item.id));
    if (batch.length === 0) process.exit(0);
    consumedIds = latest.clarifications.map((item) => item.id);
    snapshot = { ...latest, criticSessionId: snapshot.criticSessionId, criticInitialized: true };
    firstTaskReview = false;
  }
  respond({
    systemMessage:
      "[actor-critic] Review was interrupted by repeated clarifications; they remain queued for the next review.",
  });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
