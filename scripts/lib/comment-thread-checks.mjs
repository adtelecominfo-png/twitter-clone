import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { sleep } from "./preview-browser.mjs";

function checked(result) {
  assert(!result.error, `Comment-thread fixture failed (${result.error?.code})`);
  return result.data;
}

export async function checkCommentThreads(browser, { postId, foreignPostId, client, otherClient, authorId, otherAuthorId }) {
  const parent = checked(await otherClient.from("comments").insert({
    post_id: postId, author_id: otherAuthorId, body: "Temporary comment for direct replies",
  }).select("id").single());
  checked(await otherClient.from("comments").insert(Array.from({ length: 26 }, (_, index) => ({
    post_id: postId, author_id: otherAuthorId, parent_comment_id: parent.id, body: `Temporary child page ${index + 1}`,
  }))));
  const crossPost = await client.from("comments").insert({
    post_id: foreignPostId, author_id: authorId, parent_comment_id: parent.id, body: "Invalid cross-post reply",
  });
  assert.equal(crossPost.error?.code, "23514", "Cross-post comment parent was accepted");
  const forgedCount = await client.from("comments").insert({
    post_id: postId, author_id: authorId, body: "Invalid counter", reply_count: 999,
  });
  assert.equal(forgedCount.error?.code, "42501", "A student could forge a reply counter");

  await browser.waitFor(`document.querySelector('[data-reply-action="${parent.id}"]')!==null`, "new parent comment");
  await browser.evaluate(`document.querySelector('[data-reply-action="${parent.id}"]').click()`);
  const field = `[data-comment-reply-input="${parent.id}"]`;
  await browser.fill(field, "Draft to cancel");
  await browser.evaluate(`document.querySelector('${field}').closest('form').querySelector('button[type=button]').click()`);
  assert(await browser.evaluate(`document.getElementById('comment-composer-${parent.id}').hidden`), "Cancel did not close the comment composer");
  await browser.evaluate(`document.querySelector('[data-reply-action="${parent.id}"]').click()`);
  assert.equal(await browser.evaluate(`document.querySelector('${field}').value`), "");
  const firstBody = "Temporary direct reply from the browser";
  const rejectedBody = "Temporary invalid draft: do-not-publish@example.invalid";
  await browser.fill(field, rejectedBody);
  await browser.evaluate(`document.querySelector('${field}').closest('form').requestSubmit()`);
  await browser.waitFor(`document.querySelector('${field}').closest('form').querySelector('[role=alert]')!==null`, "server-rejected reply notice");
  assert.equal(await browser.evaluate(`document.querySelector('${field}').value`), rejectedBody, "Failed reply lost its draft");
  await browser.fill(field, firstBody);
  await browser.evaluate(`document.querySelector('${field}').closest('form').requestSubmit()`);
  await browser.waitFor(`Array.from(document.querySelectorAll('#comment-thread-${parent.id} p')).some(p=>p.textContent===${JSON.stringify(firstBody)})`, "direct reply persisted");
  const first = checked(await client.from("comments").select("id,parent_comment_id").eq("post_id", postId).eq("body", firstBody).single());
  assert.equal(first.parent_comment_id, parent.id);
  assert.equal(checked(await client.from("comments").select("reply_count").eq("id", parent.id).single()).reply_count, 27);
  const editedBody = "Temporary edited direct reply from the browser";
  await browser.waitFor(`document.querySelector('[data-comment-edit="${first.id}"]')!==null`, "own comment edit control");
  await browser.evaluate(`document.querySelector('[data-comment-edit="${first.id}"]').click()`);
  const editField = `[data-comment-edit-input="${first.id}"]`;
  await browser.fill(editField, editedBody);
  await browser.evaluate(`document.querySelector('[data-comment-edit-save="${first.id}"]').click()`);
  await browser.waitFor(`document.querySelector('#comment-${first.id} [data-testid="comment-edited-status"]')!==null`, "comment edit timestamp");
  assert(await browser.evaluate(`document.querySelector('#comment-${first.id} p')?.textContent===${JSON.stringify(editedBody)}`), "The edited reply text was not shown");
  const editedComment = checked(await client.from("comments").select("edited_at,parent_comment_id").eq("id", first.id).single());
  assert(editedComment.edited_at && editedComment.parent_comment_id === parent.id, "Comment edits changed thread ownership or did not save the server timestamp");
  const foreignEdit = checked(await otherClient.from("comments").update({ body: "Foreign edit attempt" }).eq("id", first.id).select("id"));
  assert.equal(foreignEdit.length, 0, "Another student could edit this reply");
  const notifications = checked(await otherClient.from("notifications").select("id").eq("post_id", postId).eq("actor_id", authorId).eq("kind", "comment"));
  assert.equal(notifications.length, 1, "Comment author did not receive exactly one reply notification");
  await browser.waitFor(`document.querySelectorAll('#comment-thread-${parent.id} [data-reply-id]').length===25`, "first child page");
  await browser.evaluate(`Array.from(document.querySelectorAll('#comment-thread-${parent.id} button')).find(b=>b.textContent==='Load more replies').click()`);
  await browser.waitFor(`document.querySelectorAll('#comment-thread-${parent.id} [data-reply-id]').length===27`, "remaining child page");

  let previous = first.id;
  for (let depth = 2; depth <= 3; depth++) {
    await browser.evaluate(`document.querySelector('[data-reply-action="${previous}"]').click()`);
    const selector = `[data-comment-reply-input="${previous}"]`;
    const text = `Temporary nested browser reply at depth ${depth}`;
    await browser.fill(selector, text);
    await browser.evaluate(`document.querySelector('${selector}').closest('form').requestSubmit()`);
    await browser.waitFor(`Array.from(document.querySelectorAll('#comment-thread-${previous} p')).some(p=>p.textContent===${JSON.stringify(text)})`, "reply to a reply");
    previous = checked(await client.from("comments").select("id").eq("post_id", postId).eq("body", text).single()).id;
  }
  await browser.evaluate(`document.querySelector('[data-reply-action="${previous}"]').click()`);
  for (const width of [320,390,768,1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width,height:844,deviceScaleFactor:1,mobile:width<=680 });
    const fits = await browser.evaluate(`(()=>{
      const a=document.getElementById('comment-${first.id}').getBoundingClientRect();
      const b=document.getElementById('comment-${previous}').getBoundingClientRect();
      return document.documentElement.scrollWidth<=innerWidth && b.width>=a.width-2 && b.left>=0 && b.right<=innerWidth;
    })()`);
    assert(fits, `Deep reply thread becomes too narrow or overflows at ${width}px`);
    const input = `[data-comment-reply-input="${previous}"]`;
    if(width<=680)assert(await browser.evaluate(`parseFloat(getComputedStyle(document.querySelector('${input}')).fontSize)>=16`), "Nested reply text too small on mobile");
    await browser.evaluate(`document.querySelector('${input}').scrollIntoView({block:'center'})`);
    await sleep(500);
    await mkdir("generated-artifacts/comment-threads", {recursive:true});
    const image = await browser.send("Page.captureScreenshot", {format:"jpeg",quality:80});
    await writeFile(`generated-artifacts/comment-threads/${width}-reply.jpg`,Buffer.from(image.data,"base64"));
  }
  await browser.navigate(`/post/${postId}`);
  await browser.waitFor(`document.querySelector('[data-reply-action="${parent.id}"]')!==null`, "comment after reload");
  await browser.evaluate(`document.querySelector('[aria-controls="comment-thread-${parent.id}"]').click()`);
  await browser.waitFor(`document.getElementById('comment-${first.id}')!==null`, "persisted thread after reload");
  console.log("PASS per-comment replies, nested replies, child pagination, author notifications, draft recovery, and responsive thread width");
}
