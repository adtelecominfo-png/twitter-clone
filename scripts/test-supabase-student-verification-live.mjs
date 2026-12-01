import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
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
assert(ref && token && publicKey, "Live student-verification test configuration is incomplete.");

const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const setupResponse = await fetch(`https://api.supabase.com/v1/projects/${ref}/api-keys`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(30_000),
});
assert(setupResponse.ok, "An operator key is unavailable; live student-verification tests cannot run.");
const keys = await setupResponse.json();
const operatorKey = keys.find((key) => key.name === "service_role")?.api_key;
assert(operatorKey, "No operator key is available for temporary account cleanup.");
const service = createClient(url, operatorKey, options);
const email = `runsecrets-verification-${randomUUID()}@example.invalid`;
const password = `Aa1!${randomBytes(24).toString("base64url")}`;
const schoolEmail = `student-${randomUUID().slice(0, 8)}@university.example`;
const reviewerEmail = `runsecrets-reviewer-${randomUUID()}@example.invalid`;
const reviewerPassword = `Aa1!${randomBytes(24).toString("base64url")}`;
const temporaryUsers = [];
let browser;
let cleanupFailed = false;

function checked(result, label) {
  if (result.error) throw new Error(`${label} failed (${result.error.code || "service error"}).`);
  return result.data;
}

function base32Bytes(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of value.toUpperCase().replace(/=+$/u, "")) {
    const digit = alphabet.indexOf(char);
    assert.notEqual(digit, -1, "The temporary authenticator returned an invalid secret.");
    bits += digit.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) {
    bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2));
  }
  return Buffer.from(bytes);
}

function currentTotp(secret) {
  const counter = BigInt(Math.floor(Date.now() / 30_000));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", base32Bytes(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

async function checkResponsive(browser, selector, label) {
  for (const width of [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
    const layout = await browser.evaluate(`(() => {
      const target = document.querySelector(${JSON.stringify(selector)});
      const rect = target?.getBoundingClientRect();
      return {
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        targetLeft: rect?.left ?? -1,
        targetRight: rect?.right ?? Infinity,
      };
    })()`);
    assert(layout.pageWidth <= width && layout.targetLeft >= 0 && layout.targetRight <= width,
      `${label} does not fit at ${width}px: ${JSON.stringify(layout)}`);
  }
  await browser.send("Emulation.setDeviceMetricsOverride", {
    width: 1280, height: 900, deviceScaleFactor: 1, mobile: false,
  });
}

try {
  const created = checked(await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { school: "Temporary verification test" },
  }), "Create temporary verification account");
  const studentId = created.user.id;
  temporaryUsers.push(studentId);

  const client = createClient(url, publicKey, options);
  checked(await client.auth.signInWithPassword({ email, password }), "Sign in temporary verification account");
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/login");
  await browser.waitFor("document.querySelector('input[type=email]') !== null", "email sign-in form");
  await browser.fill("input[type=email]", email);
  await browser.fill("input[type=password]", password);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("location.pathname === '/'", "signed-in feed");
  await browser.navigate("/settings/verification");
  await browser.waitFor("document.querySelector('#school-verification-email') !== null", "student verification settings");
  await checkResponsive(browser, ".settings-panel", "Student verification form");
  await browser.fill("#school-verification-email", schoolEmail);
  await browser.evaluate("document.querySelector('#school-verification-email').closest('form').requestSubmit()");
  await browser.waitFor(
    "document.querySelector('.verification-status-chip')?.textContent?.includes('Waiting for review')",
    "pending verification status",
  );

  const reviewer = checked(await service.auth.admin.createUser({
    email: reviewerEmail,
    password: reviewerPassword,
    email_confirm: true,
    user_metadata: { school: "Temporary verification reviewer" },
  }), "Create temporary school reviewer");
  temporaryUsers.push(reviewer.user.id);
  checked(await service.from("moderators").insert({
    user_id: reviewer.user.id,
    role: "school_reviewer",
  }), "Assign temporary school reviewer role");

  const reviewerClient = createClient(url, publicKey, options);
  checked(await reviewerClient.auth.signInWithPassword({
    email: reviewerEmail,
    password: reviewerPassword,
  }), "Sign in temporary school reviewer");
  const factor = checked(await reviewerClient.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Temporary RUNSecrets test factor",
    issuer: "RUNSecrets",
  }), "Enroll temporary reviewer authenticator");
  checked(await reviewerClient.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: currentTotp(factor.totp.secret),
  }), "Verify temporary reviewer authenticator");

  await browser.close();
  browser = await openPreviewBrowser(process.env.TEST_APP_URL || "http://localhost:80");
  await browser.navigate("/runsecrets-admin/");
  await browser.waitFor("document.querySelector('#admin-email') !== null", "staff sign-in page");
  await browser.fill("#admin-email", reviewerEmail);
  await browser.fill("#admin-password", reviewerPassword);
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("document.querySelector('#totp-code') !== null", "staff authenticator challenge");
  await browser.fill("#totp-code", currentTotp(factor.totp.secret));
  await browser.evaluate("document.querySelector('form').requestSubmit()");
  await browser.waitFor("document.querySelector('.verification-queue') !== null", "school reviewer verification queue");
  await browser.waitFor(
    "document.querySelector('.verification-case, .verification-queue .empty-state, .inline-alert.error') !== null",
    "school reviewer queue load",
  );
  const queueState = await browser.evaluate(`(() => ({
    caseText: document.querySelector('.verification-case')?.textContent || '',
    noticeText: document.querySelector('.inline-alert')?.textContent || '',
    queueText: document.querySelector('.verification-queue')?.textContent || ''
  }))()`);
  assert.ok(queueState.caseText.includes('university.example'),
    `The reviewer queue did not show the temporary pending evidence: ${JSON.stringify(queueState)}`);
  await checkResponsive(browser, ".verification-case", "Staff verification case");
  assert.equal(await browser.evaluate("document.querySelector('.nav-link[href=\"/reports\"]') === null"), true,
    "The school reviewer received general report navigation.");

  await browser.fill(".verification-case textarea", "Confirmed current enrollment in the school directory.");
  await browser.evaluate("window.confirm = () => true; document.querySelector('.verification-actions .button-primary').click()");
  await browser.waitFor("document.querySelector('.verification-case') === null", "saved student verification decision");

  const request = checked(await service.from("student_verification_requests")
    .select("student_id,institution_email,status").eq("student_id", studentId).single(),
  "Read temporary verification request");
  assert.equal(request.institution_email, null, "The reviewed school email was not erased.");
  assert.equal(request.status, "verified");

  const status = checked(await client.rpc("my_student_verification_status"), "Read private verification status");
  assert.equal(status[0]?.status, "verified");
  assert.equal(Object.hasOwn(status[0] || {}, "institution_email"), false,
    "The student's safe status response exposed private email evidence.");
  const directEvidence = await client.from("student_verification_requests")
    .select("institution_email").eq("student_id", studentId).maybeSingle();
  assert.ok(directEvidence.error, "The student could read private evidence directly from the request table.");
  const badge = checked(await client.from("profiles").select("student_verified").eq("id", studentId).single(),
    "Check unverified profile badge");
  assert.equal(badge.student_verified, true, "The reviewer decision did not set the verified-student badge.");

  console.log("PASS private request, MFA-only school review, isolated reviewer access, evidence deletion, and verified badge.");
} finally {
  await browser?.close().catch(() => {});
  for (const userId of temporaryUsers.reverse()) {
    const { error } = await service.auth.admin.deleteUser(userId);
    if (error) {
      cleanupFailed = true;
      console.error("Temporary student-verification account cleanup failed; inspect the test account before retrying.");
    }
  }
  if (cleanupFailed) throw new Error("Live student-verification test cleanup requires attention.");
  console.log("Removed the temporary student-verification account and its request.");
}
