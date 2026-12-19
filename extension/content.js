const feed = "ytd-reel-video-renderer";
const cards = [
  "ytd-rich-item-renderer", "ytd-video-renderer", "ytd-compact-video-renderer",
  "ytd-grid-video-renderer", "ytd-reel-item-renderer", "yt-lockup-view-model",
  "ytm-shorts-lockup-view-model", "ytm-shorts-lockup-view-model-v2", feed
].join(",");
const owners = [
  "ytd-channel-name a", "#channel-name a", "#avatar-link", "a#channel-thumbnail",
  "yt-avatar-stack-view-model a", "yt-decorated-avatar-view-model a",
  ".yt-content-metadata-view-model__metadata-row:first-child a",

  "ytd-reel-player-header-renderer a", "yt-reel-channel-bar-view-model a",
  "yt-shorts-video-metadata-view-model [class*=Channel] a",
  "ytm-shorts-lockup-view-model a[href^='/@']", "ytm-shorts-lockup-view-model-v2 a[href^='/@']",
  "a.ytReelChannelBarViewModelChannelName", "a[href^='/channel/'][id='author-text']",
  ".ytContentMetadataViewModelMetadataRow:first-child a"
].join(",");
// The video's own ⋮ button. Cards that have one get "Block channel" in that
// menu; cards without one (the Shorts player feed) keep the thumbnail button.
const menuButtons = [
  "ytd-menu-renderer yt-icon-button.dropdown-trigger", "ytd-menu-renderer > yt-icon-button#button",
  ".ytLockupMetadataViewModelMenuButton button", ".yt-lockup-metadata-view-model__menu-button button",
  ".shortsLockupViewModelHostOutsideMetadataMenu button", ".shortsLockupViewModelHostMetadataMenu button"
].join(",");
let blocked = new Map();
const controls = new WeakMap();

function identity(href) {
  try {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin) return;
    const path = decodeURIComponent(url.pathname);
    // A channel tab such as /@name/shorts (the Shorts player's channel link) is still that channel.
    const id = path.match(/^\/channel\/(UC[\w-]{22})(?:\/(?:shorts|videos|streams|featured))?\/?$/);
    if (id) return id[1];
    return path.match(/^\/(@[\p{L}\p{M}\p{N}_.·-]{1,100})(?:\/(?:shorts|videos|streams|featured))?\/?$/u)?.[1]
      .normalize("NFC").toLowerCase();
  } catch {
    return undefined;
  }
}

// Firefox isolates page-defined properties. Read only specific owner fields,
// never execute page functions or copy page objects into storage.
function modelOwner(card) {
  try {
    const data = card.wrappedJSObject?.data;
    const item = data?.content || data;
    const video = item?.videoRenderer || item?.reelItemRenderer || item;
    const videoId = video?.videoId;
    const link = card.querySelector("a[href*='/watch?'],a[href*='/shorts/']");
    if (typeof videoId !== "string" || !link) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin ||
        (url.pathname === "/watch" ? url.searchParams.get("v") !== videoId :
          url.pathname !== "/shorts/" + videoId)) return;
    const runs = video.ownerText?.runs || video.shortBylineText?.runs || video.longBylineText?.runs;
    if (runs?.length !== 1) return;
    const endpoint = runs[0].navigationEndpoint?.browseEndpoint;
    const id = endpoint?.browseId;
    if (typeof id !== "string" || !/^UC[\w-]{22}$/.test(id)) return;
    const path = endpoint.canonicalBaseUrl;
    const handle = typeof path === "string" ? identity(path) : "";
    const name = runs[0].text;
    return {id, handle: handle?.startsWith("@") ? handle : "", name: typeof name === "string" ? name.slice(0,80) : ""};
  } catch {
    return undefined;
  }
}

// Lockups (home, search, watch-page sidebar) keep the owner in the list's data
// rather than on the card, keyed by video ID. A video's owner never changes, so
// cached entries stay valid for reused nodes and navigation without a reload.
const listed = new Map();
function lockupOwner(lockup) {
  const meta = lockup?.metadata?.lockupMetadataViewModel;
  const endpoint = meta?.image?.decoratedAvatarViewModel?.rendererContext?.commandContext?.onTap?.innertubeCommand?.browseEndpoint;
  const id = endpoint?.browseId;
  if (typeof id !== "string" || !/^UC[\w-]{22}$/.test(id)) return;
  const path = endpoint.canonicalBaseUrl;
  const handle = typeof path === "string" ? identity(path) : "";
  const name = meta.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content;
  return {id, handle: handle?.startsWith("@") ? handle : "", name: typeof name === "string" ? name.trim().slice(0,80) : ""};
}
function listedOwner(card) {
  try {
    const link = card.querySelector("a[href*='/watch?'],a[href*='/shorts/']");
    const url = link && new URL(link.href);
    if (!url || url.origin !== location.origin) return;
    const video = url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/shorts\/([\w-]+)$/)?.[1];
    if (!video) return;
    for (let node = card.parentElement, depth = 0; node && depth < 6 && !listed.has(video); node = node.parentElement, depth++) {
      const contents = (node.wrappedJSObject || node).data?.contents;
      const length = Math.min(Number(contents?.length) || 0, 5000);
      for (let i = 0; i < length; i++) {
        const lockup = contents[i]?.lockupViewModel || contents[i]?.richItemRenderer?.content?.lockupViewModel;
        const key = lockup?.contentId;
        if (typeof key !== "string" || listed.has(key)) continue;
        const found = lockupOwner(lockup);
        if (found) listed.set(key, found);
      }
    }
    if (listed.size > 20000) listed.clear();
    return listed.get(video);
  } catch {
    return undefined;
  }
}

function owner(card) {
  const ids = new Set(), handles = new Set();
  let name = "";
  for (const a of card.querySelectorAll(owners)) {
    if (a.closest("#description, #comments, ytd-comment-view-model, #video-title")) continue;
    const key = identity(a.getAttribute("href"));
    if (!key) continue;
    (key.startsWith("@") ? handles : ids).add(key);
    name ||= a.textContent.trim().slice(0, 80);
  }
  const model = modelOwner(card) || listedOwner(card);
  if (model) {
    ids.add(model.id);
    if (model.handle) handles.add(model.handle);
    name ||= model.name;
  }
  if (ids.size > 1 || handles.size > 1) return;
  const [id] = ids, [handle] = handles;
  if (id || handle) return {key: "block:" + (id || handle), name: name || handle || id, handle};
}

let timer;
function warn(message) {
  let alert = document.getElementById("yb-alert");
  if (!alert) {
    alert = document.createElement("div");
    alert.lang = "en";
    alert.id = "yb-alert";
    alert.setAttribute("role", "alert");
    document.body.append(alert);
  }
  alert.textContent = message;
  clearTimeout(timer);
  timer = setTimeout(() => alert.remove(), 10000);
}

async function block(channel) {
  try {
    await blockChannel(channel.key, {name: channel.name, handle: channel.handle || ""});
  } catch (e) {
    warn(e instanceof FullError ?
      "Your ChannelCut blocklist is full: Firefox Sync has no room for this channel. Unblock some channels in the ChannelCut popup, then try again." :
      "Could not save your blocklist. Try again.");
  }
}

function render(card) {
  if (!card.isConnected || card.parentElement?.closest(cards)) return;
  const channel = owner(card);
  const hidden = !!channel && (blocked.has(channel.key) ||
    (channel.handle && blocked.has("block:" + channel.handle)) ||
    (channel.key.startsWith("block:@") && [...blocked.values()].some(v => v.handle === channel.handle)));
  card.toggleAttribute("data-yb-hidden", !!hidden);
  if (hidden) card.querySelectorAll("video").forEach(v => v.pause());
  let button = controls.get(card);
  if (!channel || hidden || card.querySelector(menuButtons)) {
    button?.remove();
    card.removeAttribute("data-yb-static");
    return;
  }
  if (!button) {
    button = document.createElement("button");
    button.className = "yb-block";
    button.type = "button";
    button.lang = "en";
    button.textContent = "Block channel";
    button.addEventListener("click", async event => {
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopPropagation();
      const current = owner(card);
      if (!current || current.key !== button.dataset.key) return render(card);
      button.disabled = true;
      await block(current);
      button.disabled = false;
    });
    controls.set(card, button);
  }
  button.dataset.key = channel.key;
  button.title = button.ariaLabel = "Block channel " + channel.name + " in ChannelCut";
  if (button.parentElement !== card) {
    if (getComputedStyle(card).position === "static") card.setAttribute("data-yb-static", "");
    card.append(button);
  }
}

function outer(node) {
  let card = node.closest(cards);
  while (card?.parentElement?.closest(cards)) card = card.parentElement.closest(cards);
  return card;
}
const pending = new Set();
let frame;
function queue(node) {
  const card = outer(node);
  if (card) pending.add(card);
  else node.querySelectorAll(cards).forEach(c => pending.add(c));
  if (!frame && pending.size) frame = requestAnimationFrame(() => {
    frame = null;
    pending.forEach(render);
    pending.clear();
  });
}
// "Block channel" in YouTube's ⋮ popup. YouTube reuses one dropdown for every
// video, so the item belongs to the dropdown only while it stays open and
// anchored to the ⋮ button the user clicked inside a card. Otherwise it goes.
const menus = new WeakMap();
let armed, seeking;
function anchor(dropdown) {
  try {
    const target = (dropdown.wrappedJSObject || dropdown).positionTarget;
    if (target?.nodeType !== 1) return;
    return typeof XPCNativeWrapper === "function" ? XPCNativeWrapper(target) : target;
  } catch {
    return undefined;
  }
}
const isOpen = dropdown => dropdown.isConnected && dropdown.getAttribute("aria-hidden") !== "true" &&
  getComputedStyle(dropdown).display !== "none";
const anchoredTo = (dropdown, card, trigger) => {
  const target = anchor(dropdown);
  return !!target && isOpen(dropdown) && card.isConnected && card.contains(target) &&
    (trigger.contains(target) || target.contains(trigger));
};
document.addEventListener("click", event => {
  if (!event.isTrusted) return;
  const trigger = event.target.closest?.("button, yt-icon-button");
  const card = trigger && outer(trigger);
  if (!card) return;
  armed = {card, trigger, until: performance.now() + 2500};
  if (!seeking) seek();
}, true);
function seek() {
  seeking = requestAnimationFrame(() => {
    seeking = null;
    if (!armed) return;
    const dropdown = [...document.querySelectorAll("tp-yt-iron-dropdown")]
      .find(d => anchoredTo(d, armed.card, armed.trigger));
    if (dropdown) {
      attach(dropdown, armed.card, armed.trigger);
      armed = null;
    } else if (performance.now() < armed.until) seek();
    else armed = null;
  });
}
function attach(dropdown, card, trigger) {
  detach(dropdown);
  const state = {card, trigger};
  state.observer = new MutationObserver(() => refresh(dropdown, state));
  state.observer.observe(dropdown, {subtree:true, childList:true, attributes:true, attributeFilter:["style","aria-hidden"]});
  menus.set(dropdown, state);
  refresh(dropdown, state);
}
function detach(dropdown) {
  const state = menus.get(dropdown);
  if (!state) return;
  state.observer.disconnect();
  state.item?.remove();
  menus.delete(dropdown);
}
function refresh(dropdown, state) {
  if (menus.get(dropdown) !== state) return;
  if (!anchoredTo(dropdown, state.card, state.trigger)) return detach(dropdown);
  const channel = !state.card.hasAttribute("data-yb-hidden") && owner(state.card);
  const list = dropdown.querySelector("tp-yt-paper-listbox#items, yt-list-view-model");
  if (!channel || !list) {
    state.item?.remove();
    return;
  }
  state.key = channel.key;
  const item = state.item ||= menuItem(dropdown, state);
  item.title = item.ariaLabel = "Block channel " + channel.name + " in ChannelCut";
  if (item.parentElement !== list || item !== list.lastElementChild) {
    const sample = [...list.querySelectorAll("[role=menuitem]")].find(e => !item.contains(e));
    item.dataset.style = list.localName === "yt-list-view-model" ? "sheet" : "paper";
    if (sample) item.style.color = getComputedStyle(sample).color;
    list.append(item);
    fit(dropdown, list);
  }
}
const svg = "http://www.w3.org/2000/svg";
function menuItem(dropdown, state) {
  const item = document.createElement("div");
  item.className = "yb-menu-item";
  item.lang = "en";
  item.tabIndex = 0;
  item.setAttribute("role", "menuitem");
  const icon = document.createElementNS(svg, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg, "path");
  path.setAttribute("d", "M12 2a10 10 0 100 20 10 10 0 000-20ZM4 12a8 8 0 0112.9-6.31L5.69 16.9A7.96 7.96 0 014 12Zm8 8a7.96 7.96 0 01-4.9-1.69L18.31 7.1A8 8 0 0112 20Z");
  icon.append(path);
  const label = document.createElement("span");
  label.textContent = "Block channel";
  item.append(icon, label);
  const activate = async event => {
    if (!event.isTrusted) return;
    event.preventDefault();
    event.stopPropagation();
    const current = menus.get(dropdown) === state && owner(state.card);
    if (!current || current.key !== state.key) return detach(dropdown);
    // Close YouTube's menu the way a user would, then drop the item.
    item.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", code: "Escape", keyCode: 27, bubbles: true, composed: true}));
    detach(dropdown);
    await block(current);
  };
  item.addEventListener("click", activate);
  item.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") activate(event);
  });
  return item;
}
// YouTube sizes the popup for its own items. Let it grow by one row and keep it on screen.
function fit(dropdown, list) {
  const content = list.closest("[slot=dropdown-content]");
  if (!content) return;
  content.style.maxHeight = content.style.maxWidth = "";
  const box = dropdown.getBoundingClientRect();
  if (box.height > innerHeight - 16) content.style.maxHeight = innerHeight - 16 + "px";
  const bottom = box.top + Math.min(box.height, innerHeight - 16) - (innerHeight - 8);
  if (bottom > 0) dropdown.style.top = Math.max(8, box.top - bottom) + "px";
  const right = box.right - (innerWidth - 8);
  if (right > 0) dropdown.style.left = Math.max(8, box.left - right) + "px";
}
new MutationObserver(records => {
  for (const record of records) {
    if (outer(record.target)) queue(record.target);
    else for (const node of record.addedNodes) if (node.nodeType === 1) queue(node);
  }
}).observe(document.documentElement, {subtree:true, childList:true, attributes:true, attributeFilter:["href","is-active"]});
document.addEventListener("play", e => {
  if (e.target.closest?.("[data-yb-hidden]")) e.target.pause();
}, true);
document.addEventListener("yt-navigate-finish", () => queue(document.documentElement));
watchChannels(values => {
  blocked = values;
  document.querySelectorAll(cards).forEach(render);
}, warn);
