import { expect, mock, test } from "claude-code/testing";

const START = { surface: "terminal", isInteractive: true, cwd: "/work" };
const VISIBLE = { isActorHidden: false, isCriticHidden: false };

/** Answers `$` calls, with `reply` standing in for the helper process. */
function host(on, reply) {
	const seen = { actions: [], logs: [], statuses: [] };
	on("session.start", () => ({ cwd: "/work" }));
	on("session.cwd", () => ({ value: "/work" }));
	on("session.id", () => ({ value: "session-1" }));
	on("command.register", () => ({ value: undefined }));
	on("ui.log", (_$, event) => {
		seen.logs.push(event.text);
		return { value: undefined };
	});
	on("ui.status", (_$, event) => {
		seen.statuses.push(event.text);
		return { value: undefined };
	});
	on("process.run", (_$, event) => {
		const request = JSON.parse(event.init.stdin);
		seen.actions.push(request.action);
		const stdout = JSON.stringify({ ...VISIBLE, ...reply(request) });
		return { value: { exitCode: 0, stdout, stderr: "" } };
	});
	return seen;
}

test("commands go to the helper and stay out of the Actor's context", async ($, on) => {
	const seen = host(on, ({ text }) => ({ text: `ran ${text}`, problems: ["Ignored config"] }));
	await $.session.start(START);
	expect(seen.logs).toEqual(["Ignored config"]);
	const result = await $.command.run({ command: "actor-critic", args: "show critic" });
	expect(result.text).toBe(undefined);
	expect(seen.logs[1]).toBe("ran show critic");
	const note = await $.command.run({ command: "critic", args: "check types" });
	expect(note.isTextDisplayOnly).toBe(true);
	expect(seen.actions).toEqual(["start", "command", "note"]);
});

test("prints the Critic's work while it reviews", async ($, on) => {
	const clock = mock.clock(on);
	const seen = host(on, () => ({ isActive: true, task: "t", question: "", feed: "/feed" }));
	let file = "";
	on("fs.read", () => ({ value: file }));
	on("classic.Stop", async () => {
		file =
			'{"kind":"text","text":"Checking."}\n{"kind":"tool","id":"1","name":"Bash","detail":"npm test","status":"running"}\n';
		await clock.advance(1000);
		file += '{"kind":"tool","id":"1","name":"Bash","detail":"npm test","status":"done"}\n{"half';
		return {};
	});
	await $.session.start(START);
	await $.classic.Stop({ session_id: "session-1" });
	expect(seen.logs).toEqual(["Checking.", "✓ Bash npm test"]);
	expect(seen.statuses[0]).toBe("Critic · 1s · … Bash npm test");
	expect(seen.statuses.at(-1)).toBe(undefined);
});

test("show: actor keeps only the status line, show: critic hides the Actor", async ($, on) => {
	const clock = mock.clock(on);
	let view = { isActorHidden: false, isCriticHidden: true };
	const seen = host(on, () => ({ isActive: true, question: "", feed: "/feed", ...view }));
	on("fs.read", () => ({ value: '{"kind":"text","text":"Checking."}\n' }));
	on("classic.Stop", async () => {
		await clock.advance(1000);
		return {};
	});
	await $.session.start(START);
	await $.classic.Stop({ session_id: "session-1" });
	expect(seen.logs).toEqual([]);
	expect(seen.statuses[0]).toBe("Critic · 1s");

	const site = {
		plugin: "claude-code",
		component: "AssistantMessage",
		surface: "terminal",
		requestId: "m1",
		props: { text: "Actor text", isFirstOfReply: true },
	};
	const shown = await $.ui.mount(site);
	expect(await shown.keepsBeneath()).toBe(true);
	view = { isActorHidden: true, isCriticHidden: false };
	await $.command.run({ command: "actor-critic", args: "show critic" });
	const hidden = await $.ui.mount({ ...site, requestId: "m2" });
	expect(await hidden.keepsBeneath()).toBe(false);
});

test("asks for a note, and stops when the task is gone", async ($, on) => {
	mock.clock(on);
	let isCurrent = true;
	const notes = [];
	host(on, (request) => {
		if (request.action === "note") {
			notes.push([request.task, request.text]);
		}
		return { isActive: true, task: "t1", question: "Anything to add?", feed: "/feed", isCurrent };
	});
	let reviews = 0;
	on("fs.read", () => ({ value: "" }));
	on("tool.check", () => ({ decision: "allow" }));
	on("tool.call", (_$, event) => ({
		result: { answers: { [event.questions[0].question]: "  two\nlines " } },
	}));
	on("classic.Stop", () => {
		reviews += 1;
		return {};
	});
	await $.session.start(START);
	await $.classic.Stop({ session_id: "session-1" });
	expect(notes).toEqual([["t1", "  two\nlines "]]);
	expect(reviews).toBe(1);
	isCurrent = false;
	await $.classic.Stop({ session_id: "session-1" });
	expect(reviews).toBe(1);
});

test("off closes an open question without a review", async ($, on) => {
	mock.clock(on);
	host(on, () => ({ isActive: true, task: "t1", question: "Anything to add?", feed: "/feed" }));
	let isAsked = () => {};
	const asked = new Promise((resolve) => {
		isAsked = resolve;
	});
	let reviews = 0;
	on("tool.check", () => ({ decision: "allow" }));
	on("tool.call", () => {
		isAsked();
		return new Promise(() => {});
	});
	on("classic.Stop", () => {
		reviews += 1;
		return {};
	});
	await $.session.start(START);
	const stopped = $.classic.Stop({ session_id: "session-1" });
	await asked;
	await $.command.run({ command: "actor-critic", args: "off" });
	expect(await stopped).toEqual({});
	expect(reviews).toBe(0);
});

test("criticFirst replaces or drops the user's request", async ($, on) => {
	let plan = { prompt: "Add clamp() with tests.", review: "Added the tests." };
	const seen = host(on, ({ action }) => (action === "plan" ? plan : {}));
	on("prompt.submit", (_$, event) => ({ text: event.text }));
	await $.session.start(START);
	expect((await $.prompt.submit({ text: "clamp pls" })).text).toBe("Add clamp() with tests.");
	expect(seen.logs).toEqual(["Added the tests."]);
	plan = { drop: "Already done." };
	expect((await $.prompt.submit({ text: "clamp pls" })).drop).toBe("Already done.");
	plan = {};
	expect((await $.prompt.submit({ text: "as typed" })).text).toBe("as typed");
});

test("an interrupted turn ends the task", async ($, on) => {
	const seen = host(on, () => ({}));
	on("turn.complete", () => ({ text: "" }));
	await $.session.start(START);
	await $.turn.complete({ reason: "answer", text: "ok", durationMs: 1 });
	await $.turn.complete({ reason: "aborted", text: "", durationMs: 1, agentId: "sub" });
	expect(seen.actions).toEqual(["start"]);
	await $.turn.complete({ reason: "aborted", text: "", durationMs: 1 });
	expect(seen.actions).toEqual(["start", "interrupted"]);
});
