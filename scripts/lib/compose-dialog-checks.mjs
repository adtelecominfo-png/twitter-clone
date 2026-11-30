import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { sleep } from "./preview-browser.mjs";

const trigger = 'button[aria-label="Create post"]';

export async function checkComposeDialog(browser) {
  await browser.waitFor(`document.querySelector('${trigger}')!==null`, "floating post button");
  assert(await browser.evaluate("document.querySelector('.feed-frame .run-composer')===null"), "The feed still contains an inline composer");
  assert.equal(await browser.evaluate('document.querySelectorAll(\'[aria-label="Create post"]\').length'), 1, "Duplicate post entry points");
  assert.equal(await browser.evaluate('document.querySelectorAll(\'a[href*="#post-composer"]\').length'), 0, "Obsolete composer jump links remain");
  const draft = "Temporary retained post-dialog draft";
  for (const [width,height] of [[320,844],[390,844],[768,900],[1440,900],[390,390]]) {
    await browser.send("Emulation.setDeviceMetricsOverride", {width,height,deviceScaleFactor:1,mobile:width<=680});
    assert(await browser.evaluate(`(()=>{
      const button=document.querySelector('${trigger}'),r=button.getBoundingClientRect();
      const nav=document.querySelector('.mobile-nav');
      const edge=nav&&getComputedStyle(nav).display!=='none'?nav.getBoundingClientRect().top:innerHeight;
      return getComputedStyle(button).position==='fixed'&&r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth&&r.bottom<=edge&&r.top>=0;
    })()`), `Floating post control overlaps navigation or overflows at ${width}×${height}`);
    await browser.evaluate(`document.querySelector('${trigger}').focus();document.querySelector('${trigger}').click()`);
    await browser.waitFor("document.querySelector('dialog[open]')!==null", "post dialog opened");
    await browser.waitFor("getComputedStyle(document.body).overflow==='hidden'", "dialog background scroll lock");
    assert(await browser.evaluate("document.querySelector('dialog[open]').contains(document.activeElement)"), "Focus escaped the post dialog");
    await browser.fill('[aria-label="Write your post"]', draft);
    assert(await browser.evaluate(`(()=>{
      const d=document.querySelector('dialog[open]'),r=d.getBoundingClientRect(),t=d.querySelector('textarea');
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth
        &&(${width}>680||parseFloat(getComputedStyle(t).fontSize)>=16);
    })()`), `Post dialog does not fit at ${width}×${height}`);
    await mkdir("generated-artifacts/compose-dialog", {recursive:true});
    await sleep(250);
    const image=await browser.send("Page.captureScreenshot",{format:"jpeg",quality:80});
    await writeFile(`generated-artifacts/compose-dialog/${width}x${height}-open.jpg`,Buffer.from(image.data,"base64"));
    await browser.send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await browser.send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await browser.waitFor("document.querySelector('dialog[open]')===null", "Escape closes post dialog");
    await browser.waitFor(`document.activeElement===document.querySelector('${trigger}')`, "post button focus restored");
    await browser.waitFor("document.body.style.overflow!=='hidden'", "background scrolling restored");
    await browser.evaluate(`document.querySelector('${trigger}').click()`);
    await browser.waitFor("document.querySelector('dialog[open]')!==null", "post dialog reopened");
    assert.equal(await browser.evaluate('document.querySelector(\'[aria-label="Write your post"]\').value'),draft,"Closing the dialog erased the draft");
    await browser.evaluate("Array.from(document.querySelectorAll('dialog[open] button[aria-label]')).find(b=>/close/i.test(b.getAttribute('aria-label'))).click()");
    await browser.waitFor("document.querySelector('dialog[open]')===null", "Close button closes dialog");
  }
  await browser.send("Emulation.setDeviceMetricsOverride",{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  for(const route of ["/trending","/confessions","/bookmarks","/"]) {
    await browser.navigate(route);
    await browser.waitFor(`document.querySelector('${trigger}')!==null`,"post control on feed route");
    assert(await browser.evaluate("document.querySelector('.feed-frame .run-composer')===null"),`Inline composer remains on ${route}`);
  }
  await browser.evaluate(`document.querySelector('${trigger}').click()`);
  await browser.waitFor("document.querySelector('dialog[open]')!==null", "dialog ready to publish");
  console.log("PASS single floating composer entry point, dialog sizing, scroll lock, Escape/Close, focus return, and retained drafts");
}
