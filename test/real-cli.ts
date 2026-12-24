/**
 * Runs the real Claude Code CLI with this plugin against a scripted local API.
 * No model is called: `CLAUDE_BIN=/path/to/claude npm run test:real-cli`
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("..", import.meta.url));
const CLAUDE = process.env["CLAUDE_BIN"] ?? "claude";
const ACTOR_MODEL = "claude-sonnet-4-5-20250929";
const CRITIC_MODEL = "claude-haiku-4-5-20251001";
const TIME_LIMIT_MS = 60_000;

type Reply = { readonly text: string } | { readonly tool: string; readonly input: object };
type Role = "actor" | "critic";

interface ApiRequest {
	readonly model: string;
	readonly messages: readonly { readonly role: string; readonly content: unknown }[];
	readonly tools?: readonly { readonly name: string }[];
}

interface Run {
	readonly result: string;
	readonly debug: string;
	readonly proof: string;
	/** The newest message of every request, by agent. */
	readonly seen: Readonly<Record<Role, readonly string[]>>;
}

const followup = (prompt: string, review: string): Reply => ({
	tool: "mcp__actor-critic__submit_followup",
	input: { prompt, review },
});
const finish = (summary: string): Reply => ({
	tool: "mcp__actor-critic__finish_task",
	input: { summary },
});

/** Answers one Messages API request with a stream that contains a single block. */
function stream(response: ServerResponse, reply: Reply, model: string): void {
	const isText = "text" in reply;
	const id = `toolu_${Math.random().toString(36).slice(2)}`;
	const block = isText
		? { type: "text", text: "" }
		: { type: "tool_use", id, name: reply.tool, input: {} };
	const delta = isText
		? { type: "text_delta", text: reply.text }
		: { type: "input_json_delta", partial_json: JSON.stringify(reply.input) };
	const usage = { input_tokens: 1, output_tokens: 1 };
	const message = {
		id: `msg_${id}`,
		type: "message",
		role: "assistant",
		model,
		content: [],
		usage,
	};
	const events = [
		{ type: "message_start", message },
		{ type: "content_block_start", index: 0, content_block: block },
		{ type: "content_block_delta", index: 0, delta },
		{ type: "content_block_stop", index: 0 },
		{ type: "message_delta", delta: { stop_reason: isText ? "end_turn" : "tool_use" }, usage },
		{ type: "message_stop" },
	];
	response.writeHead(200, { "content-type": "text/event-stream" });
	response.end(
		events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
	);
}

/** Most users: the plugin comes from a marketplace and they log in with a subscription. */
function installPlugin(home: string, env: NodeJS.ProcessEnv): void {
	const claudeAiOauth = {
		accessToken: "scripted",
		refreshToken: "scripted",
		expiresAt: Date.now() + 86_400_000,
		scopes: ["user:inference", "user:profile"],
		subscriptionType: "pro",
	};
	writeFileSync(join(home, ".claude", ".credentials.json"), JSON.stringify({ claudeAiOauth }));
	execFileSync(CLAUDE, ["plugin", "marketplace", "add", PLUGIN], { env, stdio: "ignore" });
	const name = "actor-critic@claude-code-actor-critic";
	execFileSync(CLAUDE, ["plugin", "install", name], { env, stdio: "ignore" });
}

async function run(
	setup: "installed" | "directory",
	config: Readonly<Record<string, unknown>>,
	script: Readonly<Record<Role, readonly Reply[]>>,
): Promise<Run> {
	const home = mkdtempSync(join(tmpdir(), "claude-real-cli-"));
	const project = join(home, "project");
	const seen: Record<Role, string[]> = { actor: [], critic: [] };
	const answer = async (request: IncomingMessage, response: ServerResponse) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) {
			chunks.push(chunk as Buffer);
		}
		const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ApiRequest;
		if (body.tools === undefined || body.tools.length === 0) {
			// Claude Code's own small requests, for example for a session title.
			stream(response, { text: "ok" }, body.model);
			return;
		}
		const role = body.model === CRITIC_MODEL ? "critic" : "actor";
		const reply = script[role][seen[role].length] ?? { text: "UNEXPECTED REQUEST" };
		seen[role].push(JSON.stringify(body.messages.at(-1)));
		stream(response, reply, body.model);
	};
	const server = createServer((request, response) => void answer(request, response));
	try {
		mkdirSync(project);
		mkdirSync(join(home, ".claude", "actor-critic"), { recursive: true });
		writeFileSync(join(project, "proof.txt"), "wrong\n");
		writeFileSync(join(project, "CLAUDE.md"), "PROJECT RULE: keep it short.\n");
		writeFileSync(
			join(home, ".claude", "actor-critic", "config.json"),
			JSON.stringify({ criticModel: CRITIC_MODEL, ...config }),
		);
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		const { port } = server.address() as AddressInfo;
		const { ANTHROPIC_API_KEY: _key, ...inherited } = process.env;
		const env: NodeJS.ProcessEnv = {
			...inherited,
			HOME: home,
			CLAUDE_BIN: CLAUDE,
			CLAUDE_CONFIG_DIR: join(home, ".claude"),
			ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
			CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
			...(setup === "directory" ? { ANTHROPIC_API_KEY: "scripted" } : {}),
		};
		if (setup === "installed") {
			installPlugin(home, env);
		}
		const child = spawn(
			CLAUDE,
			[
				...(setup === "directory" ? ["--plugin-dir", PLUGIN] : []),
				...["--model", ACTOR_MODEL, "--output-format", "json", "--allowedTools", "Read,Edit"],
				...["--debug-file", join(home, "debug.log"), "-p", "Fix proof.txt."],
			],
			{ cwd: project, env, stdio: ["ignore", "pipe", "inherit"], timeout: TIME_LIMIT_MS },
		);
		let stdout = "";
		child.stdout.on("data", (chunk) => {
			stdout += String(chunk);
		});
		const [code] = await once(child, "close");
		assert.equal(code, 0, stdout);
		return {
			result: (JSON.parse(stdout) as { result: string }).result,
			debug: readFileSync(join(home, "debug.log"), "utf8"),
			proof: readFileSync(join(project, "proof.txt"), "utf8"),
			seen,
		};
	} finally {
		server.close();
		rmSync(home, { recursive: true, force: true });
	}
}

const readProof: Reply = { tool: "Read", input: { file_path: "proof.txt" } };
const editProof: Reply = {
	tool: "Edit",
	input: { file_path: "proof.txt", old_string: "wrong", new_string: "right" },
};

const loop = await run(
	"installed",
	{ actorLanguage: "de", criticLanguage: "en", bilingual: true },
	{
		actor: [{ text: "First try." }, readProof, editProof, { text: "Second try." }],
		critic: [
			readProof,
			followup("Write right into proof.txt.", "PRIVATE NOTE"),
			{ text: "Sent." },
			readProof,
			finish("Checked proof.txt."),
			{ text: "Finished." },
		],
	},
);
assert.equal(loop.proof, "right\n");
assert.equal(loop.result, "Second try.");
assert.match(loop.seen.actor[0] ?? "", /Fix proof\.txt\./);
assert.match(
	loop.seen.actor[0] ?? "",
	/auf Deutsch \(German\) und .* ausschließlich auf English\./,
);
assert.match(loop.seen.actor[1] ?? "", /Write right into proof\.txt\./);
assert.doesNotMatch(loop.seen.actor.join("\n"), /PRIVATE NOTE/);
assert.match(loop.seen.critic[0] ?? "", /Fix proof\.txt\..*First try\..*only in Deutsch/s);
assert.match(loop.seen.critic[0] ?? "", /PROJECT RULE/);
assert.match(loop.seen.critic[3] ?? "", /Second try\./);
assert.doesNotMatch(loop.seen.critic[3] ?? "", /First try\./);
assert.match(loop.debug, /"systemMessage":"PRIVATE NOTE"/);
assert.match(loop.debug, /"systemMessage":"Checked proof\.txt\."/);

const planned = await run(
	"directory",
	{ criticFirst: true },
	{
		actor: [{ text: "Nothing changed." }],
		critic: [
			followup("Replace wrong with right in proof.txt.", ""),
			{ text: "Planned." },
			finish("Fine as it is."),
			{ text: "Finished." },
		],
	},
);
assert.match(planned.seen.critic[0] ?? "", /# User query\\nFix proof\.txt\./);
assert.match(planned.seen.actor[0] ?? "", /Replace wrong with right in proof\.txt\./);
assert.doesNotMatch(planned.seen.actor[0] ?? "", /Fix proof\.txt\./);
assert.equal(planned.seen.critic.length, 4);
console.log("real Claude Code CLI: loop, languages and criticFirst passed");
