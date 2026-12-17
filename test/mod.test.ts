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
    if (event.argv[1].endsWith("checkpoint.mjs")) {
      return { value: { exitCode: 0, stdout: JSON.stringify({ enabled: true, question: "Optional addition?" }), stderr: "" } };
    }
    queuedPrompt = JSON.parse(event.init.stdin).prompt;
    return { value: { exitCode: 0, stdout: "{}", stderr: "" } };
  });
  on("tool.call", (_$, event) => {
    if (event.tool === "AskUserQuestion") {
      return { result: { answers: { [event.questions[0].question]: "Please test multiline behavior." } } };
    }
    return { result: "ok" };
  });
  on("classic.Stop", () => {
    reachedNext = true;
    return {};
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  await $.classic.Stop({ session_id: "session-2", cwd: "/work", last_assistant_message: "done" });
  expect(reachedNext).toBe(true);
  expect(queuedPrompt).toBe("/critic Please test multiline behavior.");
  expect(processCalls).toBe(3);
});

test("a checkpoint answer arriving after disable cannot enqueue stale input", async ($, on) => {
  let reachedNext = false;
  let checks = 0;
  on("session.start", () => ({ cwd: "/work" }));
  on("command.register", () => ({ value: undefined }));
  on("session.cwd", () => ({ value: "/work" }));
  on("session.id", () => ({ value: "session-disabled" }));
  on("env.get", () => ({ value: undefined }));
  on("process.run", () => {
    checks += 1;
    return { value: { exitCode: 0, stdout: JSON.stringify({ enabled: checks === 1, question: "Optional clarification?" }), stderr: "" } };
  });
  on("tool.call", () => ({ result: { answers: { "Optional clarification?": "STALE_INPUT" } } }));
  on("classic.Stop", () => {
    reachedNext = true;
    return {};
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: "/work" });
  await $.classic.Stop({ session_id: "session-disabled", cwd: "/work", last_assistant_message: "done" });
  expect(reachedNext).toBe(true);
  expect(checks).toBe(2);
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
