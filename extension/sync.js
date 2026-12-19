// Blocklist storage in Firefox Sync (storage.sync).
//
// Channels are packed into chunk items "c:<random>", each a JSON array of record
// strings. A chunk is never changed in place: every change writes new chunk keys
// first and removes the replaced keys afterwards. Two devices editing at the same
// time therefore never write the same key, so the per-key "last write wins" merge
// of Firefox Sync cannot drop a block; at worst both copies survive and the next
// write cleans up the duplicate.
//
// Records:  <key>[:<time>]|<handle>|<name>   blocked channel
//           <key>:<time>                     unblocked (tombstone)
// <key> is the channel ID without "UC", or the @handle. <handle> is "" when there
// is none (or it equals the @handle key), "~" when it is derived from the name,
// otherwise the handle without "@". <time> is base-36 seconds since 2025.
// Per channel the newest record wins. Times are dropped from blocks older than
// WINDOW, and tombstones expire after WINDOW, so old entries cost no extra bytes.
// Keys "block:<key>" from ChannelCut 1.0.4 and older are read and folded in.
const sync = browser.storage.sync;
const QUOTA = 102400, MAX_ITEMS = 512, CHUNK_BYTES = 2048, RESERVE = 2560;
const WINDOW = 30 * 86400, EPOCH = 1735689600;
const LEGACY = "block:", CHUNK = "c:";
const ID = /^UC[\w-]{22}$/, HANDLE = /^@[\p{L}\p{M}\p{N}_.·-]+$/u;

function utf8(text) {
  let bytes = 0;
  for (const c of text) {
    const p = c.codePointAt(0);
    bytes += p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4;
  }
  return bytes;
}
// Firefox checks the UTF-8 length of all items serialized as one JSON object.
function itemBytes(key, value) {
  return utf8(JSON.stringify(key)) + utf8(JSON.stringify(value)) + 2;
}
function totalBytes(items) {
  return Object.entries(items).reduce((sum, [key, value]) => sum + itemBytes(key, value), 1);
}
// Only ASCII and Hangul syllables, whose case mapping never changes between browsers.
const derived = name => /^[ -~\uac00-\ud7a3]*$/.test(name) ?
  "@" + name.toLowerCase().replace(/[^a-z0-9_.\uac00-\ud7a3-]/g, "") : "";

function encode(record, now) {
  let text = record.k.startsWith("@") ? record.k : record.k.slice(2);
  if (!record.live || record.ts > now - WINDOW) text += ":" + Math.max(0, record.ts - EPOCH).toString(36);
  if (!record.live) return text;
  const {handle, name} = record;
  return text + "|" + (handle === "" || handle === record.k ? "" : handle === derived(name) ? "~" : handle.slice(1)) + "|" + name;
}

function decode(text) {
  if (typeof text !== "string") return;
  const bar = text.indexOf("|");
  const [short, time, extra] = (bar < 0 ? text : text.slice(0, bar)).split(":");
  const k = short.startsWith("@") ? short : "UC" + short;
  if (extra !== undefined || !(ID.test(k) || HANDLE.test(k)) ||
      time !== undefined && !/^[0-9a-z]{1,8}$/.test(time)) return;
  const ts = time === undefined ? 0 : EPOCH + parseInt(time, 36);
  if (bar < 0) return time === undefined ? undefined : {k, ts, live: false, s: text};
  const rest = text.slice(bar + 1), split = rest.indexOf("|");
  if (split < 0) return;
  const h = rest.slice(0, split), name = rest.slice(split + 1);
  const handle = h === "" ? (k.startsWith("@") ? k : "") : h === "~" ? derived(name) : "@" + h;
  if (handle && !HANDLE.test(handle)) return;
  return {k, ts, live: true, name, handle, s: text};
}

const newer = (a, b) => !b || a.ts > b.ts ||
  a.ts === b.ts && (a.live < b.live || a.live === b.live && a.s > b.s);

function parse(items, now) {
  const chunks = [], legacy = [], winners = new Map();
  const offer = record => {
    if ((record.live || record.ts > now - WINDOW) && newer(record, winners.get(record.k)))
      winners.set(record.k, record);
  };
  for (const key of Object.keys(items).sort()) {
    const value = items[key];
    if (key.startsWith(CHUNK) && Array.isArray(value)) {
      const records = value.map(decode);
      // Records this version cannot read (a newer format) are never rewritten.
      chunks.push({key, opaque: records.includes(undefined), records: records.filter(Boolean),
        bytes: itemBytes(key, value)});
      records.forEach(record => record && offer(record));
    } else if (key.startsWith(LEGACY)) {
      const k = key.slice(LEGACY.length), handle = value?.handle || (k.startsWith("@") ? k : "");
      if (!(ID.test(k) || HANDLE.test(k)) || typeof value?.name !== "string" ||
          typeof handle !== "string" || handle && !HANDLE.test(handle)) continue;
      const record = {k, ts: now, live: true, name: value.name, handle, legacy: key};
      record.s = encode(record, now);
      legacy.push(record);
      offer(record);
    }
  }
  return {chunks, legacy, winners};
}

function pack(records) {
  const chunks = [];
  let chunk, size;
  for (const record of records) {
    const bytes = utf8(JSON.stringify(record.s)) + 1;
    if (!chunk || size + bytes > CHUNK_BYTES) chunks.push(chunk = []), size = 13;
    chunk.push(record.s);
    size += bytes;
  }
  return chunks;
}

function simulate(items, change) {
  const result = {...items};
  change.before.forEach(key => delete result[key]);
  Object.assign(result, change.set);
  change.remove.forEach(key => delete result[key]);
  return result;
}

function randomKey(taken) {
  let key;
  do key = CHUNK + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => (b % 36).toString(36)).join("");
  while (taken.has(key));
  return key;
}

// Plans one storage change: the optional operation {k, value} (value null to
// unblock) plus as much clean-up and migration as fits. Apply it as
// remove(before), set(set), remove(remove). Only keys whose data is held elsewhere
// go in "before", except one legacy key when there is no room at all.
function plan(items, now, op = null, makeKey = randomKey) {
  const {chunks, legacy, winners} = parse(items, now);
  let record;
  if (op) {
    const old = winners.get(op.k), value = op.value;
    if (value ? old?.live && old.name === value.name && old.handle === value.handle : !old?.live)
      return {set: {}, before: [], remove: [], work: false, bytes: totalBytes(items)};
    record = {k: op.k, ts: Math.max(now, (old?.ts || 0) + 1), live: !!value, ...value};
    record.s = encode(record, now);
    winners.set(op.k, record);
  }
  const winning = r => winners.get(r.k)?.s === r.s;
  const claimed = new Set(), clean = [], dirty = [];
  for (const chunk of chunks) {
    const keys = chunk.records.map(r => r.k);
    if (chunk.opaque) {
      chunk.records.forEach(r => winning(r) && claimed.add(r.k));
    } else if (chunk.records.every(r => winning(r) && encode(r, now) === r.s) &&
        new Set(keys).size === keys.length && !keys.some(k => claimed.has(k))) {
      keys.forEach(k => claimed.add(k));
      clean.push(chunk);
    } else {
      dirty.push(chunk);
    }
  }
  const before = [], remove = [], scheduled = new Set();
  let list = [], baseBytes = totalBytes(items), baseItems = Object.keys(items).length;
  const drop = key => {
    before.push(key);
    baseBytes -= itemBytes(key, items[key]);
    baseItems--;
  };
  for (const chunk of dirty)
    if (chunk.records.every(r => claimed.has(r.k) || !winners.has(r.k))) drop(chunk.key);
  // Records to rewrite, in their current form (dropping old times).
  const needs = records => records.filter(r => {
    if (!winning(r) || claimed.has(r.k) || scheduled.has(r.k)) return false;
    scheduled.add(r.k);
    return true;
  }).map(r => ({...r, s: encode(r, now)}));
  const fits = next => {
    const packed = pack(next);
    const bytes = packed.reduce((sum, chunk) => sum + 13 + chunk.reduce((n, s) => n + utf8(JSON.stringify(s)) + 1, 0), 0);
    return baseBytes + bytes <= QUOTA - 16 && baseItems + packed.length <= MAX_ITEMS;
  };
  const take = (records, key) => {
    const extra = needs(records), next = list.concat(extra);
    if (!fits(next)) {
      extra.forEach(r => scheduled.delete(r.k));
      return false;
    }
    list = next;
    remove.push(key);
    return true;
  };
  // Last resort at the quota limit: remove one item first, then rewrite its data.
  const force = () => {
    const done = new Set([...before, ...remove]);
    const target = legacy.find(r => !done.has(r.legacy)) ||
      op && !op.value && dirty.find(c => !done.has(c.key) && c.records.some(r => r.k === op.k));
    if (!target) return false;
    drop(target.legacy || target.key);
    list = list.concat(needs(target.records || [target]));
    return true;
  };
  if (record) {
    list.push(record);
    scheduled.add(record.k);
    while (!fits(list)) if (!force()) return {full: true, set: {}, before: [], remove: [], work: false};
  }
  let progress = false;
  for (const r of legacy) if (!before.includes(r.legacy)) progress = take([r], r.legacy) || progress;
  if (!record && !progress && legacy.some(r => !before.includes(r.legacy) && !remove.includes(r.legacy)) && force())
    for (const r of legacy) if (!before.includes(r.legacy) && !remove.includes(r.legacy)) take([r], r.legacy);
  for (const chunk of dirty) if (!before.includes(chunk.key)) take(chunk.records, chunk.key);
  if (list.length) {
    for (const chunk of clean.filter(c => c.bytes < CHUNK_BYTES / 2).sort((a, b) => a.bytes - b.bytes).slice(0, 2)) {
      const next = list.concat(chunk.records);
      if (pack(next).length <= pack(list).length && fits(next)) {
        list = next;
        remove.push(chunk.key);
      }
    }
  }
  const taken = new Set(Object.keys(items)), set = {};
  for (const chunk of pack(list)) {
    const key = makeKey(taken);
    taken.add(key);
    set[key] = chunk;
  }
  const change = {set, before, remove, work: !!(before.length || remove.length || list.length)};
  const after = simulate(items, change);
  change.bytes = totalBytes(after);
  change.full = !!record?.live && (change.bytes > QUOTA - RESERVE || Object.keys(after).length > MAX_ITEMS);
  return change;
}

// The clean, migrated layout these items settle into, without writing anything.
function settle(items, now) {
  for (let round = 0; round < 50; round++) {
    const change = plan(items, now);
    if (!change.work) break;
    items = simulate(items, change);
  }
  return items;
}

function channelView(items, now) {
  const view = new Map();
  for (const r of parse(items, now).winners.values())
    if (r.live) view.set(LEGACY + r.k, {name: r.name, handle: r.handle});
  return view;
}

function usage(items, now) {
  const bytes = totalBytes(settle(items, now)), limit = QUOTA - RESERVE;
  return {bytes, limit, percent: Math.min(100, Math.ceil(bytes / limit * 100)), full: limit - bytes < 100};
}

class FullError extends Error {}
let writes = Promise.resolve();
const seconds = () => Math.floor(Date.now() / 1000);
async function apply(change) {
  if (change.before.length) await sync.remove(change.before);
  if (Object.keys(change.set).length) await sync.set(change.set);
  if (change.remove.length) await sync.remove(change.remove);
}
async function tidy() {
  for (let round = 0; round < 20; round++) {
    const change = plan(await sync.get(null), seconds());
    if (!change.work) return;
    await apply(change);
  }
}
function serial(task) {
  const run = writes.then(task);
  writes = run.catch(() => {});
  return run;
}
function update(key, value) {
  return serial(async () => {
    try {
      const op = {k: key.slice(LEGACY.length), value};
      let change = plan(await sync.get(null), seconds(), op);
      if (change.full) {
        // Finish migration and clean-up first; it may free enough room.
        await tidy().catch(() => {});
        change = plan(await sync.get(null), seconds(), op);
        if (change.full) throw new FullError("full");
      }
      await apply(change);
    } catch (e) {
      if (e instanceof FullError || /quota/i.test(e?.message)) throw new FullError("full");
      throw e;
    }
  });
}
// A channel known only by its @handle always lists that handle.
function blockChannel(key, value) {
  return update(key, {name: value.name, handle: value.handle || (key.startsWith(LEGACY + "@") ? key.slice(LEGACY.length) : "")});
}
function unblockChannel(key) {
  return update(key, null);
}

function watchChannels(render, error) {
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    try {
      const items = await sync.get(null);
      if (current !== revision) return;
      const now = seconds();
      render(channelView(items, now), () => usage(items, now));
      // Move entries written by ChannelCut 1.0.4 or older into chunks.
      if (parse(items, now).legacy.length) serial(tidy).catch(() => {});
    } catch {
      error("Could not load your blocklist. Reopen this page and try again.");
    }
  }
  browser.storage.onChanged.addListener((_, area) => {
    if (area === "sync") refresh();
  });
  refresh();
}
