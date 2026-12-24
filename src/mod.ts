/** Helper process for `hooks/register.ts`, which runs in a sandbox without Node.js. */
import { rmSync } from "node:fs";
import { loadSettings, type Settings } from "./config.ts";
import { isBlank, messageOf } from "./core/decision.ts";
import { planPrompt, resolvePrompts } from "./core/prompts.ts";
import type { Store } from "./core/store.ts";
import { feedPath, openFeed } from "./live.ts";
import { consult, runCommand } from "./loop.ts";
import { createTask, endTask, type HookInput, openState, readInput, type State } from "./state.ts";

/** `criticFirst`: returns the Critic's version of the request, or why there is nothing to do. */
async function plan(
	store: Store<State>,
	settings: Settings,
	{ cwd }: HookInput,
	text: string,
): Promise<Readonly<Record<string, string>>> {
	const task = createTask("");
	const isFirst = store.update((state) => {
		if (state.task !== null) {
			return undefined;
		}
		state.task = task;
		return state.criticSession === "";
	});
	if (isFirst === undefined) {
		return {};
	}
	const prompt = planPrompt(resolvePrompts(settings), text, isFirst);
	const decision = await consult({ store, task, settings, cwd, prompt, feed: openFeed(store) });
	if (decision?.kind === "followup") {
		store.update((state) => {
			if (state.task?.id === task.id) {
				// Planning was not a review round.
				state.task = { ...task, isPlanned: true };
			}
		});
		return { prompt: decision.prompt, review: decision.review };
	}
	const reason = decision?.kind === "finished" ? decision.summary : decision?.reason;
	return { drop: reason || "The Critic sees nothing to do." };
}

async function run(input: HookInput): Promise<Readonly<Record<string, unknown>>> {
	const store = openState(input);
	const text = typeof input["text"] === "string" ? input["text"] : "";
	const { settings, problems } = loadSettings(store.read().changes);
	switch (input["action"]) {
		case "command":
			try {
				return { text: runCommand(store, text) };
			} catch (error) {
				return { text: messageOf(error) };
			}
		case "note":
			// `task` guards against an answer to a question that belongs to an older task.
			return store.update((state) => {
				const isCurrent = input["task"] === undefined || state.task?.id === input["task"];
				if (isCurrent && !isBlank(text)) {
					state.notes.push(text);
				}
				return { isCurrent };
			});
		case "review": {
			rmSync(feedPath(store), { force: true });
			const { task } = store.read();
			const isActive = settings.enabled && task !== null;
			const question = settings.askBeforeReview
				? resolvePrompts(settings).text.reviewCheckpointQuestion
				: "";
			return { isActive, task: task?.id, question, feed: feedPath(store) };
		}
		case "plan":
			return settings.enabled && settings.criticFirst ? plan(store, settings, input, text) : {};
		case "interrupted":
			store.update((state) => endTask(state));
			return {};
		default:
			return { problems };
	}
}

const input = readInput();
const result = process.env["ACTOR_CRITIC_CHILD"] === "1" ? {} : await run(input);
const { settings } = loadSettings(openState(input).read().changes);
const isActorHidden = settings.enabled && settings.show === "critic";
process.stdout.write(
	`${JSON.stringify({ ...result, isActorHidden, isCriticHidden: settings.show === "actor" })}\n`,
);
