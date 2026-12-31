/* Night Watch: the control room app on this phone. When the switch is on, she shows up there as a light, and what
   you type to her there reaches her here. It sends only what's really happening: listening, thinking, talking,
   her mood, what she said and what she did.

   The key from pairing never travels after that: every request and every answer is signed with it, so another app
   sitting on the same port can't read it or hand her commands. */
(() => {
  "use strict";
  const G = typeof window !== "undefined" ? window : globalThis;
  const HUB = "http://127.0.0.1:8787", STORE = "nightwatch";
  const NW = G.NightWatch = {};
  const enc = new TextEncoder();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");

  NW.sign = async (key, text) => {
    const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return hex(await crypto.subtle.sign("HMAC", k, enc.encode(text)));
  };
  NW.state = ({ busy, talking, listening }) => talking ? "talking" : busy ? "thinking" : listening ? "listening" : "idle";
  if (typeof document === "undefined") return;                       // (the rest needs the page)

  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(STORE) || "{}"); } catch {}
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch {} };
  const note = t => { const el = document.querySelector("#nwNote"); if (el) el.textContent = t; };

  async function send(method, path, data) {
    const body = data ? JSON.stringify(data) : "";
    const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
    const r = await fetch(HUB + path, { method, body: body || undefined, headers: {
      "X-Bot": cfg.id, "X-Nonce": nonce, "X-Sig": await NW.sign(cfg.key, `${method} ${path} ${nonce}\n${body}`) } });
    if (r.status === 401) { cfg = { on: true }; save(); throw new Error("Night Watch doesn't know her any more"); }
    const text = await r.text();
    if (!r.ok || r.headers.get("X-Proof") !== await NW.sign(cfg.key, `${nonce}\n${text}`)) throw new Error("that wasn't Night Watch");
    return JSON.parse(text);
  }

  let outbox = [], lastState = "", lastMood = "", rid = "", working = false, greeted = false;
  const tell = e => { if (cfg.on && cfg.key) { outbox.push(e); if (outbox.length > 30) outbox.shift(); } };

  // What she says and does already goes through her log; this listens in without changing it.
  const log = G.logEvent;
  if (typeof log === "function") G.logEvent = (kind, data = {}) => {
    log(kind, data);
    if (kind === "said" && data.text) tell({ type: "say", text: String(data.text) });
    else if (kind === "action" && data.detail) tell({ type: "tool", name: String(data.detail).slice(0, 80), status: "ok" });
  };

  async function pair() {
    if (!rid) {
      const r = await fetch(HUB + "/pair", { method: "POST", body: JSON.stringify({ name: "Nessari", color: "#c77dff" }) });
      if (!r.ok) return note("Night Watch is busy with another request");
      rid = (await r.json()).rid;
    }
    note("Open Night Watch and press Allow");
    const a = await (await fetch(HUB + "/pair?rid=" + rid)).json();
    if (a.status === "ok") { cfg = { on: true, id: a.id, key: a.key }; save(); rid = ""; greeted = false; lastState = lastMood = ""; }
    else if (a.status === "no") { rid = ""; cfg = { on: false }; save(); paint(); note("Night Watch said no"); }
    else if (a.status !== "waiting") rid = "";
  }

  async function turn() {
    if (!cfg.on || working) return;
    working = true;
    try {
      if (!cfg.key) return await pair();
      if (!greeted) { await send("POST", "/event", { type: "hello", can: ["say", "stop"] }); greeted = true; lastState = ""; }
      const s = NW.state({ busy, talking, listening: listening || recording });
      if (s !== lastState) { await send("POST", "/event", { type: "state", state: s }); lastState = s; }
      if (mood !== lastMood) { await send("POST", "/event", { type: "mood", label: String(mood) }); lastMood = mood; }
      while (outbox.length) { await send("POST", "/event", outbox[0]); outbox.shift(); }
      for (const c of await send("GET", "/commands")) {
        if (c.type === "stop") { stopAll("Night Watch"); transcriptLine("act", "STOP (Night Watch)"); }
        else if (c.type === "say" && c.text) ask(String(c.text));
      }
      note("Connected");
    } catch (e) {
      greeted = false;
      note(e instanceof TypeError ? "Night Watch isn't open" : e.message);
    } finally { working = false; }
  }

  function paint() { const b = document.querySelector("#nwSwitch"); if (b) b.checked = !!cfg.on; }
  const box = document.querySelector("#nwSwitch");
  if (box) box.onchange = () => { cfg = box.checked ? { ...cfg, on: true } : { on: false }; rid = ""; greeted = false; save(); note(""); turn(); };
  paint();
  if (G.Beat?.every) G.Beat.every(700, turn); else setInterval(turn, 700);
})();
