const test = require("node:test");
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const {mkdtempSync,readFileSync,rmSync} = require("node:fs");
const {tmpdir} = require("node:os");
const {createHash} = require("node:crypto");
const Zip = require("adm-zip");
const manifest = require("../extension/manifest.json");
const tag = "v" + manifest.version;
const run = (...args) => spawnSync(process.execPath, ["scripts/update.mjs", ...args]);
test("tag guard, missing signature, update hash, altered ID and version", t => {
  const dir = mkdtempSync(tmpdir()+"/yb-");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.notEqual(run("v0.0.0-invalid").status,0);
  const zip = new Zip();
  zip.addLocalFolder("extension");
  const path = dir+"/fixture.xpi";
  zip.writeZip(path);
  assert.notEqual(run(tag,dir).status,0);
  // Structural fixture only. Firefox validates the actual Mozilla signature.
  for(const name of ["mozilla.rsa","mozilla.sf","manifest.mf"])
    zip.addFile("META-INF/"+name,Buffer.from("fixture"));
  zip.writeZip(path);
  const result = run(tag,dir);
  assert.equal(result.status,0,result.stderr.toString());
  const id=manifest.browser_specific_settings.gecko.id;
  const [update]=JSON.parse(readFileSync(dir+"/updates.json")).addons[id].updates;
  assert.equal(update.version,manifest.version);
  assert.ok(update.update_link.endsWith("/"+tag+"/blocker.xpi"));
  assert.equal(update.update_hash,"sha256:"+createHash("sha256").update(readFileSync(path)).digest("hex"));
  for(const field of ["id","version"]) {
    const copy=structuredClone(manifest);
    if(field==="id") copy.browser_specific_settings.gecko.id="wrong@example.com";
    else copy.version="0.0.0";
    zip.updateFile("manifest.json",Buffer.from(JSON.stringify(copy)));
    zip.writeZip(path);
    assert.notEqual(run(tag,dir).status,0);
  }
});

test("ChannelCut keeps its toolbar name, popup title and sync identity", () => {
  assert.equal(manifest.name, "ChannelCut");
  assert.equal(manifest.action.default_title, manifest.name);
  assert.equal(manifest.browser_specific_settings.gecko.id, "yt-blocker@pusher6255.github.io");
  const html = readFileSync("extension/popup.html", "utf8");
  assert.ok(html.includes("<title>ChannelCut</title>"));
  assert.equal(new (require("jsdom").JSDOM)(html).window.document.querySelector("h1").textContent, manifest.name);
});
