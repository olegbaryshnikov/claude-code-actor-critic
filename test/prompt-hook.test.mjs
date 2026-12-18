import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const hook = join(root, "scripts/prompt.mjs");
test("concurrent mid-task prompts are serialized without losing clarifications", async () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-concurrent-"));
  try {
    const env = { ...process.env, ACTOR_CRITIC_STATE_DIR: join(dir, "state"), HOME: dir };
    const invoke = (prompt) =>
      spawnSync(process.execPath, [hook], {
        input: JSON.stringify({ session_id: "s1", cwd: dir, prompt }),
        encoding: "utf8",
        env,
      });
    assert.equal(invoke("Initial task").status, 0);
    const run = (prompt) =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [hook], { env, stdio: ["pipe", "ignore", "pipe"] });
        let stderr = "";
        child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
        child.once("error", reject);
        child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(stderr))));
        child.stdin.end(JSON.stringify({ session_id: "s1", cwd: dir, prompt }));
      });
    await Promise.all([run("first concurrent note"), run("second concurrent note")]);
    const id = `${createHash("sha256").update(`${dir}\0s1`).digest("hex")}.json`;
    const state = JSON.parse(readFileSync(join(dir, "state", id), "utf8"));
    assert.deepEqual(state.clarifications.map((item) => item.text).sort(), [
      "first concurrent note",
      "second concurrent note",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mid-task prompts are held privately for Critic; slash commands remain usable", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-prompt-"));
  try {
    const env = { ...process.env, ACTOR_CRITIC_STATE_DIR: join(dir, "state"), HOME: dir };
    const invoke = (prompt, commandMode = false) =>
      spawnSync(process.execPath, [hook], {
        input: JSON.stringify({ session_id: "s1", cwd: dir, prompt }),
        encoding: "utf8",
        env: commandMode ? { ...env, ACTOR_CRITIC_COMMAND_MODE: "1" } : env,
      });
    assert.equal(invoke("Initial task").stdout, "");
    const routed = invoke("Please also preserve backwards compatibility");
    assert.deepEqual(JSON.parse(routed.stdout), {
      decision: "block",
      reason:
        "Clarification queued privately for the Critic; it will be included in the next review.",
    });
    const id = `${createHash("sha256").update(`${dir}\0s1`).digest("hex")}.json`;
    const state = JSON.parse(readFileSync(join(dir, "state", id), "utf8"));
    assert.equal(state.clarifications[0].text, "Please also preserve backwards compatibility");
    const changed = invoke("/actor-critic framing critique", true);
    assert.match(JSON.parse(changed.stdout).reason, /setting updated/);
    const afterCommand = JSON.parse(readFileSync(join(dir, "state", id), "utf8"));
    assert.equal(afterCommand.runtimeOverrides.followupFraming, "critique");
    assert.equal(invoke("/actor-critic framing user").stdout, "");
    assert.equal(
      JSON.parse(readFileSync(join(dir, "state", id), "utf8")).runtimeOverrides.followupFraming,
      "critique",
    );
    assert.equal(invoke("/actor-critic checkpoint on", true).status, 0);
    const check = spawnSync(process.execPath, [join(root, "scripts/checkpoint.mjs")], {
      input: JSON.stringify({ session_id: "s1", cwd: dir }),
      encoding: "utf8",
      env,
    });
    assert.equal(JSON.parse(check.stdout).enabled, true);
    assert.equal(invoke("/actor-critic off", true).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
