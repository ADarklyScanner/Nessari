// Darkly's other phone, when it is thinking for her.
//
// Darkly's other phone sometimes runs a bigger brain (a llama-server on its port 8080), and her phone joins that
// phone's Wi-Fi hotspot. Whenever that brain happens to be on and reachable, it answers in place of her own: a bigger
// model, and her own phone stays cool (her brain stays loaded but idle). Nothing to set up on her side: every minute,
// while she is on a Wi-Fi that isn't the toy car's, she knocks once on the hotspot's address (the phone giving the
// Wi-Fi), port 8080. The moment it stops answering, her own brain takes over again.
//
// (127.0.0.1 on the other phone means "this phone itself": from her phone, the other phone is the hotspot's address.
// A llama-server started with its default --host 127.0.0.1 can't be reached from another phone; it needs
// --host 0.0.0.0 once.)
//
// A different address can be given in config.json as "friendBrainUrl" (or "off" to never look).
import os from "os";
import fs from "fs";
import path from "path";
import { execFile } from "child_process";

let deps = null;
export function init(d) { deps = d; }

const PORT = 8080, EVERY = 60000, DOWN_AFTER_FAIL = 120000;
let found = null;              // { url, model, nctx, at }: the other phone's brain, while it answers
let lastLook = 0, looking = null, failedAt = 0, gw = { key: "", ip: "" };

// This phone's own Wi-Fi addresses (not the toy car's: the car has no brain).
export function wifiAddrs(ifaces = os.networkInterfaces()) {
  return Object.entries(ifaces).filter(([n]) => /^(wlan|swlan|ap|wl)/i.test(n)).flatMap(([, a]) => a || [])
    .filter(a => a && a.family === "IPv4" && !a.internal && !a.address.startsWith("172.16.11.")).map(a => a.address);
}
// Where the phone giving the Wi-Fi may be: the gateway Android reports (when it lets her ask), the address she found
// it at last time, the usual ".1" of her own network, and the address older Android hotspots always used.
export function candidates(addrs, gateway = "", remembered = "") {
  const out = [];
  const add = ip => { if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip) && !addrs.includes(ip) && !out.includes(ip)) out.push(ip); };
  add(gateway); add(remembered);
  for (const a of addrs) add(a.replace(/\.\d+$/, ".1"));
  add("192.168.43.1");
  return out;
}
const gatewayOf = () => new Promise(res => {
  execFile("ip", ["route", "get", "1.1.1.1"], { timeout: 2000 }, (e, out) => res((String(out || "").match(/\bvia (\d+\.\d+\.\d+\.\d+)/) || [])[1] || ""));
});
const MEMO = () => path.join(deps?.dataDir || ".", ".friend-brain");
const memo = () => { try { return fs.readFileSync(MEMO(), "utf8").trim(); } catch { return ""; } };

async function get(url, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); return r.ok ? await r.json().catch(() => ({})) : null; }
  catch { return null; } finally { clearTimeout(t); }
}
// Is a llama-server brain answering at this address? (its /health says ok, and it names its model)
export async function knock(ip, ms = 1500, base = `http://${ip}:${PORT}`) {
  const h = await get(base + "/health", ms);
  if (!h || (h.status && h.status !== "ok")) return null;
  const m = await get(base + "/v1/models", ms);
  if (!m?.data?.length && !m?.models?.length) return null;                   // something else on that port (a router's page)
  const p = await get(base + "/props", ms);
  const model = String(m?.data?.[0]?.id || m?.models?.[0]?.name || p?.model_path || "").split("/").pop();
  const nctx = +(p?.default_generation_settings?.n_ctx || p?.n_ctx || 0);
  return { url: base, model: model || "a brain", nctx };
}

async function look() {
  lastLook = Date.now();
  const set = String(deps?.config?.().friendBrainUrl || "").trim();
  if (/^off$/i.test(set)) return (found = null);
  let hit = null;
  if (set) { if (/^https?:\/\/[^/]+/.test(set)) hit = await knock("", 1500, set.replace(/\/+$/, "")); }
  else {
    const addrs = wifiAddrs();
    if (!addrs.length) return (found = null);                          // not on any Wi-Fi (or only the car's)
    if (gw.key !== addrs.join()) gw = { key: addrs.join(), ip: await gatewayOf() };   // (asked once per Wi-Fi joined)
    for (const ip of candidates(addrs, gw.ip, memo())) { hit = await knock(ip); if (hit) { try { fs.writeFileSync(MEMO(), ip + "\n"); } catch {} break; } }
  }
  if (hit && !found) deps?.log({ kind: "brain", detail: `Darkly's other phone is thinking for her (${hit.model}, at ${hit.url}); her own brain rests` });
  if (!hit && found) deps?.log({ kind: "brain", detail: "Darkly's other phone stopped answering; her own brain thinks again" });
  found = hit ? { ...hit, at: Date.now() } : null;
  return found;
}

/** The other phone's brain, if it is answering now (looked for at most once a minute; never waits more than a few seconds). */
export async function pick() {
  if (Date.now() - failedAt < DOWN_AFTER_FAIL) return null;
  if (Date.now() - lastLook > EVERY && !looking) looking = look().finally(() => { looking = null; });
  return found;
}
/** A question to it failed: her own brain answers, and the other phone is left alone for two minutes. */
export function failed(why) {
  if (!found) return;
  deps?.log({ kind: "brain", detail: `Darkly's other phone didn't answer (${why}); her own brain answers for now` });
  found = null; failedAt = Date.now();
}
export const info = () => found ? { url: found.url, model: found.model, since: found.at } : null;
// A look in the background now and then, so the first question doesn't wait on it.
export function start() { const t = setInterval(() => { if (!looking) looking = look().finally(() => { looking = null; }); }, EVERY); t.unref?.(); setTimeout(() => pick(), 5000).unref?.(); }
