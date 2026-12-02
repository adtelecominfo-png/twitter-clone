import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
const realtimeChannels = [];
let browser;
let attachmentFixture;
let videoFixtureDirectory;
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

async function subscribeRealtime(client, topic, config) {
  await client.realtime.setAuth();
  const channel = client.channel(topic, { config });
  realtimeChannels.push({ client, channel });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Private realtime channel did not connect.")), 12_000);
    channel.subscribe((status, error) => {
      if (status === "SUBSCRIBED") {
        clearTimeout(timeout);
        resolve();
      } else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(status)) {
        clearTimeout(timeout);
        const reason = error?.message || (typeof error === "string" ? error : status);
        reject(new Error(`Private ${topic.split(":")[1]} realtime channel was not authorized (${reason}).`));
      }
    });
  });
  return channel;
}

async function waitForDeliveredMessage(client, messageId, label) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const message = checked(await client.from("private_messages").select("delivered_at")
      .eq("id", messageId).single(), label);
    if (message.delivered_at) return message;
    await sleep(250);
  }
  throw new Error(`${label} timed out.`);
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
  await setMessagePermission(owner, "none");
  const blockedRequest = await sender.client.rpc("request_private_message", {
    target_user_id: owner.id, first_message: "This request should be declined by privacy settings.",
  });
  assert.equal(blockedRequest.error?.code, "P0001", "A student bypassed the recipient's no-requests setting.");
  await setMessagePermission(owner, "everyone");

  const opening = `A first private message ${randomUUID()}`;
  const createdRequest = checked(await sender.client.rpc("request_private_message", {
    target_user_id: owner.id, first_message: opening,
  }), "Create private message request");
  const requestRow = checked(await sender.client.from("private_message_requests")
    .select("id,status,first_message").eq("id", createdRequest.request_id).single(), "Verify message request");
  assert.equal(requestRow.status, "pending");
  assert.equal(requestRow.first_message, opening);
  assert.equal(checked(await sender.client.from("private_messages").select("id").limit(10), "Check messages before acceptance").length, 0,
    "The opening message became readable before acceptance.");
  assert.equal(checked(await sender.client.from("private_conversations").select("id"), "Check conversations before acceptance").length, 0,
    "A conversation was created before acceptance.");

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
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
  await waitForDeliveredMessage(sender.client, firstMessage.id, "First message delivery receipt");
  const senderProfile = checked(await service.from("profiles").select("username").eq("id", sender.id).single(),
    "Read the temporary student's anonymous handle");
  const senderPresenceChannel = await subscribeRealtime(sender.client, `runsecrets:presence:${conversationId}`, {
    private: true, presence: { key: senderProfile.username },
  });
  const senderTypingChannel = await subscribeRealtime(sender.client, `runsecrets:typing:${conversationId}`, { private: true });
  await senderPresenceChannel.track({ username: senderProfile.username, onlineAt: new Date().toISOString() });
  await browser.waitFor(`document.querySelector('[data-testid="private-presence-status"]')?.innerText.includes('Online now')`, "private online status");
  await senderTypingChannel.send({
    type: "broadcast",
    event: "typing",
    payload: { username: senderProfile.username, typing: true },
  });
  await browser.waitFor(`document.querySelector('[data-testid="private-presence-status"]')?.innerText.includes('Typing')`, "private typing indicator");
  await senderTypingChannel.send({
    type: "broadcast",
    event: "typing",
    payload: { username: senderProfile.username, typing: false },
  });
  await browser.waitFor(`!document.querySelector('[data-testid="private-presence-status"]')?.innerText.includes('Typing')`, "typing indicator cleared");

  await browser.navigate("/settings/privacy");
  await browser.waitFor(`Array.from(document.querySelectorAll('[role="switch"]')).some(item => item.getAttribute('aria-label') === "Show when I'm online")`,
    "online-status privacy setting");
  await browser.evaluate(`Array.from(document.querySelectorAll('[role="switch"]')).find(item => item.getAttribute('aria-label') === "Show when I'm online").click()`);
  await browser.waitFor(`Array.from(document.querySelectorAll('[role="switch"]')).find(item => item.getAttribute('aria-label') === "Show when I'm online")?.getAttribute('aria-checked') === 'false'`,
    "online status hidden");
  await browser.waitFor("document.body.innerText.includes('Saved to your account.')", "saved presence privacy setting");
  await browser.navigate(`/messages/${conversationId}`);
  await browser.waitFor(`document.querySelector('[data-testid="private-presence-status"]')?.innerText.includes('Activity sharing off')`,
    "presence privacy reflected in chat");
  await senderTypingChannel.send({
    type: "broadcast",
    event: "typing",
    payload: { username: senderProfile.username, typing: true },
  });
  await browser.waitFor(`document.querySelector('[data-testid="private-presence-status"]')?.innerText.includes('Typing')`,
    "typing still works when online status is hidden");
  await senderTypingChannel.send({
    type: "broadcast",
    event: "typing",
    payload: { username: senderProfile.username, typing: false },
  });

  const reply = `A private reply from the recipient ${randomUUID()}`;
  await browser.evaluate(`document.querySelector('[data-testid="message-reply-${firstMessage.id}"]').click()`);
  await browser.waitFor("document.querySelector('.message-replying strong')?.innerText.includes('Replying to')", "reply composer context");
  await browser.fill("#private-message-draft", reply);
  await browser.evaluate("document.querySelector('form.message-composer').requestSubmit()");
  await browser.waitFor(`Array.from(document.querySelectorAll('.message-bubble')).some(node => node.textContent.includes(${JSON.stringify(reply)}))`, "reply sent from the conversation");
  const replyMessage = checked(await owner.client.from("private_messages").select("id,sender_id,body,reply_to_id,delivered_at")
    .eq("conversation_id", conversationId).eq("body", reply).single(), "Verify the private reply");
  assert.equal(replyMessage.reply_to_id, firstMessage.id, "The reply was not linked to the selected message.");
  assert.equal(replyMessage.delivered_at, null, "A new message should remain sent until the other student opens the conversation.");
  await browser.waitFor(`document.querySelector('[data-testid="private-message-${replyMessage.id}"] .message-delivery[aria-label="Sent"]') !== null`,
    "sent message indicator");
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
  checked(await sender.client.rpc("mark_private_conversation_read", { target_conversation_id: conversationId }),
    "Mark the private reply delivered");
  await browser.waitFor(`document.querySelector('[data-testid="private-message-${replyMessage.id}"] .message-delivery[aria-label="Delivered"]') !== null`,
    "delivered message indicator");
  const notifications = checked(await sender.client.from("notifications").select("kind")
    .eq("recipient_id", sender.id).eq("private_conversation_id", conversationId), "Read message notification");
  assert(notifications.some((item) => item.kind === "message"), "The sender did not receive the conversation notification.");

  attachmentFixture = `/tmp/runsecrets-private-message-${randomUUID()}.png`;
  await writeFile(attachmentFixture, Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/uuAAAAAASUVORK5CYII=",
    "base64",
  ));
  await browser.setFileInputFiles("#private-message-media", attachmentFixture);
  await browser.waitFor("document.querySelector('.message-attachment-preview img') !== null", "private photo preview");
  const photoCaption = `A private photo ${randomUUID()}`;
  await browser.fill("#private-message-draft", photoCaption);
  await browser.evaluate("document.querySelector('form.message-composer').requestSubmit()");
  await browser.waitFor(`Array.from(document.querySelectorAll('.message-bubble')).some(node => node.textContent.includes(${JSON.stringify(photoCaption)}))`, "photo message sent");
  const photoMessage = checked(await owner.client.from("private_messages")
    .select("id,body,attachment_path,attachment_kind")
    .eq("conversation_id", conversationId).eq("body", photoCaption).single(), "Verify private photo message");
  assert.equal(photoMessage.attachment_kind, "photo");
  assert.match(photoMessage.attachment_path, new RegExp(`^${conversationId}/${owner.id}/.+\\.png$`));
  const participantMedia = checked(await sender.client.storage.from("private-message-media")
    .createSignedUrl(photoMessage.attachment_path, 60), "Sign private media as the other participant");
  assert(participantMedia.signedUrl);
  const outsiderMedia = await other.client.storage.from("private-message-media")
    .createSignedUrl(photoMessage.attachment_path, 60);
  assert(outsiderMedia.error, "A student outside the conversation obtained a private media URL.");

  videoFixtureDirectory = await mkdtemp(join(tmpdir(), "runsecrets-private-message-"));
  const videoFixture = join(videoFixtureDirectory, "private-clip.webm");
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "testsrc2=size=240x135:rate=10",
    "-t", "1", "-an", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "120k",
    "-f", "webm", videoFixture,
  ], { stdio: "pipe", timeout: 30_000 });
  await browser.setFileInputFiles("#private-message-media", videoFixture);
  await browser.waitFor("document.querySelector('.message-attachment-preview video') !== null", "private video preview");
  const videoCaption = `A private video ${randomUUID()}`;
  await browser.fill("#private-message-draft", videoCaption);
  await browser.evaluate("document.querySelector('form.message-composer').requestSubmit()");
  await browser.waitFor("document.querySelector('video[aria-label=\"Private message video\"]') !== null", "private video sent and playable");
  const videoMessage = checked(await owner.client.from("private_messages")
    .select("id,attachment_path,attachment_kind").eq("conversation_id", conversationId).eq("body", videoCaption).single(),
  "Verify private video message");
  assert.equal(videoMessage.attachment_kind, "video");
  assert.match(videoMessage.attachment_path, new RegExp(`^${conversationId}/${owner.id}/.+\\.webm$`));
  const participantVideo = checked(await sender.client.storage.from("private-message-media")
    .createSignedUrl(videoMessage.attachment_path, 60), "Sign private video as the other participant");
  assert(participantVideo.signedUrl);
  const outsiderVideo = await other.client.storage.from("private-message-media")
    .createSignedUrl(videoMessage.attachment_path, 60);
  assert(outsiderVideo.error, "A student outside the conversation obtained a private video URL.");

  await browser.evaluate("document.querySelector('button[aria-label=\"Record voice note\"]').click()");
  await browser.waitFor("document.querySelector('button[aria-label=\"Stop voice recording\"]') !== null", "voice recording started");
  await sleep(1_200);
  await browser.evaluate("document.querySelector('button[aria-label=\"Stop voice recording\"]').click()");
  await browser.waitFor("document.querySelector('.message-attachment-preview audio') !== null", "voice note preview");
  await browser.evaluate("document.querySelector('form.message-composer').requestSubmit()");
  await browser.waitFor("document.querySelector('audio[aria-label=\"Private voice note\"]') !== null", "voice note sent and playable");
  const voiceMessage = checked(await owner.client.from("private_messages")
    .select("id,body,attachment_path,attachment_kind")
    .eq("conversation_id", conversationId).eq("attachment_kind", "voice").order("created_at", { ascending: false }).limit(1).single(),
  "Verify uploaded voice note");
  assert.equal(voiceMessage.body, null, "A voice-only message should not require caption text.");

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
      const mediaRects=[...document.querySelectorAll('.private-message-media')].map(node=>node.getBoundingClientRect());
      const toolRects=[...document.querySelectorAll('.message-attachment-button')].map(node=>node.getBoundingClientRect());
      const mobileNav=document.querySelector('.mobile-nav')?.getBoundingClientRect();
      return {
      media:mediaRects,
      fits:document.documentElement.scrollWidth<=innerWidth && Boolean(composerRect && composerRect.left>=0 && composerRect.right<=innerWidth && bubbleRect && bubbleRect.left>=0 && bubbleRect.right<=innerWidth),
      mediaFits:mediaRects.every(rect=>rect.left>=0 && rect.right<=innerWidth),
      controlsVisible:innerWidth>680 || (toolRects.length>=2 && toolRects.every(rect=>rect.bottom<=mobileNav?.top)),
        controlsClear:!fabButton,
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,sendOverlap,postButtonPresent:Boolean(fabButton)
      };
    })()`);
    assert(layout.fits && layout.mediaFits && layout.controlsVisible && layout.controlsClear, `Private messages do not fit at ${width}px: ${JSON.stringify(layout)}.`);
    await browser.evaluate("(() => { const thread=document.querySelector('.messages-thread'); if (thread) thread.scrollTop=thread.scrollHeight; return true; })()");
    await sleep(150);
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
  console.log("PASS private photo/video/voice schema, participant-only media links, voice capture, playback, message controls, and responsive layouts.");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  await Promise.all(realtimeChannels.map(({ client, channel }) =>
    client.removeChannel(channel).catch(() => { cleanupFailed = true; })));
  if (attachmentFixture) await rm(attachmentFixture, { force: true }).catch(() => { cleanupFailed = true; });
  if (videoFixtureDirectory) await rm(videoFixtureDirectory, { recursive: true, force: true }).catch(() => { cleanupFailed = true; });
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
