// One request to her server, on its own connection (so one slow answer can't disturb the next), and a plain description
// of what came back: the status, and its shape (the JSON keys, a list, text, nothing, or "open" for an answer that
// stays open on purpose, like her live video or a held-open question).
import http from "node:http";

export const BODIES = { none: [undefined, undefined], "{}": ["{}", "application/json"], badjson: ["{", "application/json"], text: ["hello", "text/plain"] };

export function ask(base, method, path, bodyKind = "none", { wait = 4000, headers = {}, raw } = {}) {
  const [body, ctype] = raw ? [raw.body, raw.type] : (BODIES[bodyKind] || BODIES.none), u = new URL(path, base);
  return new Promise(resolve => {
    const t0 = Date.now();
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, agent: false, headers: { ...(ctype ? { "content-type": ctype } : {}), ...(body !== undefined ? { "content-length": Buffer.byteLength(body) } : {}), connection: "close", ...headers } }, res => {
      const chunks = []; let done = false;
      const finish = open => { if (done) return; done = true; clearTimeout(timer); const text = Buffer.concat(chunks).toString("utf8"); req.destroy(); resolve({ status: res.statusCode, type: (res.headers["content-type"] || "").split(";")[0], text, ms: Date.now() - t0, open, shape: shapeOf(res.statusCode, res.headers["content-type"] || "", text, open) }); };
      res.on("data", c => { chunks.push(c); if (Buffer.concat(chunks).length > 4_000_000) finish(true); });
      res.on("end", () => finish(false)); res.on("error", () => finish(false));
      const timer = setTimeout(() => finish(true), wait);       // headers came, the rest never ends: an answer that stays open
    });
    req.on("error", e => { if (!req.destroyed) resolve({ status: -1, type: "", text: "", ms: Date.now() - t0, open: false, shape: "no-answer:" + (e.code || e.name) }); });
    const hang = setTimeout(() => { req.destroy(); resolve({ status: -1, type: "", text: "", ms: Date.now() - t0, open: false, shape: "no-answer:timeout" }); }, wait + 1500);
    req.on("close", () => clearTimeout(hang));
    req.end(body);
  });
}

export function shapeOf(status, type, text, open) {
  if (open) return "open";
  if (!text) return "empty";
  if (/json/.test(type)) { try { const j = JSON.parse(text); return Array.isArray(j) ? "list" : j && typeof j === "object" ? "json:" + Object.keys(j).sort().join(",") : "json:value"; } catch { return "json:broken"; } }
  return /^(text|application\/(javascript|xml))/.test(type) ? "text" : "bytes";
}
