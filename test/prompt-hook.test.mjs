import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
const hook = join(root, "scripts/prompt.mjs");
test("mid-task prompts are held privately for Critic; slash commands remain usable", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-prompt-"));
  try {
    const env = { ...process.env, ACTOR_CRITIC_STATE_DIR: join(dir, "state"), HOME: dir };
    const invoke = (prompt) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ session_id: "s1", cwd: dir, prompt }), encoding: "utf8", env });
    assert.equal(invoke("Initial task").stdout, "");
    const routed = invoke("Please also preserve backwards compatibility");
    assert.deepEqual(JSON.parse(routed.stdout), { decision: "block", reason: "Clarification queued privately for the Critic; it will be included in the next review." });
    const id = `${createHash("sha256").update(`${dir}\0s1`).digest("hex")}.json`;
    const state = JSON.parse(readFileSync(join(dir, "state", id), "utf8"));
    assert.equal(state.clarifications[0].text, "Please also preserve backwards compatibility");
    const changed = invoke("/actor-critic:actor-critic framing critique");
    assert.match(JSON.parse(changed.stdout).reason, /setting updated/);
    const afterCommand = JSON.parse(readFileSync(join(dir, "state", id), "utf8"));
    assert.equal(afterCommand.runtimeOverrides.followupFraming, "critique");
    assert.equal(invoke("/actor-critic off").status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
