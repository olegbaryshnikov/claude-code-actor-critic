#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const output = process.env.ACTOR_CRITIC_HANDOFF_FILE;
if (!output) process.exit(2);
const server = createInterface({ input: process.stdin });
const tools = [
  {
    name: "submit_followup",
    description:
      "Send the next Actor instruction verbatim. Put optional review notes in review; review is user-only.",
    inputSchema: {
      type: "object",
      properties: { prompt: { type: "string" }, review: { type: "string" } },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "finish_task",
    description:
      "Finish after verifying the task. The summary is shown to the user, not the Actor.",
    inputSchema: {
      type: "object",
      properties: { summary: { type: "string" } },
      additionalProperties: false,
    },
  },
];

/** @param {unknown} id @param {unknown} result */
function send(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}

server.on("line", (line) => {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  if (request.method === "initialize") {
    send(request.id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "actor-critic-handoff", version: "1.0.0" },
    });
  } else if (request.method === "tools/list") {
    send(request.id, { tools });
  } else if (request.method === "tools/call") {
    const { name, arguments: args } = request.params ?? {};
    if (!tools.some((tool) => tool.name === name) || !args || typeof args !== "object") {
      send(request.id, { isError: true, content: [{ type: "text", text: "Invalid handoff." }] });
      return;
    }
    appendFileSync(output, `${JSON.stringify({ name, arguments: args })}\n`, { mode: 0o600 });
    send(request.id, { content: [{ type: "text", text: "Handoff recorded." }] });
  } else if (request.id !== undefined) {
    send(request.id, { error: { code: -32601, message: "Method not found" } });
  }
});
