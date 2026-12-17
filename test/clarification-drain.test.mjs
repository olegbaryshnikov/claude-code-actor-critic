import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

test("a clarification arriving during review is drained before a decision is returned", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-drain-"));
  try {
    const fake = join(dir, "fake.cjs");
    const wrapper = join(dir, "claude");
    const count = join(dir, "count");
    const prompts = join(dir, "prompts.jsonl");
    writeFileSync(
      fake,
      `
      const fs = require('node:fs');
      const { spawnSync } = require('node:child_process');
      const n = fs.existsSync(${JSON.stringify(count)}) ? Number(fs.readFileSync(${JSON.stringify(count)}, 'utf8')) + 1 : 1;
      fs.writeFileSync(${JSON.stringify(count)}, String(n));
      const args = process.argv.slice(2);
      fs.appendFileSync(${JSON.stringify(prompts)}, JSON.stringify(args.at(-1)) + '\\n');
      if (n === 1) {
        const env = { ...process.env };
        delete env.ACTOR_CRITIC_CHILD;
        spawnSync(process.execPath, [${JSON.stringify(join(root, "scripts/prompt.mjs"))}], {
          input: JSON.stringify({ session_id: 'actor-session', cwd: process.cwd(), prompt: 'LATE_CLARIFICATION_EXACT' }),
          env,
        });
      } else if (args[args.indexOf('--resume') + 1] !== 'critic-session') process.exit(8);
      fs.appendFileSync(process.env.ACTOR_CRITIC_HANDOFF_FILE, JSON.stringify({name:'finish_task',arguments:{summary:'Verified.'}}) + '\\n');
      console.log(JSON.stringify({session_id:'critic-session',result:'handoff'}));
    `,
    );
    writeFileSync(
      wrapper,
      `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)} "$@"\n`,
      { mode: 0o700 },
    );
    const env = {
      ...process.env,
      CLAUDE_BIN: wrapper,
      ACTOR_CRITIC_STATE_DIR: join(dir, "state"),
      ACTOR_CRITIC_COMMAND_MODE: "1",
      HOME: dir,
    };
    const start = spawnSync(process.execPath, [join(root, "scripts/prompt.mjs")], {
      input: JSON.stringify({ session_id: "actor-session", cwd: dir, prompt: "ORIGINAL_TASK" }),
      env,
      encoding: "utf8",
    });
    assert.equal(start.status, 0, start.stderr);
    const stop = spawnSync(process.execPath, [join(root, "scripts/stop.mjs")], {
      input: JSON.stringify({
        session_id: "actor-session",
        cwd: dir,
        last_assistant_message: "Actor result",
      }),
      env,
      encoding: "utf8",
    });
    assert.equal(stop.status, 0, stop.stderr);
    assert.deepEqual(JSON.parse(stop.stdout), { systemMessage: "Verified." });
    assert.equal(readFileSync(count, "utf8"), "2");
    const seen = readFileSync(prompts, "utf8").trim().split("\n").map(JSON.parse);
    assert.match(seen[0], /ORIGINAL_TASK/);
    assert.match(seen[1], /LATE_CLARIFICATION_EXACT/);
    assert.doesNotMatch(seen[1], /ORIGINAL_TASK/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
