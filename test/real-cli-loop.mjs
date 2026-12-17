import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.cwd();
const claude = process.env.CLAUDE_BIN ?? "/home/user/.claude-cli-bin/node_modules/.bin/claude";
const workspace = mkdtempSync(join(tmpdir(), "actor-critic-real-cli-"));
const project = join(workspace, "target-project");
const home = join(workspace, "home");
mkdirSync(project);
mkdirSync(join(home, ".claude", "actor-critic"), { recursive: true });
writeFileSync(join(project, "proof.txt"), "SCRIPTED_FILE_CONTENT\n");
writeFileSync(
  join(home, ".claude", "actor-critic", "config.json"),
  JSON.stringify({ criticModel: "claude-haiku-4-5-20251001", maxIterations: 4 }),
);
writeFileSync(
  join(workspace, "settings.json"),
  JSON.stringify({ permissions: { allow: ["Read", "Edit"] } }),
);

let apiCalls = 0;
let criticHandoffs = 0;
let actorTurns = 0;
let actorEdits = 0;
let toolId = 0;
const requests = [];
const responses = new Map();
function sendResponse(req, res, response, stream) {
  const output = JSON.stringify(response);
  if (stream || req.headers.accept?.includes("text/event-stream")) {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send("message_start", {
      type: "message_start",
      message: {
        id: response.id,
        type: "message",
        role: "assistant",
        model: response.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 3, output_tokens: 0 },
      },
    });
    for (const [index, block] of response.content.entries()) {
      send("content_block_start", {
        type: "content_block_start",
        index,
        content_block:
          block.type === "text"
            ? { type: "text", text: "" }
            : { type: "tool_use", id: block.id, name: block.name, input: {} },
      });
      const delta =
        block.type === "text"
          ? { type: "text_delta", text: block.text }
          : { type: "input_json_delta", partial_json: JSON.stringify(block.input) };
      send("content_block_delta", { type: "content_block_delta", index, delta });
      send("content_block_stop", { type: "content_block_stop", index });
    }
    send("message_delta", {
      type: "message_delta",
      delta: { stop_reason: response.stop_reason, stop_sequence: null },
      usage: { output_tokens: 5 },
    });
    send("message_stop", { type: "message_stop" });
    res.end();
  } else {
    res.writeHead(200, {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(output),
    });
    res.end(output);
  }
}
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const key = JSON.stringify([
    body.model,
    body.messages,
    (body.tools ?? []).map((tool) => tool.name),
  ]);
  if (responses.has(key)) return sendResponse(req, res, responses.get(key), body.stream === true);
  if (apiCalls >= 24) {
    res.writeHead(429).end("scripted request cap reached");
    return;
  }
  apiCalls += 1;
  const names = (body.tools ?? []).map((tool) => tool.name);
  requests.push({
    model: body.model,
    messages: JSON.stringify(body.messages ?? []).slice(-12000),
    tools: names,
  });
  const followupTool = names.find((name) => name.includes("submit_followup"));
  const finishTool = names.find((name) => name.includes("finish_task"));
  const messages = body.messages ?? [];
  const latest = messages.at(-1);
  const justUsedTool =
    latest?.role === "user" &&
    Array.isArray(latest.content) &&
    latest.content.some((block) => block.type === "tool_result");
  const previousTool = [...messages]
    .reverse()
    .find((message) => message.role === "assistant" && Array.isArray(message.content))
    ?.content.findLast((block) => block.type === "tool_use")?.name;
  let content;
  let stopReason;
  if (followupTool || finishTool) {
    if (justUsedTool && previousTool?.startsWith("mcp__actor-critic__")) {
      content = [{ type: "text", text: "Handoff complete." }];
      stopReason = "end_turn";
    } else if (justUsedTool && previousTool === "Read") {
      const tool = criticHandoffs++ === 0 ? followupTool : finishTool;
      const input = tool.includes("submit_followup")
        ? {
            prompt: "Repair the checked file exactly:\nline one\nline two",
            review: "PRIVATE_REVIEW_NOTE",
          }
        : { summary: "Verified the repair and file contents." };
      content = [{ type: "tool_use", id: `toolu_${++toolId}`, name: tool, input }];
      stopReason = "tool_use";
    } else if (!justUsedTool && names.includes("Read")) {
      content = [
        {
          type: "tool_use",
          id: `toolu_${++toolId}`,
          name: "Read",
          input: { file_path: join(project, "proof.txt") },
        },
      ];
      stopReason = "tool_use";
    } else {
      res
        .writeHead(500)
        .end(JSON.stringify({ error: { message: "Unexpected Critic request boundary" } }));
      return;
    }
  } else {
    const joined = JSON.stringify(messages);
    if (joined.includes("Repair the checked file exactly")) {
      if (justUsedTool && previousTool === "Edit") {
        content = [{ type: "text", text: "Actor repaired result" }];
        stopReason = "end_turn";
      } else if (justUsedTool && previousTool === "Read") {
        actorEdits += 1;
        content = [
          {
            type: "tool_use",
            id: `toolu_${++toolId}`,
            name: "Edit",
            input: {
              file_path: join(project, "proof.txt"),
              old_string: "SCRIPTED_FILE_CONTENT",
              new_string: "line one\nline two",
            },
          },
        ];
        stopReason = "tool_use";
      } else {
        actorTurns += 1;
        content = [
          {
            type: "tool_use",
            id: `toolu_${++toolId}`,
            name: "Read",
            input: { file_path: join(project, "proof.txt") },
          },
        ];
        stopReason = "tool_use";
      }
    } else {
      actorTurns += 1;
      content = [{ type: "text", text: "Actor first result" }];
      stopReason = "end_turn";
    }
  }
  const response = {
    id: `msg_${apiCalls}`,
    type: "message",
    role: "assistant",
    model: body.model,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 3, output_tokens: 5 },
  };
  responses.set(key, response);
  sendResponse(req, res, response, body.stream === true);
});

const proc = (args, env, cwd) =>
  new Promise((resolve, reject) => {
    const child = spawn(claude, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    const timeout = setTimeout(() => process.kill(-child.pid, "SIGKILL"), 60_000);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (data) => (stdout += data));
    child.stderr.setEncoding("utf8").on("data", (data) => (stderr += data));
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end("Inspect proof.txt, then complete the task.");
  });

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const env = {
    ...process.env,
    HOME: home,
    CLAUDE_BIN: claude,
    CLAUDE_CONFIG_DIR: join(home, ".claude"),
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
    ANTHROPIC_API_KEY: "scripted-local-token",
    ANTHROPIC_AUTH_TOKEN: "scripted-local-token",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    ACTOR_CRITIC_STATE_DIR: join(workspace, "state"),
  };
  const result = await proc(
    [
      "--plugin-dir",
      root,
      "--settings",
      join(workspace, "settings.json"),
      "--model",
      "claude-sonnet-4-5-20250929",
      "--output-format",
      "json",
      "--debug-file",
      join(workspace, "debug.log"),
      "-p",
    ],
    env,
    project,
  );
  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    criticHandoffs,
    2,
    `Critic handoffs=${criticHandoffs}; stdout=${result.stdout}; stderr=${result.stderr}`,
  );
  assert.ok(apiCalls >= 6, `API calls=${apiCalls}`);
  assert.ok(requests.some((body) => body.model === "claude-haiku-4-5-20251001"));
  const actorRequests = requests.filter(
    (request) => request.model === "claude-sonnet-4-5-20250929",
  );
  const criticRequests = requests.filter(
    (request) => request.model === "claude-haiku-4-5-20251001",
  );
  assert.ok(criticRequests.some((request) => request.messages.includes("Inspect proof.txt")));
  assert.ok(criticRequests.some((request) => request.messages.includes("SCRIPTED_FILE_CONTENT")));
  assert.ok(
    actorRequests.some((request) => request.messages.includes("Repair the checked file exactly")),
  );
  assert.equal(actorTurns, 2);
  assert.equal(actorEdits, 1);
  assert.ok(criticRequests.some((request) => request.messages.includes("CRITIC_PASS_2")));
  assert.ok(criticRequests.some((request) => request.messages.includes("PRIVATE_REVIEW_NOTE")));
  assert.equal(readFileSync(join(project, "proof.txt"), "utf8"), "line one\nline two\n");
  const debug = readFileSync(join(workspace, "debug.log"), "utf8");
  assert.ok(debug.includes('"systemMessage":"Verified the repair and file contents."'));
  assert.doesNotMatch(
    actorRequests.map((request) => request.messages).join("\\n"),
    /PRIVATE_REVIEW_NOTE/,
  );
  assert.match(result.stdout, /Actor repaired result/);
  console.log(
    JSON.stringify({ hostCli: claude, actorTurns, criticHandoffs, apiCalls, result: "PASS" }),
  );
} catch (error) {
  console.error(
    JSON.stringify({
      apiCalls,
      actorTurns,
      criticHandoffs,
      requests: requests.map(({ model, tools, messages }) => ({
        model,
        tools,
        messages: messages.slice(-600),
      })),
    }),
  );
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
} finally {
  server.close();
  rmSync(workspace, { recursive: true, force: true });
}
