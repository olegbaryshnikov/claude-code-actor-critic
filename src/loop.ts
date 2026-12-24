import { randomUUID } from "node:crypto";
import { appendFileSync, watch, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Settings } from "./config.ts";
import { type Decision, failed, isLimitReached } from "./core/decision.ts";
import { Feed } from "./core/feed.ts";
import { notesPrompt, resolvePrompts } from "./core/prompts.ts";
import type { Store } from "./core/store.ts";
import { runCritic } from "./critic.ts";
import { endTask, feedPath, type State, type Task } from "./state.ts";

/** Extra Critic turns for notes that arrive while it reviews. Only a flood of input reaches this. */
const MAX_NOTE_PASSES = 4;
/** Slightly less than the hook timeout, so that the user still gets a message. */
const TIME_LIMIT_MS = 590_000;

export function createTask(request: string): Task {
	return { id: randomUUID(), request, round: 0, isPlanned: false };
}

/** Aborts when the task is cancelled or replaced, when time is up, or when the hook is killed. */
function watchTask(store: Store<State>, task: Task): { signal: AbortSignal; close: () => void } {
	const controller = new AbortController();
	const abort = () => controller.abort();
	const cancel = () => {
		store.update((state) => endTask(state));
		abort();
	};
	const timer = setTimeout(abort, TIME_LIMIT_MS);
	const watcher = watch(dirname(store.path), () => {
		if (store.read().task?.id !== task.id) {
			abort();
		}
	});
	process.once("SIGTERM", cancel);
	process.once("SIGINT", cancel);
	return {
		signal: controller.signal,
		close: () => {
			clearTimeout(timer);
			watcher.close();
			process.removeListener("SIGTERM", cancel);
			process.removeListener("SIGINT", cancel);
		},
	};
}

function applyDecision(state: State, task: Task, decision: Decision, maxRounds: number): void {
	if (decision.kind === "failed") {
		endTask(state, decision.inconclusive ? "inconclusive" : "error", decision.reason);
	} else if (decision.kind === "finished") {
		endTask(state, "finished");
	} else if (isLimitReached(task.round, maxRounds)) {
		endTask(state, "max_rounds");
	}
}

export interface Consultation {
	readonly store: Store<State>;
	readonly task: Task;
	readonly settings: Settings;
	readonly cwd: string;
	readonly prompt: string;
}

/**
 * Runs the Critic until it has seen every note, then records its decision. Returns undefined
 * when the task was cancelled meanwhile.
 */
export async function consult(consultation: Consultation): Promise<Decision | undefined> {
	const { store, task, settings, cwd } = consultation;
	const prompts = resolvePrompts(settings);
	const live = feedPath(store);
	const feed = new Feed((item) => {
		if (item !== undefined) {
			appendFileSync(live, `${JSON.stringify(item)}\n`);
		}
	});
	const watcher = watchTask(store, task);
	writeFileSync(live, "", { mode: 0o600 });
	let { prompt } = consultation;
	try {
		for (let pass = 0; ; pass += 1) {
			const { criticSession: session } = store.read();
			const { signal } = watcher;
			const result = await runCritic({ prompt, cwd, session, settings, feed, signal });
			const step = store.update((state): Decision | readonly string[] | undefined => {
				if (state.task?.id !== task.id) {
					return undefined;
				}
				state.criticSession = result.session;
				const notes = state.notes.splice(0);
				if (notes.length > 0 && result.decision.kind !== "failed" && pass < MAX_NOTE_PASSES) {
					return notes;
				}
				const decision =
					notes.length > 0 && result.decision.kind !== "failed"
						? failed(`Notes kept arriving; ${notes.length} did not reach the Critic.`, true)
						: result.decision;
				applyDecision(state, task, decision, settings.maxRounds);
				return decision;
			});
			if (step === undefined || "kind" in step) {
				return step;
			}
			prompt = notesPrompt(prompts, step);
		}
	} finally {
		watcher.close();
	}
}
