#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { loadConfig } from "./config.mjs";
import { transactState } from "./state.mjs";

const input = JSON.parse(readFileSync(0, "utf8"));
const instruction = transactState(input, (state) => {
  const pending = state.actorLanguagePending === true;
  state.actorLanguagePending = false;
  if (!pending || !state.enabled) return undefined;
  const config = loadConfig(process.env, state.runtimeOverrides ?? {});
  return config.enabled ? config.prompts.actorLanguageInstruction : undefined;
});
process.stdout.write(`${JSON.stringify({ instruction })}\n`);
