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
  "a.ytReelChannelBarViewModelChannelName", "a[href^='/channel/'][id='author-text']"
].join(",");
let blocked = new Map();
const controls = new WeakMap();

function identity(href) {
  try {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin) return;
    const path = decodeURIComponent(url.pathname);
    const id = path.match(/^\/channel\/(UC[\w-]{22})\/?$/);
    if (id) return id[1];
    return path.match(/^\/(@[\p{L}\p{M}\p{N}_.·-]{1,100})\/?$/u)?.[1]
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
  const model = modelOwner(card);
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

function render(card) {
  if (!card.isConnected || card.parentElement?.closest(cards)) return;
  const channel = owner(card);
  const hidden = !!channel && (blocked.has(channel.key) ||
    (channel.handle && blocked.has("block:" + channel.handle)) ||
    (channel.key.startsWith("block:@") && [...blocked.values()].some(v => v.handle === channel.handle)));
  card.toggleAttribute("data-yb-hidden", !!hidden);
  if (hidden) card.querySelectorAll("video").forEach(v => v.pause());
  let button = controls.get(card);
  if (!channel || hidden) {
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
      try {
        await blockChannel(current.key, {name: current.name, handle: current.handle || ""});
      } catch (e) {
        warn(e instanceof FullError ?
          "Your ChannelCut blocklist is full: Firefox Sync has no room for this channel. Unblock some channels in the ChannelCut popup, then try again." :
          "Could not save your blocklist. Try again.");
      } finally {
        button.disabled = false;
      }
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
