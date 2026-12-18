# Design

The plugin keeps Actor and Critic in separate Claude Code sessions. The Critic subprocess runs with `--bare` and `--strict-mcp-config`, resumes its own session id, and receives the original task, queued clarifications, and assistant output for the current prompt boundary. It does not inherit the Actor transcript.

The Critic returns through a temporary, private MCP server exposing two structured tools:

- `submit_followup({ prompt, review? })`: `prompt` becomes the Actor's Stop-hook continuation; `review` is returned to the user through `systemMessage` only.
- `finish_task({ summary? })`: the summary is shown to the user without resuming the Actor.

Per-session state lives in an owner-only directory keyed by working directory and Claude session id. State writes are atomic and serialized. A generation check discards a Critic result if the session was disabled, reset, or reconfigured while the subprocess ran. Clarifications accepted during a review are preserved and make that result stale rather than being cleared from an old snapshot.

The Stop hook groups assistant text by the host transcript's `turnPromptId`, uses `last_assistant_message` as the final text, and ignores other prompts. If the transcript is unavailable or lacks a prompt id, it falls back to the final message field. The transcript may lag; the final message field remains authoritative for the last assistant response.

## Current boundaries

- Initial task formulation is not implemented and configuration enabling it is rejected. The optional pre-review checkpoint is a Mods `classic.Stop` handler backed by `$.ui.ask`; it defaults off and is skipped when the session is headless or the question is dismissed.
- Image/attachment continuity and trust-aware project-level configuration precedence are not implemented.
- Claude Code's managed plugins remain under organization policy even when the Critic subprocess uses `--bare`; no permission bypass is applied.
- The Critic subprocess is separate from the Actor transcript but is not an OS-level sandbox. Its configured tools still operate under the host's normal permissions and approvals.
