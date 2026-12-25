import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Store } from "../src/core/store.ts";
import { watchTask } from "../src/loop.ts";
import { createState, createTask, type State } from "../src/state.ts";
import { Session } from "./session.ts";

const sessions: Session[] = [];
function open(config: Readonly<Record<string, unknown>> = {}): Session {
	const session = new Session(config);
	sessions.push(session);
	return session;
}
afterEach(() => {
	for (const session of sessions.splice(0)) {
		session.close();
	}
});

const FIX = { followup: { prompt: "Handle NaN.", review: "NaN is missing." } } as const;
const ACCEPT = { finish: { summary: "Verified." } } as const;

describe("the loop", () => {
	it("aborts a cancelled old task without clearing its replacement", () => {
		const directory = mkdtempSync(join(tmpdir(), "claude-cancel-race-"));
		let watcher: ReturnType<typeof watchTask> | undefined;
		try {
			const store = new Store<State>(
				join(directory, "state.json"),
				createState,
				(value): value is State =>
					typeof value === "object" && value !== null && "version" in value && value.version === 2,
			);
			const oldTask = createTask("old");
			store.update((state) => {
				state.task = oldTask;
			});
			watcher = watchTask(store, oldTask);
			const newTask = createTask("replacement");
			store.update((state) => {
				state.task = newTask;
			});
			process.emit("SIGTERM");
			assert.equal(watcher.signal.aborted, true);
			assert.equal(store.read().task?.id, newTask.id);
		} finally {
			watcher?.close();
			rmSync(directory, { recursive: true, force: true });
		}
	});
	it("sends the Actor back to work until the Critic accepts", () => {
		const session = open();
		session.critic(FIX, ACCEPT);
		assert.deepEqual(session.prompt("Add clamp()."), {});
		assert.deepEqual(session.stop("Added clamp."), {
			decision: "block",
			reason: "Handle NaN.",
			systemMessage: "NaN is missing.",
		});
		assert.deepEqual(session.stop("Handled NaN."), { systemMessage: "Verified." });

		const [first = "", second = ""] = session.prompts();
		assert.match(
			first,
			/^# Task other agent is doing\nAdd clamp\(\)\.\n\n# Its output\nAdded clamp\./,
		);
		assert.equal(second, "# Its output\nHandled NaN.");
		const [firstCall = [], secondCall = []] = session.calls();
		assert.ok(!firstCall.includes("--resume"));
		assert.equal(secondCall[secondCall.indexOf("--resume") + 1], "critic-1");
	});

	it("keeps the Critic for the next task and sends that task as a user message", () => {
		const session = open();
		session.critic(ACCEPT, ACCEPT);
		session.prompt("First.");
		session.stop("Done.");
		session.prompt("Second.");
		session.stop("Done again.");
		assert.equal(
			session.prompts()[1],
			"# User clarification\nSecond.\n\n# Its output\nDone again.",
		);
	});

	it("reviews nothing without a task or while it is off", () => {
		const session = open();
		assert.deepEqual(session.stop("Hello."), {});
		assert.equal(session.command("off"), "Actor-Critic is off.");
		assert.deepEqual(session.prompt("Task."), {});
		assert.deepEqual(session.stop("Done."), {});
		assert.deepEqual(session.calls(), []);
	});

	it("treats plain text without a handoff call as a follow-up", () => {
		const session = open();
		session.critic({ text: "Please add tests." });
		session.prompt("Task.");
		assert.deepEqual(session.stop("Done."), { decision: "block", reason: "Please add tests." });
	});

	it("stops at maxRounds and shows the follow-up that the Actor never gets", () => {
		const session = open({ maxRounds: 1 });
		session.critic(FIX, FIX);
		session.prompt("Task.");
		session.stop("One.");
		assert.deepEqual(session.stop("Two."), {
			systemMessage: "Actor-Critic reached maxRounds (1).\n\nNaN is missing.\n\nHandle NaN.",
		});
		assert.match(session.command("status"), /task: none\n.*\nlastOutcome: max_rounds/);
	});

	it("writes the Critic's work to the live feed", () => {
		const session = open();
		session.critic({ text: "Checking.", ...ACCEPT });
		session.prompt("Task.");
		const { feed, isActive } = session.mod("review");
		assert.equal(isActive, true);
		session.stop("Done.");
		const items = readFileSync(String(feed), "utf8").trim().split("\n");
		assert.deepEqual(
			items.map((line) => JSON.parse(line)),
			[
				{ kind: "text", text: "Checking." },
				{ kind: "tool", id: "t1", name: "Bash", detail: "npm test", status: "running" },
				{ kind: "tool", id: "t1", name: "Bash", detail: "npm test", status: "done" },
			],
		);
	});
});

it("ignores output lines that are not JSON instead of failing the review", () => {
	const session = open();
	session.critic({ noise: "WARNING: {not json", ...ACCEPT });
	session.prompt("$actor-critic Task.");
	assert.deepEqual(session.stop("Done."), { systemMessage: "Verified." });
});

describe("notes", () => {
	it("keeps what the user types during a task from the Actor and gives it to the Critic", () => {
		const session = open();
		session.critic({ ...ACCEPT, note: "Also reject NaN." }, ACCEPT);
		session.prompt("Task.");
		assert.deepEqual(session.prompt("Use ESM."), {
			decision: "block",
			reason: "Sent to the Critic.",
		});
		assert.deepEqual(session.stop("Done."), { systemMessage: "Verified." });
		assert.match(session.prompts()[0] ?? "", /# User clarification\nUse ESM\./);
		assert.equal(session.prompts()[1], "# User clarification\nAlso reject NaN.");
	});

	it("lets them through with midTaskInput: actor", () => {
		const session = open({ midTaskInput: "actor" });
		session.prompt("Task.");
		assert.deepEqual(session.prompt("Use ESM."), {});
	});

	it("drops an answer that belongs to an older task", () => {
		const session = open({ askBeforeReview: true });
		session.prompt("Old.");
		const { task, question } = session.mod("review");
		assert.equal(question, "Anything to add before the Critic reviews?");
		assert.equal(session.mod("note", { task, text: " " })["isCurrent"], true);
		session.command("off");
		session.command("on");
		session.prompt("New.");
		assert.equal(session.mod("note", { task, text: "Stale." })["isCurrent"], false);
	});
});

describe("the next prompt always reaches the Actor", () => {
	it("after an interrupted turn", () => {
		const session = open();
		session.prompt("Task.");
		session.mod("interrupted");
		assert.deepEqual(session.prompt("No, differently."), {});
	});

	it("after the Critic failed, and the user is told why", () => {
		const session = open();
		session.critic({ crash: "invalid API key" });
		session.prompt("Task.");
		const { systemMessage } = session.stop("Done.");
		assert.match(String(systemMessage), /could not review this: .*invalid API key/);
		assert.deepEqual(session.prompt("Next."), {});
		assert.match(session.command("status"), /lastOutcome: error\nlastError: .*invalid API key/);
	});

	it("after a hook was killed while it held the lock", () => {
		const session = open();
		session.prompt("Task.");
		session.mod("interrupted");
		const directory = join(session.dir, "state");
		const [state = ""] = readdirSync(directory).filter((name) => name.endsWith(".json"));
		const lock = join(directory, `${state}.lock`);
		writeFileSync(lock, "");
		const past = new Date(Date.now() - 10_000);
		utimesSync(lock, past, past);
		assert.deepEqual(session.prompt("Next."), {});
	});

	it("after a state file from an older version", () => {
		const session = open();
		session.prompt("Task.");
		const directory = join(session.dir, "state");
		const [state = ""] = readdirSync(directory).filter((name) => name.endsWith(".json"));
		writeFileSync(join(directory, state), JSON.stringify({ sessionId: "s", phase: "active" }));
		assert.deepEqual(session.prompt("Next."), {});
	});
});

it("off stops a Critic that is working", { timeout: 20_000 }, async () => {
	const session = open();
	session.critic({ hang: true });
	session.prompt("Task.");
	const hook = session.startStop("Done.");
	let output = "";
	hook.stdout?.on("data", (chunk) => {
		output += String(chunk);
	});
	while (session.calls().length === 0) {
		await delay(20);
	}
	const closed = once(hook, "close");
	session.command("off");
	assert.deepEqual(await closed, [0, null]);
	assert.equal(output, "");
});

describe("settings", () => {
	it("show: actor hides reviews and summaries but not errors", () => {
		const session = open({ show: "actor" });
		session.critic(FIX, ACCEPT, { crash: "boom" });
		session.prompt("Task.");
		assert.deepEqual(session.stop("One."), { decision: "block", reason: "Handle NaN." });
		assert.deepEqual(session.stop("Two."), {});
		session.prompt("Next.");
		assert.match(String(session.stop("Three.")["systemMessage"]), /boom/);
		assert.equal(session.mod("start")["isCriticHidden"], true);
		session.command("show critic");
		assert.equal(session.mod("start")["isActorHidden"], true);
	});

	it("passes model, effort and tools to the Critic", () => {
		const session = open({
			criticModel: "haiku",
			criticThinking: "high",
			criticTools: ["read", "ls"],
		});
		session.critic(ACCEPT);
		session.prompt("Task.");
		session.stop("Done.");
		const line = (session.calls()[0] ?? []).join(" ");
		assert.match(
			line,
			/--tools Read,Glob --allowedTools Read,Glob,mcp__actor-critic__submit_followup/,
		);
		assert.match(line, /--model haiku --effort high/);
	});

	it("labels follow-ups and tells each agent which language to use for whom", () => {
		const session = open({
			followupAs: "critique",
			actorLanguage: "de",
			criticLanguage: "en",
			bilingual: true,
		});
		session.critic(FIX);
		const { hookSpecificOutput } = session.prompt("Task.");
		assert.deepEqual(hookSpecificOutput, {
			hookEventName: "UserPromptSubmit",
			additionalContext:
				"Schreibe alle Nachrichten an den Benutzer auf Deutsch (German) und alle Nachrichten an den anderen Agenten ausschließlich auf English.",
		});
		assert.match(String(session.stop("Fertig.")["reason"]), /^# .+\nHandle NaN\.$/);
		assert.match(session.prompts()[0] ?? "", /to the other agent only in Deutsch \(German\)\./);
	});

	it("reports what is wrong with the config file and keeps working", () => {
		const session = open({ maxIterations: 3, show: "all" });
		const [problem = ""] = session.mod("start")["problems"] as string[];
		assert.match(problem, /"maxIterations" is now "maxRounds"; "show": expected one of both/);
		assert.match(session.command("status"), /maxRounds: 10/);
	});

	it("changes one session only, and reset forgets everything", () => {
		const session = open();
		assert.equal(session.command("maxRounds 3"), "Actor-Critic: maxRounds 3");
		assert.match(session.command("maxRounds many"), /expected a whole number/);
		assert.match(session.command("nope 3"), /Unknown setting "nope"/);
		assert.match(session.command("status"), /maxRounds: 3/);
		assert.equal(session.command("reset"), "Actor-Critic was reset.");
		assert.match(session.command(""), /maxRounds: 10/);
	});
});

describe("criticFirst", () => {
	it("gives the Actor the Critic's version of the request", () => {
		const session = open({ criticFirst: true });
		session.critic(
			{ followup: { prompt: "Add clamp() with tests.", review: "Added tests." } },
			ACCEPT,
		);
		const { prompt, review } = session.mod("plan", { text: "clamp pls" });
		assert.deepEqual([prompt, review], ["Add clamp() with tests.", "Added tests."]);
		assert.match(session.prompts()[0] ?? "", /^# User query\nclamp pls\n/);
		assert.deepEqual(session.prompt("Add clamp() with tests."), {});
		assert.deepEqual(session.prompt("Use ESM."), {
			decision: "block",
			reason: "Sent to the Critic.",
		});
		assert.deepEqual(session.stop("Done."), { systemMessage: "Verified." });
		assert.equal(session.prompts()[1], "# User clarification\nUse ESM.\n\n# Its output\nDone.");
	});

	it("drops a request when nothing needs to be done, and is off by default", () => {
		const session = open({ criticFirst: true });
		session.critic({ finish: { summary: "Already there." } });
		assert.equal(session.mod("plan", { text: "clamp pls" })["drop"], "Already there.");
		assert.equal(open().mod("plan", { text: "clamp pls" })["prompt"], undefined);
	});
});

it("sends the Critic everything the Actor wrote in this turn, and nothing else", () => {
	const session = open();
	const transcript = join(session.dir, "transcript.jsonl");
	const say = (text: string, extra = {}) => {
		const message = { content: [{ type: "text", text }] };
		return `${JSON.stringify({ type: "assistant", turnPromptId: "p", message, ...extra })}\n`;
	};
	const lines = [
		say("Old.", { turnPromptId: "o" }),
		say("One."),
		say("Sub.", { isSidechain: true }),
	];
	session.critic(ACCEPT);
	session.prompt("Task.");
	writeFileSync(transcript, `${lines.join("")}${say("Two.")}{"half`);
	session.stop("Three.", { transcript_path: transcript, prompt_id: "p" });
	assert.match(session.prompts()[0] ?? "", /# Its output\nOne\.\n\nTwo\.\n\nThree\.\n\n/);
});

it("uses configured prompts.actorInitial and task in the Actor context", () => {
	const session = open({
		prompts: { actorInitial: "[ACTOR TASK] {{task}} :: {{languageInstruction}}" },
	});
	const result = session.prompt("Build it.");
	const hook = result["hookSpecificOutput"] as { additionalContext: string };
	assert.match(hook.additionalContext, /\[ACTOR TASK\] Build it\./);
});

it("uses the errors array when Claude reports an error without a result", () => {
	const session = open();
	session.critic({ errors: ["primary failure", "secondary failure"] });
	session.prompt("Task.");
	assert.match(
		String(session.stop("Done.")["systemMessage"]),
		/primary failure; secondary failure/,
	);
});
