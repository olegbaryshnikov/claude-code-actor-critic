import { expect, test } from "claude-code/testing";

test("registered command routes private controls through the existing state handler", async ($, on) => {
  on("session.start", () => ({ cwd: "/work" }));
  on("command.register", () => ({ value: undefined }));
  on("session.cwd", () => ({ value: "/work" }));
  on("session.id", () => ({ value: "session-1" }));
  on("process.run", (_$, event) => {
    expect(event.argv[0]).toBe("node");
    expect(event.argv[1]).toContain("/scripts/prompt.mjs");
    expect(event.init.stdin).toContain('"prompt":"/actor-critic status"');
    expect(event.init.env.ACTOR_CRITIC_COMMAND_MODE).toBe("1");
    return { value: { exitCode: 0, stdout: JSON.stringify({ decision: "block", reason: "enabled" }), stderr: "" } };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  const result = await $.command.run({ command: "actor-critic", args: "status" });
  expect(result.text).toBe("enabled");
  expect(result.isTextDisplayOnly).toBe(true);
});

test("checkpoint queues an optional free-text clarification and continues review", async ($, on) => {
  let reachedNext = false;
  let queuedPrompt = "";
  let processCalls = 0;
  on("session.start", () => ({ cwd: "/work" }));
  on("command.register", () => ({ value: undefined }));
  on("session.cwd", () => ({ value: "/work" }));
  on("session.id", () => ({ value: "session-2" }));
  on("env.get", () => ({ value: undefined }));
  on("process.run", (_$, event) => {
    processCalls += 1;
    if (event.argv[1].endsWith("/scripts/checkpoint.mjs")) {
      return { value: { exitCode: 0, stdout: JSON.stringify({ enabled: true, question: "Optional addition?", generation: 3, taskId: "task-A" }), stderr: "" } };
    }
    expect(event.argv[1]).toContain("queue-checkpoint.mjs");
    const input = JSON.parse(event.init.stdin);
    queuedPrompt = input.text;
    expect(input.generation).toBe(3);
    expect(input.task_id).toBe("task-A");
    return { value: { exitCode: 0, stdout: JSON.stringify({ accepted: true }), stderr: "" } };
  });
  on("tool.check", () => ({ decision: "allow" }));
  on("tool.call", (_$, event) => {
    if (event.tool === "AskUserQuestion") {
      return { result: { answers: { [event.questions[0].question]: "  first line\nsecond line  \n" } } };
    }
    return { result: "ok" };
  });
  on("classic.Stop", () => {
    reachedNext = true;
    return {};
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  await $.classic.Stop({ session_id: "session-2", cwd: "/work", last_assistant_message: "done" });
  if (!reachedNext) throw new Error(JSON.stringify({ queuedPrompt, processCalls }));
  expect(queuedPrompt).toBe("  first line\nsecond line  \n");
  expect(processCalls).toBe(2);
});

test("a stale checkpoint token cannot enqueue after off/on and a new task", async ($, on) => {
  let reachedNext = false;
  let queueAttempted = false;
  on("session.start", () => ({ cwd: "/work" }));
  on("command.register", () => ({ value: undefined }));
  on("session.cwd", () => ({ value: "/work" }));
  on("session.id", () => ({ value: "session-reused" }));
  on("env.get", () => ({ value: undefined }));
  on("process.run", (_$, event) => {
    if (event.argv[1].endsWith("/scripts/checkpoint.mjs"))
      return { value: { exitCode: 0, stdout: JSON.stringify({ enabled: true, question: "Optional clarification?", generation: 9, taskId: "task-A" }), stderr: "" } };
    expect(event.argv[1]).toContain("queue-checkpoint.mjs");
    queueAttempted = true;
    expect(JSON.parse(event.init.stdin).text).toBe("STALE_INPUT");
    return { value: { exitCode: 0, stdout: JSON.stringify({ accepted: false }), stderr: "" } };
  });
  on("tool.call", () => ({ result: { answers: { "Optional clarification?": "STALE_INPUT" } } }));
  on("classic.Stop", () => {
    reachedNext = true;
    return {};
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  const result = await $.classic.Stop({ session_id: "session-reused", cwd: "/work", last_assistant_message: "old task output" });
  expect(queueAttempted).toBe(true);
  expect(reachedNext).toBe(false);
  expect(result).toEqual({});
});

test("off cancels the pending Stop continuation without a late answer", async ($, on) => {
  /** @type {() => void} */
  let startAsk = () => {};
  const askStarted = new Promise<void>((resolve) => (startAsk = resolve));
  on("session.start", () => ({ cwd: "/work" }));
  on("command.register", () => ({ value: undefined }));
  on("session.cwd", () => ({ value: "/work" }));
  on("session.id", () => ({ value: "session-pending" }));
  on("env.get", () => ({ value: undefined }));
  on("process.run", (_$, event) => {
    if (event.argv[1].endsWith("/scripts/checkpoint.mjs"))
      return { value: { exitCode: 0, stdout: JSON.stringify({ enabled: true, question: "Optional clarification?", generation: 1, taskId: "task-A" }), stderr: "" } };
    return { value: { exitCode: 0, stdout: JSON.stringify({ reason: "disabled" }), stderr: "" } };
  });
  on("tool.call", (_$, event) => {
    if (event.tool === "AskUserQuestion") {
      startAsk();
      return new Promise(() => {});
    }
    return { result: "ok" };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  const stopping = $.classic.Stop({ session_id: "session-pending", cwd: "/work", last_assistant_message: "old output" });
  await askStarted;
  await $.command.run({ command: "actor-critic", args: "off --test" });
  expect(await stopping).toEqual({});
});

test("headless sessions skip the checkpoint and allow the normal review hook", async ($, on) => {
  let reachedNext = false;
  on("session.start", () => ({ cwd: "/work" }));
  on("command.register", () => ({ value: undefined }));
  on("classic.Stop", () => {
    reachedNext = true;
    return {};
  });
  await $.session.start({ surface: "terminal", isInteractive: false, cwd: "/work" });
  await $.classic.Stop({ session_id: "session-3", cwd: "/work", last_assistant_message: "done" });
  expect(reachedNext).toBe(true);
});

test("actor language is appended as private prompt context without rewriting user text", async ($, on) => {
  on("session.cwd", () => ({ value: "/work" }));
  on("session.id", () => ({ value: "session-4" }));
  on("process.run", () => ({ value: { exitCode: 0, stdout: JSON.stringify({ instruction: "Reply in Russian." }), stderr: "" } }));
  on("prompt.submit", (_$, event) => ({ text: event.text, context: event.context }));
  const result = await $.prompt.submit({ text: "Keep this task verbatim." });
  expect(result.text).toBe("Keep this task verbatim.");
  expect(result.context).toEqual(["Reply in Russian."]);
});
