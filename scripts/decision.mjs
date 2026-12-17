/** Parse the Critic's deliberately small, untrusted handoff protocol. */
export function parseDecision(text) {
  if (typeof text !== "string") return undefined;
  const lines = text.split(/\r?\n/);
  const decisions = lines.filter((line) => /^DECISION:(?:FOLLOWUP|FINISH):/.test(line));
  if (decisions.length !== 1) return undefined;
  const match = decisions[0].match(/^DECISION:(FOLLOWUP|FINISH):([\s\S]*)$/);
  if (!match || !match[2]?.trim()) return undefined;
  return { kind: match[1] === "FOLLOWUP" ? "followup" : "finish", text: match[2].trim() };
}
