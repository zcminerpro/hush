import { $, el, api, wireChrome } from "./ui.js";
import { showId } from "./hush-core.js";
wireChrome();
const cfg = { hush: { command: "node", args: ["/full/path/to/hush-agent.mjs", "mcp"], env: { HUSH_RELAY: location.origin } } };
$("#cfg").textContent = JSON.stringify(cfg, null, 2);
$("#initCode").textContent = `HUSH_RELAY=${location.origin} node hush-agent.mjs init scout_7`;
api("ids").then(({ ids }) => $("#dir").replaceChildren(...ids.slice(0, 60).map(r => el("span", { title: r.id }, showId(r.id), r.kind === "agent" ? " (agent)" : ""))))
  .catch(() => $("#dir").replaceChildren(el("span", {}, "The relay is not reachable right now.")));
