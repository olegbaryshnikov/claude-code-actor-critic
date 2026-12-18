import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const stopHook = join(root, "scripts/stop.mjs");
const promptHook = join(root, "scripts/prompt.mjs");

test("off cancels a pending Critic child and prevents its stale decision", async () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-cancel-"));
  try {
    const started = join(dir, "started");
    const killed = join(dir, "killed");
    const fake = join(dir, "fake.cjs");
    const wrapper = join(dir, "claude");
    const stateDir = join(dir, "state");
    writeFileSync(
      fake,
      `
      const fs = require('node:fs');
      fs.writeFileSync(${JSON.stringify(started)}, 'started');
      process.on('SIGTERM', () => {
        fs.writeFileSync(${JSON.stringify(killed)}, 'killed');
        process.exit(0);
      });
      setInterval(() => {}, 1000);
    `,
    );
    writeFileSync(
      wrapper,
      `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)} "$@"\n`,
      { mode: 0o700 },
    );
    const env = {
      ...process.env,
      ACTOR_CRITIC_STATE_DIR: stateDir,
      CLAUDE_BIN: wrapper,
      HOME: dir,
    };
    const invokePrompt = (prompt, commandMode = false) =>
      spawnSync(process.execPath, [promptHook], {
        input: JSON.stringify({ session_id: "s1", cwd: dir, prompt }),
        encoding: "utf8",
        env: commandMode ? { ...env, ACTOR_CRITIC_COMMAND_MODE: "1" } : env,
      });
    assert.equal(invokePrompt("Controlled task").status, 0);

    const startedBarrier = new Promise((resolve, reject) => {
      const watcher = watch(dir, () => {
        try {
          if (readFileSync(started, "utf8") === "started") {
            watcher.close();
            resolve();
          }
        } catch {}
      });
      setTimeout(() => {
        watcher.close();
        reject(new Error("Critic child did not start"));
      }, 10000).unref();
    });
    const child = spawn(process.execPath, [stopHook], {
      cwd: dir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", () => {});
    child.stdin.end(
      JSON.stringify({ session_id: "s1", cwd: dir, last_assistant_message: "Actor output" }),
    );
    const closed = new Promise((resolve) => child.once("close", resolve));
    await startedBarrier;
    const disabled = invokePrompt("/actor-critic off", true);
    assert.equal(disabled.status, 0, disabled.stderr);
    const exitCode = await closed;
    assert.equal(exitCode, 0);
    assert.equal(Buffer.concat(stdout).toString(), "");
    assert.equal(readFileSync(killed, "utf8"), "killed");
    const files = (await import("node:fs/promises")).readdir(stateDir);
    const stateFile = join(
      stateDir,
      (await files).find((name) => name.endsWith(".json")),
    );
    const state = JSON.parse(readFileSync(stateFile, "utf8"));
    assert.equal(state.enabled, false);
    assert.equal(state.phase, "idle");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
