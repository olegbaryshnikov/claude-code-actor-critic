#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { transactState } from "./state.mjs";

const input = JSON.parse(readFileSync(0, "utf8"));
if (
  typeof input.text !== "string" ||
  !input.text.trim() ||
  !Number.isInteger(input.generation) ||
  typeof input.task_id !== "string"
) {
  process.stdout.write('{"accepted":false}\n');
  process.exit(0);
}
const accepted = transactState(input, (state) => {
  if (
    state.generation !== input.generation ||
    state.taskId !== input.task_id ||
    state.enabled === false ||
    !["active", "reviewing"].includes(state.phase)
  )
    return false;
  const config = loadConfig(process.env, state.runtimeOverrides ?? {});
  if (!config.enabled || !config.criticReviewCheckpoint) return false;
  state.clarifications.push({
    id: randomUUID(),
    text: input.text,
    receivedAt: new Date().toISOString(),
  });
  return true;
});
process.stdout.write(`${JSON.stringify({ accepted })}\n`);
