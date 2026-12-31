// Reads her code and lists what is in it: every server route, every control on every page, which script touches each
// control, every settings key, every data file. Nothing here is typed by hand, so it can't drift from the code: the
// tests compare against it, and build-map.mjs prints it into MAP-DEEP.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const lines = s => s.split("\n");

// ---- server routes: every `p === "/x"` / startsWith in server.js, with the method(s) used on that line or the next few
export function routes() {
  const found = new Map();
  // server.js, plus the modules it hands whole families of routes to (hearing, solo, car, Darkly Agent, her brain host)
  const files = ["server.js", ...fs.readdirSync(ROOT).filter(f => f.endsWith(".js") && f !== "server.js" && /(?:^|[^\w])p\s*===\s*"\/api\//.test(read(f)))];
  for (const file of files) {
  const src = lines(read(file));
  src.forEach((ln, i) => {
    for (const m of ln.matchAll(/\bp\s*===\s*"([^"]+)"|\bp\.startsWith\("([^"]+)"\)|\bp\s*===\s*'([^']+)'/g)) {
      const route = m[1] || m[2] || m[3], prefix = !!m[2];
      const window = src.slice(i, i + 6).join(" ");
      const methods = new Set([...ln.matchAll(/req\.method\s*===\s*"(\w+)"/g)].map(x => x[1]));
      if (!methods.size) for (const x of window.matchAll(/req\.method\s*===\s*"(\w+)"/g)) methods.add(x[1]);
      const key = (prefix ? "prefix " : "") + route, cur = found.get(key) || { route, prefix, methods: new Set(), lines: [], file };
      methods.forEach(x => cur.methods.add(x)); cur.lines.push(i + 1); found.set(key, cur);
    }
  });
  }
  return [...found.values()].map(r => ({ ...r, methods: [...r.methods].sort() })).sort((a, b) => a.route.localeCompare(b.route));
}

// ---- every public script, and the ids / data attributes / class names each one reaches for
export function publicScripts() {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const rel = path.join(d, e.name);
    if (e.isDirectory()) { if (!/^(lib|vendor|models)$/.test(e.name)) walk(rel); }
    else if (/\.(js|mjs)$/.test(e.name)) out[rel] = read(rel); } };
  walk("public");
  return out;
}

// ---- controls in the static HTML pages (the live page also makes some at run time; the browser test lists those)
export function staticControls() {
  const res = [], scripts = publicScripts(), html = {};
  for (const f of ["public/index.html", "public/remote.html", "public/tags.html", "public/core/index.html"]) if (fs.existsSync(path.join(ROOT, f))) html[f] = read(f);
  const allJs = Object.entries(scripts), allHtml = Object.values(html).join("\n");
  for (const [file, src] of Object.entries(html)) {
    const tabs = [...src.matchAll(/<div class="tab" id="tab-([\w-]+)"/g)].map(m => ({ name: m[1], at: m.index }));
    for (const m of src.matchAll(/<(button|input|select|textarea|a)\b([^>]*)>([\s\S]*?(?=<\/\1>|<(?:button|input|select|textarea|a)\b|$))?/g)) {
      const tag = m[1], attrs = m[2], inner = (m[3] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
      const attr = n => (attrs.match(new RegExp(`\\b${n}="([^"]*)"`)) || [])[1];
      if (tag === "input" && attr("type") === "hidden") continue;
      if (tag === "a" && !attr("id") && !attr("onclick") && !/^#?$/.test(attr("href") || "#")) { /* plain link */ }
      const id = attr("id"), dataTab = attr("data-tab"), type = attr("type") || "";
      const tab = [...tabs].reverse().find(t => t.at < m.index)?.name || "(page)";
      const label = inner || attr("aria-label") || attr("placeholder") || attr("title") || attr("value") || id || dataTab || "";
      const handlers = [];
      if (/\bonclick=|\bonchange=|\boninput=/.test(attrs)) handlers.push("inline");
      if (dataTab) handlers.push("tab-switch (app.js)");
      if (id) for (const [jf, js] of allJs) if (js.includes(`"#${id}"`) || js.includes(`'#${id}'`) || js.includes(`getElementById("${id}")`) || js.includes(`getElementById('${id}')`) || js.includes(`$("#${id}")`) || new RegExp(`#${id}\\b`).test(js)) handlers.push(jf.replace(/^public\//, ""));
      // anything else that names the id: a script in the page itself, or a table of ids in a script (e.g. her persona fields)
      const inline = [...allHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(x => x[1]).join("\n");
      if (id && !handlers.length && new RegExp(`getElementById\\(["']${id}["']\\)|#${id}\\b`).test(inline)) handlers.push("inline script in page");
      if (id && !handlers.length) for (const [jf, js] of allJs) if (new RegExp(`(^|[^\\w-])${id}(?![\\w-])\\s*:|["'\`]${id}["'\`]`).test(js)) handlers.push(jf.replace(/^public\//, "") + " (id table)");
      res.push({ page: file.replace("public/", ""), tab, tag, type, id: id || "", dataTab: dataTab || "", label, handlers: [...new Set(handlers)] });
    }
  }
  return res;
}

// ---- settings keys: what her page saves (robot-settings) and what her server reads from config.json
export function configKeys() {
  const s = read("server.js"), keys = new Set();
  for (const m of s.matchAll(/\bcfg\.(\w+)|\bconfig\(\)\.(\w+)/g)) keys.add(m[1] || m[2]);
  return [...keys].sort();
}

// ---- data files her server and page write
export function dataFiles() {
  const files = new Set();
  // her server's own, and the ones her pages keep through /api/files (reminders.json, web/places.json, car-places.json…)
  const sources = fs.readdirSync(ROOT).filter(x => x.endsWith(".js")).concat(["server.js"]).map(f => [f, read(f)]);
  for (const f of publicScripts ? Object.keys(publicScripts()) : []) sources.push([f, read(f)]);
  for (const [, src] of sources) for (const m of src.matchAll(/["'`]([\w\-/]+\.(?:json|jsonl|md|txt))["'`]/g)) if (!/^(package|tsconfig)\.json$|^\.|node_modules|^vendor\//.test(m[1])) files.add(m[1]);
  return [...files].sort();
}

export const rootModules = () => fs.readdirSync(ROOT).filter(f => f.endsWith(".js")).sort().map(f => ({ file: f, lines: read(f).split("\n").length, head: (read(f).match(/^\s*\/\/\s*(.+)/m) || [])[1] || "" }));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = routes(), c = staticControls();
  console.log("routes", r.length, "| static controls", c.length, "| root modules", rootModules().length, "| config keys", configKeys().length, "| data files", dataFiles().length);
  console.log("controls with an id but no script touching it:", c.filter(x => x.id && !x.handlers.length).map(x => `${x.page}#${x.id}`).join(", ") || "none");
  console.log("controls with no id and no data-tab:", c.filter(x => !x.id && !x.dataTab && x.tag !== "a").length);
}
