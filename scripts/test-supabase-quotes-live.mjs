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
assert(ref && token && publicKey, "Live quote test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const setupResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(setupResponse.ok, "An operator key is unavailable; live quote tests cannot run.");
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

try {
  for (let index = 0; index < 2; index++) {
    const email = `runsecrets-quotes-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary quote verification" },
    }), "Create temporary quote account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary quote account");
    students.push({ id: user.id, email, password, client });
  }

  const [author, quoter] = students;
  const sourceBody = `Sensitive source for quote verification ${randomUUID()}`;
  const source = checked(await author.client.from("posts").insert({
    author_id: author.id,
    body: sourceBody,
    content_warning: "Sensitive source note",
  }).select("id").single(), "Create source post");
  const ownQuoteAttempt = await author.client.rpc("create_quote_post", {
    post_body: "A thought from the source author.",
    quoted_post_id: source.id,
    content_warning: null,
  });
  checked(ownQuoteAttempt, "Quote the source post");
  const authorQuote = ownQuoteAttempt.data;

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", quoter.email);
  await browser.fill("input[type=password]", quoter.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in feed");

  await browser.navigate(`/post/${source.id}`);
  await browser.waitFor(`document.querySelector('#post-${source.id} button[aria-label="Post options"]') !== null`, "source post options");
  await browser.evaluate(`document.querySelector('#post-${source.id} button[aria-label="Post options"]').click()`);
  await browser.waitFor(`document.querySelector('[data-quote-post="${source.id}"]') !== null`, "quote-post action");
  await browser.evaluate(`document.querySelector('[data-quote-post="${source.id}"]').click()`);
  await browser.waitFor(`document.querySelector('dialog[open] [data-testid="quote-composer-preview"]') !== null`, "quote composer");
  const privacyPreview = await browser.evaluate(`(() => {
    const preview=document.querySelector('dialog[open] [data-testid="quote-composer-preview"]');
    return { bodyVisible:preview?.textContent?.includes(${JSON.stringify("Sensitive source for quote verification")}), warning:preview?.textContent?.includes("Open the quoted post") };
  })()`);
  assert(!privacyPreview.bodyVisible && privacyPreview.warning, "A hidden sensitive source was exposed in the quote composer.");

  const directory = "generated-artifacts/responsive-audit/quote-reposts";
  await mkdir(directory, { recursive: true });
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await sleep(100);
    const layout = await browser.evaluate(`(() => {
      const dialog=document.querySelector('dialog[open]'), preview=dialog?.querySelector('[data-testid="quote-composer-preview"]');
      const publish=dialog?.querySelector('button[aria-label="Publish quote post"]');
      const r=dialog?.getBoundingClientRect(), p=preview?.getBoundingClientRect(), b=publish?.getBoundingClientRect();
      return { fits:document.documentElement.scrollWidth<=innerWidth && Boolean(r && r.left>=0 && r.right<=innerWidth && p && p.left>=0 && p.right<=innerWidth && b && b.left>=0 && b.right<=innerWidth), width:innerWidth, scrollWidth:document.documentElement.scrollWidth, dialogWidth:r?.width||0 };
    })()`);
    assert(layout.fits, `Quote composer does not fit at ${width}px: ${JSON.stringify(layout)}.`);
    const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
    await writeFile(`${directory}/${width}-quote-composer.jpg`, Buffer.from(data, "base64"));
  }

  await browser.fill('dialog[open] textarea[aria-label="Add your thoughts to this quote"]', "Adding my view without exposing the original by default.");
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 844, deviceScaleFactor: 1, mobile: false });
  await browser.evaluate(`document.querySelector('dialog[open] button[aria-label="Publish quote post"]').click()`);
  await browser.waitFor(`document.querySelector('dialog[open]') === null && location.pathname === '/'`, "published quote post");

  const quoteRows = checked(await quoter.client.from("posts")
    .select("id,is_quote,quote_post_id,body")
    .eq("author_id", quoter.id).eq("quote_post_id", source.id), "Read created quote post");
  assert.equal(quoteRows.length, 1, "Quote composer did not create exactly one quote post.");
  const quote = quoteRows[0];
  assert.equal(quote.is_quote, true);
  const visibleQuote = checked(await quoter.client.rpc("get_quote_details", { target_post_ids: [quote.id] }), "Read visible quote details");
  assert.equal(visibleQuote[0]?.quoted_body, sourceBody);
  assert.equal(visibleQuote[0]?.quoted_content_warning, "Sensitive source note");
  const quoteCount = checked(await quoter.client.rpc("get_quote_details", { target_post_ids: [source.id] }), "Read quote count");
  assert.equal(Number(quoteCount[0]?.quote_count), 2, "Quote counts did not include both quote posts.");
  assert.equal(quoteCount[0]?.viewer_quoted, true, "The quoter was not recognized.");
  await browser.waitFor(`document.querySelector('#post-${quote.id} [data-testid="quoted-post"]') !== null`, "quote card in feed");
  const hiddenBody = await browser.evaluate(`document.querySelector('#post-${quote.id} [data-testid="quoted-post"] [data-testid="open-quoted-content"]') !== null`);
  assert(hiddenBody, "The feed did not preserve the source content warning.");

  await browser.evaluate(`document.querySelector('#post-${quote.id} [data-testid="open-quoted-content"]').click()`);
  await browser.waitFor(`document.querySelector('#post-${quote.id} .quote-copy')?.textContent?.includes(${JSON.stringify(sourceBody)})`, "revealed source text");

  const existingPreferences = checked(await author.client.from("account_preferences")
    .select("user_id").eq("user_id", author.id).maybeSingle(), "Read source account preferences");
  if (existingPreferences) {
    checked(await author.client.from("account_preferences").update({ private_account: true })
      .eq("user_id", author.id), "Make source account private");
  } else {
    checked(await author.client.from("account_preferences").insert({ user_id: author.id, private_account: true }),
      "Make source account private");
  }
  const privateSourceDetails = checked(await quoter.client.rpc("get_quote_details", { target_post_ids: [source.id] }), "Check private source lookup");
  assert.equal(privateSourceDetails.length, 0, "The quote RPC exposed a private source by ID.");
  const privateQuoteDetails = checked(await quoter.client.rpc("get_quote_details", { target_post_ids: [quote.id] }), "Check quote after source privacy changed");
  assert.equal(privateQuoteDetails[0]?.quoted_body, null, "A quote revealed its source after the source account became private.");
  const deniedQuote = await quoter.client.rpc("create_quote_post", {
    post_body: "Trying to quote the private source.",
    quoted_post_id: source.id,
    content_warning: null,
  });
  assert.equal(deniedQuote.error?.code, "P0001", "The quote RPC allowed a new quote of a private source.");

  await browser.navigate(`/post/${quote.id}`);
  await browser.waitFor(`document.querySelector('#post-${quote.id} [data-testid="quoted-post-unavailable"]') !== null`, "private source hidden in quote card");
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    await sleep(100);
    const layout = await browser.evaluate(`(() => {
      const card=document.querySelector('#post-${quote.id} [data-testid="quoted-post-unavailable"]');
      const r=card?.getBoundingClientRect();
      return { fits:document.documentElement.scrollWidth<=innerWidth && Boolean(r && r.left>=0 && r.right<=innerWidth), width:innerWidth, scrollWidth:document.documentElement.scrollWidth };
    })()`);
    assert(layout.fits, `Unavailable quote card does not fit at ${width}px: ${JSON.stringify(layout)}.`);
    const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 75 });
    await writeFile(`${directory}/${width}-private-source.jpg`, Buffer.from(data, "base64"));
  }

  assert(authorQuote, "The initial source author quote was not created.");
  assert.equal(browser.exceptions.length, 0, "Quote reposts produced a browser exception.");
  assert.equal(browser.serverErrors.length, 0, "Quote reposts returned a server error.");
  console.log("PASS quote composer, sensitive-content warning, quote counts, changing source privacy, and responsive layouts.");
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
  if (cleanupFailed) throw new Error("Quote-test cleanup needs attention; temporary accounts may remain.");
  console.log("Removed temporary students and their quote-test data.");
}
