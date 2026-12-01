import test from "node:test";
import assert from "node:assert/strict";
import { checkDatabaseReadiness, requireDatabaseReady } from "../artifacts/runsecrets/src/lib/database-readiness.js";

function database(errors = {}) {
  return { from(table) { return { select() { return { limit() { return Promise.resolve({ data: [], error: errors[table] || null }); } }; } }; } };
}

test("recognizes an accessible empty database as ready", async () => {
  assert.equal(await checkDatabaseReadiness(database()), "ready");
});
test("detects a missing core table without assuming keys are absent", async () => {
  assert.equal(await checkDatabaseReadiness(database({ posts: { code: "PGRST205" } })), "missing_schema");
});
test("does not treat invalid credentials as a ready database", async () => {
  assert.equal(await checkDatabaseReadiness(database({ profiles: { code: "PGRST301" } })), "unavailable");
});
test("blocks signup before creating an Auth user if the schema is absent", async () => {
  await assert.rejects(requireDatabaseReady(database({ profiles: { code: "PGRST205" } })), /migration/);
});
test("network failure remains an explicit unavailable state", async () => {
  assert.equal(await checkDatabaseReadiness({ from() { throw new Error("offline"); } }), "unavailable");
});
