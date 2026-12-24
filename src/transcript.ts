import { readFileSync } from "node:fs";
import { isBlank } from "./core/decision.ts";
import { isRecord } from "./core/settings.ts";
import type { HookInput } from "./state.ts";

function assistantText(entry: Readonly<Record<string, unknown>>): string {
	const message = entry["message"];
	if (entry["type"] !== "assistant" || entry["isSidechain"] === true || !isRecord(message)) {
		return "";
	}
	const content = Array.isArray(message["content"]) ? message["content"] : [];
	return content
		.flatMap((block: unknown) =>
			isRecord(block) && block["type"] === "text" && typeof block["text"] === "string"
				? [block["text"]]
				: [],
		)
		.join("");
}

function parseLine(line: string): Readonly<Record<string, unknown>> {
	try {
		const entry: unknown = JSON.parse(line);
		return isRecord(entry) ? entry : {};
	} catch {
		// The last line may still be half written.
		return {};
	}
}

/** What the Actor wrote in this turn. Claude Code gives every follow-up its own prompt id. */
export function actorOutput(input: HookInput): string {
	const { last_assistant_message, transcript_path, prompt_id } = input;
	const final = typeof last_assistant_message === "string" ? last_assistant_message : "";
	if (typeof transcript_path !== "string" || typeof prompt_id !== "string") {
		return final;
	}
	const messages = readFileSync(transcript_path, "utf8")
		.split("\n")
		.map(parseLine)
		.filter((entry) => entry["turnPromptId"] === prompt_id)
		.map(assistantText)
		.filter((text) => !isBlank(text));
	// Claude Code may run the hook before it has written the final message.
	const isComplete = isBlank(final) || messages.at(-1) === final;
	return (isComplete ? messages : [...messages, final]).join("\n\n");
}
