import assert from "node:assert/strict";
import test from "node:test";
import { legacyProfileId } from "../artifacts/runsecrets/src/lib/profile-handle.js";

test("preserves previously shared UUID-style profile links", () => {
  assert.equal(legacyProfileId("orbit_35113cdceaba43d1a7178b76d4968fd1"), "35113cdc-eaba-43d1-a717-8b76d4968fd1");
});
test("short tags are looked up by username, not treated as account IDs", () => {
  assert.equal(legacyProfileId("orbit_7k2p"), null);
});
test("rejects malformed or unrelated legacy links", () => {
  for (const input of [null, "", "orbit_123", "unknown_" + "a".repeat(32), "orbit_" + "g".repeat(32)]) {
    assert.equal(legacyProfileId(input), null);
  }
});
