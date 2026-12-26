# Changelog

## [Unreleased]

## [0.3.1]

### Fixed

- Align package and lockfile versions with the published release (`0.3.1`).
- Align the plugin manifest version so installers can recognize this release.

This is a release-metadata correction; the Actor–Critic workflow is unchanged.

## [0.3.0]

### Changed settings

Old names are rejected with a hint to the new one. `/actor-critic` uses the same names.

| Before                                         | Now                                                     |
| ---------------------------------------------- | ------------------------------------------------------- |
| `followupFraming`                              | `followupAs`                                            |
| `midTaskInputTarget`                           | `midTaskInput`                                          |
| `formulateTaskWithCritic`                      | `criticFirst`                                           |
| `criticReviewCheckpoint`                       | `askBeforeReview`                                       |
| `maxIterations`, `ACTOR_CRITIC_MAX_ITERATIONS` | `maxRounds`, `ACTOR_CRITIC_MAX_ROUNDS`                  |
| `criticThinkingLevel`                          | `criticThinking`, only levels that Claude Code supports |

Needs Node.js 22.18, because the hooks are TypeScript now.

### Added

- Live output of the Critic in the transcript and under the prompt.
- `show`: see both agents, only the Actor, or only the Critic.
- `bilingual`: explicit language rules for both agents.
- `criticFirst`, which was not supported before.
- The Critic knows the project's `CLAUDE.md`.

### Fixed

- The Critic never worked with a Claude subscription login, and nobody was told.
- After an interrupted turn or a failed review, your next prompt was swallowed as a note to the Critic.
- A hook that was killed at the wrong moment blocked every later prompt.
- `/actor-critic off` could not stop a running review.
- A late cancellation from an older task could clear its replacement task.
- `cd` during a task lost the state of the session.
- Plain text from the Critic, without a tool call, now counts as a follow-up, like in the pi version.
- A line of output from Claude Code that is not JSON (a warning, for example) stopped the review with an error.
