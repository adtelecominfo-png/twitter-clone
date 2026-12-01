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
assert(ref && token && publicKey, "Live poll test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const publicClient = createClient(url, publicKey, options);
const setupResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(setupResponse.ok, "An operator key is unavailable; live poll tests cannot run.");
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

async function signInInBrowser(student) {
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", student.email);
  await browser.fill("input[type=password]", student.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in home feed");
}

try {
  for (let index = 0; index < 2; index++) {
    const email = `runsecrets-polls-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary poll verification" },
    }), "Create temporary poll account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary poll account");
    students.push({ id: user.id, email, password, client });
  }

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await signInInBrowser(students[0]);
  await browser.evaluate("document.querySelector('button[aria-label=\"Create post\"]').click()");
  await browser.waitFor("document.querySelector('dialog.compose-dialog[open] textarea[aria-label=\"Write your post\"]') !== null", "poll composer");
  const pollQuestion = `Which campus snack wins ${randomUUID()}?`;
  await browser.fill('textarea[aria-label="Write your post"]', pollQuestion);
  await browser.evaluate(`(() => {
    const select=document.querySelector('select[aria-label="Post category"]');
    select.value='poll';
    select.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await browser.waitFor("document.querySelector('[data-testid=\"poll-choice-input-0\"]') !== null", "poll choices form");
  await browser.fill('[data-testid="poll-choice-input-0"]', "Plantain chips");
  await browser.fill('[data-testid="poll-choice-input-1"]', "Puff puff");
  await browser.evaluate(`(() => {
    const select=document.querySelector('[data-testid="poll-duration"]');
    select.value='6';
    select.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await browser.evaluate("document.querySelector('button[aria-label=\"Publish post\"]').click()");
  await browser.waitFor(`Array.from(document.querySelectorAll('article[id^="post-"]')).some(card=>card.innerText.includes(${JSON.stringify(pollQuestion)})&&card.querySelector('[data-testid^="poll-widget-"]'))`, "poll published in the home feed");
  const postId = await browser.evaluate(`(() => { const card=Array.from(document.querySelectorAll('article[id^="post-"]')).find(item=>item.innerText.includes(${JSON.stringify(pollQuestion)})); return card?.querySelector('[data-testid^="poll-widget-"]')?.getAttribute('data-testid').slice('poll-widget-'.length); })()`);
  assert.match(postId, /^[0-9a-f-]{36}$/i, "The composer did not publish a real poll post.");
  await browser.waitFor(`document.querySelector('[data-testid="poll-widget-${postId}"]')?.dataset.pollState === 'voting'`, "unvoted poll controls");
  assert.equal(await browser.evaluate(`document.querySelector('[data-testid="poll-widget-${postId}"]').innerText.includes('votes')`), false,
    "An unvoted student sees poll results before choosing.");

  const [a, b] = students;
  const beforeVote = checked(await b.client.rpc("get_poll_details", { target_post_ids: [postId] }), "Public poll choices");
  assert.equal(beforeVote.length, 2);
  assert(beforeVote.every((row) => !row.results_visible && row.vote_count === null), "Unvoted students should not see interim counts.");
  checked(await b.client.rpc("cast_poll_vote", { target_post_id: postId, target_option_id: beforeVote[1].option_id }), "Submit second student's poll answer");

  await browser.send("Page.reload", { ignoreCache: true });
  await browser.waitFor(`document.querySelector('[data-testid="poll-widget-${postId}"]')?.dataset.pollState === 'voting'`, "poll results remain private to an unvoted student");
  await browser.evaluate(`document.querySelector('input[name="poll-${postId}"]').click()`);
  await browser.evaluate(`document.querySelector('[data-testid="poll-submit-${postId}"]').click()`);
  await browser.waitFor(`document.querySelector('[data-testid="poll-widget-${postId}"]')?.dataset.pollState === 'results'`, "vote results after submission");
  const renderedCount = await browser.evaluate(`document.querySelector('[data-testid="poll-widget-${postId}"] .poll-meta')?.innerText || ''`);
  const verifiedRows = checked(await a.client.rpc("get_poll_details", { target_post_ids: [postId] }), "Verify visible poll totals");
  assert(renderedCount.includes('2 votes'),
    `The poll did not show the correct aggregate count after voting (rendered=${JSON.stringify(renderedCount)}, totals=${JSON.stringify(verifiedRows.map(({total_votes,viewer_option_id})=>({total_votes,viewer_option_id})))}).`);

  await browser.evaluate(`document.querySelector('[data-testid="poll-change-${postId}"]').click()`);
  await browser.waitFor(`document.querySelector('[data-testid="poll-widget-${postId}"] [role="radiogroup"]') !== null`, "change-answer controls");
  await browser.evaluate(`document.querySelectorAll('input[name="poll-${postId}"]')[1].click()`);
  await browser.evaluate(`document.querySelector('[data-testid="poll-submit-${postId}"]').click()`);
  await browser.waitFor(`document.querySelector('[data-testid="poll-widget-${postId}"]')?.dataset.pollState === 'results'`, "updated poll answer");
  const results = checked(await a.client.rpc("get_poll_details", { target_post_ids: [postId] }), "Verify changed poll answer");
  assert.equal(Number(results[0].total_votes), 2, "Changing an answer must not duplicate the student's vote.");
  assert.equal(results[0].viewer_option_id, beforeVote[1].option_id,
    "The poll results did not reflect the changed answer.");

  const outputDirectory = "generated-artifacts/responsive-audit/polls";
  await mkdir(outputDirectory, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await browser.navigate(`/post/${postId}`);
    await browser.waitFor(`document.querySelector('[data-testid="poll-widget-${postId}"]')?.dataset.pollState === 'results'`, "poll thread at responsive width");
    const layout = await browser.evaluate(`(() => {
      const widget=document.querySelector('[data-testid="poll-widget-${postId}"]');
      const frame=document.querySelector('.feed-frame');
      const bounds=widget?.getBoundingClientRect();
      const replyButton=document.querySelector('.post-reply-form button[type="submit"]')?.getBoundingClientRect();
      const floatingButton=document.querySelector('.floating-compose')?.getBoundingClientRect();
      const overlap=Boolean(replyButton && floatingButton && replyButton.left<floatingButton.right
        && replyButton.right>floatingButton.left && replyButton.top<floatingButton.bottom
        && replyButton.bottom>floatingButton.top);
      return {
        fits:document.documentElement.scrollWidth<=innerWidth && Boolean(bounds && bounds.left>=0 && bounds.right<=innerWidth)
          && (innerWidth>900 || !overlap),
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
        pollWidth:bounds?.width || 0,frameWidth:frame?.getBoundingClientRect().width || 0,
        replyButtonOverlapsFloatingButton:overlap
      };
    })()`);
    assert(layout.fits, `The poll thread does not fit at ${width}px: ${JSON.stringify(layout)}.`);
    await sleep(400);
    const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
    await writeFile(`${outputDirectory}/${width}-poll-thread.jpg`, Buffer.from(data, "base64"));
  }
  assert.equal(browser.exceptions.length, 0, "Poll interactions produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Poll interactions returned a server error.");
  console.log("PASS poll creation, anonymous vote privacy, changing answers, feed/thread rendering, and responsive layouts.");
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
  if (cleanupFailed) throw new Error("Poll-test cleanup needs attention; temporary accounts may remain.");
  console.log("Removed temporary student accounts and their poll data.");
}
