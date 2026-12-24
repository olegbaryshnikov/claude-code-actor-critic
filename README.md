# Claude Code Actor-Critic

**Code is a draft. Give it a Critic.**

An experimental Claude Code plugin for the **build → review → refine** loop.
The Actor codes; an independent Critic inspects files, runs checks, and sends
actionable follow-ups until it verifies completion. Separate persistent sessions,
shared workspace — no copy-pasting feedback.

## See it in action

![Live Claude Code Actor–Critic demo: build a duration parser and CLI, apply the Critic's simplification, and verify 21 passing tests](docs/demos/actor-critic-live.gif)

**Parser + CLI → Critic simplification → Actor applies/rechecks → 21/21 tests pass → accepted `finish_task`.**
Real `claude-haiku-5-5` via Arena; English Actor, Russian Critic.

*Real CLI, tools, and model calls. Waits shortened; labels are editorial overlays.
The same session was resumed once after a harness request cap; this was not uninterrupted unattended execution.*

[Try it](#installation) · [Configuration](#configuration) ·
[Checks](#checks) · [Limitations](#limitations)

## Installation

Requires Node.js 22+ and Claude Code with plugin/Mods support (tested on 2.1.351).

Install directly from GitHub:

```sh
claude plugin install actor-critic --marketplace olegbaryshnikov/claude-code-actor-critic
```

Then start or restart Claude Code in your project:

```sh
cd /path/to/your/project
claude
```

Approve the file and shell tools needed for the task, including `Edit` for repairs.
To update later: `claude plugin update actor-critic@claude-code-actor-critic`.

Start a task normally. Useful in-session controls are `/actor-critic status|on|off|reset|framing <user|critique>|mid-task <critic|actor>|max <n>|model <id|default>|actor-lang <locale|default>|critic-lang <locale|default>|checkpoint <on|off>` and `/critic <clarification>`. The pre-review checkpoint is optional and off by default; in an interactive session it accepts free-text clarification for the Critic, while blank or dismissed input proceeds with review. Headless sessions skip the prompt. Initial Critic task formulation is not implemented and configuration enabling it is rejected. User prompts received during an active review cycle are queued privately for the Critic and blocked from the Actor.

## Configuration

Create `~/.claude/actor-critic/config.json` (directory permissions are private to your user) to set the supported options:

```json
{
  "enabled": true,
  "followupFormat": "user",
  "askBeforeCriticReview": false,
  "maxCriticRounds": 10,
  "displayMode": "both",
  "languageRules": false,
  "actorLanguage": "en",
  "criticLanguage": "en",
  "criticThinkingLevel": "high",
  "criticTools": ["read", "bash", "grep", "find", "ls"]
}
```

`maxCriticRounds: 0` means unlimited. `displayMode: "actor"` hides Critic reviews and completion summaries; `"critic"` is not offered because Claude Code renders the Actor's own replies and hooks cannot hide them. `languageRules: true` adds explicit per-recipient language rules (each agent writes to the user in its language and to the other agent in that agent's language). Renamed settings: `followupFraming`→`followupFormat`, `midTaskInputTarget`→`midTaskInputRecipient`, `formulateTaskWithCritic`→`criticFormulatesTask`, `criticReviewCheckpoint`→`askBeforeCriticReview`, `maxIterations`→`maxCriticRounds`. Supported locales: `en`, `ru`, `zh-CN`, `es`, `pt`, `fr`, `de`, `ja`, `ko`, `ar`, `hi`. Critic tools map to Claude Code's built-ins (`read`→Read, `find`/`ls`→Glob). Model and iteration can also be overridden using `ACTOR_CRITIC_MODEL` and `ACTOR_CRITIC_MAX_CRITIC_ROUNDS`. Claude Code's normal model/auth settings supply the credentials and API endpoint to the Critic child process.

## Security and operational behavior

- Critic state is keyed by project directory and Actor session id, stored atomically with owner-only file permissions in `~/.claude/actor-critic/sessions` (override with `ACTOR_CRITIC_STATE_DIR`).
- The Critic subprocess uses Claude Code's `--bare` and `--strict-mcp-config` modes so user/project plugin hooks and ambient MCP servers are not loaded. Organization-managed plugins remain subject to the host's managed policy. Permission prompts and the host's normal approval rules are not bypassed.
- The Critic receives only the current task, queued clarifications, and assistant text from the current prompt boundary. Its transcript and `review` note are not included in the Actor's follow-up; the latter is returned through the hook's user-facing `systemMessage`.
- Each Critic review accepts at most one valid terminal decision. Invalid arguments do not consume the decision slot; after accepting a decision, the server rejects later decision calls with an MCP tool error and preserves the accepted handoff. Stop also rejects a corrupt multi-decision file defensively.
- Critic CLI/config errors and invalid or missing handoffs fail open with a stderr diagnostic; they do not mark the task finished. Only an accepted structured `finish_task` decision records completion. Plain-text model output is not treated as completion.

## Checks

With Node.js 22+, install dependencies and run the complete local pipeline:

```sh
npm ci
npm run check
claude plugin validate .
claude plugin test .
npm run test:real-cli
```

For local development, clone this repository and load the checkout instead:

```sh
claude --plugin-dir /absolute/path/to/claude-code-actor-critic
```

Do not load an installed copy and a development checkout in the same session.

`npm run check` runs Biome lint/format checks, strict typechecking, and deterministic Node tests. The Claude Code commands require the CLI; `npm run test:real-cli` uses a local scripted Anthropic-compatible endpoint and needs no provider credentials.

## Limitations

Initial Critic formulation remains unsupported and is rejected when enabled in configuration. Trust-aware project config precedence and image/attachment continuity are not implemented. Transcript reconstruction depends on the host's `turnPromptId` field and falls back to `last_assistant_message` when the transcript is unavailable.
