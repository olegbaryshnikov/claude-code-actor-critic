# Claude Code Actor-Critic

**Code is a draft. Give it a Critic.**

A plugin for [Claude Code](https://code.claude.com). You describe a task and the **Actor**, your
normal session, works on it. Then the **Critic**, a second Claude Code session in the same folder,
reads the files, runs the checks and sends the Actor back to work until the task is really done.

![The user task appears first; the Russian-speaking Critic guides and verifies two English-speaking Actor stages](docs/demos/actor-critic-live.gif)

_Real run · `criticFirst: true` · Actor EN / Critic RU · `bilingual: true` · `show: "both"`. [Demo notes](docs/demos/README.md). Chronological replay, not native UI; waits removed and excerpts marked._

## How it works

```mermaid
flowchart LR
    You -- task --> Actor
    Actor -- result --> Critic
    Critic -- follow-up --> Actor
    Critic -- review, summary --> You
    You -. notes .-> Critic
```

- Both agents keep their own session, so neither sees the other's thoughts.
- The Critic ends every review with a tool call: `submit_followup` (more work) or `finish_task` (done).
- Its review notes are for you. The Actor only gets the follow-up.

## Install

You need Node.js 22.18 or newer and Claude Code with plugin mods (tested with 2.1.358).

```sh
claude plugin install actor-critic --marketplace olegbaryshnikov/claude-code-actor-critic
```

Restart Claude Code. To update later: `claude plugin update actor-critic@claude-code-actor-critic`

## Use

Start `claude` in your project and describe a task as usual.

|                                    |                                                              |
| ---------------------------------- | ------------------------------------------------------------ |
| Type a message during a task       | The Critic gets it, the Actor is not disturbed               |
| <kbd>Esc</kbd>                     | Stops whoever is working, Actor or Critic, and ends the task |
| `/actor-critic`                    | Shows all settings and the state of the loop                 |
| `/actor-critic <setting> <value>`  | Changes a setting for this session, `default` undoes it      |
| `/actor-critic on`, `off`, `reset` | Switches the Critic, or starts over with a fresh one         |
| `/critic <note>`                   | Sends a note to the Critic                                   |

### See what the Critic is doing

While the Critic works, everything it writes and every command it has run appears in the transcript,
marked with `actor-critic:`. The line under the prompt shows the running command and the time. If the
Critic fails, you see the reason, and your next prompt goes to the Actor as usual.

Use `show` to choose whose output you want to see: `both`, only the `actor`, or only the `critic`.
You can switch at any time with `/actor-critic show critic`.

## Settings

Put them in `~/.claude/actor-critic/config.json`:

```json
{
	"show": "both",
	"maxRounds": 5,
	"criticModel": "haiku",
	"criticThinking": "high"
}
```

| Setting           | Default                                  |                                                                                                                  |
| ----------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `enabled`         | `true`                                   | Turns the Critic on or off.                                                                                      |
| `show`            | `"both"`                                 | Whose output you see: `"both"`, `"actor"` or `"critic"`.                                                         |
| `maxRounds`       | `10`                                     | How many follow-ups the Critic may send per task. `0` means no limit.                                            |
| `followupAs`      | `"user"`                                 | How a follow-up reaches the Actor: `"user"`, as plain text, or `"critique"`, marked as another agent's critique. |
| `midTaskInput`    | `"critic"`                               | Who gets what you type during a task: `"critic"` or `"actor"`.                                                   |
| `criticFirst`     | `false`                                  | The Critic reads your request first and writes the Actor's task.                                                 |
| `askBeforeReview` | `false`                                  | Asks you for a note before every review.                                                                         |
| `actorLanguage`   | not set                                  | Language of the Actor, for example `"ru"`.                                                                       |
| `criticLanguage`  | not set                                  | Language of the Critic.                                                                                          |
| `bilingual`       | `false`                                  | Tells each agent which language to use for whom, see below.                                                      |
| `criticModel`     | your model                               | For example `"haiku"`.                                                                                           |
| `criticThinking`  | your setting                             | `"low"`, `"medium"`, `"high"`, `"xhigh"` or `"max"`.                                                             |
| `criticTools`     | `["read", "bash", "grep", "find", "ls"]` | Tools the Critic may use.                                                                                        |
| `prompts`         | built-in                                 | [Your own prompts](docs/prompts.md)                                                                              |

The same names work in the session: `/actor-critic maxRounds 5`. The variables `ACTOR_CRITIC_MODEL`
and `ACTOR_CRITIC_MAX_ROUNDS` override the file.

### Two languages

With `actorLanguage` and `criticLanguage` each agent works in its own language. Add `bilingual` to
make the rules explicit in both prompts. For example, with

```json
{ "actorLanguage": "en", "criticLanguage": "ru", "bilingual": true, "followupAs": "critique" }
```

the Critic writes to you in Russian and to the Actor only in English, and the Actor writes to you in
English and to the Critic only in Russian. `"critique"` helps here, because otherwise the Actor
cannot tell the Critic's messages from yours.

Languages: `en`, `ru`, `zh-CN`, `es`, `pt`, `fr`, `de`, `ja`, `ko`, `ar`, `hi`.

## Good to know

- **The Critic may run shell commands without asking you.** Remove `bash` from `criticTools` if you
  do not want that.
- It uses your login and the project's `CLAUDE.md`, but no hooks and no MCP servers.
- With `show: "actor"` Claude Code still prints each follow-up, because it is the Actor's next instruction.
- `claude -p` runs the same loop, without live output and questions.
- One review can take up to 10 minutes.
- The state of each session is stored in `~/.claude/actor-critic/sessions`, readable only for you.

## Development

```sh
npm install
npm run check           # lint, types and tests, no model is called
claude plugin validate .
claude plugin test .
npm run test:real-cli   # the real Claude Code with a scripted local API
```

`src/core` is shared with the [pi](https://github.com/olegbaryshnikov/pi-actor-critic) and
[Codex](https://github.com/olegbaryshnikov/codex-actor-critic) versions, `src/loop.ts` and
`src/state.ts` with Codex. Keep files with the same name identical.
