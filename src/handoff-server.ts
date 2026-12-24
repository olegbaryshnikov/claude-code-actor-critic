/** MCP server with the Critic's two tools. It accepts one valid decision per review. */
import { createInterface } from "node:readline";
import { FINISH_TOOL, FOLLOWUP_TOOL, readDecision } from "./core/decision.ts";
import { isRecord } from "./core/settings.ts";

const TOOLS = [
	{
		name: FOLLOWUP_TOOL,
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
		name: FINISH_TOOL,
		description:
			"Submit the one decision for this review: finish after verifying the task. The summary is shown to the user, not the Actor. After success, end the review; do not call another decision tool.",
		inputSchema: {
			type: "object",
			properties: { summary: { type: "string" } },
			additionalProperties: false,
		},
	},
] as const;

let isDecided = false;

function callTool(params: unknown): { isError: boolean; text: string } {
	const name = isRecord(params) ? params["name"] : undefined;
	const args = isRecord(params) && isRecord(params["arguments"]) ? params["arguments"] : {};
	const tool = TOOLS.find((item) => item.name === name);
	if (tool === undefined) {
		return { isError: true, text: "Unknown tool." };
	}
	if (isDecided) {
		return { isError: true, text: "A decision was already accepted. End this review now." };
	}
	const isValid = Object.entries(args).every(
		([key, value]) => key in tool.inputSchema.properties && typeof value === "string",
	);
	const decision = readDecision(tool.name, args);
	if (!isValid || decision.kind === "failed") {
		return { isError: true, text: "Invalid arguments. Correct them and call the tool again." };
	}
	isDecided = true;
	return { isError: false, text: "Decision accepted. End this review now." };
}

function answer(method: unknown, params: unknown): Readonly<Record<string, unknown>> {
	switch (method) {
		case "initialize":
			return {
				result: {
					protocolVersion: "2024-11-05",
					capabilities: { tools: {} },
					serverInfo: { name: "actor-critic", version: "1.0.0" },
				},
			};
		case "tools/list":
			return { result: { tools: TOOLS } };
		case "tools/call": {
			const { isError, text } = callTool(params);
			return { result: { isError, content: [{ type: "text", text }] } };
		}
		default:
			return { error: { code: -32601, message: "Method not found" } };
	}
}

createInterface({ input: process.stdin }).on("line", (line) => {
	const request: unknown = JSON.parse(line);
	// Messages without an id are notifications and get no answer.
	if (isRecord(request) && request["id"] !== undefined) {
		const reply = {
			jsonrpc: "2.0",
			id: request["id"],
			...answer(request["method"], request["params"]),
		};
		process.stdout.write(`${JSON.stringify(reply)}\n`);
	}
});
