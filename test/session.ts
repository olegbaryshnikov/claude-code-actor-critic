/** A temporary Claude Code session: runs the real hook scripts against a scripted `claude`. */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

/** What the scripted Critic does in one turn. */
export interface CriticTurn {
	readonly text?: string;
	readonly followup?: { readonly prompt: string; readonly review?: string };
	readonly finish?: { readonly summary?: string };
	/** Exit with this code and stderr text. */
	readonly crash?: string;
	readonly errors?: readonly string[];
	readonly hang?: true;
	/** The user types this while the Critic works. */
	readonly note?: string;
	/** Printed before the events, as warnings or partial output sometimes are. */
	readonly noise?: string;
}

const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const dir = __dirname;
const args = process.argv.slice(2);
fs.appendFileSync(dir + "/calls.jsonl", JSON.stringify(args) + "\\n");
const turns = JSON.parse(fs.readFileSync(dir + "/turns.json", "utf8"));
const turn = turns.shift();
fs.writeFileSync(dir + "/turns.json", JSON.stringify(turns));
const send = (event) => console.log(JSON.stringify({ session_id: "critic-1", ...event }));
if (turn.noise) console.log(turn.noise);
send({ type: "system", subtype: "init" });
if (turn.hang) { setInterval(() => {}, 1000); return; }
if (turn.crash) { console.error(turn.crash); process.exit(1); }
if (turn.note) spawnSync(process.execPath, [${JSON.stringify(join(SRC, "prompt-hook.ts"))}], { input: JSON.stringify({ session_id: "s", cwd: dir, prompt: turn.note }), env: { ...process.env, ACTOR_CRITIC_CHILD: "" } });
const say = (content) => send({ type: "assistant", message: { content: [content] } });
const answer = (id) => send({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id }] } });
if (turn.text) say({ type: "text", text: turn.text });
say({ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } });
answer("t1");
for (const [name, input] of [["submit_followup", turn.followup], ["finish_task", turn.finish]]) {
	if (input) { say({ type: "tool_use", id: name, name: "mcp__actor-critic__" + name, input }); answer(name); }
}
send({ type: "result", subtype: "success", is_error: Boolean(turn.errors), result: "", errors: turn.errors });
`;

export class Session {
	readonly dir = mkdtempSync(join(tmpdir(), "claude-ac-"));
	readonly #env: NodeJS.ProcessEnv;

	constructor(config: Readonly<Record<string, unknown>> = {}) {
		const home = join(this.dir, ".claude", "actor-critic");
		mkdirSync(home, { recursive: true });
		writeFileSync(join(home, "config.json"), JSON.stringify(config));
		writeFileSync(join(this.dir, "claude"), FAKE_CLAUDE, { mode: 0o755 });
		const { ACTOR_CRITIC_CHILD: _child, ...env } = process.env;
		this.#env = {
			...env,
			HOME: this.dir,
			CLAUDE_BIN: join(this.dir, "claude"),
			ACTOR_CRITIC_STATE_DIR: join(this.dir, "state"),
		};
	}

	critic(...turns: readonly CriticTurn[]): void {
		writeFileSync(join(this.dir, "turns.json"), JSON.stringify(turns));
	}

	#input(input: Readonly<Record<string, unknown>>): string {
		return JSON.stringify({ session_id: "s", cwd: this.dir, ...input });
	}

	/** Runs a script and returns its JSON output, `{}` when it prints nothing. */
	#run(script: string, input: Readonly<Record<string, unknown>>): Record<string, unknown> {
		const { status, stdout, stderr } = spawnSync(process.execPath, [join(SRC, script)], {
			input: this.#input(input),
			encoding: "utf8",
			env: this.#env,
		});
		if (status !== 0) {
			throw new Error(`${script} failed: ${stderr}`);
		}
		return stdout === "" ? {} : (JSON.parse(stdout) as Record<string, unknown>);
	}

	/** The user submits a prompt. */
	prompt(prompt: string): Record<string, unknown> {
		return this.#run("prompt-hook.ts", { prompt });
	}

	/** The Actor finishes a turn. */
	stop(
		last_assistant_message: string,
		input: Readonly<Record<string, unknown>> = {},
	): Record<string, unknown> {
		return this.#run("stop-hook.ts", { last_assistant_message, ...input });
	}

	/** Like `stop`, but does not wait. */
	startStop(last_assistant_message: string): ChildProcess {
		const child = spawn(process.execPath, [join(SRC, "stop-hook.ts")], { env: this.#env });
		child.stdin.end(this.#input({ last_assistant_message }));
		return child;
	}

	mod(action: string, input: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
		return this.#run("mod.ts", { action, ...input });
	}

	command(text: string): string {
		return String(this.mod("command", { text })["text"]);
	}

	/** Arguments of every Critic process so far. The last one is the prompt. */
	calls(): string[][] {
		const path = join(this.dir, "calls.jsonl");
		return existsSync(path)
			? readFileSync(path, "utf8")
					.trim()
					.split("\n")
					.map((line) => JSON.parse(line) as string[])
			: [];
	}

	prompts(): string[] {
		return this.calls().map((args) => args.at(-1) ?? "");
	}

	close(): void {
		rmSync(this.dir, { recursive: true, force: true });
	}
}
