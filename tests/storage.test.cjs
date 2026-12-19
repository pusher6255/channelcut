const test = require("node:test");
const assert = require("node:assert/strict");
const {Device, Server, clock, QUOTA, MAX_ITEMS, bytes} = require("./fake-sync.cjs");

const DAY = 86400000;
const plain = value => JSON.parse(JSON.stringify(value));
const view = (api, items) => plain(Object.fromEntries(api("channelView")(items, Math.floor(api("Date").now() / 1000))));
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const id = i => "UC" + i.toString(36).padStart(22, "0");
const hangul = (i, n) => Array.from({length: n}, (_, j) => String.fromCharCode(0xac00 + (i * 7 + j * 131) % 11172)).join("");
function setup() {
  const time = clock(), device = new Device(time), api = device.load();
  return {time, device, api, block: api("blockChannel"), unblock: api("unblockChannel")};
}
async function settled(api) {
  const tidy = api("tidy");
  await tidy();
}

test("records round-trip names, handles and non-English text exactly", t => {
  const {api} = setup();
  const encode = api("encode"), decode = api("decode"), now = 1800000000;
  const cases = [
    {k: id(1), name: "Tech Review", handle: "@techreview"},
    {k: id(2), name: "Tech Review", handle: "@other.name-1"},
    {k: id(3), name: "No handle | with: separators \"quoted\" \\ back", handle: ""},
    {k: id(4), name: "침착맨", handle: "@침착맨"},
    {k: id(5), name: "한국 채널", handle: "@한국채널"},
    {k: id(6), name: "日本語チャンネル 🎮", handle: "@日本語"},
    {k: id(7), name: "Ångström é", handle: "@ångström"},
    {k: "@한국", name: "동명", handle: "@한국"},
    {k: "@foo", name: "||", handle: "@foo"},
    {k: id(8), name: "", handle: "@x"}
  ];
  for (const fresh of [true, false]) for (const c of cases) {
    const record = {...c, live: true, ts: fresh ? now - 5 : now - 40 * 86400};
    const text = encode(record, now), back = decode(text);
    assert.deepEqual(plain({k: back.k, name: back.name, handle: back.handle}), c, text);
    assert.equal(back.ts, fresh ? now - 5 : 0);
  }
  assert.equal(encode({k: id(1), name: "Tech Review", handle: "@techreview", live: true, ts: 0}, now), id(1).slice(2) + "|~|Tech Review");
  assert.equal(encode({k: id(4), name: "침착맨", handle: "@침착맨", live: true, ts: 0}, now), id(4).slice(2) + "|~|침착맨");
  const tomb = decode(encode({k: id(9), live: false, ts: now}, now));
  assert.deepEqual(plain(tomb), {k: id(9), ts: now, live: false, s: tomb.s});
  for (const bad of ["", "x|y", "short|x|y", id(1).slice(2) + "|bad handle|n", id(1).slice(2) + ":A|x|y", 5])
    assert.equal(decode(bad), undefined, String(bad));
  t.diagnostic("example records: " + cases.slice(0, 4).map(c => JSON.stringify(encode({...c, live: true, ts: 0}, now))).join(" "));
});

test("quota math matches Firefox's serialized size", () => {
  const {api} = setup();
  const totalBytes = api("totalBytes");
  const items = {
    "c:abc123": ["a|b|채널 🎮", "x\"y\\z"],
    "block:@한국": {name: "동명", handle: "@한국"},
    ["block:UC" + "A".repeat(22)]: {name: "Ω\u0007"}
  };
  assert.equal(totalBytes(items), bytes(JSON.stringify(items)));
  assert.equal(totalBytes({a: 1}), bytes(JSON.stringify({a: 1})));
});

test("block and unblock through packed chunks", async () => {
  const {device, api, block, unblock} = setup();
  await block("block:" + id(1), {name: "채널 하나", handle: "@one"});
  await block("block:@한국", {name: "동명", handle: "@한국"});
  await block("block:" + id(2), {name: "Two", handle: ""});
  assert.ok(Object.keys(device.data).every(key => key.startsWith("c:")));
  assert.ok(Object.keys(device.data).length <= 2);
  assert.deepEqual(view(api, device.data), {
    ["block:" + id(1)]: {name: "채널 하나", handle: "@one"},
    "block:@한국": {name: "동명", handle: "@한국"},
    ["block:" + id(2)]: {name: "Two", handle: ""}
  });
  await unblock("block:" + id(1));
  assert.deepEqual(Object.keys(view(api, device.data)).sort(), ["block:" + id(2), "block:@한국"].sort());
  const calls = device.calls;
  await unblock("block:" + id(1));
  assert.equal(device.calls, calls + 1, "unblocking twice only reads");
});

// Fills an empty profile one block at a time until ChannelCut reports it full,
// then lets 31 days pass (entry times are dropped) and fills it again.
async function capacity(make) {
  const {time, device, block, api} = setup();
  const FullError = api("FullError");
  let count = 0, fresh;
  for (;;) {
    time.ms += 60000;
    try {
      await block(...make(count));
      count++;
    } catch (e) {
      assert.ok(e instanceof FullError, e.message);
      if (fresh !== undefined) break;
      fresh = count;
      time.ms += 31 * DAY;
    }
  }
  const items = device.data;
  assert.ok(bytes(JSON.stringify(items)) <= QUOTA && Object.keys(items).length <= MAX_ITEMS);
  assert.equal(Object.keys(view(api, items)).length, count);
  return {fresh, aged: count};
}
const profiles = {
  "ASCII name (16 chars), separate handle (14 chars)": i => ["block:" + id(i), {name: "Tech Review " + String(i).padStart(4, "0"), handle: "@reviewer" + String(i).padStart(5, "0")}],
  "ASCII name, handle matches name": i => ["block:" + id(i), {name: "Tech Review " + String(i).padStart(4, "0"), handle: "@techreview" + String(i).padStart(4, "0")}],
  "Korean name (7 syllables), ASCII handle (12 chars)": i => ["block:" + id(i), {name: hangul(i, 7), handle: "@kr" + String(i).padStart(9, "0")}],
  "Korean name (7 syllables), different Korean handle": i => ["block:" + id(i), {name: hangul(i, 7), handle: "@" + hangul(i + 5000, 7)}],
  "Korean name (7 syllables), handle matches name": i => ["block:" + id(i), {name: hangul(i, 7), handle: "@" + hangul(i, 7)}],
  "Korean name (80 syllables, the maximum), ASCII handle": i => ["block:" + id(i), {name: hangul(i, 80), handle: "@kr" + String(i).padStart(9, "0")}]
};
const minimum = {
  "ASCII name (16 chars), separate handle (14 chars)": [1580, 1740],
  "Korean name (7 syllables), ASCII handle (12 chars)": [1500, 1650]
};
for (const [label, make] of Object.entries(profiles)) {
  test("capacity: " + label, async t => {
    const {fresh, aged} = await capacity(make);
    t.diagnostic(`${label}: ${fresh} channels when all were blocked within 30 days, ${aged} once they are older`);
    if (minimum[label]) {
      assert.ok(fresh >= minimum[label][0], "fresh " + fresh);
      assert.ok(aged >= minimum[label][1], "aged " + aged);
    }
    assert.ok(aged >= fresh);
  });
}

test("full: blocking fails clearly, unblocking still works and frees room", async () => {
  const {device, api, block, unblock} = setup();
  const make = profiles["Korean name (7 syllables), ASCII handle (12 chars)"];
  const FullError = api("FullError");
  let count = 0;
  while (true) {
    try { await block(...make(count)); count++; } catch (e) { assert.ok(e instanceof FullError); break; }
  }
  const space = api("usage")(device.data, Math.floor(api("Date").now() / 1000) + 1);
  assert.equal(space.full, true);
  assert.ok(space.percent >= 99);
  await assert.rejects(block(...make(count)), FullError);
  await unblock(make(3)[0]);
  await unblock(make(4)[0]);
  await block(...make(count));
  assert.equal(Object.keys(view(api, device.data)).length, count - 1);
  assert.equal(view(api, device.data)[make(count)[0]].name, make(count)[1].name);
});

test("a quota error from Firefox is reported as full", async () => {
  const {device, api, block} = setup();
  device.browser.storage.sync.set = async () => { throw Error("QuotaExceededError: storage.sync API call exceeded its quota limitations."); };
  await assert.rejects(block("block:@a", {name: "a"}), api("FullError"));
  device.browser.storage.sync.set = async () => { throw Error("disk"); };
  await assert.rejects(block("block:@a", {name: "a"}), e => !(e instanceof api("FullError")));
});

test("migration moves every 1.0.4 entry and keeps names exactly", async () => {
  const {device, api} = setup();
  const legacy = {
    ["block:" + id(1)]: {name: "채널 | \"이름\" \\", handle: "@채널"},
    ["block:" + id(2)]: {name: "Plain", handle: ""},
    "block:@한국": {name: "동명"},
    "block:@foo": {name: "Foo", handle: "@foo"},
    "block:not valid": {name: "kept as is"},
    "other": 1
  };
  device.data = plain(legacy);
  const before = view(api, device.data);
  await settled(api);
  assert.deepEqual(Object.keys(device.data).filter(k => !k.startsWith("c:")).sort(), ["block:not valid", "other"]);
  assert.deepEqual(view(api, device.data), before);
  assert.deepEqual(before["block:@한국"], {name: "동명", handle: "@한국"});
  assert.deepEqual(before["block:" + id(1)], legacy["block:" + id(1)]);
});

for (const [label, nameOf] of [["512 items", i => "Channel " + i], ["512 items near 100 KB", i => hangul(i, 44)]]) {
  test("migration at the 1.0.4 limit: " + label, async () => {
    const {device, api} = setup();
    for (let i = 0; i < 512; i++) device.data["block:" + id(i)] = {name: nameOf(i), handle: "@h" + i};
    assert.ok(bytes(JSON.stringify(device.data)) <= QUOTA);
    const before = view(api, device.data);
    assert.equal(Object.keys(before).length, 512);
    await settled(api);
    assert.ok(Object.keys(device.data).every(k => k.startsWith("c:")));
    assert.deepEqual(view(api, device.data), before);
    assert.ok(Object.keys(device.data).length < 60);
  });
}

test("watchChannels migrates on load and folds in later writes from 1.0.4 devices", async () => {
  const {device, api} = setup();
  device.data = {"block:@old": {name: "Old", handle: "@old"}};
  let latest;
  api("watchChannels")((values, measure) => latest = {values: plain(Object.fromEntries(values)), space: measure()}, assert.fail);
  await tick();
  await tick();
  assert.deepEqual(Object.keys(device.data).filter(k => k.startsWith("block:")), []);
  assert.deepEqual(latest.values, {"block:@old": {name: "Old", handle: "@old"}});
  await device.browser.storage.sync.set({"block:@new": {name: "새 채널", handle: "@new"}});
  await tick();
  await tick();
  assert.deepEqual(Object.keys(device.data).filter(k => k.startsWith("block:")), []);
  assert.deepEqual(Object.keys(latest.values).sort(), ["block:@new", "block:@old"]);
  assert.equal(latest.space.full, false);
});

test("unblocking a channel that only exists as a 1.0.4 key", async () => {
  const {device, api, unblock} = setup();
  device.data = {"block:@a": {name: "A"}, "block:@b": {name: "B"}};
  await unblock("block:@a");
  assert.deepEqual(Object.keys(view(api, device.data)), ["block:@b"]);
  assert.equal(device.data["block:@a"], undefined);
});

// Two or three Firefox profiles signed in to the same account.
function fleet(n) {
  const time = clock(), server = new Server();
  const devices = Array.from({length: n}, () => {
    const device = new Device(time), api = device.load();
    return {device, api, block: api("blockChannel"), unblock: api("unblockChannel"), sync: () => server.sync(device)};
  });
  return {time, server, devices};
}

test("concurrent blocks on two devices rewrite the same chunk without losing either", async () => {
  const {time, devices: [a, b]} = fleet(2);
  await a.block("block:@base", {name: "Base"});
  a.sync(); b.sync();
  const shared = Object.keys(a.device.data);
  time.ms += 1000;
  await a.block("block:@from-a", {name: "A 채널"});
  await b.block("block:@from-b", {name: "B 채널"});
  // Both devices replaced the same chunk with a new one.
  assert.ok(shared.every(key => !(key in a.device.data) && !(key in b.device.data)));
  a.sync(); b.sync(); a.sync();
  for (const d of [a, b]) assert.deepEqual(Object.keys(view(d.api, d.device.data)).sort(), ["block:@base", "block:@from-a", "block:@from-b"]);
  // The next write merges the duplicated data back into one chunk.
  await a.block("block:@later", {name: "Later"});
  a.sync(); b.sync();
  assert.equal(Object.keys(b.device.data).length, 1);
});

test("concurrent unblocks and blocks in one chunk keep every change", async () => {
  const {time, devices: [a, b]} = fleet(2);
  for (const name of ["x", "w", "keep"]) await a.block("block:@" + name, {name});
  a.sync(); b.sync();
  time.ms += 1000;
  await a.unblock("block:@x");
  await b.unblock("block:@w");
  await b.block("block:@y", {name: "y"});
  b.sync(); a.sync(); b.sync();
  for (const d of [a, b]) assert.deepEqual(Object.keys(view(d.api, d.device.data)).sort(), ["block:@keep", "block:@y"]);
});

test("re-blocking after an unblock wins over an older tombstone, and tombstones expire", async () => {
  const {time, devices: [a, b]} = fleet(2);
  await a.block("block:@x", {name: "x"});
  a.sync(); b.sync();
  time.ms += 1000;
  await a.unblock("block:@x");
  a.sync(); b.sync();
  time.ms += 1000;
  await b.block("block:@x", {name: "x again"});
  await a.block("block:@z", {name: "z"});
  a.sync(); b.sync(); a.sync();
  assert.deepEqual(view(a.api, a.device.data)["block:@x"], {name: "x again", handle: "@x"});
  await a.unblock("block:@x");
  const withTomb = JSON.stringify(a.device.data);
  assert.match(withTomb, /"@x:[0-9a-z]+"/);
  time.ms += 31 * DAY;
  await a.block("block:@q", {name: "q"});
  assert.doesNotMatch(JSON.stringify(a.device.data), /@x/);
});

test("1.0.4 devices keep writing block:* keys; updated devices merge them", async () => {
  const {time, server, devices: [a]} = fleet(1);
  const old = new Device(time);
  await a.block("block:@new", {name: "New"});
  a.sync(); server.sync(old);
  await old.browser.storage.sync.set({"block:@legacy": {name: "레거시", handle: "@legacy"}});
  server.sync(old); a.sync();
  assert.deepEqual(Object.keys(view(a.api, a.device.data)).sort(), ["block:@legacy", "block:@new"]);
  await a.api("tidy")();
  a.sync(); server.sync(old);
  assert.deepEqual(Object.keys(old.data).filter(k => k.startsWith("block:")), []);
  assert.deepEqual(view(a.api, a.device.data)["block:@legacy"], {name: "레거시", handle: "@legacy"});
});

// Random edits on three devices with random sync order. With per-channel last
// write wins, the final list must match the latest action for every channel.
test("randomized concurrent edits converge without lost blocks or unblocks", async () => {
  let seed = 7;
  const random = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 60; round++) {
    const {time, devices} = fleet(3);
    const expected = new Map();
    for (let step = 0; step < 40; step++) {
      time.ms += 1000;
      const d = devices[random(3)];
      if (random(4) === 0) { d.sync(); continue; }
      const key = "block:@c" + random(12);
      const visible = view(d.api, d.device.data);
      if (key in visible && random(2)) {
        await d.unblock(key);
        expected.set(key, null);
      } else {
        const name = "채널 " + step;
        await d.block(key, {name, handle: key.slice(6)});
        expected.set(key, name);
      }
    }
    for (let i = 0; i < 2; i++) for (const d of devices) d.sync();
    const want = Object.fromEntries([...expected].filter(([, name]) => name).map(([key, name]) => [key, {name, handle: key.slice(6)}]));
    for (const d of devices) assert.deepEqual(view(d.api, d.device.data), want, "round " + round);
  }
});

test("chunks written by a newer format are left untouched", async () => {
  const {device, api, block} = setup();
  device.data = {"c:future": ["v2 record we cannot read", id(1).slice(2) + "|x|Known"]};
  await block("block:@a", {name: "a"});
  assert.deepEqual(device.data["c:future"], ["v2 record we cannot read", id(1).slice(2) + "|x|Known"]);
  assert.deepEqual(Object.keys(view(api, device.data)).sort(), ["block:" + id(1), "block:@a"].sort());
});
