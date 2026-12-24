/** UserPromptSubmit hook: starts a task, or passes what the user types during one to the Critic. */
import { loadSettings } from "./config.ts";
import { isBlank } from "./core/decision.ts";
import { actorPrompt, resolvePrompts } from "./core/prompts.ts";
import { createTask, openState, readInput, type State } from "./state.ts";

const OWN_COMMAND = /^\/(?:actor-critic(?::\S+)?|critic)(?:\s|$)/;

function handlePrompt(state: State, prompt: string): unknown {
	const { settings } = loadSettings(state.changes);
	if (!settings.enabled) {
		return undefined;
	}
	const isRunning = state.task !== null && !state.task.isPlanned;
	if (isRunning && settings.midTaskInput === "actor") {
		return undefined;
	}
	if (isRunning) {
		state.notes.push(prompt);
		return { decision: "block", reason: "Sent to the Critic." };
	}
	state.task = state.task === null ? createTask(prompt) : { ...state.task, isPlanned: false };
	const prompts = resolvePrompts(settings);
	const additionalContext =
		prompts.custom.actorInitial === undefined
			? prompts.actorLanguage
			: actorPrompt(prompts, prompt);
	return additionalContext === ""
		? undefined
		: { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } };
}

const input = readInput();
const prompt = typeof input["prompt"] === "string" ? input["prompt"] : "";
if (process.env["ACTOR_CRITIC_CHILD"] !== "1" && !isBlank(prompt) && !OWN_COMMAND.test(prompt)) {
	const response = openState(input).update((state) => handlePrompt(state, prompt));
	if (response !== undefined) {
		process.stdout.write(`${JSON.stringify(response)}\n`);
	}
}
