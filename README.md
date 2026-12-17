# Claude Code Actor-Critic

An experimental Claude Code plugin that runs an independent Critic review after each completed Actor turn. A follow-up blocks the stop and sends the Critic's actionable request back to the Actor; a verified finish produces a user-facing notice. The Critic uses its own persistent Claude Code session. Only its follow-up payload enters Actor context; its review notes remain private.

## Install / try locally

```sh
claude --plugin-dir /absolute/path/to/claude-code-actor-critic
```

Start a task normally. Useful in-session controls are `/actor-critic:actor-critic status|on|off|reset|framing <user|critique>|mid-task <critic|actor>|max <n>|model <id|default>|actor-lang <locale|default>|critic-lang <locale|default>` and `/actor-critic:critic <clarification>` (plugin command namespace). `formulate` and interactive `checkpoint` options are not supported by command hooks. User prompts received during an active review cycle are queued privately for the Critic and blocked from the Actor.

## Configuration

Create `~/.claude/actor-critic/config.json` (directory permissions are private to your user) to set the supported options:

```json
{
  "enabled": true,
  "followupFraming": "user",
  "maxIterations": 10,
  "actorLanguage": "en",
  "criticLanguage": "en",
  "criticModel": "glm-5.4",
  "criticThinkingLevel": "high",
  "criticTools": ["read", "bash", "grep", "find", "ls"]
}
```

`maxIterations: 0` means unlimited. Supported locales: `en`, `ru`, `zh-CN`, `es`, `pt`, `fr`, `de`, `ja`, `ko`, `ar`, `hi`. Critic tools map to Claude Code's built-ins (`read`→Read, `find`/`ls`→Glob). Model and iteration can also be overridden using `ACTOR_CRITIC_MODEL` and `ACTOR_CRITIC_MAX_ITERATIONS`. Claude Code's normal model/auth settings supply the credentials and API endpoint to the Critic child process.

## Security and operational behavior

- Critic state is keyed by project directory and Actor session id, stored atomically with owner-only file permissions in `~/.claude/actor-critic/sessions` (override with `ACTOR_CRITIC_STATE_DIR`).
- The child CLI does not receive this plugin directory, preventing recursive Stop hooks. It runs in the same project and can use configured MCP servers; tool allowlisting is applied from `criticTools`. This is not an OS-level sandbox, and Bash may still modify files, so review all suggested changes.
- Critic CLI/config/protocol failures fail open (diagnostic on stderr) rather than trapping the Actor. Malformed or ambiguous decision lines are rejected. The maximum iteration guard stops further review.
- The Stop hook currently reviews `last_assistant_message`; unlike the pi reference's projected-session squashing, it does not yet reconstruct every assistant text block from the turn transcript.

## Port status and limitations

The port now includes the core persistent Stop-hook loop, private mid-task clarification queue, per-session enable/reset/status controls, localized prompt resources, basic global configuration validation, tool/model/effort selection, and deterministic tests. Claude Code's command-hook interface does not provide an interactive native input dialog or a supported way for `UserPromptSubmit` to replace the submitted prompt; therefore the reference's pre-review checkpoint and Critic-first task formulation are not implemented in this hook-only build. Per-project trust-aware config layers, file-based prompt overrides, all reference slash-command settings, and the reference's exhaustive lifecycle/abort semantics also remain to be completed. Check [`docs/design.md`](docs/design.md) for the acceptance-test status and next work.

The test suite includes fake-child tests and real CLI compatibility probes were run against a scripted Anthropic-compatible endpoint. Those tests verify protocol behavior, not live provider connectivity or model quality.
