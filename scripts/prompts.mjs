import {
  buildActorLanguageInstruction,
  buildCriticLanguageInstruction,
  getExplicitPromptOverrides,
  getLocaleMessages,
  resolveLocalizedPrompts,
} from "./i18n.mjs";
import { PROMPT_PLACEHOLDERS, renderPromptTemplate } from "./templates.mjs";

const DEFAULT_PROMPTS = resolveLocalizedPrompts(undefined, undefined, undefined);
export const EMPTY_OUTPUT_PLACEHOLDER = getLocaleMessages("en").emptyOutputPlaceholder;
const ACTOR_INITIAL_OPTIONALS = new Set(["languageInstruction"]);
const CRITIC_INITIAL_OPTIONALS = new Set([
  "clarifications",
  "handoffInstruction",
  "clarityInstruction",
  "completionInstruction",
  "languageInstruction",
]);
const CRITIC_REVIEW_OPTIONALS = new Set(["clarifications"]);
const FORMULATE_INITIAL_OPTIONALS = new Set([
  "handoffInstruction",
  "clarityInstruction",
  "completionInstruction",
  "languageInstruction",
]);
const FORMULATE_INITIAL_EMPTY_QUERY_OPTIONALS = new Set([
  "task",
  "query",
  "handoffInstruction",
  "clarityInstruction",
  "completionInstruction",
  "languageInstruction",
]);
const FORMULATE_FOLLOWUP_EMPTY_QUERY_OPTIONALS = new Set(["task", "query"]);
/** @param {string} value */
function hasNonWhitespace(value) {
  return value.trim().length > 0;
}
/** @param {import("./runtime-types.d.ts").TranscriptMessage} message @returns {message is import("./runtime-types.d.ts").TranscriptMessage & { role: "assistant"; content: import("./runtime-types.d.ts").MessageBlock[] }} */
function isAssistantMessage(message) {
  return message.role === "assistant" && Array.isArray(message.content);
}
/**
 * Extract assistant text blocks verbatim without trimming leading/trailing whitespace.
 * Uses trimming solely to skip empty/whitespace-only content blocks.
 */
/** @param {import("./runtime-types.d.ts").TranscriptMessage & {content: import("./runtime-types.d.ts").MessageBlock[]}} message */
export function extractAssistantText(message) {
  const textParts = [];
  for (const block of message.content) {
    if (block.type === "text" && typeof block.text === "string" && hasNonWhitespace(block.text)) {
      textParts.push(block.text);
    }
  }
  return textParts.join("\n");
}
/** @param {import("./runtime-types.d.ts").TranscriptMessage} message */
function isTriggerMessage(message) {
  return message.role === "user" || message.role === "custom" || message.role === "bashExecution";
}
/** @param {import("./runtime-types.d.ts").ProjectedTranscriptEntry} entry */
function hasTriggerMessage(entry) {
  return entry.messages.some(isTriggerMessage);
}
/** @param {import("./runtime-types.d.ts").ProjectedTranscriptEntry[]} entries @param {string | null} iterationStartLeafId */
function selectIterationEntries(entries, iterationStartLeafId) {
  if (entries.length === 0) {
    return entries;
  }
  if (iterationStartLeafId !== null) {
    const anchorIndex = entries.findIndex((entry) => entry.sourceEntry.id === iterationStartLeafId);
    if (anchorIndex !== -1) {
      return entries.slice(anchorIndex + 1);
    }
  }
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (entry !== undefined && hasTriggerMessage(entry)) {
      return entries.slice(i + 1);
    }
  }
  return entries;
}
/**
 * Squash an Actor iteration's projected messages into a single text block verbatim.
 * Preserves exact assistant text messages (including leading/trailing whitespace) in order,
 * and includes an in-session compaction summary if earlier messages of the same iteration were compacted.
 */
/** @param {import("./runtime-types.d.ts").ProjectedTranscriptEntry[]} entries @param {string | null} iterationStartLeafId @param {string} [emptyPlaceholder] */
export function squashIterationEntries(
  entries,
  iterationStartLeafId,
  emptyPlaceholder = EMPTY_OUTPUT_PLACEHOLDER,
) {
  const slice = selectIterationEntries(entries, iterationStartLeafId);
  const blocks = [];
  for (const entry of slice) {
    for (const message of entry.messages) {
      if (message.role === "compactionSummary") {
        if (typeof message.summary === "string" && hasNonWhitespace(message.summary)) {
          blocks.push(message.summary);
        }
      } else if (isAssistantMessage(message)) {
        const text = extractAssistantText(message);
        if (hasNonWhitespace(text)) {
          blocks.push(text);
        }
      }
    }
  }
  return blocks.length > 0 ? blocks.join("\n\n") : emptyPlaceholder;
}
/** @param {import("./runtime-types.d.ts").TranscriptMessage[]} messages @param {string} [emptyPlaceholder] */
export function squashAssistantMessages(messages, emptyPlaceholder = EMPTY_OUTPUT_PLACEHOLDER) {
  const blocks = [];
  for (const message of messages) {
    if (message.role === "compactionSummary") {
      if (typeof message.summary === "string" && hasNonWhitespace(message.summary)) {
        blocks.push(message.summary);
      }
    } else if (isAssistantMessage(message)) {
      const text = extractAssistantText(message);
      if (hasNonWhitespace(text)) {
        blocks.push(text);
      }
    }
  }
  return blocks.length > 0 ? blocks.join("\n\n") : emptyPlaceholder;
}
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage @param {import("./runtime-types.d.ts").SupportedLocale | undefined} criticLanguage */
function resolveEffectivePromptsForCall(prompts, actorLanguage, criticLanguage) {
  if (
    prompts === DEFAULT_PROMPTS &&
    (actorLanguage !== undefined || criticLanguage !== undefined)
  ) {
    return resolveLocalizedPrompts(actorLanguage, criticLanguage, undefined);
  }
  return prompts;
}
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {import("./runtime-types.d.ts").SupportedLocale | undefined} criticLanguage @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage */
function resolveCriticLanguageForCall(prompts, criticLanguage, actorLanguage) {
  if (prompts.criticLanguageInstruction !== undefined) {
    return prompts.criticLanguageInstruction;
  }
  return (
    buildCriticLanguageInstruction(criticLanguage, actorLanguage, {
      respondInLanguage: prompts.criticRespondInLanguage,
      actorFacingLanguageTemplate: prompts.criticActorFacingLanguage,
      mixedLanguageTemplate: prompts.criticMixedLanguage,
    }) ?? ""
  );
}
/**
 * Render Actor's initial input prompt using `prompts.actorInitial` and `prompts.actorLanguageInstruction`,
 * preserving the original user/task text (including leading/trailing whitespace) verbatim.
 */
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {string} text @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage */
export function formatActorInitialPrompt(prompts, text, actorLanguage) {
  const effectivePrompts = resolveEffectivePromptsForCall(prompts, actorLanguage, undefined);
  const languageInstruction =
    effectivePrompts.actorLanguageInstruction ??
    buildActorLanguageInstruction(actorLanguage, undefined) ??
    "";
  if (!hasNonWhitespace(text)) {
    const explicit = getExplicitPromptOverrides(effectivePrompts);
    if (explicit.actorInitial === undefined) {
      return languageInstruction !== "" ? languageInstruction : text;
    }
  }
  return renderPromptTemplate(
    effectivePrompts.actorInitial,
    PROMPT_PLACEHOLDERS.actorInitial,
    {
      task: text,
      languageInstruction,
    },
    "prompts.actorInitial",
    ACTOR_INITIAL_OPTIONALS,
  );
}
/** @param {string} text @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage @param {import("./runtime-types.d.ts").PromptConfig} [prompts] */
export function applyActorInitialLanguage(text, actorLanguage, prompts = DEFAULT_PROMPTS) {
  return formatActorInitialPrompt(prompts, text, actorLanguage);
}
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {string} clarificationsText */
export function formatClarificationMessage(prompts, clarificationsText) {
  return renderPromptTemplate(
    prompts.clarification,
    PROMPT_PLACEHOLDERS.clarification,
    { clarifications: clarificationsText },
    "prompts.clarification",
  );
}
/** @param {{ prompts: import("./runtime-types.d.ts").PromptConfig; actorLanguage?: import("./runtime-types.d.ts").SupportedLocale; criticLanguage?: import("./runtime-types.d.ts").SupportedLocale; initialImages?: unknown[]; clarifications: Array<{text: string; images?: unknown[]}>; includeCriticTask: boolean; initialTask?: string; squashedOutput: string; includeTask: boolean }} input */
export function buildCriticReviewPrompt(input) {
  const effectivePrompts = resolveEffectivePromptsForCall(
    input.prompts,
    input.actorLanguage,
    input.criticLanguage,
  );
  const images = [];
  if (input.initialImages !== undefined) {
    images.push(...input.initialImages);
  }
  const clarificationTexts = [];
  for (const item of input.clarifications) {
    if (hasNonWhitespace(item.text)) {
      clarificationTexts.push(item.text);
    }
    if (item.images !== undefined) {
      images.push(...item.images);
    }
  }
  const formattedClarifications =
    clarificationTexts.length > 0
      ? formatClarificationMessage(effectivePrompts, clarificationTexts.join("\n\n"))
      : "";
  if (input.includeCriticTask) {
    const languageInstruction = resolveCriticLanguageForCall(
      effectivePrompts,
      input.criticLanguage,
      input.actorLanguage,
    );
    const hasTask = input.initialTask !== undefined && hasNonWhitespace(input.initialTask);
    const explicit = getExplicitPromptOverrides(effectivePrompts);
    const initialTemplate =
      !hasTask && explicit.criticInitialReview === undefined
        ? `{{clarifications}}\n\n${effectivePrompts.outputHeader}\n{{output}}\n\n${effectivePrompts.criticTask}\n{{languageInstruction}}`
        : effectivePrompts.criticInitialReview;
    const text = renderPromptTemplate(
      initialTemplate,
      PROMPT_PLACEHOLDERS.criticInitialReview,
      {
        task: hasTask ? (input.initialTask ?? "") : "",
        clarifications: formattedClarifications,
        output: input.squashedOutput,
        handoffInstruction: effectivePrompts.handoffInstruction,
        clarityInstruction: effectivePrompts.clarityInstruction,
        completionInstruction: effectivePrompts.completionInstruction,
        languageInstruction,
      },
      "prompts.criticInitialReview",
      CRITIC_INITIAL_OPTIONALS,
    );
    return { text, images };
  }
  const reviewText = renderPromptTemplate(
    effectivePrompts.criticReview,
    PROMPT_PLACEHOLDERS.criticReview,
    {
      clarifications: formattedClarifications,
      output: input.squashedOutput,
    },
    "prompts.criticReview",
    CRITIC_REVIEW_OPTIONALS,
  );
  const hasTask =
    input.includeTask && input.initialTask !== undefined && hasNonWhitespace(input.initialTask);
  const taskContext = hasTask ? `CURRENT_TASK:\n${input.initialTask}\n\n` : "";
  return { text: `${taskContext}${reviewText}`, images };
}
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {string} userQuery @param {unknown[] | undefined} images @param {boolean} includeFormulateInstruction @param {{ actorLanguage?: import("./runtime-types.d.ts").SupportedLocale; criticLanguage?: import("./runtime-types.d.ts").SupportedLocale }} [options] */
export function buildCriticFormulatePrompt(
  prompts,
  userQuery,
  images,
  includeFormulateInstruction,
  options,
) {
  const effectivePrompts = resolveEffectivePromptsForCall(
    prompts,
    options?.actorLanguage,
    options?.criticLanguage,
  );
  const hasQuery = hasNonWhitespace(userQuery);
  const queryValue = hasQuery ? userQuery : "";
  let text;
  if (includeFormulateInstruction) {
    const languageInstruction = resolveCriticLanguageForCall(
      effectivePrompts,
      options?.criticLanguage,
      options?.actorLanguage,
    );
    text = renderPromptTemplate(
      effectivePrompts.formulateInitial,
      PROMPT_PLACEHOLDERS.formulateInitial,
      {
        task: queryValue,
        query: queryValue,
        handoffInstruction: effectivePrompts.handoffInstruction,
        clarityInstruction: effectivePrompts.clarityInstruction,
        completionInstruction: effectivePrompts.completionInstruction,
        languageInstruction,
      },
      "prompts.formulateInitial",
      hasQuery ? FORMULATE_INITIAL_OPTIONALS : FORMULATE_INITIAL_EMPTY_QUERY_OPTIONALS,
    );
  } else {
    text = renderPromptTemplate(
      effectivePrompts.formulateFollowup,
      PROMPT_PLACEHOLDERS.formulateFollowup,
      {
        task: queryValue,
        query: queryValue,
      },
      "prompts.formulateFollowup",
      hasQuery ? undefined : FORMULATE_FOLLOWUP_EMPTY_QUERY_OPTIONALS,
    );
  }
  return {
    text,
    images: images !== undefined ? [...images] : [],
  };
}
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {string} followUp */
export function formatCritiqueMessage(prompts, followUp) {
  return renderPromptTemplate(
    prompts.critique,
    PROMPT_PLACEHOLDERS.critique,
    { followup: followUp },
    "prompts.critique",
  );
}
/**
 * Resolve the user-facing completion message from `finish_task.summary`,
 * falling back to the localized `prompts.taskFinishedNote` when `summary` is absent or blank.
 */
/** @param {import("./runtime-types.d.ts").PromptConfig} prompts @param {string | undefined} summary */
export function resolveCompletionMessage(prompts, summary) {
  if (summary !== undefined && hasNonWhitespace(summary)) {
    return summary;
  }
  return prompts.taskFinishedNote;
}
