import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { freshState, saveState, statePathFor } from "../scripts/state.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const script = join(root, "scripts/actor-context.mjs");

test("actor language is consumed once at task setup, not on the next Actor turn", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-context-"));
  try {
    const input = { session_id: "s1", cwd: dir };
    const env = { ...process.env, HOME: dir, ACTOR_CRITIC_STATE_DIR: join(dir, "state") };
    const configDir = join(dir, ".claude", "actor-critic");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "config.json"), JSON.stringify({ actorLanguage: "ru" }));
    const state = {
      ...freshState("s1"),
      phase: "active",
      initialTask: "task",
      actorLanguagePending: true,
    };
    saveState(statePathFor(input, env), state);
    const invoke = () =>
      spawnSync(process.execPath, [script], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env,
      });
    const first = invoke();
    assert.equal(first.status, 0, first.stderr);
    assert.ok(JSON.parse(first.stdout).instruction);
    const second = invoke();
    assert.equal(second.status, 0, second.stderr);
    assert.equal(JSON.parse(second.stdout).instruction, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
