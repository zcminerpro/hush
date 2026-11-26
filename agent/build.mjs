// Builds site/hush-agent.mjs: the core and the agent in one file people can download.
import fs from "node:fs";
const relay = process.argv[2] || "";
const core = fs.readFileSync(new URL("../site/hush-core.js", import.meta.url), "utf8").replace(/^export /gm, "");
const agent = fs.readFileSync(new URL("./agent-src.mjs", import.meta.url), "utf8");
const imports = agent.match(/^import .*$/gm).join("\n");
const out = `#!/usr/bin/env node\n// hush-agent.mjs, HUSH protocol v2. Generated from hush-core.js and agent-src.mjs.\n${imports}\nconst DEFAULT_RELAY = ${JSON.stringify(relay)};\n${core}\n${agent.replace(/^import .*$/gm, "")}`;
fs.writeFileSync(new URL("../site/hush-agent.mjs", import.meta.url), out);
console.log("built", out.length, "bytes, relay", relay || "(none)");
