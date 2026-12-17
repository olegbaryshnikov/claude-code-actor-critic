#!/usr/bin/env node
/** UserPromptSubmit: private mid-task queue plus per-session controls. */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadConfig, SUPPORTED_LOCALES } from "./config.mjs";
import { resolveLocale } from "./i18n.mjs";
import { loadState, saveState } from "./state.mjs";

if (process.env.ACTOR_CRITIC_CHILD === "1") process.exit(0);
const input = JSON.parse(readFileSync(0, "utf8"));
const { path, state } = loadState(input);
let config = {};
try {
  config = loadConfig(process.env, state.runtimeOverrides ?? {});
} catch {}
const prompt = String(input.prompt ?? "");
const command = prompt.trim();
const reply = (reason) => {
  console.log(JSON.stringify({ decision: "block", reason }));
  process.exit(0);
};
if (
  process.env.ACTOR_CRITIC_COMMAND_MODE === "1" &&
  /^\/actor-critic(?::actor-critic)?(?:\s|$)/.test(command)
) {
  const action = command.replace(/^\/actor-critic(?::actor-critic)?\s*/, "").trim() || "status";
  if (action === "on" || action === "off") {
    state.generation += 1;
    state.enabled = action === "on";
    if (action === "off") {
      state.phase = "idle";
      state.iteration = 0;
      state.clarifications = [];
    }
    saveState(path, state);
    reply(`Actor-Critic ${action === "on" ? "enabled" : "disabled"} for this Claude session.`);
  }
  if (action === "reset") {
    state.generation += 1;
    state.phase = "idle";
    state.iteration = 0;
    state.criticSessionId = null;
    state.clarifications = [];
    state.criticInitialized = false;
    state.initialTask = undefined;
    state.runtimeOverrides = {};
    saveState(path, state);
    reply("Actor-Critic session state reset.");
  }
  if (action === "status") {
    reply(
      `Actor-Critic is ${state.enabled === false || config.enabled === false ? "disabled" : "enabled"}; phase=${state.phase}; iteration=${state.iteration}; queued clarifications=${state.clarifications.length}; Critic session=${state.criticSessionId ? "started" : "not started"}; last outcome=${state.lastOutcome ?? "none"}${state.lastError ? `; last error=${state.lastError}` : ""}.`,
    );
  }
  const overrides = { ...(state.runtimeOverrides ?? {}) };
  const [key, ...parts] = action.split(/\s+/);
  const value = parts.join(" ");
  if (key === "framing" && ["user", "critique"].includes(value)) overrides.followupFraming = value;
  else if (key === "mid-task" && ["critic", "actor"].includes(value))
    overrides.midTaskInputTarget = value;
  else if (key === "max" && /^\d+$/.test(value)) overrides.maxIterations = Number(value);
  else if (key === "model" && value)
    overrides.criticModel = ["default", "off"].includes(value) ? null : value;
  else if ((key === "actor-lang" || key === "critic-lang") && value) {
    const field = key === "actor-lang" ? "actorLanguage" : "criticLanguage";
    if (["default", "off"].includes(value)) overrides[field] = null;
    else {
      try {
        overrides[field] = resolveLocale(value, field);
      } catch {
        reply(`Unsupported language. Choose one of: ${SUPPORTED_LOCALES.join(", ")}, or default.`);
      }
    }
  } else if (key === "checkpoint" && ["on", "off"].includes(value)) {
    overrides.criticReviewCheckpoint = value === "on";
  } else if (key === "formulate") {
    reply("Task formulation with the Critic is not supported in this build.");
  } else {
    reply(
      "Usage: /actor-critic status|on|off|reset|framing user|critique|mid-task critic|actor|max <n>|model <id|default>|actor-lang <locale|default>|critic-lang <locale|default>|checkpoint on|off.",
    );
  }
  state.generation += 1;
  state.runtimeOverrides = overrides;
  saveState(path, state);
  reply(`Actor-Critic setting updated: ${key} ${value}.`);
}
if (
  process.env.ACTOR_CRITIC_COMMAND_MODE === "1" &&
  (command.startsWith("/critic ") || command.startsWith("/actor-critic:critic "))
) {
  const prefix = command.startsWith("/critic ") ? "/critic " : "/actor-critic:critic ";
  const text = command.slice(prefix.length);
  if (text.trim()) {
    state.clarifications.push({ id: randomUUID(), text, receivedAt: new Date().toISOString() });
    saveState(path, state);
    reply("Clarification queued privately for the Critic.");
  }
  process.exit(0);
}
if (command.startsWith("/")) process.exit(0);
if (!state.enabled || config.enabled === false || state.phase === "finished") process.exit(0);
if (config.midTaskInputTarget === "actor" && state.phase !== "idle") process.exit(0);
if (!prompt.trim()) process.exit(0);
if (state.phase === "idle") {
  state.generation += 1;
  state.phase = "active";
  state.initialTask = prompt;
  state.taskReviewed = false;
  state.iteration = 0;
  state.criticInitialized = state.criticInitialized ?? false;
  saveState(path, state);
  process.exit(0);
}
state.clarifications.push({ id: randomUUID(), text: prompt, receivedAt: new Date().toISOString() });
saveState(path, state);
reply("Clarification queued privately for the Critic; it will be included in the next review.");
