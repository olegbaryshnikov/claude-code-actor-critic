import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const hook = join(root, "scripts/stop.mjs");

test("Stop hook hands off verbatim follow-up and resumes Critic session to finish", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-critic-test-"));
  try {
    const countFile = join(dir, "count");
    const fakeClaude = join(dir, "claude.cjs");
    writeFileSync(fakeClaude, `const fs=require('node:fs');\nconst p=${JSON.stringify(countFile)};\nconst n=fs.existsSync(p)?Number(fs.readFileSync(p,'utf8'))+1:1;fs.writeFileSync(p,String(n));\nconst args=process.argv.slice(2);\nif(n===1){if(args.includes('--resume'))process.exit(9);console.log(JSON.stringify({session_id:'critic-session',result:'Review private notes\\nDECISION:FOLLOWUP:FIX_THIS exactly.'}));}\nelse{if(args[args.indexOf('--resume')+1]!=='critic-session')process.exit(8);console.log(JSON.stringify({session_id:'critic-session',result:'DECISION:FINISH:Verified.'}));}\n`);
    const env = { ...process.env, CLAUDE_BIN: process.execPath, ACTOR_CRITIC_STATE_DIR: join(dir, "state"), ACTOR_CRITIC_MAX_ITERATIONS: "4" };
    env.CLAUDE_BIN = `${process.execPath} ${fakeClaude}`;
    // Use a tiny executable wrapper so spawnSync can pass CLI arguments portably.
    const wrapper = join(dir, "claude");
    writeFileSync(wrapper, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fakeClaude)} "$@"\n`, { mode: 0o700 });
    env.CLAUDE_BIN = wrapper;
    const invoke = (last) => spawnSync(process.execPath, [hook], {
      input: JSON.stringify({ session_id: "actor-session", cwd: dir, last_assistant_message: last }),
      encoding: "utf8", env,
    });
    const first = invoke("Actor output one");
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(JSON.parse(first.stdout), { decision: "block", reason: "FIX_THIS exactly." });
    const second = invoke("Actor output two");
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(JSON.parse(second.stdout), { systemMessage: "[actor-critic] Critic verified completion: Verified." });
    assert.equal(readFileSync(countFile, "utf8"), "2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
