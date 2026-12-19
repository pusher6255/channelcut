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
  window.eval(read("sync.js") + "\n" + read(popup ? "popup.js" : "content.js").replaceAll("if (!event.isTrusted) return;", ""));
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

// YouTube's ⋮ menus: one shared dropdown, re-anchored to whichever ⋮ was clicked.
const menuCard = (href, video) => '<ytd-video-renderer><a id="thumbnail" href="/watch?v=' + video + '"></a>' +
  '<ytd-channel-name><a href="' + href + '">동명</a></ytd-channel-name>' +
  '<ytd-menu-renderer><yt-icon-button id="button" class="dropdown-trigger"><button>⋮</button></yt-icon-button></ytd-menu-renderer></ytd-video-renderer>';
const paperPopup = '<ytd-popup-container><tp-yt-iron-dropdown style="display:none" aria-hidden="true"><div id="contentWrapper">' +
  '<ytd-menu-popup-renderer slot="dropdown-content" style="max-height:72px"><tp-yt-paper-listbox id="items">' +
  '<ytd-menu-service-item-renderer role="menuitem">Share</ytd-menu-service-item-renderer>' +
  '</tp-yt-paper-listbox></ytd-menu-popup-renderer></div></tp-yt-iron-dropdown></ytd-popup-container>';
// Click a card's ⋮ the way a user does; YouTube then anchors and shows its dropdown.
async function openMenu(doc, card) {
  const dropdown = doc.querySelector("tp-yt-iron-dropdown");
  const trigger = card.querySelector("ytd-menu-renderer yt-icon-button, .ytLockupMetadataViewModelMenuButton button");
  (trigger.querySelector("button") || trigger).click();
  dropdown.positionTarget = trigger;
  dropdown.style.display = "";
  dropdown.removeAttribute("aria-hidden");
  await tick();
  return dropdown;
}
function closeMenu(dropdown) {
  dropdown.style.display = "none";
  dropdown.setAttribute("aria-hidden", "true");
}
const items = doc => [...doc.querySelectorAll(".yb-menu-item")];

test("menu item replaces the thumbnail button and follows the menu across reused dropdowns", async t => {
  const {doc,channels,window} = setup(t, menuCard("/@one","aaaaaaaaaaa") + menuCard("/@two","bbbbbbbbbbb") + paperPopup);
  const [first, second] = doc.querySelectorAll("ytd-video-renderer");
  let escapes = 0;
  doc.addEventListener("keydown", e => { if (e.key === "Escape") escapes++; });
  await tick();
  assert.equal(doc.querySelector("button.yb-block"), null);
  const dropdown = await openMenu(doc, first);
  assert.equal(items(doc).length, 1);
  const item = items(doc)[0];
  assert.equal(item.getAttribute("role"), "menuitem");
  assert.equal(item.lang, "en");
  assert.equal(item.textContent, "Block channel");
  assert.equal(item.title, "Block channel 동명 in ChannelCut");
  assert.equal(item.dataset.style, "paper");
  assert.equal(item.parentElement, doc.querySelector("tp-yt-paper-listbox"));
  assert.equal(doc.querySelector("ytd-menu-popup-renderer").style.maxHeight, "");
  closeMenu(dropdown);
  await tick();
  assert.equal(items(doc).length, 0);
  // Same dropdown, now for the second video.
  await openMenu(doc, second);
  assert.equal(items(doc).length, 1);
  items(doc)[0].click();
  await tick();
  assert.deepEqual(channels(), ["block:@two"]);
  assert.equal(escapes, 1);
  assert.equal(items(doc).length, 0);
  assert.ok(second.hasAttribute("data-yb-hidden"));
  assert.ok(!first.hasAttribute("data-yb-hidden"));
  // Re-anchoring an open dropdown to another video drops the stale item.
  await openMenu(doc, first);
  assert.equal(items(doc).length, 1);
  dropdown.positionTarget = doc.body;
  dropdown.setAttribute("style", "");
  await tick();
  assert.equal(items(doc).length, 0);
  await window.eval("unblockChannel")("block:@two");
  await tick();
  assert.ok(!second.hasAttribute("data-yb-hidden"));
});

test("menu item rechecks the channel when YouTube reuses the card",async t=>{
  const {doc,channels} = setup(t, menuCard("/@one","aaaaaaaaaaa") + paperPopup);
  const card = doc.querySelector("ytd-video-renderer");
  await tick();
  await openMenu(doc, card);
  card.querySelector("ytd-channel-name a").href = "/@other";
  items(doc)[0].dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
  await tick();
  assert.deepEqual(channels(), []);
});

test("no menu item when the channel is not certain",async t=>{
  const {doc} = setup(t, menuCard("/@one","aaaaaaaaaaa").replace("</ytd-channel-name>",'<a href="/@two"></a></ytd-channel-name>') +
    menuCard("https://evil.test/@x","bbbbbbbbbbb") + paperPopup);
  await tick();
  for (const card of doc.querySelectorAll("ytd-video-renderer")) {
    const dropdown = await openMenu(doc, card);
    assert.equal(items(doc).length, 0);
    closeMenu(dropdown);
  }
  // A dropdown opened by something other than a card's ⋮ never gets the item.
  const dropdown = doc.querySelector("tp-yt-iron-dropdown");
  dropdown.positionTarget = doc.body;
  dropdown.style.display = "";
  await tick();
  assert.equal(items(doc).length, 0);
  assert.equal(doc.querySelector("button.yb-block"), null);
});

test("sidebar lockups read the owner from list data and use the newer sheet menu",async t=>{
  const id = "UC" + "B".repeat(22);
  const lockup = video => '<yt-lockup-view-model><a href="/watch?v=' + video + '"></a><div class="ytContentMetadataViewModelMetadataRow">채널</div>' +
    '<div class="ytLockupMetadataViewModelMenuButton"><button>⋮</button></div></yt-lockup-view-model>';
  const sheet = '<tp-yt-iron-dropdown style="display:none"><yt-sheet-view-model slot="dropdown-content" style="max-height:40px"><yt-list-view-model role="menu">' +
    '<yt-list-item-view-model><button role="menuitem" style="color: rgb(15, 15, 15)">Add to queue</button></yt-list-item-view-model></yt-list-view-model></yt-sheet-view-model></tp-yt-iron-dropdown>';
  const {doc,channels} = setup(t, '<ytd-item-section-renderer><div id="contents">' + lockup("ccccccccccc") + lockup("ddddddddddd") + '</div></ytd-item-section-renderer>' + sheet);
  const owner = {metadata: {lockupMetadataViewModel: {
    image: {decoratedAvatarViewModel: {rendererContext: {commandContext: {onTap: {innertubeCommand: {browseEndpoint: {browseId: id, canonicalBaseUrl: "/@한국"}}}}}}},
    metadata: {contentMetadataViewModel: {metadataRows: [{metadataParts: [{text: {content: " 한국 채널 "}}]}]}}}}};
  doc.querySelector("ytd-item-section-renderer").data = {contents: [
    {lockupViewModel: {contentId: "ccccccccccc", ...owner}},
    {lockupViewModel: {contentId: "ddddddddddd", metadata: {lockupMetadataViewModel: {image: {avatarStackViewModel: {}}}}}},
    {continuationItemRenderer: {}}
  ]};
  // The list data arrives after the cards render; any change to a card re-reads it.
  doc.querySelectorAll("yt-lockup-view-model a").forEach(a => a.setAttribute("href", a.getAttribute("href")));
  await tick();
  const [known, collab] = doc.querySelectorAll("yt-lockup-view-model");
  assert.equal(doc.querySelector("button.yb-block"), null);
  let dropdown = await openMenu(doc, collab);
  assert.equal(items(doc).length, 0);
  closeMenu(dropdown);
  dropdown = await openMenu(doc, known);
  const item = items(doc)[0];
  assert.equal(item.dataset.style, "sheet");
  assert.equal(item.style.color, "rgb(15, 15, 15)");
  assert.equal(item.title, "Block channel 한국 채널 in ChannelCut");
  // YouTube re-renders the list while open: the item comes back.
  const list = doc.querySelector("yt-list-view-model");
  const fresh = list.cloneNode(true);
  fresh.querySelector(".yb-menu-item").remove();
  list.replaceWith(fresh);
  await tick();
  assert.equal(items(doc).length, 1);
  items(doc)[0].click();
  await tick();
  assert.deepEqual(channels(), ["block:" + id]);
  assert.ok(known.hasAttribute("data-yb-hidden"));
});

test("full list message comes from the menu item",async t=>{
  const {doc,device} = setup(t, menuCard("/@foo","aaaaaaaaaaa") + paperPopup);
  fill(device);
  await tick();
  await openMenu(doc, doc.querySelector("ytd-video-renderer"));
  items(doc)[0].click();
  await tick();
  assert.match(doc.querySelector("[role=alert]").textContent,/blocklist is full.*Unblock some channels in the ChannelCut popup/);
  assert.equal(doc.querySelector("[data-yb-hidden]"),null);
});

test("Shorts player keeps the thumbnail button and accepts channel tab links",async t=>{
  const {doc,channels} = setup(t,'<ytd-reel-video-renderer><yt-reel-channel-bar-view-model><a href="/@Shorty/shorts">@Shorty</a></yt-reel-channel-bar-view-model></ytd-reel-video-renderer>');
  await tick();
  const button = doc.querySelector("button.yb-block");
  assert.equal(button.title, "Block channel @Shorty in ChannelCut");
  button.click();
  await tick();
  assert.deepEqual(channels(), ["block:@shorty"]);
});
