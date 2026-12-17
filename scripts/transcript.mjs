import { readFileSync } from "node:fs";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** @param {unknown} entry */
function assistantText(entry) {
  if (!isRecord(entry)) return undefined;
  const item = entry;
  if (item.type !== "assistant" || item.isSidechain || item.turnPromptId === undefined)
    return undefined;
  const message = item.message;
  if (!isRecord(message) || !Array.isArray(message.content)) return undefined;
  const parts = [];
  for (const block of message.content) {
    if (isRecord(block) && block.type === "text" && typeof block.text === "string")
      parts.push(block.text);
  }
  const text = parts.join("");
  return text || undefined;
}

/** @param {{ last_assistant_message?: unknown; transcript_path?: string; prompt_id?: string }} input */
export function currentIterationText(input) {
  const finalText =
    typeof input.last_assistant_message === "string" ? input.last_assistant_message : "";
  if (!input.transcript_path || !input.prompt_id) return finalText;
  let lines;
  try {
    lines = readFileSync(input.transcript_path, "utf8").split(/\r?\n/);
  } catch {
    return finalText;
  }
  const current = [];
  for (const line of lines) {
    if (!line) continue;
    try {
      const entry = JSON.parse(line);
      if (entry.turnPromptId !== input.prompt_id) continue;
      const text = assistantText(entry);
      if (text !== undefined) current.push(text);
    } catch {}
  }
  if (current.length > 0) current.pop();
  if (finalText) current.push(finalText);
  return current.join("\n\n") || finalText;
}
