// One key per channel so unrelated devices never overwrite a whole list.
const sync = browser.storage.sync;
function watchChannels(render, error) {
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    try {
      const values = await sync.get(null);
      if (current !== revision) return;
      render(new Map(Object.entries(values).filter(([key, value]) =>
        key.startsWith("block:") && typeof value?.name === "string")));
    } catch {
      error("Could not load your blocklist. Reopen this page and try again.");
    }
  }
  browser.storage.onChanged.addListener((_, area) => {
    if (area === "sync") refresh();
  });
  refresh();
}
