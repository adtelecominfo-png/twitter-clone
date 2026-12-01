import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser, sleep } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live community tests.");
}

const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live community-test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const keyResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
});
assert(keyResponse.ok, "An operator key is unavailable; live community tests cannot run.");
const keys = await keyResponse.json();
const serviceKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(serviceKey, "No operator key is available for community-test cleanup.");
const service = createClient(url, serviceKey, options);
const students = [];
const privateMediaPaths = [];
let browser;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || "service error"}).`);
  return result.data;
}

async function login(student) {
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null && document.querySelector('input[type=password]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", student.email);
  await browser.fill("input[type=password]", student.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await sleep(2000);
  const result = await browser.evaluate("({ ready: location.pathname === '/' && Boolean(document.querySelector('button[aria-label=\"Create post\"]')), error: document.querySelector('[role=\"alert\"]')?.textContent || '', path: location.pathname, heading: document.querySelector('h2')?.textContent || '', submit: document.querySelector('[data-auth-submit]')?.textContent || '' })");
  assert(result.ready, `Temporary student could not sign in: ${result.error || "no result shown"} (path ${result.path}, heading ${result.heading}, submit ${result.submit}).`);
}

async function makePost(body, poll = false) {
  await browser.evaluate("document.querySelector('button[aria-label=\"Create post\"]').click()");
  await sleep(300);
  const composer = await browser.evaluate("({ dialog: Boolean(document.querySelector('dialog[aria-label=\"Create a post\"]')), open: document.querySelector('dialog[aria-label=\"Create a post\"]')?.open || false, textarea: Boolean(document.querySelector('dialog[aria-label=\"Create a post\"] textarea')), path: location.pathname, hasLogin: Boolean(document.querySelector('input[type=email]')) })");
  assert(composer.textarea, `The community composer did not open: ${JSON.stringify(composer)}.`);
  assert(!(await browser.evaluate("document.body.innerText.includes('Your thought is out there.')")), "A previous publish confirmation remained in the reopened composer.");
  await browser.fill('dialog[aria-label="Create a post"] textarea', body);
  if (poll) {
    await browser.evaluate("(() => { const input=document.querySelector('dialog[aria-label=\"Create a post\"] [aria-label=\"Post category\"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,'poll'); input.dispatchEvent(new Event('change',{bubbles:true})); })()");
    await sleep(300);
    const pollState = await browser.evaluate("({ category: document.querySelector('dialog[aria-label=\"Create a post\"] [aria-label=\"Post category\"]')?.value, options: Boolean(document.querySelector('[data-testid=\"poll-choice-input-0\"]')), dialog: document.querySelector('dialog[aria-label=\"Create a post\"]')?.innerText || '' })");
    assert(pollState.options, `Community poll choices did not open: ${JSON.stringify(pollState)}.`);
    await browser.fill('[data-testid="poll-choice-input-0"]', "Morning");
    await browser.fill('[data-testid="poll-choice-input-1"]', "Evening");
  }
  await browser.evaluate("document.querySelector('dialog[aria-label=\"Create a post\"] form').requestSubmit()");
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(body)})`, "published community post");
}

try {
  const suffix = randomUUID().slice(0, 8);
  const slug = `campus-circle-${suffix}`;
  for (let index = 0; index < 3; index++) {
    const email = `runsecrets-community-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary community verification" },
    }), "Create temporary community account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary community account");
    students.push({ id: user.id, email, password, client });
  }
  const [creator, member, outsider] = students;
  const communityId = checked(await creator.client.rpc("create_community", {
    community_name: "Campus Circle Test",
    community_slug: slug,
    community_description: "A temporary public circle for live checks.",
    community_rules: "Keep it kind.",
  }), "Create temporary public community");
  assert(checked(await creator.client.rpc("is_community_moderator", { target_community_id: communityId }), "Check creator moderator access"));

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(creator);
  await browser.navigate(`/communities/${slug}`);
  await browser.waitFor(`document.body.innerText.includes('Campus Circle Test')`, "community page");
  assert(await browser.evaluate("document.body.innerText.includes('Keep it kind.')"), "Community rules were not shown.");

  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Edit details')).click()");
  await browser.waitFor("document.querySelector('button') && Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Save community details'))", "community edit form");
  await browser.fill('textarea[rows="3"]', "Be kind. Protect personal details.");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Save community details')).click()");
  await browser.waitFor("document.body.innerText.includes('Be kind. Protect personal details.')", "saved community rules");

  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(member);
  await browser.navigate(`/communities/${slug}`);
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Join circle'))", "community join control");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Join circle')).click()");
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Leave circle'))", "community membership");

  const thought = `A member thought ${suffix}`;
  await makePost(thought);
  const thoughtRow = checked(await service.from("posts").select("id,community_id,category")
    .eq("author_id", member.id).eq("body", thought).single(), "Read community post");
  assert.equal(thoughtRow.community_id, communityId, "The composer published outside the selected community.");

  const pollQuestion = `Study time ${suffix}?`;
  await makePost(pollQuestion, true);
  const pollRow = checked(await service.from("posts").select("id,community_id,category")
    .eq("author_id", member.id).eq("body", pollQuestion).single(), "Read community poll");
  assert.equal(pollRow.community_id, communityId);
  assert.equal(pollRow.category, "poll");

  const screenshots = "generated-artifacts/responsive-audit/communities";
  await mkdir(screenshots, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await sleep(150);
    const layout = await browser.evaluate("({ viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth })");
    assert(layout.page <= layout.viewport + 1, `Community page overflowed at ${width}px.`);
    if (width === 320 || width === 1280) {
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${screenshots}/${width}-feed.jpg`, Buffer.from(data, "base64"));
    }
  }
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 844, deviceScaleFactor: 1, mobile: true });
  await browser.evaluate("document.querySelector('button[aria-label=\"Create post\"]').click()");
  await browser.waitFor("document.querySelector('dialog.compose-dialog[open] textarea[aria-label=\"Write your post\"]') !== null", "community composer responsive state");
  const composeRect = await browser.evaluate("(() => { const rect=document.querySelector('dialog.compose-dialog').getBoundingClientRect(); return { left:rect.left,right:rect.right,width:innerWidth,scrollWidth:document.documentElement.scrollWidth }; })()");
  assert(composeRect.left >= 0 && composeRect.right <= composeRect.width && composeRect.scrollWidth <= composeRect.width + 1,
    `Community composer overflowed at 320px: ${JSON.stringify(composeRect)}.`);
  const { data: composerScreenshot } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
  await writeFile(`${screenshots}/320-composer.jpg`, Buffer.from(composerScreenshot, "base64"));

  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(outsider);
  await browser.navigate(`/communities/${slug}`);
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(thought)})`, "public community post visibility");
  assert(await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(pollQuestion)})`), "Public community poll was not visible.");

  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(creator);
  await browser.navigate("/communities");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Start a circle'))?.click()");
  await browser.waitFor("document.querySelector('input[placeholder=\"Late-night study lounge\"]') !== null", "community creation form");
  const privateSlug = `private-circle-${suffix}`;
  await browser.fill('input[placeholder="Late-night study lounge"]', "Private Circle Test");
  await browser.fill('input[placeholder="late-night-study"]', privateSlug);
  await browser.fill('textarea[placeholder="A place to share notes, questions, and late-night wins."]', "Only approved people should see this feed.");
  await browser.evaluate("(() => { const select=document.querySelector('select[aria-label=\"Community visibility\"]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'private'); select.dispatchEvent(new Event('change',{bubbles:true})); })()");
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor(`location.pathname === ${JSON.stringify(`/communities/${privateSlug}`)}`, "private community page");
  await browser.waitFor("document.body.innerText.includes('Use the floating + button to post to this circle.')", "private community composer context");
  const privateCommunity = checked(await creator.client.from("communities").select("id,visibility").eq("slug", privateSlug).single(), "Read private community");
  assert.equal(privateCommunity.visibility, "private", "The private visibility choice was not saved.");
  const privateThought = `Members only ${suffix}`;
  await makePost(privateThought);
  const privatePost = checked(await service.from("posts").select("id,community_id").eq("body", privateThought).single(), "Read private post");
  assert.equal(privatePost.community_id, privateCommunity.id);

  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(member);
  await browser.navigate(`/communities/${privateSlug}`);
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Request to join'))", "private join request control");
  assert(!(await browser.evaluate(`document.body.innerText.includes(${JSON.stringify(privateThought)})`)), "A non-member saw a private community post.");
  assert.equal(checked(await member.client.from("posts").select("id").eq("id", privatePost.id), "Check pending member feed").length, 0);
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Request to join')).click()");
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Cancel request'))", "pending membership request");

  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(creator);
  await browser.navigate(`/communities/${privateSlug}`);
  await browser.waitFor("Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Approve'))", "moderator join requests");
  await browser.evaluate("Array.from(document.querySelectorAll('button')).find(button=>button.textContent.includes('Approve')).click()");
  await browser.waitFor("!Array.from(document.querySelectorAll('button')).some(button=>button.textContent.includes('Approve'))", "approved membership request");
  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await login(member);
  await browser.navigate(`/communities/${privateSlug}`);
  await browser.waitFor(`document.body.innerText.includes(${JSON.stringify(privateThought)})`, "approved private member feed");
  const privatePollQuestion = `Private poll ${suffix}?`;
  await makePost(privatePollQuestion, true);
  const privatePoll = checked(await service.from("posts").select("id,community_id")
    .eq("body", privatePollQuestion).single(), "Read private poll");
  assert.equal(privatePoll.community_id, privateCommunity.id);
  assert.equal(checked(await outsider.client.rpc("get_poll_details", { target_post_ids: [privatePoll.id] }), "Check private poll isolation").length, 0);

  for (const width of [320, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await sleep(150);
    const layout = await browser.evaluate("({ viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth })");
    assert(layout.page <= layout.viewport + 1, `Private community page overflowed at ${width}px.`);
    if (width === 320 || width === 1280) {
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
      await writeFile(`${screenshots}/${width}-private-feed.jpg`, Buffer.from(data, "base64"));
    }
  }

  const privateImagePath = `${privateCommunity.id}/${member.id}/${randomUUID()}.jpg`;
  const imageBytes = new Uint8Array([255, 216, 255, 217]);
  checked(await member.client.storage.from("private-community-media").upload(privateImagePath, new Blob([imageBytes], { type: "image/jpeg" })), "Upload private community image");
  privateMediaPaths.push(privateImagePath);
  const memberImage = checked(await member.client.storage.from("private-community-media").createSignedUrl(privateImagePath, 60), "Open private community image");
  assert(memberImage.signedUrl, "An approved member did not receive a protected image link.");
  const outsiderImage = await outsider.client.storage.from("private-community-media").createSignedUrl(privateImagePath, 60);
  assert(outsiderImage.error, "A non-member received a private community image link.");
  assert.equal(checked(await outsider.client.from("posts").select("id").eq("community_id", privateCommunity.id), "Read private community posts").length, 0);
  assert.deepEqual(browser.exceptions, [], "The community page raised a browser exception.");
  assert.deepEqual(browser.serverErrors, [], "The community page returned a server error.");
  console.log("PASS public and private communities, approval requests, private posts/polls/media, and responsive layouts.");
} finally {
  if (browser) await browser.close();
  if (privateMediaPaths.length) {
    const { error } = await service.storage.from("private-community-media").remove(privateMediaPaths);
    if (error) console.error(`Cleanup failed for temporary private community media: ${error.message}`);
  }
  for (const student of students) {
    const { error } = await service.auth.admin.deleteUser(student.id);
    if (error) console.error(`Cleanup failed for temporary community student ${student.id}: ${error.message}`);
  }
  console.log("Removed temporary community students and their circles.");
}
