let interactiveSession = false;
/** @type {{ cancel: () => void } | undefined} */
let pendingCheckpoint;

/** @type {import("claude-code").Register} */
export function register(on) {
  on("session.start", async ($, event, next) => {
    pendingCheckpoint?.cancel();
    interactiveSession = event.isInteractive === true;
    await $.command.register({
      name: "actor-critic",
      description: "Control the Actor-Critic workflow for this session",
      argumentHint:
        "status | on | off | reset | framing | mid-task | max | model | actor-lang | critic-lang | checkpoint",
    });
    await $.command.register({
      name: "critic",
      description: "Queue a private clarification for the Critic",
      argumentHint: "<clarification>",
    });
    return next(event);
  });

  on("command.run", { command: "actor-critic" }, async ($, event) => {
    if (/^(?:off|reset)(?:\\s|$)/.test((event.args ?? "").trim())) pendingCheckpoint?.cancel();
    return runCommand($, `/actor-critic ${event.args ?? "status"}`);
  });
  on("command.run", { command: "critic" }, async ($, event) => {
    return runCommand($, `/critic ${event.args ?? ""}`);
  });
  on("prompt.submit", async ($, event, next) => {
    if (event.command || !event.text || event.text.startsWith("/")) return next(event);
    const cwd = await $.session.cwd();
    const sessionId = await $.session.id();
    const result = await $.process.run(["node", `${$.plugin.root}/scripts/actor-context.mjs`], {
      cwd,
      stdin: JSON.stringify({ session_id: sessionId, cwd }),
      timeoutMs: 5000,
    });
    if (result.exitCode !== 0) return next(event);
    const { instruction } = JSON.parse(result.stdout);
    if (!instruction) return next(event);
    return next({ ...event, context: [...(event.context ?? []), instruction] });
  });
  on("classic.Stop", async ($, event, next) => {
    if (!interactiveSession || (await $.env.get("ACTOR_CRITIC_CHILD")) === "1") return next(event);
    const cwd = await $.session.cwd();
    const sessionId = await $.session.id();
    const check = await $.process.run(["node", `${$.plugin.root}/scripts/checkpoint.mjs`], {
      cwd,
      stdin: JSON.stringify({ session_id: sessionId, cwd }),
      timeoutMs: 5000,
    });
    if (check.exitCode !== 0) return next(event);
    const config = JSON.parse(check.stdout);
    if (!config.enabled) return next(event);
    /** @type {() => void} */
    let cancel = () => {};
    const cancelled = new Promise((resolve) => {
      cancel = () => resolve({ kind: "cancelled" });
    });
    const pending = { cancel };
    pendingCheckpoint = pending;
    let answer;
    let dismissed = false;
    try {
      const result = await Promise.race([
        $.ui.ask(config.question).then(
          (value) => ({ kind: "answer", value }),
          () => ({ kind: "dismissed" }),
        ),
        cancelled,
      ]);
      if (result.kind === "cancelled") return {};
      if (result.kind === "answer") answer = result.value;
      dismissed = result.kind === "dismissed";
    } finally {
      if (pendingCheckpoint === pending) pendingCheckpoint = undefined;
    }
    if (dismissed || !answer?.trim()) {
      const current = await $.process.run(["node", `${$.plugin.root}/scripts/checkpoint.mjs`], {
        cwd,
        stdin: JSON.stringify({ session_id: sessionId, cwd }),
        timeoutMs: 5000,
      });
      if (current.exitCode !== 0) return {};
      const state = JSON.parse(current.stdout);
      if (
        !state.enabled ||
        state.generation !== config.generation ||
        state.taskId !== config.taskId
      )
        return {};
      return next(event);
    }
    const queued = await $.process.run(["node", `${$.plugin.root}/scripts/queue-checkpoint.mjs`], {
      cwd,
      stdin: JSON.stringify({
        session_id: sessionId,
        cwd,
        generation: config.generation,
        task_id: config.taskId,
        text: answer,
      }),
      timeoutMs: 5000,
    });
    if (queued.exitCode !== 0 || JSON.parse(queued.stdout).accepted !== true) return {};
    return next(event);
  });
}

/** @param {import("claude-code").Api} $ @param {string} prompt */
async function runCommand($, prompt) {
  const cwd = await $.session.cwd();
  const sessionId = await $.session.id();
  const result = await $.process.run(["node", `${$.plugin.root}/scripts/prompt.mjs`], {
    cwd,
    stdin: JSON.stringify({ session_id: sessionId, cwd, prompt }),
    env: { ACTOR_CRITIC_COMMAND_MODE: "1" },
    timeoutMs: 5000,
  });
  if (result.exitCode !== 0) {
    return {
      text: "Actor-Critic command failed; no setting was changed.",
      isTextDisplayOnly: true,
    };
  }
  const hookResult = result.stdout.trim() ? JSON.parse(result.stdout) : {};
  return { text: hookResult.reason ?? "", isTextDisplayOnly: true };
}
