import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_CONFIG, parseConfig } from "../scripts/config.mjs";

describe("displayMode and languageRules", () => {
  it("defaults to both and no language rules", () => {
    assert.equal(DEFAULT_CONFIG.displayMode, "both");
    assert.equal(parseConfig({}).languageRules, false);
  });

  it("accepts actor and rejects critic-only (not possible on hook-based hosts)", () => {
    assert.equal(parseConfig({ displayMode: "actor" }).displayMode, "actor");
    assert.throws(() => parseConfig({ displayMode: "critic" }), /displayMode must be one of/);
  });

  it("rejects renamed settings with a pointer to the new name", () => {
    assert.throws(() => parseConfig({ followupFraming: "user" }), /renamed to "followupFormat"/);
  });

  it("adds per-recipient language rules when enabled", () => {
    const config = parseConfig({ actorLanguage: "ru", criticLanguage: "en", languageRules: true });
    assert.match(
      config.prompts.actorLanguageInstruction,
      /write all messages to the Critic in English/,
    );
    assert.match(config.prompts.criticLanguageInstruction, /write all messages to the Actor in/);
  });
});
