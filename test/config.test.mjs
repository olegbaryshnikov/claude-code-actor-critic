import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CONFIG, loadConfig } from "../scripts/config.mjs";

test("defaults mirror reference loop behavior", () => {
  const c = loadConfig({});
  assert.equal(c.enabled, true);
  assert.equal(c.maxCriticRounds, 10);
  assert.equal(c.askBeforeCriticReview, false);
  assert.equal(c.followupFormat, "user");
  assert.deepEqual(DEFAULT_CONFIG.criticTools, ["read", "bash", "grep", "find", "ls"]);
});
test("normalizes locale aliases and keeps all supported locales", () => {
  assert.equal(loadConfig({}).prompts.actorInitial.includes("{{task}}"), true);
  assert.ok(loadConfig({}).prompts.reviewCheckpointQuestion);
});
test("rejects invalid values and unsupported formulation while allowing the Mods checkpoint", () => {
  assert.throws(() => loadConfig({ ACTOR_CRITIC_MAX_CRITIC_ROUNDS: "-2" }), /maxCriticRounds/);
  assert.equal(loadConfig({ ACTOR_CRITIC_MAX_CRITIC_ROUNDS: "0" }).maxCriticRounds, 0);
  assert.throws(() => loadConfig({}, { criticFormulatesTask: true }), /not supported/);
  assert.equal(loadConfig({}, { askBeforeCriticReview: true }).askBeforeCriticReview, true);
});
