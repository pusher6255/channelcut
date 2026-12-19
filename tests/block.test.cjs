const test = require("node:test");
const assert = require("node:assert/strict");
const {JSDOM} = require("jsdom");
const {readFileSync} = require("node:fs");
const {Device, clock} = require("./fake-sync.cjs");
const read = file => readFileSync("extension/" + file,"utf8");
const tick = () => new Promise(resolve => setTimeout(resolve,45));
function setup(t, html, popup=false) {
  const {window} = new JSDOM(html,{url:"https://www.youtube.com/",runScripts:"outside-only",pretendToBeVisual:true});
  t.after(() => window.close());
  const device = new Device(clock(Date.now()));
  const sync = device.browser.storage.sync;
  window.browser = device.browser;
  window.eval(read("sync.js") + "\n" + read(popup ? "popup.js" : "content.js").replace("if (!event.isTrusted) return;", ""));
  const channels = () => [...window.eval("channelView")(device.data, Math.floor(Date.now()/1000)).keys()];
  return {doc:window.document,sync,device,channels,window};
}
const card = (type, href) => '<'+type+'><ytd-channel-name><a href="'+href+'">동명</a></ytd-channel-name></'+type+'>';
test("home, search, sidebar, Shorts, infinite scroll and node reuse", async t => {
  const types = ["ytd-rich-item-renderer","ytd-video-renderer","ytd-compact-video-renderer","ytd-reel-video-renderer","ytm-shorts-lockup-view-model"];
  const {doc,channels,window} = setup(t,types.map(tag => card(tag,"/@Foo")).join("") + card(types[1],"/@Foobar"));
  await tick();
  doc.querySelector("button").click();
  await tick();
  assert.deepEqual(channels(),["block:@foo"]);
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,5);
  doc.body.insertAdjacentHTML("beforeend",card(types[0],"/@foo"));
  await tick();
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,6);
  doc.querySelector("a").href="/@other";
  await tick();
  assert.ok(doc.querySelector(types[0]+" button"));
  await window.eval("unblockChannel")("block:@foo");
  await tick();
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,0);
  assert.equal(doc.querySelectorAll("button").length,7);
});
test("reject ambiguous, description, external and malformed links",async t=>{
  const {doc} = setup(t,card("ytd-video-renderer","https://evil.test/@foo")+
    card("ytd-video-renderer","/@%ff")+
    '<ytd-video-renderer><div id="description"><ytd-channel-name><a href="/@spam"></a></ytd-channel-name></div></ytd-video-renderer>'+
    '<ytd-video-renderer><ytd-channel-name><a href="/@foo"></a><a href="/@bar"></a></ytd-channel-name></ytd-video-renderer>');
  await tick();
  assert.equal(doc.querySelector("button"),null);
});
test("prefer exact ID and support encoded Unicode alias",async t=>{
  const id="UC"+"A".repeat(22);
  const {doc,channels} = setup(t,card("ytd-video-renderer","/channel/"+id).replace("<ytd-channel-name>",'<a id="avatar-link" href="/@한국"></a><ytd-channel-name>')+
    card("ytd-video-renderer","/@"+encodeURIComponent("한국"))+card("ytd-video-renderer","/channel/UC"+"a".repeat(22)));
  await tick();
  doc.querySelector("button").click();
  await tick();
  assert.deepEqual(channels(),["block:"+id]);
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,2);
});
// Packs records straight into chunks until there is no room for one more entry.
function fill(device) {
  let i = 0;
  while (JSON.stringify(device.data).length <= 102400 - 2560) {
    const key = "c:" + String(Math.floor(i / 30)).padStart(6, "0");
    (device.data[key] ||= []).push(i.toString(36).padStart(22, "0") + "||Channel " + i++);
  }
  return i;
}
test("full or failed save retains card and explains why",async t=>{
  const {doc,device} = setup(t,card("ytd-video-renderer","/@foo"));
  fill(device);
  await tick();
  doc.querySelector("button").click();
  await tick();
  assert.match(doc.querySelector("[role=alert]").textContent,/blocklist is full.*Unblock some channels in the ChannelCut popup/);
  assert.equal(doc.querySelector("[data-yb-hidden]"),null);
  device.data = {};
  device.browser.storage.sync.set = async () => { throw Error("disk"); };
  doc.querySelector("button").click();
  await tick();
  assert.equal(doc.querySelector("[role=alert]").textContent,"Could not save your blocklist. Try again.");
});
test("popup shows storage use and a full message",async t=>{
  const {doc,device,sync} = setup(t,read("popup.html"),true);
  await sync.set({"block:@abc":{name:"채널"}});
  await tick();
  assert.match(doc.querySelector("#usage").textContent,/^\d+% of sync storage used$/);
  assert.equal(doc.querySelector("#quota").textContent,"");
  const count = fill(device);
  await sync.set({"c:zzzzzz":[]});
  await tick();
  assert.equal(doc.querySelector("#count").textContent,String(count + 1));
  assert.match(doc.querySelector("#quota").textContent,/^Your blocklist is full\. .*Unblock some channels/);
  doc.querySelector("li button").click();
  await tick();
  assert.equal(doc.querySelector("#count").textContent,String(count));
});
test("popup search and removal",async t=>{
  const {doc,sync,channels} = setup(t,read("popup.html"),true);
  await sync.set({"block:@abc":{name:"채널"},"block:@xyz":{name:"나"}});
  await tick();
  const input=doc.querySelector("input");
  input.value="ABC";
  input.oninput();
  assert.equal(doc.querySelectorAll("li").length,1);
  doc.querySelector("button").click();
  await tick();
  assert.deepEqual(channels(),["block:@xyz"]);
  assert.ok(Object.keys(await sync.get(null)).every(key => key.startsWith("c:")));
});

test("English controls preserve original channel names",async t=>{
  const {doc}=setup(t,card("ytd-video-renderer","/@한국"));
  doc.documentElement.lang="ko";
  await tick();
  const button=doc.querySelector("button");
  assert.equal(button.lang,"en");
  assert.equal(button.textContent,"Block channel");
  assert.equal(button.title,"Block channel 동명 in ChannelCut");
  const popup=setup(t,read("popup.html"),true);
  await tick();
  const p=popup.doc;
  assert.equal(p.documentElement.lang,"en");
  assert.equal(p.querySelector("[role=status]").textContent,"No blocked channels yet.");
  await popup.sync.set({"block:@한국":{name:"동명"}});
  await tick();
  assert.equal(p.querySelector("button").ariaLabel,"Unblock 동명 @한국");
  assert.equal(p.querySelector("button").textContent,"Unblock");
  assert.match(read("popup.css"),/color-scheme:dark/);
  for(const file of ["manifest.json","popup.html","popup.js","content.js","sync.js"])
    assert.doesNotMatch(read(file),/[가-힣]/);
});
