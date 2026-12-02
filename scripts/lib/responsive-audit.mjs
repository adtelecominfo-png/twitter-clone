import { mkdir, writeFile } from "node:fs/promises";
import { sleep } from "./preview-browser.mjs";
import assert from "node:assert/strict";

// Capture real, temporary-account screens, not just an empty home page.
export async function captureResponsiveAudit(browser, { postId, otherPostId, username, stage = "after", statesOnly = false }) {
  const directory = `generated-artifacts/responsive-audit/${stage}`;
  await mkdir(directory, { recursive: true });
  const reports = [];
  const routes = [
    ["home", "/"], ["post", `/post/${postId}`], ["profile", `/profile/${username}`],
    ["settings", "/settings"], ["privacy-settings", "/settings/privacy"],
    ["notification-settings", "/settings/notifications"], ["accessibility-settings", "/settings/accessibility"],
    ["explore", "/explore"], ["trending", "/trending"],
    ["confessions", "/confessions"], ["communities", "/communities"],
    ["bookmarks", "/bookmarks"], ["notifications", "/notifications"], ["safety", "/safety"],
  ];
  for (const width of statesOnly ? [320,390] : [320, 390, 768, 1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width <= 680 });
    for (const [name, route] of statesOnly ? [] : routes) {
      await browser.navigate(route);
      await sleep(600);
      await browser.waitFor("document.querySelector('.feed-frame') !== null && !document.querySelector('.feed-frame .animate-pulse')", "populated route");
      const issues = await browser.evaluate(`(() => {
        const issues=[];
        for(const el of document.querySelectorAll('a[aria-label],button,input:not([type=file]),textarea,select,h1,h2,p,small')){
          if(!el.checkVisibility() || el.closest('[aria-hidden=true]'))continue;
          const r=el.getBoundingClientRect(), style=getComputedStyle(el);
          if(!r.width || !r.height)continue;
          const label=(el.getAttribute('aria-label')||el.textContent||el.getAttribute('placeholder')||el.tagName).trim().slice(0,65);
          if(r.left < -1 || r.right > innerWidth+1)issues.push({kind:'outside-width',label});
          if(el.matches('h1,h2,p,small') && el.scrollWidth>el.clientWidth+2 && !el.closest('.truncate') && style.textOverflow!=='ellipsis')issues.push({kind:'clipped-text',label});
          if(innerWidth<=680 && el.matches('input:not([type=checkbox]):not([type=radio]),textarea,select') && parseFloat(style.fontSize)<16)issues.push({kind:'mobile-focus-zoom',label});
          if(innerWidth<=680 && el.matches('button') && (r.height<40 || r.width<36))issues.push({kind:'small-control',label});
        }
        return issues;
      })()`);
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 70, captureBeyondViewport: false });
      await writeFile(`${directory}/${width}-${name}.jpg`, Buffer.from(data, "base64"));
      reports.push({ width, page: name, issues });
    }
    if (width <= 680) {
      if (statesOnly) { await browser.navigate("/safety"); await sleep(300); }
      await browser.evaluate("document.querySelector('.mobile-more summary').click()");
      const { data } = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
      await writeFile(`${directory}/${width}-more-menu.jpg`, Buffer.from(data, "base64"));
      await browser.navigate("/");
      await sleep(500);
      await browser.waitFor(`document.getElementById('post-${postId}') !== null`, "own post in the responsive feed");
      await browser.evaluate(`document.querySelector('#post-${postId} [aria-label="Post options"]').scrollIntoView({block:'center'})`);
      await sleep(500);
      await browser.evaluate(`document.querySelector('#post-${postId} [aria-label="Post options"]').click()`);
      const menu = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
      await writeFile(`${directory}/${width}-post-menu.jpg`, Buffer.from(menu.data, "base64"));
      await browser.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Delete post'))?.click()");
      await browser.waitFor("document.querySelector('[aria-label=\"Confirm post deletion\"]') !== null", "delete confirmation");
      await browser.evaluate("document.querySelector('[aria-label=\"Confirm post deletion\"]').scrollIntoView({block:'center'})");
      await sleep(500);
      const confirmation = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
      await writeFile(`${directory}/${width}-delete-confirmation.jpg`, Buffer.from(confirmation.data, "base64"));
      if (otherPostId) {
        await browser.navigate("/");
        await browser.waitFor(`document.getElementById('post-${otherPostId}')!==null`, "reportable post");
        await browser.evaluate(`document.querySelector('#post-${otherPostId} [aria-label="Post options"]').click()`);
        await browser.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Report post')).click()");
        await browser.waitFor("document.querySelector('textarea[placeholder^=\"Tell us\"]')!==null", "report form");
        await browser.evaluate("document.querySelector('textarea[placeholder^=\"Tell us\"]').closest('form').scrollIntoView({block:'center'})");
        await sleep(500);
        const report = await browser.send("Page.captureScreenshot", { format:"jpeg",quality:70 });
        await writeFile(`${directory}/${width}-report-form.jpg`,Buffer.from(report.data,"base64"));
      }
      await browser.navigate(`/post/${postId}`);
      await browser.waitFor("document.getElementById('replies') !== null", "post replies");
      await browser.evaluate("document.getElementById('replies').scrollIntoView({block:'start'})");
      await sleep(500);
      const replies = await browser.send("Page.captureScreenshot", { format:"jpeg",quality:70 });
      await writeFile(`${directory}/${width}-replies.jpg`,Buffer.from(replies.data,"base64"));
      await browser.navigate("/");
      await browser.waitFor("document.querySelector('button[aria-label=\"Create post\"]')!==null","floating post button");
      await browser.evaluate("document.querySelector('button[aria-label=\"Create post\"]').click()");
      await browser.waitFor("document.querySelector('dialog[open]')!==null","draft dialog");
      await browser.waitFor("document.querySelector('[aria-label=\"Write your post\"]')!==null","draft composer");
      await browser.evaluate(`(() => {
        const canvas=document.createElement('canvas');canvas.width=300;canvas.height=150;
        const context=canvas.getContext('2d');context.fillStyle='#45365a';context.fillRect(0,0,300,150);
        context.fillStyle='#c7f36b';context.font='20px sans-serif';context.fillText('Temporary image preview',24,80);
        const data=atob(canvas.toDataURL('image/png').split(',')[1]);
        const bytes=Uint8Array.from(data,c=>c.charCodeAt(0));
        const transfer=new DataTransfer();transfer.items.add(new File([bytes],'temporary-long-image-name-'.repeat(6)+'.png',{type:'image/png'}));
        const input=document.querySelector('input[type=file]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
      await browser.waitFor("document.querySelector('[aria-label=\"Remove attached media\"]')!==null","image draft");
      await browser.evaluate("document.querySelector('[aria-label=\"Remove attached media\"]').scrollIntoView({block:'center'})");
      await sleep(500);
       const attachmentFits = await browser.evaluate("(()=>{const b=document.querySelector('[aria-label=\"Remove attached media\"]'),r=b.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.right<=innerWidth&&b.parentElement.scrollWidth<=b.parentElement.clientWidth})()");
      assert(attachmentFits,"Long image filename or removal control does not fit");
      const attachment=await browser.send("Page.captureScreenshot",{format:"jpeg",quality:70});
      await writeFile(`${directory}/${width}-image-draft.jpg`,Buffer.from(attachment.data,"base64"));
      await browser.evaluate("document.querySelector('[aria-label=\"Remove attached media\"]').click()");
      await browser.waitFor("document.querySelector('[aria-label=\"Remove attached media\"]')===null","remove draft image");
    }
  }
  await browser.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 390, deviceScaleFactor: 1, mobile: true });
  await browser.navigate("/settings");
  await sleep(500);
  await browser.send("Page.bringToFront");
  await browser.evaluate("document.querySelector('input').focus();document.querySelector('input').scrollIntoView({block:'center'})");
  await sleep(600);
  assert(await browser.evaluate("(()=>{const r=document.activeElement.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&getComputedStyle(document.querySelector('.mobile-nav')).display==='none'})()"),"Focused short-screen field is obscured");
  assert(await browser.evaluate("getComputedStyle(document.querySelector('.floating-compose')).opacity === '0'"),"Floating composer covers a focused settings field");
  const focus = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
  await writeFile(`${directory}/390-short-focused-settings.jpg`, Buffer.from(focus.data, "base64"));
  await browser.navigate("/");
  await sleep(400);
  await browser.evaluate("document.querySelector('.mobile-more summary').click()");
  const menuFits = await browser.evaluate("(()=>{const r=document.querySelector('.more-menu').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()");
  if (!menuFits) reports.push({width:390,page:"short-screen-menu",issues:[{kind:"outside-height",label:"More menu"}]});
  const shortMenu = await browser.send("Page.captureScreenshot", { format: "jpeg", quality: 70 });
  await writeFile(`${directory}/390-short-more-menu.jpg`, Buffer.from(shortMenu.data, "base64"));
  await writeFile(`${directory}/${statesOnly ? "states-report" : "report"}.json`, JSON.stringify(reports, null, 2));
  console.log(statesOnly ? "Interactive responsive states captured." : `Responsive audit: ${reports.length} populated page/size combinations captured.`);
  const failures = reports.filter(report => report.issues.length);
  console.log(JSON.stringify(failures.map(({width,page,issues}) => ({width,page,issues:issues.length,kinds:[...new Set(issues.map(issue=>issue.kind))]}))));
  if (stage !== "before") assert.equal(failures.length, 0, "Populated responsive screens have unresolved layout or control problems; inspect the audit report.");
}

export async function captureGuestResponsiveAudit(browser, stage = "after") {
  const directory = `generated-artifacts/responsive-audit/${stage}`;
  await mkdir(directory, { recursive: true });
  for (const width of [320,390,768,1280]) {
    await browser.send("Emulation.setDeviceMetricsOverride", { width,height:844,deviceScaleFactor:1,mobile:width<=680 });
    for (const route of ["/","/login","/signup","/forgot-password","/reset-password"]) {
      await browser.navigate(route);
      await sleep(400);
      const name = route.slice(1) || "home";
      const {data} = await browser.send("Page.captureScreenshot",{format:"jpeg",quality:70});
      await writeFile(`${directory}/${width}-guest-${name}.jpg`,Buffer.from(data,"base64"));
      const problems=await browser.evaluate(`(()=>[...document.querySelectorAll('input:not([type=file]),textarea,button,a')].filter(el=>el.checkVisibility()).flatMap(el=>{
        const r=el.getBoundingClientRect(),s=getComputedStyle(el);if(!r.width||!r.height)return [];
        const label=(el.getAttribute('aria-label')||el.textContent||el.tagName).trim().slice(0,50);
        const issues=[];
        if(r.left < -1 || r.right > innerWidth+1)issues.push('outside-width: '+label);
        if(innerWidth<=680 && el.matches('input,textarea') && parseFloat(s.fontSize)<16)issues.push('mobile-focus-zoom: '+label);
        if(el.classList.contains('quiet-link') && r.height>45)issues.push('wrapped-header-link: '+label);
        return issues;
      }))()`);
      if(stage!=="before")assert.deepEqual(problems,[],`Guest ${route} at ${width}px`);
    }
  }
  console.log("PASS guest auth and home layout captures at four viewport widths");
}
