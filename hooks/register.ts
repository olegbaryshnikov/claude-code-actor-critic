/**
 * The interactive half of the plugin: commands, the Critic's live output and the `show` filter.
 * It runs in Claude Code's sandbox without Node.js, so `src/mod.ts` does the work.
 */
import type { Api, On } from "claude-code";
import { type FeedItem, formatDuration, formatItem } from "../src/core/feed.ts";

const HELPER_LIMIT_MS = 10_000;
const PLAN_LIMIT_MS = 600_000;
const POLL_MS = 1000;

interface Reply {
	readonly isActorHidden: boolean;
	readonly isCriticHidden: boolean;
	readonly text?: string;
	readonly problems?: readonly string[];
	/** Review: whether a task is running, its id, the question for the user and the live output. */
	readonly isActive?: boolean;
	readonly task?: string;
	readonly question?: string;
	readonly feed?: string;
	/** Note: whether the task the question belonged to is still running. */
	readonly isCurrent?: boolean;
	/** Plan: the Critic's version of the request, or why nothing needs to be done. */
	readonly prompt?: string;
	readonly review?: string;
	readonly drop?: string;
}

let isInteractive = false;
let isActorHidden = false;
let isCriticHidden = false;
let cancelQuestion: () => void = () => {};

/** Runs one action of `src/mod.ts`. */
async function call(
	$: Api,
	request: Readonly<Record<string, unknown>>,
	timeoutMs = HELPER_LIMIT_MS,
): Promise<Reply> {
	const cwd = await $.session.cwd();
	const session_id = await $.session.id();
	const stdin = JSON.stringify({ ...request, session_id, cwd });
	const argv = ["node", `${$.plugin.root}/src/mod.ts`];
	const { exitCode, stdout, stderr } = await $.process.run(argv, { cwd, stdin, timeoutMs });
	if (exitCode !== 0) {
		throw new Error(`Actor-Critic helper failed: ${stderr}`);
	}
	const reply = JSON.parse(stdout) as Reply;
	isCriticHidden = reply.isCriticHidden;
	if (isActorHidden !== reply.isActorHidden) {
		isActorHidden = reply.isActorHidden;
		$.ui.invalidate("ui.render");
	}
	return reply;
}

/** Asks for a note before the review. Undefined when `/actor-critic off` or `reset` came first. */
async function askForNote($: Api, question: string): Promise<string | undefined> {
	const cancelled = new Promise<undefined>((resolve) => {
		cancelQuestion = () => resolve(undefined);
	});
	try {
		// Dismissing the question means: go on without a note.
		return await Promise.race([$.ui.ask(question).catch(() => ""), cancelled]);
	} finally {
		cancelQuestion = () => {};
	}
}

/** Prints what the Critic writes and runs while it works. */
function followCritic($: Api, path: string): { stop(): Promise<void> } {
	let shown = 0;
	let seconds = 0;
	let current = "";
	const update = async () => {
		const file = await $.fs.read(path).catch(() => "");
		// The text after the last newline is still being written.
		const lines = file.split("\n").slice(shown, -1);
		shown += lines.length;
		for (const line of lines) {
			const item = JSON.parse(line) as FeedItem;
			const isRunning = item.kind === "tool" && item.status === "running";
			current = isRunning ? ` · ${formatItem(item)}` : "";
			if (!isRunning && !isCriticHidden) {
				$.ui.log(formatItem(item));
			}
		}
	};
	const timer = $.clock.every(POLL_MS, async () => {
		seconds += 1;
		await update();
		$.ui.status(`Critic · ${formatDuration(seconds * POLL_MS)}${isCriticHidden ? "" : current}`);
	});
	return {
		stop: async () => {
			timer.cancel();
			await update();
			$.ui.status(undefined);
		},
	};
}

export function register(on: On): void {
	on("session.start", async ($, event, next) => {
		isInteractive = event.isInteractive === true;
		const { problems = [] } = await call($, { action: "start" });
		for (const problem of problems) {
			$.ui.log(problem);
		}
		await $.command.register({
			name: "actor-critic",
			description: "Show or change Actor-Critic settings",
			argumentHint: "status | on | off | reset | <setting> <value>",
			immediate: true,
		});
		await $.command.register({
			name: "critic",
			description: "Send a note to the Critic only",
			argumentHint: "<note>",
		});
		return next(event);
	});

	on("command.run", { command: "actor-critic" }, async ($, event) => {
		const args = event.args ?? "";
		if (/^\s*(?:off|reset)\b/.test(args)) {
			cancelQuestion();
		}
		const { text = "" } = await call($, { action: "command", text: args });
		// `log` keeps the text out of the Actor's context.
		$.ui.log(text);
		return {};
	});

	on("command.run", { command: "critic" }, async ($, event) => {
		const args = event.args ?? "";
		const isEmpty = args.trim() === "";
		if (!isEmpty) {
			await call($, { action: "note", text: args });
		}
		const text = isEmpty ? "Usage: /critic <note>" : "Sent to the Critic.";
		return { text, isTextDisplayOnly: true };
	});

	on("prompt.submit", async ($, event, next) => {
		if (event.command !== undefined || event.text.startsWith("/")) {
			return next(event);
		}
		const { prompt, review, drop } = await call(
			$,
			{ action: "plan", text: event.text },
			PLAN_LIMIT_MS,
		);
		if (drop !== undefined) {
			return { drop };
		}
		if (review !== undefined && review !== "" && !isCriticHidden) {
			$.ui.log(review);
		}
		return next(prompt === undefined ? event : { ...event, text: prompt });
	});

	on("classic.Stop", async ($, event, next) => {
		if (!isInteractive) {
			return next(event);
		}
		const { isActive, task, question = "", feed = "" } = await call($, { action: "review" });
		if (isActive !== true) {
			return next(event);
		}
		if (question !== "") {
			const text = await askForNote($, question);
			if (
				text === undefined ||
				(await call($, { action: "note", task, text })).isCurrent !== true
			) {
				return {};
			}
		}
		const live = followCritic($, feed);
		try {
			return await next(event);
		} finally {
			await live.stop();
		}
	});

	// An interrupted or failed turn never reaches the Stop hook, so its task ends here.
	on("turn.complete", async ($, event, next) => {
		if (event.agentId === undefined && event.reason !== "answer") {
			await call($, { action: "interrupted" });
		}
		return next(event);
	});

	// `show: critic`. An empty box draws nothing.
	on("ui.render", { component: "AssistantMessage" }, ($, event, next) =>
		isActorHidden ? $.ui.resolve(event).Box({}) : next(event),
	);
	on("ui.render", { component: "ToolUse" }, ($, event, next) =>
		isActorHidden ? $.ui.resolve(event).Box({}) : next(event),
	);
	on("ui.render", { component: "ToolResult" }, ($, event, next) =>
		isActorHidden ? $.ui.resolve(event).Box({}) : next(event),
	);
	on("ui.render", { component: "ToolGroup" }, ($, event, next) =>
		isActorHidden ? $.ui.resolve(event).Box({}) : next(event),
	);
}
