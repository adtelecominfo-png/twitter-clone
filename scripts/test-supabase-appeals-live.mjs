import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { openPreviewBrowser } from "./lib/preview-browser.mjs";

if (process.env.RUN_SUPABASE_LIVE_TESTS !== "1") {
  throw new Error("Set RUN_SUPABASE_LIVE_TESTS=1 to authorize temporary live account tests.");
}
const { createClient } = createRequire(new URL("../artifacts/runsecrets/package.json", import.meta.url))("@supabase/supabase-js");
const url = process.env.VITE_SUPABASE_URL;
const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url && new URL(url).hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
assert(ref && token && publicKey, "Live appeal-test configuration is incomplete.");
const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(response.ok, "An operator key is unavailable; live appeal tests cannot run.");
const keys = await response.json();
const operatorKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(operatorKey, "No operator key is available for temporary account setup.");
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const service = createClient(url, operatorKey, options);
const students = [];
let browser;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || result.error.status || "service error"}).`);
  return result.data;
}

try {
  for (let index = 0; index < 2; index++) {
    const email = `runsecrets-appeal-${randomUUID()}@example.invalid`;
    const password = `Aa1!${randomBytes(24).toString("base64url")}`;
    const { user } = checked(await service.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { school: "Temporary appeal verification" },
    }), "Create temporary account");
    const client = createClient(url, publicKey, options);
    checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary account");
    students.push({ id: user.id, email, password, client });
  }
  const [student, otherStudent] = students;
  checked(await service.from("account_restrictions").insert({
    user_id: student.id,
    reason: "Temporary live appeal test restriction",
  }), "Apply temporary restriction");

  const initialRows = checked(await student.client.rpc("my_account_restriction_appeal"), "Read own restriction");
  assert.equal(initialRows[0]?.restricted, true);
  assert.equal(initialRows[0]?.appeal_id, null);
  const otherRows = checked(await otherStudent.client.rpc("my_account_restriction_appeal"), "Read another account’s own status");
  assert.equal(otherRows[0]?.appeal_id, null, "Another student could see the appeal owner’s private status");
  const directRead = await student.client.from("account_restriction_appeals").select("id").limit(1);
  assert(directRead.error, "Students could query the private appeals table directly");

  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "student login form");
  await browser.fill("input[type=email]", student.email);
  await browser.fill("input[type=password]", student.password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/' && document.querySelector('button[aria-label=\"Create post\"]') !== null", "signed-in student feed");
  await browser.navigate("/settings");
  await browser.waitFor("document.querySelector('[data-testid=\"account-restriction-status\"] textarea') !== null", "restricted student appeal form");
  await browser.fill("#restriction-appeal", "I believe this temporary restriction was applied in error. Please review the context.");
  await browser.evaluate("document.querySelector('[data-testid=\"account-restriction-status\"] form').requestSubmit()");
  await browser.waitFor("document.querySelector('[data-testid=\"account-restriction-status\"]')?.innerText.includes('awaiting review')", "appeal status after submit");

  const submittedRows = checked(await student.client.rpc("my_account_restriction_appeal"), "Verify submitted appeal");
  assert.equal(submittedRows[0]?.appeal_status, "pending");
  assert.match(submittedRows[0]?.appeal_text || "", /^I believe this temporary restriction/);
  const hiddenFromOtherStudent = checked(await otherStudent.client.rpc("my_account_restriction_appeal"), "Check other student appeal privacy");
  assert.equal(hiddenFromOtherStudent[0]?.appeal_id, null);

  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width, height: 844, deviceScaleFactor: 1, mobile: width <= 680,
    });
    await browser.navigate("/settings");
    await browser.waitFor("document.querySelector('[data-testid=\"account-restriction-status\"]')?.innerText.includes('awaiting review')", "appeal status at responsive width");
    const layout = await browser.evaluate(`(() => {
      const section=document.querySelector('[data-testid="account-restriction-status"]');
      const bounds=section?.getBoundingClientRect();
      return {
        fits:document.documentElement.scrollWidth<=innerWidth && Boolean(bounds && bounds.left>=0 && bounds.right<=innerWidth),
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth
      };
    })()`);
    assert(layout.fits, `The account appeal section does not fit at ${width}px: ${JSON.stringify(layout)}.`);
    if (process.env.RUN_RESPONSIVE_AUDIT) {
      await browser.evaluate("document.querySelector('[data-testid=\"account-restriction-status\"]').scrollIntoView({block:'center',behavior:'instant'})");
      await browser.waitFor("(() => { const box=document.querySelector('[data-testid=\"account-restriction-status\"]').getBoundingClientRect(); return box.top>=0 && box.bottom<=innerHeight; })()", "appeal section visible for screenshot");
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 78 });
      const directory = `generated-artifacts/responsive-audit/${process.env.RUN_RESPONSIVE_AUDIT}`;
      await mkdir(directory, { recursive: true });
      await writeFile(`${directory}/${width}-appeal-settings.jpg`, Buffer.from(data, "base64"));
    }
  }
  assert.equal(browser.exceptions.length, 0, "The student appeal screen raised a browser exception");
  assert.equal(browser.serverErrors.length, 0, "The student appeal screen returned a server error");
  console.log("PASS live student appeal submission, ownership privacy, persisted status, and 320–1280px layouts.");
} finally {
  await browser?.close().catch(() => { cleanupFailed = true; });
  await Promise.all(students.map((student) => student.client.removeAllChannels()));
  for (const student of students) {
    const result = await service.auth.admin.deleteUser(student.id);
    if (result.error) cleanupFailed = true;
  }
  if (students.length) {
    const remaining = await service.from("profiles").select("id").in("id", students.map((student) => student.id));
    if (remaining.error || remaining.data?.length) cleanupFailed = true;
  }
  if (cleanupFailed) throw new Error("Live appeal-test cleanup needs attention; temporary data may remain.");
  console.log("Removed temporary appeal-test accounts and their dependent records.");
}
