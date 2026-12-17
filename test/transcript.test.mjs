import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { currentIterationText } from "../scripts/transcript.mjs";

test("uses only assistant output in the current prompt boundary and trusts Stop final text", () => {
  const dir = mkdtempSync(join(tmpdir(), "actor-transcript-"));
  try {
    const transcript = join(dir, "session.jsonl");
    const entries = [
      {
        type: "assistant",
        turnPromptId: "old",
        message: { content: [{ type: "text", text: "old" }] },
      },
      {
        type: "assistant",
        turnPromptId: "current",
        message: { content: [{ type: "text", text: "step one" }] },
      },
      {
        type: "assistant",
        turnPromptId: "current",
        message: { content: [{ type: "text", text: "final from file" }] },
      },
    ];
    writeFileSync(transcript, entries.map((entry) => JSON.stringify(entry)).join("\n"));
    assert.equal(
      currentIterationText({
        transcript_path: transcript,
        prompt_id: "current",
        last_assistant_message: "final",
      }),
      "step one\n\nfinal",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("falls back to Stop final text if transcript is unavailable", () => {
  assert.equal(currentIterationText({ last_assistant_message: "final" }), "final");
});
