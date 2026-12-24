/** Passes the Critic's live output to `hooks/register.ts`: one JSON item per line. */
import { appendFileSync, writeFileSync } from "node:fs";
import { Feed } from "./core/feed.ts";
import type { Store } from "./core/store.ts";
import type { State } from "./state.ts";

export function feedPath(store: Store<State>): string {
	return `${store.path}.feed`;
}

export function openFeed(store: Store<State>): Feed {
	const path = feedPath(store);
	writeFileSync(path, "", { mode: 0o600 });
	return new Feed((item) => {
		if (item !== undefined) {
			appendFileSync(path, `${JSON.stringify(item)}\n`);
		}
	});
}
