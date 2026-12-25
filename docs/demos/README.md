# Live demo

Real `claude-haiku-5-5` calls on main `2031b428503f3e50eefb98caa35a67f603efef02`; no scripted model responses.
The chronological replay uses the project's established visual theme, not a native TUI capture.
Exact message paragraphs and marked code/test excerpts are shown; workspace paths are shortened.
A three-second opening shows the original user task before the Critic starts; only the final workflow-instruction paragraph is omitted and labeled. The remaining recorded frames and their timings are unchanged.

Idle time and repetitive setup are omitted. No reasoning blocks are included.

## Recorded workflow

Critic formulates Stage 1 → Actor implements → Critic reads files and runs tests →
Actor implements Stage 2 → Critic reads files, reruns checks and calls `finish_task`.
Two genuine Actor iterations; no inserted cycles or translated messages.
Actor reports in English, Critic in Russian; handoffs to the Actor are in English.
Review notes are user-only, not instructions sent to the Actor.

Native run: 61.45 seconds, 13 recorded provider requests.
The unit and shell checks were also rerun independently after completion.

## Configuration

```json
{
	"enabled": true,
	"criticFirst": true,
	"show": "both",
	"actorLanguage": "en",
	"criticLanguage": "ru",
	"bilingual": true,
	"followupAs": "critique",
	"maxRounds": 4,
	"criticModel": "claude-haiku-5-5"
}
```

## Original task

```text
Build a small dependency-free duration-to-seconds CLI in the current directory.
Stage 1: duration.mjs exports parseDuration(input); duration.test.mjs uses node:test. Accept ordered non-negative integer h/m/s tokens with optional spaces: 1h30m and 1h 30m = 5400; 45s = 45; 0s = 0. Reject empty input, negatives, fractions, unknown or repeated units, bad order and junk. Run node --test duration.test.mjs. Stop for review.
Stage 2, only after the Critic requests it: add cli.mjs taking exactly one duration argument, printing only seconds plus newline on success, or a useful stderr error and exit 1. Add test/cli.sh with one valid CLI case and one invalid case, without temporary files. Run the unit tests and bash test/cli.sh.
Use two separate acceptance checkpoints: the Critic formulates Stage 1 first, the Actor implements only Stage 1 and stops, the Critic reads the files and runs the tests before requesting Stage 2, then independently checks Stage 2 before finish_task. Do not combine stages. No dependencies, commits, subagents, delegation, or extra files. Keep all visible messages to one short sentence; review and each actionable handoff to at most two short sentences. Reports to the user: Actor English, Critic Russian. Agent-to-agent instructions must use the recipient's configured language. Do not repeat the specification in reports. A task is complete only after the final Critic checks.
```
