import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveLocale, resolveLocalizedPrompts, SUPPORTED_LOCALES } from "./i18n.mjs";

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  followupFraming: "user",
  midTaskInputTarget: "critic",
  formulateTaskWithCritic: false,
  criticReviewCheckpoint: false,
  maxIterations: 10,
  actorLanguage: undefined,
  criticLanguage: undefined,
  criticModel: undefined,
  criticThinkingLevel: undefined,
  criticTools: ["read", "bash", "grep", "find", "ls"],
  prompts: undefined,
});
const framing = new Set(["user", "critique"]);
const targets = new Set(["critic", "actor"]);
const thinking = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
/** @param {Partial<import("./runtime-types.d.ts").ActorCriticConfig> & { actorLanguage?: string | null; criticLanguage?: string | null; criticModel?: string | null; criticThinkingLevel?: string | null; prompts?: Record<string, unknown> | null }} raw */
function parse(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("config root must be an object");
  const c = { ...DEFAULT_CONFIG, ...raw };
  if (typeof c.enabled !== "boolean") throw new Error("enabled must be boolean");
  if (!framing.has(c.followupFraming)) throw new Error("followupFraming must be user or critique");
  if (!targets.has(c.midTaskInputTarget))
    throw new Error("midTaskInputTarget must be critic or actor");
  if (typeof c.formulateTaskWithCritic !== "boolean")
    throw new Error("formulateTaskWithCritic must be boolean");
  if (c.formulateTaskWithCritic)
    throw new Error("formulateTaskWithCritic is not supported in this build");
  if (typeof c.criticReviewCheckpoint !== "boolean")
    throw new Error("criticReviewCheckpoint must be boolean");
  if (!Number.isInteger(c.maxIterations) || c.maxIterations < 0)
    throw new Error("maxIterations must be a non-negative integer");
  if (c.actorLanguage != null) c.actorLanguage = resolveLocale(c.actorLanguage, "actorLanguage");
  if (c.criticLanguage != null)
    c.criticLanguage = resolveLocale(c.criticLanguage, "criticLanguage");
  if (c.criticModel != null && (typeof c.criticModel !== "string" || !c.criticModel.trim()))
    throw new Error("criticModel must be a non-empty string");
  if (c.criticThinkingLevel != null && !thinking.has(c.criticThinkingLevel))
    throw new Error("criticThinkingLevel is invalid");
  if (!Array.isArray(c.criticTools) || !c.criticTools.every((x) => typeof x === "string"))
    throw new Error("criticTools must be an array of strings");
  if (c.criticTools.some((x) => !["read", "bash", "grep", "find", "ls"].includes(x)))
    throw new Error("criticTools contains an unsupported tool name");
  const prompts = resolveLocalizedPrompts(c.actorLanguage, c.criticLanguage, c.prompts ?? {});
  return { ...c, prompts };
}
/** @param {NodeJS.ProcessEnv} [env] @param {Record<string, unknown>} [runtimeOverrides] @returns {import("./runtime-types.d.ts").ActorCriticConfig} */
export function loadConfig(env = process.env, runtimeOverrides = {}) {
  const path = join(homedir(), ".claude", "actor-critic", "config.json");
  let raw = {};
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    if (!(e instanceof Error) || !("code" in e) || e.code !== "ENOENT")
      throw new Error(`Invalid ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (env.ACTOR_CRITIC_MAX_ITERATIONS !== undefined)
    raw.maxIterations = Number(env.ACTOR_CRITIC_MAX_ITERATIONS);
  if (env.ACTOR_CRITIC_MODEL) raw.criticModel = env.ACTOR_CRITIC_MODEL;
  raw = { ...raw, ...runtimeOverrides };
  return parse(raw);
}
export { SUPPORTED_LOCALES };
