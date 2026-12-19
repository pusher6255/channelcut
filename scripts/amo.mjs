// Fetch an already submitted ChannelCut version from AMO so a release can be
// retried without submitting the same version twice.
// Exit 0: signed XPI saved to <dir>. Exit 3: version not on AMO yet.
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const [, , version, dir] = process.argv;
const { WEB_EXT_API_KEY: key, WEB_EXT_API_SECRET: secret } = process.env;
assert.ok(version && dir && key && secret, "Usage: amo.mjs <version> <dir> with AMO credentials");
const id = "yt-blocker@pusher6255.github.io";
const api = "https://addons.mozilla.org/api/v5/addons/addon/" + encodeURIComponent(id) + "/versions/";
const b64 = value => Buffer.from(JSON.stringify(value)).toString("base64url");

function auth() {
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ iss: key, jti: randomUUID(), iat: now, exp: now + 60 });
  return "JWT " + body + "." + createHmac("sha256", secret).update(body).digest("base64url");
}
const get = url => fetch(url, { headers: { Authorization: auth(), Accept: "application/json" } });

async function find() {
  for (let url = api + "?filter=all_with_unlisted&page_size=50"; url;) {
    const res = await get(url);
    assert.ok(res.ok, "AMO version list failed: " + res.status);
    const page = await res.json();
    const match = page.results.find(v => v.version === version);
    if (match) return match;
    url = page.next;
  }
}

let found = await find();
if (!found) { console.log("Version", version, "is not on AMO"); process.exit(3); }
assert.equal(found.channel, "unlisted", "Version is not unlisted");
for (let i = 0; found.file?.status !== "public"; i++) {
  assert.ok(i < 200 && found.file?.status !== "disabled", "Version " + version + " is not approved");
  await new Promise(r => setTimeout(r, 15000));
  found = await find();
}
const res = await get(found.file.url);
assert.ok(res.ok, "Signed file download failed: " + res.status);
const bytes = Buffer.from(await res.arrayBuffer());
const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
if (found.file.hash) assert.equal(hash, found.file.hash, "AMO file hash mismatch");
mkdirSync(dir, { recursive: true });
writeFileSync(dir + "/" + found.file.url.split("/").pop().replace(/[^\w.+-]/g, "_"), bytes);
console.log("Fetched approved", version, hash);
