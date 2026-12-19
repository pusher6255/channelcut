// Test doubles that follow Firefox's storage.sync implementation
// (mozilla/application-services, components/webext-storage).
const vm = require("node:vm");
const {readFileSync} = require("node:fs");

const QUOTA = 102400, PER_ITEM = 8192, MAX_ITEMS = 512;
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bytes = text => Buffer.byteLength(text, "utf8");

// One Firefox profile: local storage.sync data plus the last synced state.
class Device {
  constructor(clock) {
    this.clock = clock;
    this.data = {};
    this.parent = null;
    this.listeners = [];
    this.calls = 0;
    const device = this;
    this.browser = {storage: {
      sync: {
        async get(keys) {
          device.calls++;
          if (keys !== null && keys !== undefined) throw Error("tests only read everything");
          return clone(device.data);
        },
        async set(values) {
          device.calls++;
          const next = clone(device.data);
          for (const [key, value] of Object.entries(values)) {
            delete next[key];
            if (Object.keys(next).length >= MAX_ITEMS) throw quota("max items");
            if (bytes(key) + bytes(JSON.stringify(value)) > PER_ITEM) throw quota("item bytes");
            next[key] = clone(value);
          }
          if (bytes(JSON.stringify(next)) > QUOTA) throw quota("total bytes");
          device.replace(next);
        },
        async remove(keys) {
          device.calls++;
          const next = clone(device.data);
          for (const key of [].concat(keys)) delete next[key];
          device.replace(next);
        }
      },
      onChanged: {addListener: fn => device.listeners.push(fn)}
    }};
  }
  replace(next) {
    const changes = {};
    for (const key of new Set([...Object.keys(this.data), ...Object.keys(next)]))
      if (!same(this.data[key], next[key])) changes[key] = {oldValue: this.data[key], newValue: next[key]};
    this.data = next;
    if (Object.keys(changes).length) for (const fn of this.listeners) fn(changes, "sync");
  }
  // Loads extension/sync.js the way a content script or the popup would.
  load() {
    const clock = this.clock;
    class FakeDate extends Date {
      static now() { return clock.ms; }
    }
    const context = vm.createContext({browser: this.browser, crypto: globalThis.crypto, Date: FakeDate, console});
    vm.runInContext(readFileSync(__dirname + "/../extension/sync.js", "utf8"), context);
    return name => vm.runInContext(name, context);
  }
}
const quota = reason => Error("QuotaExceededError: storage.sync API call exceeded its quota limitations (" + reason + ")");

// The Firefox Sync server plus the client-side 3-way merge in which the
// incoming value wins when both sides changed the same key.
class Server {
  constructor() { this.data = {}; }
  sync(device) {
    const incoming = clone(this.data), ours = clone(device.data), parent = device.parent;
    if (parent) {
      for (const [key, value] of Object.entries(parent)) {
        if (key in incoming) {
          if (!same(incoming[key], value)) ours[key] = incoming[key];
          delete incoming[key];
        } else {
          delete ours[key];
        }
      }
    }
    Object.assign(ours, incoming);
    device.replace(ours);
    this.data = clone(ours);
    device.parent = clone(ours);
  }
}

const clock = (ms = Date.UTC(2026, 11, 1)) => ({ms});
module.exports = {Device, Server, clock, QUOTA, MAX_ITEMS, bytes};
