import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser, sleep } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live account tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live message test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const setupResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(setupResponse.ok, "An operator key is unavailable; live message tests cannot run.");
const keys = await setupResponse.json();
const operatorKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(operatorKey, "No operator key is available for temporary account cleanup.");
const service = createClient(url, operatorKey, options);
const students = [];
let browser;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || "service error"}).`);
  return result.data;
}

async function setMessagePermission(student, permission) {
  const existing = checked(await student.client.from("account_preferences")
    .select("user_id").eq("user_id", student.id).maybeSingle(), "Read message settings");
  if (existing) {
    checked(await student.client.from("account_preferences").update({ message_permission: permission })
      .eq("user_id", student.id), "Update message settings");
  } else {
    checked(await student.client.from("account_preferences").insert({ user_id: student.id, message_permission: permission }),
      "Create message settings");
  }
}

async function login(email, password) {
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", email);
  await browser.fill("input[type=password]", password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in feed");
}

try {
  for (let index = 0; index < 3; index++) {
    const email = `runsecrets-messages-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary message verification" },
    }), "Create temporary message account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary message account");
    students.push({ id: user.id, email, password, client });
  }

  const [owner, sender, other] = students;
  const ownerProfile = checked(await service.from("profiles").select("username").eq("id", owner.id).single(), "Read anonymous profile");
  await setMessagePermission(owner, "none");
  const blockedRequest = await sender.client.rpc("request_private_message", {
    target_user_id: owner.id, first_message: "This request should be declined by privacy settings.",
  });
  assert.equal(blockedRequest.error?.code, "P0001", "A student bypassed the recipient's no-requests setting.");
  await setMessagePermission(owner, "everyone");

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(sender.email, sender.password);
  await browser.navigate(`/profile/${ownerProfile.username}`);
  await browser.waitFor(`document.querySelector('a[href="/messages?to=${owner.id}"]') !== null`, "anonymous message profile action");
  await browser.evaluate(`document.querySelector('a[href="/messages?to=${owner.id}"]').click()`);
  await browser.waitFor("document.querySelector('[data-testid=\"first-private-message\"]') !== null", "new message request form");
  const opening = `A first private message ${randomUUID()}`;
  await browser.fill('[data-testid="first-private-message"]', opening);
  await browser.evaluate("document.querySelector('.message-request-form').requestSubmit()");
  await browser.waitFor("location.pathname === '/messages' && location.search.includes('requests')", "sent message request");
  const requestRow = checked(await sender.client.from("private_message_requests")
    .select("id,status,first_message").eq("sender_id", sender.id).eq("recipient_id", owner.id).single(), "Verify message request");
  assert.equal(requestRow.status, "pending");
  assert.equal(requestRow.first_message, opening);
  assert.equal(checked(await sender.client.from("private_messages").select("id").limit(10), "Check messages before acceptance").length, 0,
    "The opening message became readable before acceptance.");
  assert.equal(checked(await sender.client.from("private_conversations").select("id"), "Check conversations before acceptance").length, 0,
    "A conversation was created before acceptance.");

  await browser.navigate("/settings");
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button => button.textContent.includes('Sign out'))", "sign-out button");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button => button.textContent.includes('Sign out')).click()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('a[href=\"/login\"]') !== null", "signed-out state");
  await login(owner.email, owner.password);
  await browser.navigate("/messages?tab=requests");
  await browser.waitFor(`document.querySelector('[data-testid="message-request-${requestRow.id}"] [data-message-request-accept="${requestRow.id}"]') !== null`, "incoming message request");
  await browser.evaluate(`document.querySelector('[data-message-request-accept="${requestRow.id}"]').click()`);
  await browser.waitFor("location.pathname.startsWith('/messages/')", "accepted private conversation");
  const requestAfterAccept = checked(await owner.client.from("private_message_requests")
    .select("conversation_id,status").eq("id", requestRow.id).single(), "Verify accepted request");
  assert.equal(requestAfterAccept.status, "accepted");
  assert(requestAfterAccept.conversation_id);
  const conversationId = requestAfterAccept.conversation_id;
  const firstMessage = checked(await owner.client.from("private_messages").select("id,body,sender_id")
    .eq("conversation_id", conversationId).single(), "Verify opening message delivery");
  assert.equal(firstMessage.body, opening);
  assert.equal(firstMessage.sender_id, sender.id);
  await browser.waitFor(`document.querySelector('[data-testid="private-message-${firstMessage.id}"]') !== null`, "opening message in thread");

  const reply = `A private reply from the recipient ${randomUUID()}`;
  await browser.evaluate(`document.querySelector('[data-testid="message-reply-${firstMessage.id}"]').click()`);
  await browser.waitFor("document.querySelector('.message-replying strong')?.innerText.includes('Replying to')", "reply composer context");
  await browser.fill("#private-message-draft", reply);
  await browser.evaluate("document.querySelector('form.message-composer').requestSubmit()");
  await browser.waitFor(`Array.from(document.querySelectorAll('.message-bubble')).some(node => node.textContent.includes(${JSON.stringify(reply)}))`, "reply sent from the conversation");
  const replyMessage = checked(await owner.client.from("private_messages").select("id,sender_id,body,reply_to_id")
    .eq("conversation_id", conversationId).eq("body", reply).single(), "Verify the private reply");
  assert.equal(replyMessage.reply_to_id, firstMessage.id, "The reply was not linked to the selected message.");
  const messages = checked(await sender.client.from("private_messages").select("id,sender_id,body,reply_to_id")
    .eq("conversation_id", conversationId).order("created_at"), "Check messages for the other member");
  assert(messages.some((item) => item.body === reply && item.sender_id === owner.id && item.reply_to_id === firstMessage.id),
    "The other participant did not receive the linked reply.");
  await browser.evaluate(`document.querySelector('[data-testid="message-reaction-menu-${replyMessage.id}"]').click()`);
  await browser.waitFor("document.querySelector('[aria-label=\"Choose a message reaction\"]') !== null", "message reaction choices");
  await browser.evaluate(`document.querySelector('[data-message-reaction="${replyMessage.id}"][data-emoji="💛"]').click()`);
  await browser.waitFor(`document.querySelector('[data-testid="private-message-${replyMessage.id}"] .message-reactions button[data-emoji="💛"]')?.getAttribute('aria-pressed') === 'true'`, "saved private-message reaction");
  const ownerReactions = checked(await owner.client.rpc("list_private_message_reactions", { target_message_ids: [replyMessage.id] }), "Read own message reaction");
  const senderReactions = checked(await sender.client.rpc("list_private_message_reactions", { target_message_ids: [replyMessage.id] }), "Read participant message reaction");
  assert.equal(ownerReactions[0]?.reaction_count, 1);
  assert.equal(ownerReactions[0]?.viewer_reacted, true);
  assert.equal(senderReactions[0]?.viewer_reacted, false);
  const outsiderReactions = checked(await other.client.rpc("list_private_message_reactions", { target_message_ids: [replyMessage.id] }), "Check outsider reaction privacy");
  assert.equal(outsiderReactions.length, 0, "An outsider could read private-message reaction state.");
  const outsiderReaction = await other.client.rpc("toggle_private_message_reaction", { target_message_id: replyMessage.id, target_emoji: "👀" });
  assert.equal(outsiderReaction.error?.code, "P0001", "An outsider reacted to a private message.");
  await browser.evaluate(`document.querySelector('[data-testid="message-report-${firstMessage.id}"]').click()`);
  await browser.waitFor(`document.querySelector('#report-message-${firstMessage.id}') !== null`, "private-message report form");
  const reportReason = `A test-only report for ${randomUUID()}`;
  await browser.fill(`#report-message-${firstMessage.id}`, reportReason);
  await browser.evaluate(`document.querySelector('[data-testid="private-message-${firstMessage.id}"] .message-report-form').requestSubmit()`);
  await browser.waitFor("document.body.innerText.includes('Report sent privately to the RUNSecrets safety team.')", "private report confirmation");
  const messageReport = checked(await owner.client.from("reports").select("id,message_id,message_snapshot,target_type,reason")
    .eq("reporter_id", owner.id).eq("reason", reportReason).single(), "Verify confidential message report");
  assert.equal(messageReport.message_id, firstMessage.id);
  assert.equal(messageReport.target_type, "message");
  assert.equal(messageReport.message_snapshot, opening);
  assert.equal(checked(await sender.client.from("reports").select("id").eq("id", messageReport.id), "Check report visibility for message author").length, 0,
    "The reported student could read the reporter's identity or report details.");
  assert.equal(checked(await other.client.from("reports").select("id").eq("id", messageReport.id), "Check report visibility for an outsider").length, 0,
    "A non-participant could read a private-message report.");
  const privateConversations = checked(await sender.client.rpc("list_private_conversations"), "Read the sender's conversation list");
  assert.equal(Number(privateConversations.find((item) => item.conversation_id === conversationId)?.unread_count), 1,
    "A new message did not update the unread count.");
  const notifications = checked(await sender.client.from("notifications").select("kind")
    .eq("recipient_id", sender.id).eq("private_conversation_id", conversationId), "Read message notification");
  assert(notifications.some((item) => item.kind === "message"), "The sender did not receive the conversation notification.");

  const directory = "generated-artifacts/responsive-audit/private-messages";
  await mkdir(directory, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await sleep(150);
    const layout = await browser.evaluate(`(() => {
      const composer=document.querySelector('.message-composer'), send=composer?.querySelector('.message-send');
      const bubble=[...document.querySelectorAll('.message-bubble')].at(-1);
      const composerRect=composer?.getBoundingClientRect(), sendRect=send?.getBoundingClientRect(), bubbleRect=bubble?.getBoundingClientRect();
      const fabButton=document.querySelector('.floating-compose');
      const fab=fabButton?.getBoundingClientRect();
      const sendOverlap=Boolean(sendRect && fab && sendRect.left<fab.right && sendRect.right>fab.left && sendRect.top<fab.bottom && sendRect.bottom>fab.top);
      return {
        fits:document.documentElement.scrollWidth<=innerWidth && Boolean(composerRect && composerRect.left>=0 && composerRect.right<=innerWidth && bubbleRect && bubbleRect.left>=0 && bubbleRect.right<=innerWidth),
        controlsClear:!fabButton,
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,sendOverlap,postButtonPresent:Boolean(fabButton)
      };
    })()`);
    assert(layout.fits && layout.controlsClear, `Private messages do not fit at ${width}px: ${JSON.stringify(layout)}.`);
    const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
    await writeFile(`${directory}/${width}-conversation.jpg`, Buffer.from(data, "base64"));
  }

  await setMessagePermission(owner, "following");
  const deniedAfterSetting = await other.client.rpc("request_private_message", {
    target_user_id: owner.id, first_message: "This should require a follow.",
  });
  assert.equal(deniedAfterSetting.error?.code, "P0001", "Follow-only message permission was bypassed.");
  assert.equal(browser.exceptions.length, 0, "Private messaging produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Private messaging returned a server error.");
  console.log("PASS privacy-controlled requests, recipient acceptance, linked replies, private reactions, unread/notification state, and responsive layouts.");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  await Promise.all(students.map((student) => student.client.auth.signOut().catch(() => {})));
  for (const student of students) {
    const result = await service.auth.admin.deleteUser(student.id);
    if (result.error) cleanupFailed = true;
  }
  if (students.length) {
    const remaining = await service.from("profiles").select("id").in("id", students.map((student) => student.id));
    if (remaining.error || remaining.data?.length) cleanupFailed = true;
  }
  if (cleanupFailed) throw new Error("Message-test cleanup needs attention; temporary accounts may remain.");
  console.log("Removed temporary students and their message-test data.");
}
