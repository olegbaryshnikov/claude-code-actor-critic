#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const output = process.env.ACTOR_CRITIC_HANDOFF_FILE;
if (!output) process.exit(2);

const tools = [
  {
    name: "submit_followup",
    description:
      "Submit the one decision for this review: send the next Actor instruction verbatim and put optional user-only review notes in review. After success, end the review; do not call another decision tool.",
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
      "Submit the one decision for this review: finish after verifying the task. The summary is shown to the user, not the Actor. After success, end the review; do not call another decision tool.",
    inputSchema: {
      type: "object",
      properties: { summary: { type: "string" } },
      additionalProperties: false,
    },
  },
];

let decisionAccepted = false;
const server = createInterface({ input: process.stdin });

/** @param {unknown} id @param {unknown} result */
function send(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}

/** @param {unknown} name @param {unknown} args */
function validateDecision(name, args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return false;
  const values = /** @type {Record<string, unknown>} */ (args);
  const keys = Object.keys(values);
  if (name === "submit_followup")
    return (
      typeof values.prompt === "string" &&
      keys.every((key) => key === "prompt" || key === "review") &&
      (values.review === undefined || typeof values.review === "string")
    );
  if (name === "finish_task")
    return (
      keys.every((key) => key === "summary") &&
      (values.summary === undefined || typeof values.summary === "string")
    );
  return false;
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
    if (!tools.some((tool) => tool.name === name)) {
      send(request.id, { isError: true, content: [{ type: "text", text: "Invalid handoff." }] });
      return;
    }
    if (decisionAccepted) {
      send(request.id, {
        isError: true,
        content: [{ type: "text", text: "A decision was already accepted. End this review now." }],
      });
      return;
    }
    if (!validateDecision(name, args)) {
      send(request.id, { isError: true, content: [{ type: "text", text: "Invalid handoff." }] });
      return;
    }
    appendFileSync(output, `${JSON.stringify({ name, arguments: args })}\n`, { mode: 0o600 });
    decisionAccepted = true;
    send(request.id, {
      content: [{ type: "text", text: "Decision accepted. End this review now." }],
    });
  } else if (request.id !== undefined) {
    send(request.id, { error: { code: -32601, message: "Method not found" } });
  }
});
