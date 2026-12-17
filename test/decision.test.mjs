import test from "node:test";
import assert from "node:assert/strict";
import { parseDecision } from "../scripts/decision.mjs";

test("parses a verbatim follow-up payload", () => {
  assert.deepEqual(parseDecision("Notes\nDECISION:FOLLOWUP:  Change this exact thing.  "), {
    kind: "followup", text: "Change this exact thing."
  });
});
test("parses finish summaries", () => {
  assert.deepEqual(parseDecision("DECISION:FINISH:Checks pass."), { kind: "finish", text: "Checks pass." });
});
test("rejects missing, blank, or ambiguous decisions", () => {
  for (const text of ["nothing", "DECISION:FOLLOWUP:  ", "DECISION:FINISH:ok\nDECISION:FOLLOWUP:fix"]) {
    assert.equal(parseDecision(text), undefined);
  }
});
test("does not interpret decision-like text in the middle of a line", () => {
  assert.equal(parseDecision("Actor wrote DECISION:FINISH:done"), undefined);
});
