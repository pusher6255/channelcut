const search = document.querySelector("input");
const list = document.querySelector("ul");
const error = message => document.querySelector("p").textContent = message;
let entries = new Map();
function draw() {
  const focus = [...list.children].findIndex(row => row.contains(document.activeElement));
  list.replaceChildren();
  document.querySelector("#count").textContent = entries.size;
  for (const [key, value] of entries) {
    const detail = [...new Set([value.handle, key.slice(6)])].filter(Boolean).join(" · ");
    if (!(value.name + " " + detail).toLowerCase().includes(search.value.trim().toLowerCase())) continue;
    const row = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = value.name;
    const id = document.createElement("small");
    id.textContent = detail;
    label.append(id);
    const remove = document.createElement("button");
    remove.textContent = "Unblock";
    remove.ariaLabel = "Unblock " + value.name + " " + detail;
    remove.onclick = async () => {
      error("");
      try {
        await unblockChannel(key);
      } catch {
        error("Could not unblock this channel. Try again.");
      }
    };
    row.append(label, remove);
    list.append(row);
  }
  document.querySelector("[role=status]").textContent = list.childElementCount ? "" :
    entries.size ? "No channels match your search." : "No blocked channels yet.";
  if (focus >= 0) (list.children[Math.min(focus, list.childElementCount-1)]?.lastChild || search).focus();
}
search.oninput = draw;
watchChannels((values, measure) => {
  const space = measure();
  document.querySelector("#usage").textContent = space.percent + "% of sync storage used";
  document.querySelector("#quota").textContent = space.full ?
    "Your blocklist is full. Firefox Sync has no room for more channels. Unblock some channels to block new ones." :
    space.percent >= 90 ? "Your blocklist is almost full. Unblock channels you no longer need to make room." : "";
  entries = new Map([...values].sort((a,b) => a[1].name.localeCompare(b[1].name,"en")));
  draw();
}, error);
