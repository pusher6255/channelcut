import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import Zip from "adm-zip";

const repo = "pusher6255/channelcut-dev";
const base = "https://github.com/pusher6255/channelcut-releases/releases";
const source = JSON.parse(readFileSync("extension/manifest.json"));
const { id, update_url } = source.browser_specific_settings.gecko;
const { version } = source;
const [, , tag, dir] = process.argv;
assert.equal(process.env.GITHUB_REPOSITORY || repo, repo);
assert.equal(source.name, "ChannelCut");
assert.equal(id, "yt-blocker@pusher6255.github.io");
assert.equal(update_url, base + "/latest/download/updates.json");
assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.equal(tag, "v" + version);

if (dir) {
  const files = readdirSync(dir).filter(f => f.endsWith(".xpi"));
  assert.equal(files.length, 1, "Expected exactly one signed XPI");
  const bytes = readFileSync(dir + "/" + files[0]);
  const zip = new Zip(bytes);
  for (const name of ["META-INF/mozilla.rsa","META-INF/mozilla.sf","META-INF/manifest.mf"]) {
    assert.ok(zip.readFile(name)?.length, "Missing signature file " + name);
  }
  assert.deepEqual(JSON.parse(zip.readAsText("manifest.json")), source);
  const entries = zip.getEntries().filter(e => !e.isDirectory && !e.entryName.startsWith("META-INF/"));
  assert.deepEqual(entries.map(e => e.entryName).sort(), readdirSync("extension").filter(f => !f.startsWith(".")).sort());
  for (const entry of entries) {
    if (entry.entryName !== "manifest.json")
      assert.deepEqual(entry.getData(), readFileSync("extension/" + entry.entryName));
  }
  const hash = createHash("sha256").update(bytes).digest("hex");
  const update = {version, update_link: base + "/download/" + tag + "/blocker.xpi", update_hash: "sha256:" + hash};
  writeFileSync(dir + "/updates.json", JSON.stringify({addons:{[id]:{updates:[update]}}}, null, 2));
  console.log(version, id, hash);
}
