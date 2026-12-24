import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const hook = join(root, "scripts/stop.mjs");
const promptHook = join(root, "scripts/prompt.mjs");

test("Stop hook hands off verbatim follow-up and resumes Critic session to finish", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-test-"));
  try {
    const countFile = join(dir, "count");
    const promptFile = join(dir, "critic-prompts.jsonl");
    const argsFile = join(dir, "critic-args.jsonl");
    const fakeClaude = join(dir, "claude.cjs");
    writeFileSync(
      fakeClaude,
      `
      const fs = require('node:fs');
      const n = fs.existsSync(${JSON.stringify(countFile)}) ? Number(fs.readFileSync(${JSON.stringify(countFile)}, 'utf8')) + 1 : 1;
      fs.writeFileSync(${JSON.stringify(countFile)}, String(n));
      const args = process.argv.slice(2);
      fs.appendFileSync(${JSON.stringify(promptFile)}, JSON.stringify(args.at(-1)) + '\\n');
      fs.appendFileSync(${JSON.stringify(argsFile)}, JSON.stringify(args) + '\\n');
      if (n === 1) {
        if (args.includes('--resume')) process.exit(9);
        fs.appendFileSync(process.env.ACTOR_CRITIC_HANDOFF_FILE, JSON.stringify({name:'submit_followup',arguments:{prompt:'FIX_THIS exactly.',review:'Review private notes'}}) + '\\n');
      } else {
        if (args[args.indexOf('--resume') + 1] !== 'critic-session') process.exit(8);
        fs.appendFileSync(process.env.ACTOR_CRITIC_HANDOFF_FILE, JSON.stringify({name:'finish_task',arguments:{summary:'Verified.'}}) + '\\n');
      }
      console.log(JSON.stringify({session_id:'critic-session',result:'tool handoff recorded'}));
    `,
    );
    const env = {
      ...process.env,
      CLAUDE_BIN: process.execPath,
      ACTOR_CRITIC_STATE_DIR: join(dir, "state"),
      ACTOR_CRITIC_MAX_CRITIC_ROUNDS: "1",
      ACTOR_CRITIC_COMMAND_MODE: "1",
    };
    env.CLAUDE_BIN = `${process.execPath} ${fakeClaude}`;
    // Use a tiny executable wrapper so spawnSync can pass CLI arguments portably.
    const wrapper = join(dir, "claude");
    writeFileSync(
      wrapper,
      `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fakeClaude)} "$@"\n`,
      { mode: 0o700 },
    );
    env.CLAUDE_BIN = wrapper;
    const initial = spawnSync(process.execPath, [promptHook], {
      input: JSON.stringify({
        session_id: "actor-session",
        cwd: dir,
        prompt: "ORIGINAL_TASK_MUST_REACH_CRITIC",
      }),
      encoding: "utf8",
      env,
    });
    assert.equal(initial.status, 0, initial.stderr);
    for (const command of [
      "/actor-critic model test-model",
      "/actor-critic framing critique",
      "/actor-critic max 1",
    ]) {
      const update = spawnSync(process.execPath, [promptHook], {
        input: JSON.stringify({ session_id: "actor-session", cwd: dir, prompt: command }),
        encoding: "utf8",
        env,
      });
      assert.equal(update.status, 0, update.stderr);
    }
    const invoke = (last) =>
      spawnSync(process.execPath, [hook], {
        input: JSON.stringify({
          session_id: "actor-session",
          cwd: dir,
          last_assistant_message: last,
        }),
        encoding: "utf8",
        env,
      });
    const first = invoke("Actor output one");
    assert.equal(first.status, 0, first.stderr);
    assert.notEqual(first.stdout, "", first.stderr);
    assert.deepEqual(JSON.parse(first.stdout), {
      decision: "block",
      reason: "# Agent critique\nFIX_THIS exactly.",
      systemMessage: "Review private notes",
    });
    const criticPromptsRaw = readFileSync(promptFile, "utf8");
    const criticPrompts = criticPromptsRaw
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.match(criticPrompts[0], /ORIGINAL_TASK_MUST_REACH_CRITIC/);
    const childArgs = readFileSync(argsFile, "utf8").trim().split("\n").map(JSON.parse);
    assert.ok(childArgs[0].includes("test-model"));
    const second = invoke("Actor output two");
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(JSON.parse(second.stdout), {
      systemMessage: "Verified.",
    });
    assert.equal(readFileSync(countFile, "utf8"), "2");
    const nextTask = spawnSync(process.execPath, [promptHook], {
      input: JSON.stringify({ session_id: "actor-session", cwd: dir, prompt: "NEW_TASK_ONLY" }),
      encoding: "utf8",
      env,
    });
    assert.equal(nextTask.status, 0, nextTask.stderr);
    const third = invoke("Actor output for a different task");
    assert.equal(third.status, 0, third.stderr);
    assert.deepEqual(JSON.parse(third.stdout), { systemMessage: "Verified." });
    const allPrompts = readFileSync(promptFile, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.match(allPrompts[2], /CURRENT_TASK:\nNEW_TASK_ONLY/);
    assert.doesNotMatch(allPrompts[2], /You are in the same working dir\./);
    const allArgs = readFileSync(argsFile, "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(allArgs.length, 3);
    assert.ok(allArgs[2].includes("--resume") && allArgs[2].includes("critic-session"));
    assert.doesNotMatch(allPrompts[2], /ORIGINAL_TASK_MUST_REACH_CRITIC/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
