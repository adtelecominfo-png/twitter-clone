import test from "node:test";
import assert from "node:assert/strict";
import { getActivityScore, getCommentCount } from "../artifacts/runsecrets/src/lib/post-metrics.js";

test("uses reply totals rather than the length of the count summary", () => {
  assert.equal(getCommentCount({ comments: [{ count: 26 }] }), 26);
  assert.equal(getCommentCount({ comments: [{ count: 0 }] }), 0);
});
test("ranks activity correctly without fetching reply bodies in the feed", () => {
  const a = { comments: [{ count: 20 }], likes: [], reposts: [] };
  const b = { comments: [{ count: 1 }], likes: [{ user_id: "member" }], reposts: [] };
  assert(getActivityScore(a) > getActivityScore(b));
  assert.equal(getActivityScore(b), 3);
});
test("supports empty counts and extracted references", () => {
  assert.equal(getCommentCount({}), 0);
  assert.equal(getCommentCount({ comments: [{ id: "reply" }] }), 1);
});
