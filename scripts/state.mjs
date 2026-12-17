import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function statePathFor(input, env = process.env) {
  const sid = String(input.session_id ?? "unknown");
  const key = createHash("sha256").update(`${input.cwd ?? process.cwd()}\0${sid}`).digest("hex");
  const dir = env.ACTOR_CRITIC_STATE_DIR ?? join(homedir(), ".claude", "actor-critic", "sessions");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch {}
  return join(dir, `${key}.json`);
}
export function freshState(sessionId) {
  return { sessionId, enabled: true, phase: "idle", iteration: 0, criticSessionId: null, seenAssistant: null, clarifications: [] };
}
export function loadState(input, env = process.env) {
  const path = statePathFor(input, env);
  try {
    const state = JSON.parse(readFileSync(path, "utf8"));
    if (state.sessionId === String(input.session_id ?? "unknown")) return { path, state };
  } catch {}
  return { path, state: freshState(String(input.session_id ?? "unknown")) };
}
export function saveState(path, state) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
  renameSync(temp, path);
}
