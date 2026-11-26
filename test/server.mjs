// Local stand-in for Netlify: static files from site/, /api/* through the function, memory storage.
globalThis.__HUSH_MEMORY__ = true;
import http from "node:http"; import { fileURLToPath } from "node:url"; import fs from "node:fs"; import path from "node:path";
const { default: api } = await import("../netlify/functions/api.mjs");
const root = path.resolve(fileURLToPath(new URL("../site/", import.meta.url))), port = Number(process.argv[2] || 8787);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".txt": "text/plain" };
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await api(new Request("http://x" + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let rel = decodeURIComponent(url.pathname); if (rel.endsWith("/")) rel += "index.html";
  let p = path.join(root, rel);
  if (!fs.existsSync(p) && fs.existsSync(p + ".html")) p += ".html";
  if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("not found (local server v2): " + url.pathname); }
  res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(res);
}).on("error", e => {
  if (e.code === "EADDRINUSE") console.error(`Port ${port} is busy: another HUSH window is probably still open. Close it and run this again.`);
  else console.error(e);
  process.exit(1);
}).listen(port, "127.0.0.1", () => console.log(`HUSH local server, files from ${root}, index ${fs.existsSync(path.join(root, "index.html")) ? "found" : "MISSING"}`));
