import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** @param {import("./runtime-types.d.ts").SessionInput} input @param {NodeJS.ProcessEnv} [env] */
export function statePathFor(input, env = process.env) {
  const sessionId = String(input.session_id ?? "unknown");
  const key = createHash("sha256")
    .update(`${input.cwd ?? process.cwd()}\0${sessionId}`)
    .digest("hex");
  const dir = env.ACTOR_CRITIC_STATE_DIR ?? join(homedir(), ".claude", "actor-critic", "sessions");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {}
  return join(dir, `${key}.json`);
}

/** @param {string} sessionId @returns {import("./runtime-types.d.ts").RuntimeState} */
export function freshState(sessionId) {
  return {
    sessionId,
    enabled: true,
    generation: 0,
    phase: "idle",
    iteration: 0,
    criticSessionId: null,
    criticInitialized: false,
    actorLanguagePending: false,
    taskReviewed: false,
    initialTask: undefined,
    taskId: null,
    clarifications: [],
  };
}

/** @param {import("./runtime-types.d.ts").SessionInput} input @param {NodeJS.ProcessEnv} [env] @returns {{path: string, state: import("./runtime-types.d.ts").RuntimeState}} */
export function loadState(input, env = process.env) {
  const path = statePathFor(input, env);
  try {
    const state = JSON.parse(readFileSync(path, "utf8"));
    if (state.sessionId === String(input.session_id ?? "unknown")) {
      state.generation ??= 0;
      return { path, state };
    }
  } catch {}
  return { path, state: freshState(String(input.session_id ?? "unknown")) };
}

/** @template T @param {string} path @param {() => T} action @returns {T} */
function withLock(path, action) {
  const lock = `${path}.lock`;
  const wait = new Int32Array(new SharedArrayBuffer(4));
  let descriptor;
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try {
      descriptor = openSync(lock, "wx", 0o600);
      break;
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
      Atomics.wait(wait, 0, 0, 20);
    }
  }
  if (descriptor === undefined) throw new Error("Timed out acquiring Actor-Critic state lock");
  try {
    return action();
  } finally {
    closeSync(descriptor);
    rmSync(lock, { force: true });
  }
}

/** @param {string} path @returns {import("./runtime-types.d.ts").RuntimeState | undefined} */
function readStateFile(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

/** @param {string} path @param {import("./runtime-types.d.ts").RuntimeState} state */
function writeStateFile(path, state) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(state), { mode: 0o600 });
  renameSync(temp, path);
}

/** @param {string} path @param {import("./runtime-types.d.ts").RuntimeState} state */
export function saveState(path, state) {
  withLock(path, () => writeStateFile(path, state));
}

/** @template T @param {import("./runtime-types.d.ts").SessionInput} input @param {(state: import("./runtime-types.d.ts").RuntimeState) => T} update @param {NodeJS.ProcessEnv} [env] @returns {T} */
export function transactState(input, update, env = process.env) {
  const path = statePathFor(input, env);
  return withLock(path, () => {
    const sessionId = String(input.session_id ?? "unknown");
    const current = readStateFile(path);
    const state = current?.sessionId === sessionId ? current : freshState(sessionId);
    state.generation ??= 0;
    const result = update(state);
    writeStateFile(path, state);
    return result;
  });
}

/** @param {string} path @param {import("./runtime-types.d.ts").RuntimeState} snapshot @param {Partial<import("./runtime-types.d.ts").RuntimeState>} nextState @param {string[]} consumedIds */
export function commitReviewState(path, snapshot, nextState, consumedIds) {
  return withLock(path, () => {
    const current = readStateFile(path);
    if (!current || current.generation !== snapshot.generation || current.enabled === false) {
      return { committed: false, reason: "session_changed" };
    }
    const consumed = new Set(consumedIds);
    const queue = Array.isArray(current.clarifications) ? current.clarifications : [];
    const unreviewed = queue.some((item) => !consumed.has(item.id));
    if (unreviewed) return { committed: false, reason: "new_clarification" };
    writeStateFile(path, {
      ...current,
      ...nextState,
      clarifications: queue.filter((item) => !consumed.has(item.id)),
    });
    return { committed: true };
  });
}
