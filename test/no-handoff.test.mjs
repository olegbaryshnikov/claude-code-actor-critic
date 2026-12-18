import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const stopHook = join(root, "scripts/stop.mjs");
const promptHook = join(root, "scripts/prompt.mjs");

function runWithoutValidHandoff(mode) {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-no-handoff-"));
  const stateDir = join(dir, "state");
  const fake = join(dir, "critic.cjs");
  const wrapper = join(dir, "claude");
  const action = {
    missing: "",
    malformed: "fs.writeFileSync(process.env.ACTOR_CRITIC_HANDOFF_FILE, '{\\\"name\\\":\\n');",
    unreadable: "fs.mkdirSync(process.env.ACTOR_CRITIC_HANDOFF_FILE);",
    multiple:
      "fs.writeFileSync(process.env.ACTOR_CRITIC_HANDOFF_FILE, [JSON.stringify({name:'finish_task',arguments:{summary:'One'}}), JSON.stringify({name:'finish_task',arguments:{summary:'Two'}})].join(String.fromCharCode(10)) + String.fromCharCode(10));",
  }[mode];
  writeFileSync(
    fake,
    `const fs = require('node:fs'); ${action}\nconsole.log(JSON.stringify({ session_id: 'critic-session', result: 'plain text' }));\n`,
  );
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)}\n`,
    { mode: 0o700 },
  );
  const env = {
    ...process.env,
    ACTOR_CRITIC_STATE_DIR: stateDir,
    CLAUDE_BIN: wrapper,
    HOME: dir,
  };
  const invoke = (script, input) =>
    spawnSync(process.execPath, [script], {
      input: JSON.stringify(input),
      encoding: "utf8",
      env,
    });
  const actorSession = `session-${mode}`;
  const initial = invoke(promptHook, {
    session_id: actorSession,
    cwd: dir,
    prompt: "Original task",
  });
  assert.equal(initial.status, 0, initial.stderr);
  const stopped = invoke(stopHook, {
    session_id: actorSession,
    cwd: dir,
    last_assistant_message: "Actor output",
  });
  const stateFile = readdirSync(stateDir).find((name) => name.endsWith(".json"));
  const state = JSON.parse(readFileSync(join(stateDir, stateFile), "utf8"));
  return { dir, stopped, state };
}

test("missing handoff file is zero calls, fails open, and leaves task unfinished", () => {
  const result = runWithoutValidHandoff("missing");
  try {
    assert.equal(result.stopped.status, 0);
    assert.equal(result.stopped.stdout, "");
    assert.match(result.stopped.stderr, /Critic must call exactly one handoff tool; got 0/);
    assert.notEqual(result.state.lastOutcome, "finished");
    assert.notEqual(result.state.phase, "finished");
  } finally {
    rmSync(result.dir, { recursive: true, force: true });
  }
});

test("malformed handoff JSON is not reported as zero calls", () => {
  const result = runWithoutValidHandoff("malformed");
  try {
    assert.equal(result.stopped.status, 0);
    assert.equal(result.stopped.stdout, "");
    assert.match(result.stopped.stderr, /SyntaxError|JSON|position|Unexpected/);
    assert.doesNotMatch(result.stopped.stderr, /Critic must call exactly one handoff tool; got 0/);
  } finally {
    rmSync(result.dir, { recursive: true, force: true });
  }
});

test("Stop rejects a genuinely malformed multi-decision handoff", () => {
  const result = runWithoutValidHandoff("multiple");
  try {
    assert.equal(result.stopped.status, 0);
    assert.equal(result.stopped.stdout, "");
    assert.match(result.stopped.stderr, /Critic must call exactly one handoff tool; got 2/);
    assert.notEqual(result.state.lastOutcome, "finished");
  } finally {
    rmSync(result.dir, { recursive: true, force: true });
  }
});

test("handoff read errors other than ENOENT remain distinguishable", () => {
  const result = runWithoutValidHandoff("unreadable");
  try {
    assert.equal(result.stopped.status, 0);
    assert.equal(result.stopped.stdout, "");
    assert.match(result.stopped.stderr, /EISDIR/);
    assert.doesNotMatch(result.stopped.stderr, /Critic must call exactly one handoff tool; got 0/);
  } finally {
    rmSync(result.dir, { recursive: true, force: true });
  }
});
