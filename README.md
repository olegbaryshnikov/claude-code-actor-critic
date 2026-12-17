# Claude Code Actor-Critic

An experimental Claude Code plugin that runs an independent Critic review after each completed Actor turn. A follow-up blocks the stop and sends the Critic's actionable request back to the Actor; a verified finish produces a user-facing notice. The Critic uses its own persistent Claude Code session. Only its follow-up payload enters Actor context; its review notes remain private.

## Install / try locally

```sh
claude --plugin-dir /absolute/path/to/claude-code-actor-critic
```

Start a task normally. Useful in-session controls are `/actor-critic status|on|off|reset|framing <user|critique>|mid-task <critic|actor>|max <n>|model <id|default>|actor-lang <locale|default>|critic-lang <locale|default>|checkpoint <on|off>` and `/critic <clarification>`. The pre-review checkpoint is optional and off by default; in an interactive session it accepts free-text clarification for the Critic, while blank or dismissed input proceeds with review. Headless sessions skip the prompt. Initial Critic task formulation is not implemented and configuration enabling it is rejected. User prompts received during an active review cycle are queued privately for the Critic and blocked from the Actor.

## Configuration

Create `~/.claude/actor-critic/config.json` (directory permissions are private to your user) to set the supported options:

```json
{
  "enabled": true,
  "followupFraming": "user",
  "criticReviewCheckpoint": false,
  "maxIterations": 10,
  "actorLanguage": "en",
  "criticLanguage": "en",
  "criticThinkingLevel": "high",
  "criticTools": ["read", "bash", "grep", "find", "ls"]
}
```

`maxIterations: 0` means unlimited. Supported locales: `en`, `ru`, `zh-CN`, `es`, `pt`, `fr`, `de`, `ja`, `ko`, `ar`, `hi`. Critic tools map to Claude Code's built-ins (`read`→Read, `find`/`ls`→Glob). Model and iteration can also be overridden using `ACTOR_CRITIC_MODEL` and `ACTOR_CRITIC_MAX_ITERATIONS`. Claude Code's normal model/auth settings supply the credentials and API endpoint to the Critic child process.

## Security and operational behavior

- Critic state is keyed by project directory and Actor session id, stored atomically with owner-only file permissions in `~/.claude/actor-critic/sessions` (override with `ACTOR_CRITIC_STATE_DIR`).
- The Critic subprocess uses Claude Code's `--bare` and `--strict-mcp-config` modes so user/project plugin hooks and ambient MCP servers are not loaded. Organization-managed plugins remain subject to the host's managed policy. Permission prompts and the host's normal approval rules are not bypassed.
- The Critic receives only the current task, queued clarifications, and assistant text from the current prompt boundary. Its transcript and `review` note are not included in the Actor's follow-up; the latter is returned through the hook's user-facing `systemMessage`.
- Critic CLI/config errors fail open with a diagnostic on stderr. Follow-up and completion use structured MCP tools rather than parsing a line of free text.

## Checks

`npm run check` runs Biome, strict Mods typechecking, and deterministic tests. `npm run test:real-cli` runs the installed Claude Code CLI and plugin against a local scripted Anthropic-compatible endpoint; it needs no provider credentials.

## Limitations

Initial Critic formulation remains unsupported and is rejected when enabled in configuration. Trust-aware project config precedence and image/attachment continuity are not implemented. Transcript reconstruction depends on the host's `turnPromptId` field and falls back to `last_assistant_message` when the transcript is unavailable. Run `npm run check` for local lint and deterministic tests; run `npm run validate` with Claude Code installed for host validation.
