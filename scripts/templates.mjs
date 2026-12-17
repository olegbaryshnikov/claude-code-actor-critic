import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
/** @type {Record<import("./runtime-types.d.ts").PromptKey, string[]>} */
export const PROMPT_PLACEHOLDERS = {
  actorInitial: ["task", "languageInstruction"],
  criticInitialReview: [
    "task",
    "clarifications",
    "output",
    "handoffInstruction",
    "clarityInstruction",
    "completionInstruction",
    "languageInstruction",
  ],
  criticReview: ["clarifications", "output"],
  formulateInitial: [
    "task",
    "query",
    "handoffInstruction",
    "clarityInstruction",
    "completionInstruction",
    "languageInstruction",
  ],
  formulateFollowup: ["task", "query"],
  clarification: ["clarifications"],
  critique: ["followup"],
  handoffInstruction: [],
  clarityInstruction: [],
  completionInstruction: [],
  actorLanguageInstruction: ["language"],
  criticLanguageInstruction: ["language", "criticLanguage"],
  criticRespondInLanguage: ["criticLanguage"],
  criticActorFacingLanguage: ["language", "criticLanguage"],
  criticMixedLanguage: ["language", "criticLanguage"],
  taskHeader: [],
  outputHeader: [],
  clarificationHeader: [],
  criticTask: ["handoffInstruction", "clarityInstruction", "completionInstruction"],
  userQueryHeader: [],
  formulateTask: ["handoffInstruction", "clarityInstruction", "completionInstruction"],
  critiqueHeader: [],
  emptyOutputPlaceholder: [],
  taskFinishedNote: [],
  // Fixed, context-free question shown by the optional pre-review checkpoint
  // dialog; no placeholders may appear in it.
  reviewCheckpointQuestion: [],
};
const VALID_PLACEHOLDER_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** @param {unknown} value @returns {value is { file: string }} */
export function isPromptTemplateFileSource(value) {
  if (!isPlainRecord(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === "file" && typeof value.file === "string";
}
/**
 * Parse a plain-text template and validate all `{{placeholder}}` occurrences against
 * `allowedPlaceholders`. Rejects expressions, filters, whitespace inside `{{...}}`,
 * unclosed `{{`, unmatched `}}`, and unknown placeholder names.
 */
/** @param {string} template @param {string[]} allowedPlaceholders @param {string} fieldName @returns {import("./runtime-types.d.ts").TemplateToken[]} */
export function validateAndParseTemplate(template, allowedPlaceholders, fieldName) {
  const allowedSet = new Set(allowedPlaceholders);
  /** @type {import("./runtime-types.d.ts").TemplateToken[]} */
  const tokens = [];
  let cursor = 0;
  while (cursor < template.length) {
    const openIndex = template.indexOf("{{", cursor);
    const strayClose = template.indexOf("}}", cursor);
    if (strayClose !== -1 && (openIndex === -1 || strayClose < openIndex)) {
      throw new Error(`Unmatched "}}" in "${fieldName}"`);
    }
    if (openIndex === -1) {
      tokens.push({ kind: "literal", text: template.slice(cursor) });
      break;
    }
    if (openIndex > cursor) {
      tokens.push({ kind: "literal", text: template.slice(cursor, openIndex) });
    }
    const closeIndex = template.indexOf("}}", openIndex + 2);
    if (closeIndex === -1) {
      throw new Error(`Unclosed "{{" in "${fieldName}"`);
    }
    const rawName = template.slice(openIndex + 2, closeIndex);
    if (!VALID_PLACEHOLDER_NAME.test(rawName) || !allowedSet.has(rawName)) {
      const allowedLabel =
        allowedPlaceholders.length > 0
          ? allowedPlaceholders.map((p) => `{{${p}}}`).join(", ")
          : "none";
      throw new Error(
        `Invalid placeholder "{{${rawName}}}" in "${fieldName}" (allowed: ${allowedLabel})`,
      );
    }
    tokens.push({ kind: "placeholder", name: rawName });
    cursor = closeIndex + 2;
  }
  return tokens;
}
/** @param {import("./runtime-types.d.ts").PromptKey} key @param {string} template */
export function validatePromptTemplate(key, template) {
  if (typeof template !== "string" || template.trim().length === 0) {
    throw new Error(`Invalid "prompts.${key}": expected non-empty template string`);
  }
  validateAndParseTemplate(template, PROMPT_PLACEHOLDERS[key], `prompts.${key}`);
  return template;
}
/**
 * Resolve an inline string or `{ file: "<utf8-path>" }` prompt template source,
 * validating non-emptiness and allowed placeholders.
 */
/** @param {import("./runtime-types.d.ts").PromptKey} key @param {unknown} raw @param {{allowFiles?: boolean; baseDir?: string} | undefined} [options] */
export function resolvePromptTemplateSource(key, raw, options) {
  const fieldName = `prompts.${key}`;
  if (typeof raw === "string") {
    if (raw.trim().length === 0) {
      throw new Error(`Invalid "${fieldName}": expected non-empty template string`);
    }
    validateAndParseTemplate(raw, PROMPT_PLACEHOLDERS[key], fieldName);
    return raw;
  }
  if (isPlainRecord(raw)) {
    const keys = Object.keys(raw);
    const fileProp = raw.file;
    if (keys.length !== 1 || keys[0] !== "file" || typeof fileProp !== "string") {
      throw new Error(
        `Invalid "${fieldName}": expected non-empty string or { "file": "<utf8-path>" }`,
      );
    }
    if (fileProp.trim().length === 0) {
      throw new Error(`Invalid "${fieldName}.file": expected non-empty path`);
    }
    if (options?.allowFiles === false) {
      throw new Error(`Template file references are not allowed in "${fieldName}"`);
    }
    let resolvedPath;
    if (isAbsolute(fileProp)) {
      resolvedPath = fileProp;
    } else if (options?.baseDir !== undefined) {
      resolvedPath = resolve(options.baseDir, fileProp);
    } else {
      throw new Error(
        `Relative template file "${fileProp}" in "${fieldName}" requires a trusted base directory`,
      );
    }
    if (!existsSync(resolvedPath)) {
      throw new Error(`Template file not found for "${fieldName}": ${resolvedPath}`);
    }
    let content;
    try {
      content = readFileSync(resolvedPath, "utf-8");
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to read template file "${resolvedPath}" for "${fieldName}": ${msg}`);
    }
    if (content.trim().length === 0) {
      throw new Error(`Invalid "${fieldName}": template file "${resolvedPath}" is empty`);
    }
    validateAndParseTemplate(content, PROMPT_PLACEHOLDERS[key], fieldName);
    return content;
  }
  throw new Error(`Invalid "${fieldName}": expected non-empty string or { "file": "<utf8-path>" }`);
}
/** @param {Array<{kind: string; text: string; name?: string}>} nodes */
function mergeAdjacentLiterals(nodes) {
  let i = 0;
  while (i + 1 < nodes.length) {
    const current = nodes[i];
    const next = nodes[i + 1];
    if (current?.kind === "literal" && next?.kind === "literal") {
      current.text += next.text;
      nodes.splice(i + 1, 1);
    } else {
      i += 1;
    }
  }
}
/** @param {Array<{kind: string; text: string; name?: string}>} nodes @param {number} index */
function removeEmptyOptionalAt(nodes, index) {
  const hasContentBefore = nodes
    .slice(0, index)
    .some((n) => n.kind !== "emptyOptional" && n.text.length > 0);
  const hasContentAfter = nodes
    .slice(index + 1)
    .some((n) => n.kind !== "emptyOptional" && n.text.length > 0);
  const prev = index > 0 ? nodes[index - 1] : undefined;
  const next = index + 1 < nodes.length ? nodes[index + 1] : undefined;
  if (!hasContentBefore && !hasContentAfter) {
    nodes.splice(index, 1);
    return;
  }
  if (!hasContentBefore) {
    if (next?.kind === "literal") {
      if (/^[ \t]*\r?\n/.test(next.text)) {
        next.text = next.text.replace(/^[ \t]*(?:\r?\n)+/, "");
      } else {
        next.text = next.text.replace(/^[ \t]+/, "");
      }
    }
    nodes.splice(index, 1);
    mergeAdjacentLiterals(nodes);
    return;
  }
  if (!hasContentAfter) {
    if (prev?.kind === "literal") {
      if (/\r?\n[ \t]*$/.test(prev.text)) {
        prev.text = prev.text.replace(/(?:\r?\n)+[ \t]*$/, "");
      } else {
        prev.text = prev.text.replace(/[ \t]+$/, "");
      }
    }
    nodes.splice(index, 1);
    mergeAdjacentLiterals(nodes);
    return;
  }
  // Empty optional placeholder between non-empty before and non-empty after
  if (prev?.kind === "literal" && next?.kind === "literal") {
    const prevEndsWithNewline = /\r?\n[ \t]*$/.test(prev.text);
    const nextStartsWithNewline = /^[ \t]*\r?\n/.test(next.text);
    if (prevEndsWithNewline && nextStartsWithNewline) {
      next.text = next.text.replace(/^[ \t]*(?:\r?\n)+/, "");
    } else if (!prevEndsWithNewline && nextStartsWithNewline && /[ \t]+$/.test(prev.text)) {
      prev.text = prev.text.replace(/[ \t]+$/, "");
    } else if (/[ \t]+$/.test(prev.text) && /^[ \t]+/.test(next.text)) {
      next.text = next.text.replace(/^[ \t]+/, "");
    }
  }
  nodes.splice(index, 1);
  mergeAdjacentLiterals(nodes);
}
/**
 * Single-pass plain-text template renderer.
 * - Validates placeholder names against `allowedPlaceholders`.
 * - Interpolates once via token array concatenation: inserted values are NEVER
 *   re-scanned, escaped, expression-evaluated, or trimmed.
 * - Optional structural placeholders listed in `optionalPlaceholders` cleanly collapse
 *   surrounding template-literal separators when their value is `""`.
 */
/** @param {string} template @param {string[]} allowedPlaceholders @param {Record<string, string>} values @param {string} fieldName @param {Set<string> | undefined} [optionalPlaceholders] */
export function renderPromptTemplate(
  template,
  allowedPlaceholders,
  values,
  fieldName = "template",
  optionalPlaceholders,
) {
  const tokens = validateAndParseTemplate(template, allowedPlaceholders, fieldName);
  const nodes = tokens.map((token) => {
    if (token.kind === "literal") {
      return { kind: "literal", text: token.text };
    }
    const val = values[token.name];
    if (val === undefined) throw new Error(`Missing value for {{${token.name}}} in "${fieldName}"`);
    if (val === "" && optionalPlaceholders?.has(token.name) === true) {
      return { kind: "emptyOptional", text: "" };
    }
    return { kind: "value", text: val };
  });
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    if (nodes[i]?.kind === "emptyOptional") {
      removeEmptyOptionalAt(nodes, i);
    }
  }
  return nodes.map((node) => (node.kind === "emptyOptional" ? "" : (node.text ?? ""))).join("");
}
