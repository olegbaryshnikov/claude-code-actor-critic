#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { loadState } from "./state.mjs";

const input = JSON.parse(readFileSync(0, "utf8"));
const { state } = loadState(input);
const config = loadConfig(process.env, state.runtimeOverrides ?? {});
process.stdout.write(
  `${JSON.stringify({
    enabled:
      config.enabled &&
      state.enabled !== false &&
      ["active", "reviewing"].includes(state.phase) &&
      typeof state.taskId === "string" &&
      config.criticReviewCheckpoint,
    question: config.prompts.reviewCheckpointQuestion,
    generation: state.generation,
    taskId: state.taskId,
  })}\n`,
);
