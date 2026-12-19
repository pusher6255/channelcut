const test = require("node:test");
const assert = require("node:assert/strict");
const {JSDOM} = require("jsdom");
const {readFileSync} = require("node:fs");
const read = file => readFileSync("extension/" + file,"utf8");
const tick = () => new Promise(resolve => setTimeout(resolve,45));
function setup(t, html, popup=false) {
  const {window} = new JSDOM(html,{url:"https://www.youtube.com/",runScripts:"outside-only",pretendToBeVisual:true});
  t.after(() => window.close());
  let changed;
  const values = {};
  const sync = {
    get: async () => ({...values}),
    set: async data => {Object.assign(values,data); changed({}, "sync")},
    remove: async key => {delete values[key]; changed({}, "sync")}
  };
  window.browser = {storage:{sync,onChanged:{addListener: fn => changed=fn}}};
  window.eval(read("sync.js") + "\n" + read(popup ? "popup.js" : "content.js").replace("if (!event.isTrusted) return;", ""));
  return {doc:window.document,sync,values};
}
const card = (type, href) => '<'+type+'><ytd-channel-name><a href="'+href+'">동명</a></ytd-channel-name></'+type+'>';
test("home, search, sidebar, Shorts, infinite scroll and node reuse", async t => {
  const types = ["ytd-rich-item-renderer","ytd-video-renderer","ytd-compact-video-renderer","ytd-reel-video-renderer","ytm-shorts-lockup-view-model"];
  const {doc,sync,values} = setup(t,types.map(tag => card(tag,"/@Foo")).join("") + card(types[1],"/@Foobar"));
  await tick();
  doc.querySelector("button").click();
  await tick();
  assert.deepEqual(Object.keys(values),["block:@foo"]);
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,5);
  doc.body.insertAdjacentHTML("beforeend",card(types[0],"/@foo"));
  await tick();
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,6);
  doc.querySelector("a").href="/@other";
  await tick();
  assert.ok(doc.querySelector(types[0]+" button"));
  await sync.remove("block:@foo");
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
  const {doc,values} = setup(t,card("ytd-video-renderer","/channel/"+id).replace("<ytd-channel-name>",'<a id="avatar-link" href="/@한국"></a><ytd-channel-name>')+
    card("ytd-video-renderer","/@"+encodeURIComponent("한국"))+card("ytd-video-renderer","/channel/UC"+"a".repeat(22)));
  await tick();
  doc.querySelector("button").click();
  await tick();
  assert.ok(values["block:"+id]);
  assert.equal(doc.querySelectorAll("[data-yb-hidden]").length,2);
});
test("failed save retains card",async t=>{
  const {doc,sync} = setup(t,card("ytd-video-renderer","/@foo"));
  sync.set=async()=>{throw Error("quota")};
  await tick();
  doc.querySelector("button").click();
  await tick();
  assert.match(doc.querySelector("[role=alert]").textContent,/Could not save your blocklist/);
  assert.equal(doc.querySelector("[data-yb-hidden]"),null);
});
test("popup search and removal",async t=>{
  const {doc,sync,values} = setup(t,read("popup.html"),true);
  await sync.set({"block:@abc":{name:"채널"},"block:@xyz":{name:"나"}});
  await tick();
  const input=doc.querySelector("input");
  input.value="ABC";
  input.oninput();
  assert.equal(doc.querySelectorAll("li").length,1);
  doc.querySelector("button").click();
  await tick();
  assert.deepEqual(Object.keys(values),["block:@xyz"]);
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
