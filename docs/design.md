# Port design and verification status

## Reference

Behavioral reference: `pi-actor-critic` revision `08766e651d71f9411949a9dc6024bfa5aa0ebc84` (PR #1 was open/unmerged when porting began). Core invariants carried into this port: Critic reviews independently; actionable request is transferred verbatim; private Critic review text is not Actor context; the Critic session persists; finish requires verification; errors must never be mislabeled as success.

## Claude Code adaptation

- `Stop` runs the Critic in a distinct `claude -p --output-format json` process and uses `--resume <criticSessionId>` across reviews. No plugin directory is passed to the child, preventing recursion.
- A valid `DECISION:FOLLOWUP:` payload maps to `decision:block` plus reason. `DECISION:FINISH:` maps to a user-facing `systemMessage`. The intentionally narrow decision parser rejects blank and ambiguous outputs.
- `UserPromptSubmit` queues mid-cycle clarifications in the same private per-session state file, blocking their delivery to Actor. `/actor-critic:critic` queues an explicit Critic note. `/actor-critic:actor-critic on|off|reset|status|framing|mid-task|max|model|actor-lang|critic-lang` controls that Actor session.
- State uses an owner-only directory, atomic writes, and a SHA-256 key over cwd + Claude session ID. Global config is `~/.claude/actor-critic/config.json`; env overrides are model and max iterations; per-session command overrides apply after those for framing, target, max, model, and languages.
- Critic tool selection maps the reference names to Claude built-ins through `--tools`; effort/model flags pass through where supported.

## Implemented vs deferred reference behavior

Implemented: baseline defaults/config validation, the 11 locale dictionaries and prompt-template renderers ported as dependency-free ES modules, follow-up framing, model/tool/effort options, persistent Critic session, private mid-task queue, per-session enable/reset/status, max iterations, fail-open errors, and deterministic tests.

Deferred/limited: `criticReviewCheckpoint` and `formulateTaskWithCritic` are represented in config defaults but not executed. Command hooks are non-interactive, and UserPromptSubmit supports blocking/context injection but not a documented prompt-rewrite field. A future in-process mod or carefully designed command/skill UX is needed for those semantics. Trusted project-specific config/precedence layers, file-backed templates, initial-task/image continuity, exact transcript squashing, and exhaustive reset/abort/dismissal races are also not yet ported. The CLI hook runner's noninteractive lifecycle cannot promise pi's TUI checkpoint semantics.

## Evidence

Feasibility P1–P7 passed with Claude Code CLI 2.1.351 against a scripted Anthropic-compatible local endpoint: headless CLI, resume, Stop-block continuation, MCP registration/call, UserPromptSubmit blocking, two Actor iterations with one resumed Critic, `systemMessage` notice channel, and interrupt handling. A second real-CLI run after integration passed two Actor iterations and produced Actor result `Actor iteration two, applied: FIXED.`. The Z.AI smoke was attempted through a workspace-local LiteLLM proxy at the official Anthropic-compatible base URL with model `glm-5.4`; Z.AI returned HTTP 429/code `1113` (insufficient balance or no resource package). This is a provider-side billing/quota failure, so no live-model success or quality claim is made. The provider key and proxy master key were kept in an owner-only local env file outside the repository.

Deterministic tests currently cover decision parsing, config defaults/validation, prompt rendering integration, private prompt queue semantics, and a fake-child end-to-end handoff/resume. Run `npm test`; validate the plugin with `claude plugin validate .`.
