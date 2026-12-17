import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const server = fileURLToPath(new URL("../scripts/handoff-server.mjs", import.meta.url));

test("structured handoff preserves exact multiline prompt and separates review", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-handoff-"));
  const target = join(dir, "handoff.jsonl");
  const prompt = "  inspect this\nfix it exactly.  ";
  try {
    const requests = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "submit_followup", arguments: { prompt, review: "PRIVATE" } },
      },
    ];
    const result = spawnSync(process.execPath, [server], {
      input: `${requests.map((request) => JSON.stringify(request)).join("\n")}\n`,
      encoding: "utf8",
      env: { ...process.env, ACTOR_CRITIC_HANDOFF_FILE: target },
    });
    assert.equal(result.status, 0, result.stderr);
    const replies = result.stdout.trim().split("\n").map(JSON.parse);
    assert.equal(replies[0].result.serverInfo.name, "actor-critic-handoff");
    assert.deepEqual(
      replies[1].result.tools.map((tool) => tool.name),
      ["submit_followup", "finish_task"],
    );
    const recorded = JSON.parse(readFileSync(target, "utf8"));
    assert.equal(recorded.arguments.prompt, prompt);
    assert.equal(recorded.arguments.review, "PRIVATE");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
