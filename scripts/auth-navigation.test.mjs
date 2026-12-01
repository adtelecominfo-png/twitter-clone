import test from "node:test";
import assert from "node:assert/strict";
import { safeNextPath } from "../artifacts/runsecrets/src/lib/auth-navigation.js";

test("keeps an internal post reply destination", () => {
  assert.equal(safeNextPath("/post/123#replies"), "/post/123#replies");
});
test("rejects external and protocol-relative redirects", () => {
  for (const value of ["https://example.invalid", "//example.invalid", "/\\example.invalid", "/\n/example.invalid", null, ""]) {
    assert.equal(safeNextPath(value), "/");
  }
});
