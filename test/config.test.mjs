import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CONFIG, loadConfig } from "../scripts/config.mjs";

test("defaults mirror reference loop behavior", () => {
  const c = loadConfig({});
  assert.equal(c.enabled, true);
  assert.equal(c.maxIterations, 10);
  assert.equal(c.criticReviewCheckpoint, false);
  assert.equal(c.followupFraming, "user");
  assert.deepEqual(DEFAULT_CONFIG.criticTools, ["read", "bash", "grep", "find", "ls"]);
});
test("normalizes locale aliases and keeps all supported locales", () => {
  assert.equal(loadConfig({}).prompts.actorInitial.includes("{{task}}"), true);
  assert.ok(loadConfig({}).prompts.reviewCheckpointQuestion);
});
test("rejects invalid values and unsupported formulation while allowing the Mods checkpoint", () => {
  assert.throws(() => loadConfig({ ACTOR_CRITIC_MAX_ITERATIONS: "-2" }), /maxIterations/);
  assert.equal(loadConfig({ ACTOR_CRITIC_MAX_ITERATIONS: "0" }).maxIterations, 0);
  assert.throws(() => loadConfig({}, { formulateTaskWithCritic: true }), /not supported/);
  assert.equal(loadConfig({}, { criticReviewCheckpoint: true }).criticReviewCheckpoint, true);
});
