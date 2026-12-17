import { readFileSync } from "node:fs";

function assistantText(entry) {
  if (entry.type !== "assistant" || entry.isSidechain || entry.turnPromptId === undefined)
    return undefined;
  const blocks = entry.message?.content;
  if (!Array.isArray(blocks)) return undefined;
  const text = blocks
    .filter((block) => block?.type === "text")
    .map((block) => block.text)
    .join("");
  return text || undefined;
}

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
