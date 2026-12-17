import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  commitReviewState,
  freshState,
  loadState,
  saveState,
  statePathFor,
} from "../scripts/state.mjs";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "actor-state-race-"));
  const input = { session_id: "session", cwd: dir };
  const env = { ACTOR_CRITIC_STATE_DIR: join(dir, "state") };
  const path = statePathFor(input, env);
  saveState(path, freshState(input.session_id));
  return { dir, env, input, path };
}

test("off/reset generation invalidates a pending review without restoring stale state", () => {
  const { dir, env, input, path } = setup();
  try {
    const snapshot = loadState(input, env).state;
    const current = loadState(input, env).state;
    current.enabled = false;
    current.phase = "idle";
    current.generation += 1;
    current.clarifications = [{ id: "new", text: "keep this", receivedAt: "now" }];
    saveState(path, current);
    const result = commitReviewState(
      path,
      snapshot,
      { ...snapshot, enabled: true, phase: "reviewing" },
      [],
    );
    assert.deepEqual(result, { committed: false, reason: "session_changed" });
    const persisted = loadState(input, env).state;
    assert.equal(persisted.enabled, false);
    assert.deepEqual(
      persisted.clarifications.map((item) => item.text),
      ["keep this"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a clarification accepted during review is preserved and makes the old decision stale", () => {
  const { dir, env, input, path } = setup();
  try {
    const snapshot = loadState(input, env).state;
    const current = loadState(input, env).state;
    current.clarifications = [{ id: "late", text: "late clarification", receivedAt: "now" }];
    saveState(path, current);
    const result = commitReviewState(path, snapshot, { ...snapshot, phase: "reviewing" }, []);
    assert.deepEqual(result, { committed: false, reason: "new_clarification" });
    assert.equal(loadState(input, env).state.clarifications[0].text, "late clarification");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
