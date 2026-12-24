import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  getLocaleMessages,
  resolveLocale,
  resolveLocalizedPrompts,
  SUPPORTED_LOCALES,
} from "./i18n.mjs";

export const FOLLOWUP_FORMATS = Object.freeze(["user", "critique"]);
export const MID_TASK_RECIPIENTS = Object.freeze(["critic", "actor"]);
/** Hook-based hosts can hide Critic output but cannot hide the host's own Actor replies, so "critic-only" is not offered. */
export const DISPLAY_MODES = Object.freeze(["both", "actor"]);
const THINKING_LEVELS = Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const CRITIC_TOOLS = Object.freeze(["read", "bash", "grep", "find", "ls"]);

export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  followupFormat: "user",
  midTaskInputRecipient: "critic",
  criticFormulatesTask: false,
  askBeforeCriticReview: false,
  maxCriticRounds: 10,
  displayMode: "both",
  languageRules: false,
  actorLanguage: undefined,
  criticLanguage: undefined,
  criticModel: undefined,
  criticThinkingLevel: undefined,
  criticTools: [...CRITIC_TOOLS],
  prompts: undefined,
});

/** Old names that were renamed; configs using them fail with a pointer to the new name. */
const RENAMED_SETTINGS = Object.freeze({
  followupFraming: "followupFormat",
  midTaskInputTarget: "midTaskInputRecipient",
  formulateTaskWithCritic: "criticFormulatesTask",
  criticReviewCheckpoint: "askBeforeCriticReview",
  maxIterations: "maxCriticRounds",
});

/**
 * Language rules: each agent writes to the user in its own language and to the other agent
 * in that agent's language. Applies only when at least one language is configured.
 * @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage
 * @param {import("./runtime-types.d.ts").SupportedLocale | undefined} criticLanguage
 */
function languageRuleOverrides(actorLanguage, criticLanguage) {
  if (actorLanguage === undefined && criticLanguage === undefined) return {};
  const actorLabel = getLocaleMessages(actorLanguage).languageLabel;
  const criticLabel = getLocaleMessages(criticLanguage).languageLabel;
  return {
    actorLanguageInstruction: `Language rules: write all messages to the user in ${actorLabel}; write all messages to the Critic in ${criticLabel}.`,
    criticLanguageInstruction: `Language rules: write all messages to the user in ${criticLabel}; write all messages to the Actor in ${actorLabel}.`,
  };
}

/**
 * Validate a raw config object and resolve derived fields (languages, localized prompts).
 * @param {Record<string, unknown>} raw
 */
export function parseConfig(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error("config root must be an object");
  for (const [oldKey, newKey] of Object.entries(RENAMED_SETTINGS))
    if (Object.hasOwn(raw, oldKey))
      throw new Error(`setting "${oldKey}" was renamed to "${newKey}"`);

  const c = { ...DEFAULT_CONFIG, ...raw };
  if (typeof c.enabled !== "boolean") throw new Error("enabled must be boolean");
  if (!FOLLOWUP_FORMATS.includes(c.followupFormat))
    throw new Error("followupFormat must be user or critique");
  if (!MID_TASK_RECIPIENTS.includes(c.midTaskInputRecipient))
    throw new Error("midTaskInputRecipient must be critic or actor");
  if (typeof c.criticFormulatesTask !== "boolean")
    throw new Error("criticFormulatesTask must be boolean");
  if (c.criticFormulatesTask)
    throw new Error("criticFormulatesTask is not supported in this build");
  if (typeof c.askBeforeCriticReview !== "boolean")
    throw new Error("askBeforeCriticReview must be boolean");
  if (!Number.isInteger(c.maxCriticRounds) || c.maxCriticRounds < 0)
    throw new Error("maxCriticRounds must be a non-negative integer");
  if (!DISPLAY_MODES.includes(c.displayMode))
    throw new Error(`displayMode must be one of: ${DISPLAY_MODES.join(", ")}`);
  if (typeof c.languageRules !== "boolean") throw new Error("languageRules must be boolean");
  const actorLanguage =
    c.actorLanguage == null ? undefined : resolveLocale(c.actorLanguage, "actorLanguage");
  const criticLanguage =
    c.criticLanguage == null ? undefined : resolveLocale(c.criticLanguage, "criticLanguage");
  const criticModel = /** @type {unknown} */ (c.criticModel);
  if (criticModel != null && (typeof criticModel !== "string" || !criticModel.trim()))
    throw new Error("criticModel must be a non-empty string");
  if (c.criticThinkingLevel != null && !THINKING_LEVELS.includes(c.criticThinkingLevel))
    throw new Error("criticThinkingLevel is invalid");
  if (!Array.isArray(c.criticTools) || !c.criticTools.every((x) => typeof x === "string"))
    throw new Error("criticTools must be an array of strings");
  if (c.criticTools.some((x) => !CRITIC_TOOLS.includes(x)))
    throw new Error("criticTools contains an unsupported tool name");

  const rules = c.languageRules ? languageRuleOverrides(actorLanguage, criticLanguage) : {};
  const prompts = resolveLocalizedPrompts(actorLanguage, criticLanguage, {
    ...rules,
    ...(c.prompts ?? {}),
  });
  return { ...c, actorLanguage, criticLanguage, prompts };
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
  if (env.ACTOR_CRITIC_MAX_CRITIC_ROUNDS !== undefined)
    raw.maxCriticRounds = Number(env.ACTOR_CRITIC_MAX_CRITIC_ROUNDS);
  if (env.ACTOR_CRITIC_MODEL) raw.criticModel = env.ACTOR_CRITIC_MODEL;
  return parseConfig({ ...raw, ...runtimeOverrides });
}

export { SUPPORTED_LOCALES };
