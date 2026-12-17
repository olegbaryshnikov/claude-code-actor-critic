import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { freshState, loadState, saveState, statePathFor } from "../scripts/state.mjs";

const script = new URL("../scripts/queue-checkpoint.mjs", import.meta.url).pathname;

test("checkpoint enqueue preserves exact text and rejects stale task generations atomically", () => {
  const dir = mkdtempSync(join(tmpdir(), "checkpoint-queue-"));
  try {
    const input = { session_id: "s1", cwd: dir };
    const env = { ...process.env, HOME: dir, ACTOR_CRITIC_STATE_DIR: join(dir, "state") };
    const configDir = join(dir, ".claude", "actor-critic");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "config.json"), JSON.stringify({ criticReviewCheckpoint: true }));
    const state = { ...freshState("s1"), phase: "active", taskId: "task-A", generation: 3 };
    const path = statePathFor(input, env);
    saveState(path, state);
    const text = "  first line\nsecond line  \n";
    const invoke = (taskId, generation, answer = text) =>
      spawnSync(process.execPath, [script], {
        input: JSON.stringify({ ...input, task_id: taskId, generation, text: answer }),
        encoding: "utf8",
        env,
      });
    const accepted = invoke("task-A", 3);
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.deepEqual(JSON.parse(accepted.stdout), { accepted: true });
    assert.equal(loadState(input, env).state.clarifications[0].text, text);

    const current = loadState(input, env).state;
    current.generation = 5;
    current.taskId = "task-B";
    current.clarifications = [];
    saveState(path, current);
    const staleTask = invoke("task-A", 3, "old task clarification");
    assert.equal(staleTask.status, 0, staleTask.stderr);
    assert.deepEqual(JSON.parse(staleTask.stdout), { accepted: false });
    assert.deepEqual(loadState(input, env).state.clarifications, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
