/** Stop hook: the Critic reviews the Actor's turn and either sends it back to work or accepts it. */
import { openFeed } from "./live.ts";
import { review } from "./loop.ts";
import { openState, readInput } from "./state.ts";
import { actorOutput } from "./transcript.ts";

if (process.env["ACTOR_CRITIC_CHILD"] !== "1") {
	const input = readInput();
	const feed = openFeed(openState(input));
	const response = await review({ input, output: actorOutput(input), cwd: input.cwd, feed });
	if (response !== undefined) {
		process.stdout.write(`${JSON.stringify(response)}\n`);
	}
}
