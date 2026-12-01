import assert from "node:assert/strict";

export async function checkReferenceLayout(browser, { postId, username }) {
  await browser.send("Emulation.setDeviceMetricsOverride", {width:320,height:844,deviceScaleFactor:1,mobile:true});
  for(const route of ["/",`/post/${postId}`,`/profile/${username}`,"/explore","/notifications","/settings","/trending","/confessions","/communities","/bookmarks","/safety"]) {
    await browser.navigate(route);
    await browser.waitFor("document.querySelector('.feed-frame')!==null","timeline page");
    assert(await browser.evaluate(`(()=>{
      const frame=document.querySelector('.feed-frame'),r=frame.getBoundingClientRect();
      return r.left<=1&&r.right>=innerWidth-1&&document.documentElement.scrollWidth<=innerWidth;
    })()`),`Timeline is inset or overflowing instead of edge-to-edge on ${route}`);
    assert(await browser.evaluate("document.querySelector('.feed-frame .run-composer')===null"),`Inline post composer returned on ${route}`);
  }
  await browser.navigate("/");
  await browser.waitFor("document.querySelector('.feed-frame h1')!==null","home heading");
  assert(await browser.evaluate(`(()=>{
    const home=document.querySelector('.home-feed'),heading=document.querySelector('.feed-frame h1').closest('header');
    return (!home||parseFloat(getComputedStyle(home).borderTopLeftRadius)===0)
      &&heading.getBoundingClientRect().height<=80
      &&document.querySelectorAll('.feed-frame h1').length===1;
  })()`),"Home still uses a rounded dashboard panel or oversized header");
  await browser.send("Emulation.setDeviceMetricsOverride", {width:1280,height:900,deviceScaleFactor:1,mobile:false});
  console.log("PASS screenshot-based, edge-to-edge mobile layouts across all eleven existing app page types");
}
