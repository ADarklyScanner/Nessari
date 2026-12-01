/* The phone as her (app 2.7): her notification panel, her recent-apps switcher, her wake screen and morning hello, and
   the spoken ways to her apps ("navigate to the Reno library", "search the web for…", "show recent apps"). The steps
   that change the phone (her wallpaper, her ringtone, her lock screen) are asked of him first: the wallpaper here, the
   other two on her pop-up.

   Notifications stay on the phone: they come from her own app (Notes.java) straight to this page. With the phone
   locked her panel shows which app and nothing of what a message says, unless he chose otherwise.

   Only in her own app 2.7 or newer (window.NessariApp.her); in a browser or an older app, nothing here runs. */
(() => {
  "use strict";
  const A = window.NessariApp;
  if (!A || typeof A.her !== "function") return;
  const N = window.NessariNative || (window.NessariNative = {});
  const state = () => { try { return JSON.parse(A.her()) || {}; } catch { return {}; } };
  const post = (u, b) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b || {}) }).then(r => r.json());
  const tell = text => { try { window.Core?.show ? Core.show(text) : null; } catch {} return text; };
  const when = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "now" : m < 60 ? m + " min" : m < 1440 ? Math.round(m / 60) + " h" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }); };

  const css = document.createElement("style");
  css.textContent = `
    .hersPane{position:fixed;inset:0;z-index:9002;background:rgba(8,6,14,.97);color:#efe6fa;display:flex;flex-direction:column;
      padding:calc(12px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));font:15px/1.35 system-ui,sans-serif}
    .hersPane[hidden]{display:none}
    .hersPane .top{display:flex;align-items:center;gap:8px}
    .hersPane h2{flex:1;margin:0 4px;font:700 19px "Darkly Exchange",system-ui,sans-serif;color:#e07ae0}
    .hersPane .x{height:44px;min-width:44px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:none;color:inherit;font-size:20px}
    .hersPane .body{overflow-y:auto;flex:1;margin-top:10px}
    .hersPane .note{display:flex;gap:10px;align-items:flex-start;padding:10px;border-radius:14px;background:#151021;margin-bottom:8px}
    .hersPane .note img{width:36px;height:36px;border-radius:50%}
    .hersPane .note div{flex:1;min-width:0}
    .hersPane .note b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .hersPane .note small{opacity:.6}
    .hersPane .note p{margin:2px 0 0;opacity:.85;overflow-wrap:anywhere}
    .hersPane .note button{border:0;background:none;color:inherit;opacity:.6;font-size:18px;min-width:36px;min-height:36px}
    .hersPane .empty{opacity:.65;text-align:center;margin-top:30px}
    .hersPane .offer{margin-top:16px;text-align:center}
    .hersPane .offer button,.hersAsk button{border:0;border-radius:12px;padding:10px 16px;background:#e07ae0;color:#111;font:inherit;font-weight:600}
    .hersPane .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
    .hersPane .card{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 4px;border-radius:16px;background:#151021;border:0;color:inherit;font:inherit;font-size:13px}
    .hersPane .card img{width:56px;height:56px;border-radius:50%}
    .hersWake{position:fixed;inset:0;z-index:9003;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:calc(40px + env(safe-area-inset-bottom));
      background:radial-gradient(circle at 50% 38%,rgba(224,122,224,.25),transparent 60%),linear-gradient(#0b0812,#22163a);color:#efe6fa;font:15px system-ui,sans-serif;pointer-events:none}
    .hersWake[hidden]{display:none}
    .hersWake .name{font:700 15px "Darkly Exchange",system-ui,sans-serif;letter-spacing:.3em;color:#e07ae0;margin-bottom:10px}
    .hersWake .clock{font:400 66px "Darkly Exchange",system-ui,sans-serif;letter-spacing:.02em}
    .hersWake .greet{font:700 20px "Darkly Exchange",system-ui,sans-serif;margin-top:6px}
    .hersWake .day{font:400 15px "Darkly Exchange",system-ui,sans-serif;opacity:.75;margin-top:4px}
    .hersWake .count{margin-top:14px;opacity:.8}
    .hersWake .hint{margin-top:22px;opacity:.5;font-size:13px}
    .hersAsk{position:fixed;inset:0;z-index:9010;background:rgba(0,0,0,.6);display:grid;place-items:center;padding:20px}
    .hersAsk div{background:#0b0812;border:1px solid rgba(224,122,224,.4);border-radius:20px;padding:18px;max-width:360px;color:#efe6fa;font:15px/1.4 system-ui,sans-serif}
    .hersAsk p{margin:0 0 14px}
    .hersAsk .no{background:none;color:inherit;border:1px solid rgba(255,255,255,.25);margin-left:8px}`;
  document.head.append(css);

  function pane(title) {
    const el = document.createElement("div"); el.className = "hersPane"; el.hidden = true;
    el.innerHTML = `<div class="top"><h2></h2><button class="x" aria-label="Close">×</button></div><div class="body"></div>`;
    el.querySelector("h2").textContent = title;
    el.querySelector(".x").onclick = () => { el.hidden = true; };
    document.body.append(el);
    return { el, body: el.querySelector(".body") };
  }
  /** A question with Yes and No, answered on the screen (for a change to the phone he asked for). */
  function ask(words, yes = "Yes") {
    return new Promise(done => {
      const el = document.createElement("div"); el.className = "hersAsk";
      el.innerHTML = `<div><p></p><button class="yes"></button><button class="no">Not now</button></div>`;
      el.querySelector("p").textContent = words; el.querySelector(".yes").textContent = yes;
      el.querySelector(".yes").onclick = () => { el.remove(); done(true); };
      el.querySelector(".no").onclick = () => { el.remove(); done(false); };
      document.body.append(el);
    });
  }

  // ---- her notification panel ----
  const np = pane("Notifications"); let npTimer = 0;
  const iconOf = new Map();
  function pkgIcon(pkg) { if (!iconOf.has(pkg)) { let s = ""; try { s = A.pkgIcon(pkg) || ""; } catch {} iconOf.set(pkg, s); } return iconOf.get(pkg); }
  function drawNotes() {
    if (np.el.hidden) return;
    const s = state(); np.body.textContent = "";
    if (!s.notes) {
      np.body.innerHTML = `<p class="empty">To show your notifications here, and read callers and texts out in her voice, Android needs you to allow her notification access. It stays on the phone.</p><div class="offer"><button type="button">Allow</button></div>`;
      np.body.querySelector("button").onclick = () => A.openSetting("notes");
      return;
    }
    let list = []; try { list = JSON.parse(A.notes()) || []; } catch {}
    if (!list.length) { np.body.innerHTML = `<p class="empty">Nothing new.</p>`; return; }
    if (s.locked && !s.showLocked) { const p = document.createElement("p"); p.className = "empty"; p.style.marginTop = "0"; p.textContent = "Unlock to see what they say."; np.body.append(p); }
    for (const n of list) {
      const row = document.createElement("div"); row.className = "note";
      const src = pkgIcon(n.pkg); if (src) { const i = new Image(); i.src = src; i.alt = ""; row.append(i); }
      const d = document.createElement("div"), b = document.createElement("b"), sm = document.createElement("small");
      b.textContent = n.title || n.app; sm.textContent = (n.title ? n.app + " · " : "") + when(n.at);
      d.append(b, sm);
      if (n.text) { const p = document.createElement("p"); p.textContent = n.text; d.append(p); }
      d.onclick = () => { if (!A.openNote(n.key)) tell(s.locked ? "Unlock the phone to open that." : "That one doesn't open anything."); else np.el.hidden = true; };
      row.append(d);
      if (n.clear) { const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Clear"); x.onclick = () => { A.dismissNote(n.key); row.remove(); }; row.append(x); }
      np.body.append(row);
    }
  }
  function notes() { np.el.hidden = false; drawNotes(); clearInterval(npTimer); npTimer = setInterval(() => { if (np.el.hidden) clearInterval(npTimer); else drawNotes(); }, 15000); }
  N.notes = () => { drawNotes(); if (!wake.hidden) drawWake(); };

  // ---- her recent-apps switcher ----
  const rp = pane("Recent apps");
  async function recents() {
    rp.el.hidden = false; rp.body.innerHTML = `<p class="empty">Looking…</p>`;
    let apps = [];
    try { apps = (await (await fetch("/api/phone/recents")).json()).apps || []; } catch {}
    rp.body.textContent = "";
    if (!apps.length) { rp.body.innerHTML = `<p class="empty">I couldn't see your recent apps (that needs her phone controls on).</p>`; return; }
    const g = document.createElement("div"); g.className = "grid";
    for (const pkg of apps) {
      let label = pkg; try { label = A.label(pkg) || pkg; } catch {}
      const c = document.createElement("button"); c.type = "button"; c.className = "card";
      const src = pkgIcon(pkg); if (src) { const i = new Image(); i.src = src; i.alt = ""; c.append(i); }
      const t = document.createElement("span"); t.textContent = label; c.append(t);
      c.onclick = () => { rp.el.hidden = true; A.openPkg(pkg); };
      g.append(c);
    }
    rp.body.append(g);
  }

  // ---- her wake screen (over the lock screen; the lock stays) ----
  const wake = document.createElement("div"); wake.className = "hersWake"; wake.hidden = true;
  wake.innerHTML = `<div class="name">NESSARI</div><div class="clock"></div><div class="greet"></div><div class="day"></div><div class="count"></div><div class="hint">Unlock as usual. She's here.</div>`;
  document.body.append(wake);
  let wakeTimer = 0;
  function drawWake() {
    const d = new Date();
    wake.querySelector(".clock").textContent = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const h = d.getHours();
    wake.querySelector(".greet").textContent = h < 5 ? "Up late?" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    wake.querySelector(".day").textContent = d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    let n = 0; try { n = (JSON.parse(A.notes()) || []).length; } catch {}
    wake.querySelector(".count").textContent = n ? `${n} notification${n === 1 ? "" : "s"}` : "";
  }
  N.wake = ev => { if (!ev?.locked) return; wake.hidden = false; drawWake(); clearInterval(wakeTimer); wakeTimer = setInterval(() => { if (!A.locked()) { wake.hidden = true; clearInterval(wakeTimer); } else drawWake(); }, 5000); };
  N.locked = ev => { if (!ev?.locked) { wake.hidden = true; clearInterval(wakeTimer); } drawNotes(); };
  N.hello = ev => { if (ev?.text) tell(ev.text); };            // (her app has already said it in her voice)

  // ---- the changes to the phone, asked of him first ----
  const LINES = ["I'm right here.", "Ask me anything.", "Let's go somewhere today.", "Whatever's next, I've got you.", "Good to see you."];
  async function wallpaper() {
    const line = LINES[new Date().getDate() % LINES.length];
    if (!(await ask(`Put my wallpaper on your home and lock screens, with "${line}" on it? Your current wallpaper will be replaced.`, "Set it"))) return "I left your wallpaper as it is.";
    const err = A.wallpaper(line);
    if (err) return "Android wouldn't set it: " + err;
    window.Home?.mark?.("wallpaperSet"); window.Home?.recheck?.();
    return "Done: my wallpaper is on your home and lock screens.";
  }
  // her voice as the phone's text-to-speech voice: through her phone controls (with his tick on her pop-up), since
  // Samsung's own list may not offer her; without her phone controls, the phone's own Settings page
  const voice = () => (post("/api/look/voice").then(r => { const s = r.said || ""; if (r.error || !s) { A.openSetting("tts"); tell("Pick Nessari under Preferred engine."); } else tell(s); window.Home?.recheck?.(); })
    .catch(() => A.openSetting("tts")), "I've put the question on my pop-up.");
  const tones = () => { window.Home?.mark?.("tonesAsked"); return post("/api/look/tones").then(r => { const s = r.said || ""; if (/^Done/.test(s)) window.Home?.mark?.("tonesSet"); tell(s); window.Home?.recheck?.(); }).catch(() => tell("I couldn't reach my server for that.")), "I've put the question on my pop-up."; };
  const lock = () => { window.Home?.mark?.("lockAsked"); return post("/api/look/lock").then(r => { const s = r.said || ""; if (/^Done/.test(s)) window.Home?.mark?.("lockSet"); tell(s); window.Home?.recheck?.(); }).catch(() => tell("I couldn't reach my server for that.")), "I've put the question on my pop-up."; };
  window.Hers = { notes, recents, ask, wallpaper: () => wallpaper().then(tell), tones, lock, voice };

  // her voice for the phone (Voice.java) uses the Piper voice he picked for her
  fetch("/api/settings").then(r => r.json()).then(s => { const v = String(s?.piperVoice || "").replace(/^piper:/, ""); A.ttsVoice(v); }).catch(() => {});

  // ---- what he can say ----
  const enc = encodeURIComponent;
  const pkg = name => window.Home?.pkgOf?.(name) || "";
  if (window.Quick?.before) Quick.before.push((text, low) => {
    let m;
    if (/^(?:show|open|check)(?: me)? (?:my |the )?(?:notifications|notification panel)$|^(?:my )?notifications$/.test(low)) { notes(); return "Here are your notifications."; }
    if (/^(?:show(?: me)? )?(?:my |the )?recent(?:s| apps)$|^(?:switch|change) apps$|^(?:show|open) (?:the )?(?:app )?switcher$/.test(low)) { recents(); return "Here are your recent apps."; }
    if ((m = text.match(/^(?:navigate|directions|get directions|take me|drive|walk) to (.{2,80}?)[.!?]?$/i))) {
      const p = pkg("Maps"); A.view("geo:0,0?q=" + enc(m[1]), p);
      return `Opening ${p && window.Home?.has?.(p) ? "Maps" : "the map"} on ${m[1]}. Pick the route there.`;
    }
    if ((m = text.match(/^(?:show|find) (.{2,80}?) on (?:the |a )?map[.!?]?$/i))) { A.view("geo:0,0?q=" + enc(m[1]), pkg("Maps")); return `Finding ${m[1]} on the map.`; }
    if ((m = text.match(/^(?:search the web for|web search(?: for)?|search online for|look up (.{2,80}?) online)\s*(.{0,120}?)[.!?]?$/i))) {
      const q = (m[1] || m[2] || "").trim(); if (!q) return null;
      A.search(q, pkg("Browser")); return `Searching the web for ${q}.`;
    }
    if (/^(?:set|change|put)(?: up)? (?:your|her|the) wallpaper$|^(?:use )?your wallpaper$/.test(low)) { wallpaper().then(tell); return "Here's the question."; }
    if (/^(?:set|use|make)(?: up)? your voice (?:for|as) the phone(?:'s voice)?$|^(?:make|set) the phone(?:'s)? (?:speak in|voice to) your voice$/.test(low)) return voice();
    if (/^(?:set|use|make)(?: up)? your (?:ringtone|ring tone|sounds|tones)(?: and (?:notification )?(?:sound|tone))?$|^(?:set|use) your notification (?:sound|tone)$/.test(low)) return tones();
    if (/^(?:hide|stop showing) (?:message )?previews on (?:the|my) lock ?screen$|^(?:set|do) (?:up )?(?:your|the) lock ?screen(?: look)?$/.test(low)) return lock();
    return null;
  });
})();
