/** Stop hook: the Critic reviews the Actor's turn and either sends it back to work or accepts it. */
import { loadSettings, type Settings } from "./config.ts";
import { type Decision, isBlank, isLimitReached } from "./core/decision.ts";
import {
	critiquePrompt,
	finishedMessage,
	firstReviewPrompt,
	type Prompts,
	resolvePrompts,
	reviewPrompt,
} from "./core/prompts.ts";
import { consult } from "./loop.ts";
import { type HookInput, openState, readInput, type Task } from "./state.ts";
import { actorOutput } from "./transcript.ts";

/** Hook output: `reason` sends the Actor back to work, `systemMessage` is shown to the user. */
function respond(
	decision: Decision,
	task: Task,
	settings: Settings,
	prompts: Prompts,
): Readonly<Record<string, string>> {
	const isShown = settings.show !== "actor";
	if (decision.kind === "failed") {
		return { systemMessage: `The Critic could not review this: ${decision.reason}` };
	}
	if (decision.kind === "finished") {
		return isShown ? { systemMessage: finishedMessage(prompts, decision.summary) } : {};
	}
	const { prompt, review } = decision;
	if (isLimitReached(task.round, settings.maxRounds)) {
		// The Actor never gets this follow-up, so the user should see what is still open.
		const open = isShown ? [review, prompt].filter((text) => text !== "") : [];
		const limit = `Actor-Critic reached maxRounds (${settings.maxRounds}).`;
		return { systemMessage: [limit, ...open].join("\n\n") };
	}
	return {
		decision: "block",
		reason: settings.followupAs === "critique" ? critiquePrompt(prompts, prompt) : prompt,
		...(isShown && review !== "" ? { systemMessage: review } : {}),
	};
}

async function review(input: HookInput): Promise<void> {
	const store = openState(input);
	const { settings } = loadSettings(store.read().changes);
	const prompts = resolvePrompts(settings);
	const job = store.update((state) => {
		if (state.task === null || !settings.enabled) {
			return undefined;
		}
		const task = { ...state.task };
		const notes = state.notes.splice(0);
		state.task = { ...task, request: "", round: task.round + 1 };
		return { task, notes, isFirst: state.criticSession === "" };
	});
	if (job === undefined) {
		return;
	}
	const { task, notes, isFirst } = job;
	const text = actorOutput(input);
	const output = isBlank(text) ? prompts.text.emptyOutputPlaceholder : text;
	// A Critic that already knows its role gets a new request as just another message from the user.
	const prompt = isFirst
		? firstReviewPrompt(prompts, task.request, notes, output)
		: reviewPrompt(prompts, [task.request, ...notes], output);
	const decision = await consult({ store, task, settings, cwd: input.cwd, prompt });
	if (decision !== undefined) {
		process.stdout.write(`${JSON.stringify(respond(decision, task, settings, prompts))}\n`);
	}
}

if (process.env["ACTOR_CRITIC_CHILD"] !== "1") {
	await review(readInput());
}
