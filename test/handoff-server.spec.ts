import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../src/handoff-server.ts", import.meta.url));

/** Sends tool calls to one server and returns whether each was accepted. */
function call(...calls: readonly (readonly [string, unknown])[]): boolean[] {
	const input = calls
		.map(([name, args], id) => ({ id, method: "tools/call", params: { name, arguments: args } }))
		.map((request) => `${JSON.stringify(request)}\n`)
		.join("");
	const { stdout } = spawnSync(process.execPath, [SERVER], { input, encoding: "utf8" });
	return stdout
		.trim()
		.split("\n")
		.map((line) => !(JSON.parse(line) as { result: { isError: boolean } }).result.isError);
}

it("accepts exactly one decision", () => {
	assert.deepEqual(call(["finish_task", {}], ["submit_followup", { prompt: "Fix." }]), [
		true,
		false,
	]);
});

it("lets the Critic correct an invalid call", () => {
	const attempts = call(
		["submit_followup", {}],
		["submit_followup", { prompt: "  " }],
		["submit_followup", { prompt: "Fix.", extra: "x" }],
		["finish_task", { summary: 1 }],
		["unknown", {}],
		["submit_followup", { prompt: "Fix.", review: "Notes" }],
	);
	assert.deepEqual(attempts, [false, false, false, false, false, true]);
});

it("speaks MCP and does not answer notifications", () => {
	const input = [
		{ id: 1, method: "initialize" },
		{ method: "notifications/initialized" },
		{ id: 2, method: "tools/list" },
		{ id: 3, method: "nope" },
	]
		.map((request) => `${JSON.stringify(request)}\n`)
		.join("");
	const { stdout } = spawnSync(process.execPath, [SERVER], { input, encoding: "utf8" });
	const [start, list, unknown] = stdout.trim().split("\n");
	assert.match(start ?? "", /"protocolVersion"/);
	assert.match(list ?? "", /"submit_followup".*"finish_task"/);
	assert.match(unknown ?? "", /"code":-32601/);
});
