import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { CRITIC_TOOLS, type Settings } from "./config.ts";
import {
	type Decision,
	decide,
	FINISH_TOOL,
	FOLLOWUP_TOOL,
	failed,
	messageOf,
	readDecision,
} from "./core/decision.ts";
import { type Feed, formatDuration } from "./core/feed.ts";
import { isRecord } from "./core/settings.ts";

const TOOL_PREFIX = "mcp__actor-critic__";
const HANDOFF_TOOLS = [FOLLOWUP_TOOL, FINISH_TOOL].map((name) => `${TOOL_PREFIX}${name}`);
const STDERR_LENGTH = 1000;
const KILL_AFTER_MS = 2000;

export interface CriticRequest {
	readonly prompt: string;
	readonly cwd: string;
	/** The Critic session to continue; "" starts a new one. */
	readonly session: string;
	readonly settings: Settings;
	readonly feed: Feed;
	readonly signal: AbortSignal;
}

export interface CriticResult {
	readonly decision: Decision;
	readonly session: string;
}

function claudeArguments({ prompt, session, settings }: CriticRequest): string[] {
	const server = fileURLToPath(new URL("./handoff-server.ts", import.meta.url));
	const mcpServers = { "actor-critic": { command: process.execPath, args: [server] } };
	const tools = [...new Set(settings.criticTools.map((name) => CRITIC_TOOLS[name] ?? name))];
	return [
		"-p",
		// A normal session with the user's login and the project's instructions, but without hooks
		// (this plugin included) and MCP servers. `--bare` would ignore subscription logins.
		...["--settings", JSON.stringify({ disableAllHooks: true })],
		"--strict-mcp-config",
		...["--mcp-config", JSON.stringify({ mcpServers })],
		...["--output-format", "stream-json", "--verbose"],
		...["--tools", tools.join(",")],
		...["--allowedTools", [...tools, ...HANDOFF_TOOLS].join(",")],
		...(settings.criticModel === undefined ? [] : ["--model", settings.criticModel]),
		...(settings.criticThinking === undefined ? [] : ["--effort", settings.criticThinking]),
		...(session === "" ? [] : ["--resume", session]),
		"--",
		prompt,
	];
}

type Event = Readonly<Record<string, unknown>>;

/** `claude -p` prints one JSON object per line. Anything else is ignored, not fatal. */
function parseEvent(line: string): Event | undefined {
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch {
		return undefined;
	}
	return isRecord(value) ? value : undefined;
}

function textOf(value: unknown): string {
	return typeof value === "string" ? value : "";
}

/** Follows the JSON events of `claude -p` and collects the Critic's decision. */
class Turn {
	session: string;
	readonly #feed: Feed;
	readonly #handoffs = new Map<string, Decision>();
	readonly #decisions: Decision[] = [];
	#text = "";
	/** Set when Claude Code itself reports that the run failed. */
	#error = "";

	constructor(session: string, feed: Feed) {
		this.session = session;
		this.#feed = feed;
	}

	decide(exitCode: number | null, stderr: string): Decision {
		if (this.#error !== "") {
			return failed(this.#error);
		}
		return exitCode === 0
			? decide(this.#decisions, this.#text)
			: failed(`Critic exited with code ${exitCode}: ${stderr.trim()}`);
	}

	read(line: string): void {
		const event = parseEvent(line);
		if (event === undefined) {
			return;
		}
		if (typeof event["session_id"] === "string") {
			this.session = event["session_id"];
		}
		if (event["type"] === "assistant" || event["type"] === "user") {
			const message = isRecord(event["message"]) ? event["message"] : {};
			const content: unknown = message["content"];
			for (const block of Array.isArray(content) ? content : []) {
				this.#readBlock(block);
			}
		} else if (event["subtype"] === "api_retry") {
			const wait = formatDuration(Number(event["retry_delay_ms"]));
			this.#feed.notice(`${textOf(event["error"])} (retry ${String(event["attempt"])} in ${wait})`);
		} else if (event["type"] === "result" && event["is_error"] === true) {
			const result = textOf(event["result"]);
			const errors = Array.isArray(event["errors"])
				? event["errors"]
						.map(textOf)
						.filter((item) => item !== "")
						.join("; ")
				: "";
			this.#error = result || errors || "Claude Code reported an error";
		}
	}

	#readBlock(block: unknown): void {
		if (!isRecord(block)) {
			return;
		}
		if (block["type"] === "text") {
			this.#text = textOf(block["text"]);
			// After its decision the Critic only confirms that it is done.
			if (this.#decisions.length === 0) {
				this.#feed.text(this.#text);
			}
		} else if (block["type"] === "tool_use") {
			const id = textOf(block["id"]);
			const name = textOf(block["name"]);
			if (HANDOFF_TOOLS.includes(name)) {
				const args = isRecord(block["input"]) ? block["input"] : {};
				this.#handoffs.set(id, readDecision(name.slice(TOOL_PREFIX.length), args));
			} else {
				this.#feed.toolStarted(id, name, block["input"]);
			}
		} else if (block["type"] === "tool_result") {
			const id = textOf(block["tool_use_id"]);
			const isError = block["is_error"] === true;
			const decision = this.#handoffs.get(id);
			if (decision === undefined) {
				this.#feed.toolEnded(id, isError);
			} else if (!isError) {
				this.#decisions.push(decision);
			}
		}
	}
}

/** One Critic turn: a separate `claude -p` process with its own persistent session. */
export async function runCritic(request: CriticRequest): Promise<CriticResult> {
	const { cwd, feed, session, signal } = request;
	const { CLAUDE_PLUGIN_ROOT: _root, ...env } = process.env;
	const turn = new Turn(session, feed);
	try {
		const child = spawn(process.env["CLAUDE_BIN"] ?? "claude", claudeArguments(request), {
			cwd,
			env: { ...env, ACTOR_CRITIC_CHILD: "1" },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const stop = () => {
			child.kill("SIGTERM");
			setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS).unref();
		};
		signal.addEventListener("abort", stop, { once: true });
		let stderr = "";
		child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
			stderr = (stderr + chunk).slice(-STDERR_LENGTH);
		});
		createInterface({ input: child.stdout }).on("line", (line) => turn.read(line));
		const code = await new Promise<number | null>((resolve, reject) => {
			child.once("error", reject);
			child.once("close", resolve);
		});
		signal.removeEventListener("abort", stop);
		const decision = signal.aborted ? failed("Critic was stopped.") : turn.decide(code, stderr);
		return { decision, session: turn.session };
	} catch (error) {
		return { decision: failed(`Critic could not run: ${messageOf(error)}`), session: turn.session };
	}
}
