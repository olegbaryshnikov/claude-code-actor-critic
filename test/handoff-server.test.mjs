import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const server = fileURLToPath(new URL("../scripts/handoff-server.mjs", import.meta.url));

function runServer(calls) {
  const dir = mkdtempSync(join(tmpdir(), "actor-handoff-"));
  const target = join(dir, "handoff.jsonl");
  const requests = [
    { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    ...calls.map(({ name, arguments: args }, index) => ({
      jsonrpc: "2.0",
      id: index + 2,
      method: "tools/call",
      params: { name, arguments: args },
    })),
  ];
  const result = spawnSync(process.execPath, [server], {
    input: `${requests.map((request) => JSON.stringify(request)).join("\n")}\n`,
    encoding: "utf8",
    env: { ...process.env, ACTOR_CRITIC_HANDOFF_FILE: target },
  });
  assert.equal(result.status, 0, result.stderr);
  const replies = result.stdout.trim().split("\n").map(JSON.parse);
  const recorded = existsSync(target)
    ? readFileSync(target, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
    : [];
  rmSync(dir, { recursive: true, force: true });
  return { tools: replies[0].result.tools, replies: replies.slice(1), recorded };
}

const followup = { name: "submit_followup", arguments: { prompt: "Do this", review: "PRIVATE" } };
const finish = { name: "finish_task", arguments: { summary: "Verified" } };

for (const [name, calls, accepted] of [
  ["submit_followup then finish_task", [followup, finish], followup],
  ["finish_task then submit_followup", [finish, followup], finish],
  ["repeated submit_followup", [followup, followup], followup],
  ["repeated finish_task", [finish, finish], finish],
]) {
  test(`${name}: accepts one decision and rejects the next`, () => {
    const { replies, recorded } = runServer(calls);
    assert.equal(replies[0].result.isError, undefined);
    assert.equal(replies[0].result.content[0].text, "Decision accepted. End this review now.");
    assert.equal(replies[1].result.isError, true);
    assert.match(replies[1].result.content[0].text, /already accepted/);
    assert.deepEqual(recorded, [accepted]);
  });
}

test("concurrent decision requests are serialized to one accepted decision", () => {
  const { replies, recorded } = runServer([followup, finish]);
  assert.deepEqual(
    replies.map((reply) => reply.result.isError === true),
    [false, true],
  );
  assert.equal(recorded.length, 1);
});

test("a later invalid decision is rejected without changing the accepted handoff", () => {
  const { replies, recorded } = runServer([
    followup,
    { name: "finish_task", arguments: { summary: 3 } },
  ]);
  assert.equal(replies[1].result.isError, true);
  assert.match(replies[1].result.content[0].text, /already accepted/);
  assert.deepEqual(recorded, [followup]);
});

test("invalid decision does not consume the slot before a valid call", () => {
  const { replies, recorded } = runServer([
    { name: "submit_followup", arguments: { prompt: 7 } },
    followup,
  ]);
  assert.equal(replies[0].result.isError, true);
  assert.equal(replies[1].result.isError, undefined);
  assert.deepEqual(recorded, [followup]);
});

test("a fresh review server accepts its own decision", () => {
  assert.deepEqual(runServer([finish]).recorded, [finish]);
  assert.deepEqual(runServer([followup]).recorded, [followup]);
});

test("tool list instructs the Critic to submit only one terminal decision", () => {
  const { tools } = runServer([]);
  for (const tool of tools) {
    assert.match(tool.description, /one decision/);
    assert.match(tool.description, /end the review/);
  }
});

test("follow-up preserves exact prompt and private review content", () => {
  const call = {
    name: "submit_followup",
    arguments: { prompt: "  inspect this\nfix it exactly.  ", review: "PRIVATE" },
  };
  const { recorded } = runServer([call]);
  assert.deepEqual(recorded, [call]);
  assert.equal(recorded[0].arguments.prompt, call.arguments.prompt);
  assert.equal(recorded[0].arguments.review, "PRIVATE");
});
