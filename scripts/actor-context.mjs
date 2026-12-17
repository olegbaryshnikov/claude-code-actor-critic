#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { loadState } from "./state.mjs";

const input = JSON.parse(readFileSync(0, "utf8"));
const { state } = loadState(input);
const config = loadConfig(process.env, state.runtimeOverrides ?? {});
const instruction = state.phase === "idle" ? config.prompts.actorLanguageInstruction : undefined;
process.stdout.write(
  `${JSON.stringify({ instruction: config.enabled && state.enabled !== false ? instruction : undefined })}\n`,
);
