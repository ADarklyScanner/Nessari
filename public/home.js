/* Her home screen (app 2.1).
   When he picks her as the phone's home screen (Android asks which home screen to use), Home brings her up and this
   drawer opens everything else: every app on the phone, the ones he opens most at the top, a search box, and a tap to
   open. A long press opens that app's Android settings. Saying or typing "open <app>" opens it straight away when the
   name is clear, without the phone controls; "show my apps" opens the drawer.

   (app 2.7) The phone as her: her own apps at the top (Maps, Files, Browser, Camera, Expert RAW, Macro), the open-source
   apps behind them kept out of the list below unless he switches on "Show the apps behind hers" (her settings, App menu), every icon in her style, buttons
   for her notifications, and a card of the steps that make the phone hers, each gone once it's done.
   Samsung's Camera and Expert RAW stay as they are: "Camera" opens Samsung's.

   Only in her own app 2.1 or newer (window.NessariApp.apps); in a browser or an older app, nothing here runs.
   Used by both her screens: the new one (core) and the classic one. */
(() => {
  "use strict";
  const A = window.NessariApp;
  if (!A || typeof A.apps !== "function") return;
  const store = { get: (k, d) => { try { const v = localStorage.getItem("nessari.home." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
                  set: (k, v) => { try { localStorage.setItem("nessari.home." + k, JSON.stringify(v)); } catch {} } };
  const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

  // Her apps: what he calls them, and the app behind each. hide: kept out of "All apps" (still in "Show all apps").
  const HERS = [
    { name: "Maps", pkg: "app.organicmaps", hide: true, also: ["map", "the map", "organic maps", "navigation"] },
    { name: "Files", pkg: "me.zhanghai.android.files", hide: true, also: ["file manager", "my files", "material files"] },
    { name: "Browser", pkg: "org.mozilla.fennec_fdroid", hide: true, also: ["web browser", "the web", "internet", "fennec", "firefox"] },
    { name: "Camera", pkg: "com.sec.android.app.camera", also: ["the camera", "samsung camera"] },
    { name: "Expert RAW", pkg: "com.samsung.android.app.galaxyraw", also: ["raw", "raw camera", "expert raw camera"] },
    { name: "Macro", pkg: "net.sourceforge.opencamera", hide: true, also: ["macro camera", "open camera", "close up camera"] },
  ];
  // Apps always kept out of the drawer though they stay on the phone (v2.24: even with "Show the apps behind hers" on).
  // Samsung's Gallery stays installed in case other things need it; Fossify's is just "Gallery".
  const KEEP_OUT = ["com.sec.android.gallery3d"];
  let apps = [], loadedAt = 0;
  const counts = store.get("counts", {});
  function load(force) {
    if (!force && apps.length && Date.now() - loadedAt < 30000) return apps;
    try { apps = JSON.parse(A.apps()) || []; } catch { apps = []; }
    apps = named(apps.filter(a => !KEEP_OUT.includes(a.pkg)), store.get("showAll", false) ? new Set() : hiddenPkgs());
    apps.sort((a, b) => a.label.localeCompare(b.label));
    loadedAt = Date.now();
    return apps;
  }
  // Two apps with the same name (Samsung's Gallery and Fossify's) get whose they are: "Gallery (Samsung)", "Gallery (Fossify)".
  const MAKERS = { sec: "Samsung", samsung: "Samsung", google: "Google", fossify: "Fossify", simplemobiletools: "Simple", mozilla: "Mozilla", microsoft: "Microsoft" };
  function maker(pkg) {
    const p = String(pkg).split(".").filter(x => !/^(?:com|org|net|me|io|app|android|apps)$/.test(x));
    for (const x of p) if (MAKERS[x]) return MAKERS[x];
    return (p[0] || pkg).replace(/^./, c => c.toUpperCase());
  }
  function named(list, skip = new Set()) {               // (skip: apps kept out of the drawer don't count as a clash)
    const by = {};
    for (const a of list) if (!skip.has(a.pkg)) (by[a.label.toLowerCase()] ||= []).push(a);
    return list.map(a => { const same = by[a.label.toLowerCase()];
      if (!same || same.length < 2) return a;
      const m = maker(a.pkg), clash = same.filter(x => maker(x.pkg) === m).length > 1;
      return { ...a, label: `${a.label} (${clash ? a.pkg.split(".").pop() : m})` }; });
  }
  const isHome = () => { try { return !!A.isHome(); } catch { return false; } };
  const hers = () => HERS.map(h => { const a = apps.find(x => x.pkg === h.pkg); return a ? { ...a, label: h.name, real: a.label } : null; }).filter(Boolean);
  const hiddenPkgs = () => new Set([...HERS.filter(h => h.hide).map(h => h.pkg), ...KEEP_OUT]);
  const styled = () => store.get("styled", true) && typeof A.appIconStyled === "function";

  // ---- the drawer ----
  const css = document.createElement("style");
  css.textContent = `
    @font-face{font-family:"Darkly Exchange";src:url(/fonts/DarklyExchange-Regular.ttf) format("truetype");font-weight:400;font-display:swap}
    @font-face{font-family:"Darkly Exchange";src:url(/fonts/DarklyExchange-Bold.ttf) format("truetype");font-weight:700;font-display:swap}
    #herName{position:fixed;left:50%;transform:translateX(-50%);top:calc(20px + env(safe-area-inset-top));z-index:1;pointer-events:none;
      font:700 15px "Darkly Exchange",system-ui,sans-serif;letter-spacing:.3em;color:#e07ae0;opacity:.9;white-space:nowrap}
    #homeBtn{position:fixed;left:calc(10px + env(safe-area-inset-left));top:calc(10px + env(safe-area-inset-top));z-index:9000;width:42px;height:42px;
      border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(20,16,30,.55);display:grid;place-items:center;opacity:.6;padding:0}
    #homeBtn:active{opacity:1}
    #homeBtn i{display:grid;grid-template-columns:repeat(3,5px);gap:4px}#homeBtn i b{width:5px;height:5px;border-radius:50%;background:#efe6fa}
    #drawer{position:fixed;inset:0;z-index:9001;background:rgba(8,6,14,.96);color:#efe6fa;display:flex;flex-direction:column;overflow-x:hidden;box-sizing:border-box;width:100vw;max-width:100vw;
      padding:calc(12px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));font:15px/1.3 system-ui,sans-serif}
    #drawer[hidden]{display:none}
    #drawer .top{display:flex;gap:8px;align-items:center}
    #drawer input{flex:1;min-width:0;height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:#151021;color:inherit;padding:0 14px;font:inherit}
    #drawer .x{height:44px;min-width:44px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:none;color:inherit;font-size:20px}
    #drawer .hint{margin:10px 2px 0;padding:10px 12px;border-radius:12px;background:#22163a;display:flex;gap:10px;align-items:center}
    #drawer .hint[hidden]{display:none}
    #drawer .hint button{margin-left:auto;border:0;border-radius:10px;padding:8px 12px;background:#e07ae0;color:#111;font:inherit;font-weight:600}
    #drawer h3{margin:16px 4px 6px;font:700 13px "Darkly Exchange",system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;opacity:.7}
    #drawer .list{overflow-y:auto;overflow-x:hidden;flex:1;min-width:0;margin-top:4px;-webkit-overflow-scrolling:touch;overscroll-behavior-x:none;touch-action:pan-y}
    #drawer .grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px 2px;width:100%;max-width:100%}
    #drawer .grid.hers{grid-template-columns:repeat(6,minmax(0,1fr))}
    #drawer .grid.most{grid-template-columns:repeat(4,minmax(0,1fr))}
    #drawer .app{min-width:0;max-width:100%;overflow:hidden;display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 2px;border-radius:14px;border:0;background:none;color:inherit;font:inherit;font-size:12px}
    #drawer .app:active{background:rgba(255,255,255,.08)}
    #drawer .app img,#drawer .app span.ph{width:44px;height:44px;border-radius:12px}
    #drawer .hers .app{font-size:11px;gap:4px;padding:6px 0}#drawer .hers .app img,#drawer .hers .app span.ph{width:38px;height:38px}
    #drawer .most .app{font-size:13px}#drawer .most .app img,#drawer .most .app span.ph{width:58px;height:58px;border-radius:14px}
    #drawer .app span.ph{background:rgba(255,255,255,.08)}
    #drawer .app em{font-style:normal;display:block;width:100%;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}
    #drawer .msg{margin:8px 4px;color:#fd8;min-height:1em}
    #drawer .top .x.t{font-size:17px}
    #drawer .setup button.go{border:1px solid rgba(224,122,224,.45);border-radius:10px;padding:8px 12px;background:none;color:inherit;font:inherit}
    #drawer .setup{margin:10px 2px 0;border-radius:12px;background:#22163a;padding:4px 12px}
    #drawer .setup[hidden]{display:none}
    #drawer .setup summary{padding:8px 0;cursor:pointer;color:#e07ae0;font-family:"Darkly Exchange",system-ui,sans-serif;font-weight:700}
    #drawer .setup .row{display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid rgba(255,255,255,.08)}
    #drawer .setup .row span{flex:1}
    #drawer .setup .row small{display:block;opacity:.6}
    #drawer .setup button.go{background:#e07ae0;color:#111;font-weight:600;border:0;white-space:nowrap}
    #drawer .setup button.skip{border:0;background:none;color:inherit;opacity:.6;font:inherit;font-size:13px;padding:8px 4px}`;
  document.head.append(css);

  // her name on the home screen, in her display font (reading text stays in the plain font)
  const herName = document.createElement("div");
  herName.id = "herName"; herName.textContent = "NESSARI"; herName.setAttribute("aria-hidden", "true");
  document.body.append(herName);

  const btn = document.createElement("button");
  btn.id = "homeBtn"; btn.title = "Apps"; btn.setAttribute("aria-label", "Apps");
  btn.innerHTML = "<i>" + "<b></b>".repeat(9) + "</i>";
  const dr = document.createElement("div");
  dr.id = "drawer"; dr.hidden = true;
  dr.innerHTML = `<div class="top"><input id="appFind" type="search" placeholder="Find an app" autocomplete="off" enterkeyhint="go"><button class="x t" data-go="notes" aria-label="Her notifications" title="Her notifications">🔔</button><button class="x close" aria-label="Close">×</button></div>
    <div class="hint" hidden><span>Make Nessari your home screen?</span><button type="button">Choose</button></div>
    <div class="hint pip" hidden><span>Let her pop up over other apps when she's busy or needs you?</span><button type="button">Allow</button></div>
    <details class="setup" hidden><summary></summary><div class="rows"></div></details>
    <div class="msg"></div><div class="list"></div>`;
  document.body.append(btn, dr);
  const find = dr.querySelector("#appFind"), list = dr.querySelector(".list"), hint = dr.querySelector(".hint"), pipHint = dr.querySelector(".hint.pip"), msg = dr.querySelector(".msg");
  const pipOff = () => { try { return typeof A.pipAllowed === "function" && !A.pipAllowed(); } catch { return false; } };   // (app 2.2: "Appear on top")

  // icons are asked of Android only as they scroll into sight
  const icons = new Map();
  const seen = new IntersectionObserver(es => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      const el = e.target, key = el.dataset.pkg + "/" + el.dataset.cls;
      seen.unobserve(el);
      let src = icons.get(key);
      if (src === undefined) { try { src = (styled() ? A.appIconStyled(el.dataset.pkg, el.dataset.cls) : A.appIcon(el.dataset.pkg, el.dataset.cls)) || ""; } catch { src = ""; } icons.set(key, src); }
      if (src) { const img = new Image(); img.alt = ""; img.src = src; el.replaceWith(img); }
    }
  }, { root: list, rootMargin: "200px" });

  function tile(a) {
    const b = document.createElement("button");
    b.className = "app"; b.type = "button";
    const key = a.pkg + "/" + a.cls, src = icons.get(key);
    if (src) { const img = new Image(); img.alt = ""; img.src = src; b.append(img); }
    else { const ph = document.createElement("span"); ph.className = "ph"; ph.dataset.pkg = a.pkg; ph.dataset.cls = a.cls; b.append(ph); if (src === undefined) seen.observe(ph); }
    const t = document.createElement("em"); t.textContent = a.label; b.append(t);
    let held = 0;
    b.addEventListener("pointerdown", () => { held = setTimeout(() => { held = -1; try { A.appSettings(a.pkg); } catch {} }, 600); });
    const cancel = () => { if (held > 0) clearTimeout(held); };
    b.addEventListener("pointerup", cancel); b.addEventListener("pointerleave", cancel); b.addEventListener("pointercancel", cancel);
    b.addEventListener("click", () => { if (held === -1) { held = 0; return; } open(a); });
    return b;
  }
  function section(title, items, kind = "") {
    if (!items.length) return;
    if (title) { const h = document.createElement("h3"); h.textContent = title; list.append(h); }
    const g = document.createElement("div"); g.className = "grid" + (kind ? " " + kind : ""); g.append(...items.map(tile)); list.append(g);
  }
  function render() {
    list.textContent = "";
    const q = norm(find.value);
    if (q) {
      const hid = store.get("showAll", false) ? new Set() : hiddenPkgs();
      const hits = [...hers().filter(a => norm(a.label).includes(q)), ...apps.filter(a => !hid.has(a.pkg) && norm(a.label).includes(q))].sort((a, b) => (norm(b.label).startsWith(q) - norm(a.label).startsWith(q)) || a.label.localeCompare(b.label));
      if (hits.length) section("", hits); else msg.textContent = "No app called that.";
      return;
    }
    const all = store.get("showAll", false), hid = hiddenPkgs(), shown = all ? apps : apps.filter(a => !hid.has(a.pkg));
    section("Hers", hers(), "hers");
    const herPkgs = new Set(HERS.map(h => h.pkg));
    const most = shown.filter(a => counts[a.pkg] && !herPkgs.has(a.pkg)).sort((a, b) => counts[b.pkg] - counts[a.pkg]).slice(0, 4);
    section(most.length ? "Most used" : "", most, "most");
    section("All apps", shown);
  }
  // (v2.23) The drawer's two switches live in her settings now, under "App menu" (both her screens), not under All apps.
  function settingsRows(make) {
    const rows = [
      ["showAll", false, "Show the apps behind hers", "Organic Maps, Material Files, Fennec and Open Camera under All apps too. Off: only her names for them (Maps, Files, Browser, Macro), and Fossify's Gallery as Gallery."],
      ...(typeof A.appIconStyled === "function" ? [["styled", true, "Her icon style", "Every app's icon on her round plate. Off: each app's own icon."]] : []),
    ];
    for (const [k, d, title, sub] of rows) {
      const box = make(title, sub);
      box.checked = store.get(k, d);
      box.onchange = () => { store.set(k, box.checked); if (k === "styled") icons.clear(); load(true); if (!dr.hidden) render(); };
    }
  }
  function addSettings() {
    if (typeof document.getElementById !== "function" || document.getElementById("appMenuSettings")) return;
    const classic = document.getElementById("tab-phone"), core = document.querySelector("#panel .sheet");
    if (classic) {
      const h = document.createElement("h3"); h.textContent = "App menu"; h.id = "appMenuSettings";
      const g = document.createElement("div"); g.className = "group";
      settingsRows((title, sub) => {
        const l = document.createElement("label"); l.className = "check";
        const sp = document.createElement("span"), b = document.createElement("b"), sm = document.createElement("small"); b.textContent = title; sm.textContent = sub; sp.append(b, sm);
        const box = document.createElement("input"); box.type = "checkbox"; l.append(sp, box); g.append(l); return box;
      });
      const before = [...classic.querySelectorAll("h3")].find(x => /Notifications/.test(x.textContent));
      before ? classic.insertBefore(g, before) : classic.append(g); classic.insertBefore(h, g);
    } else if (core) {
      const sec = document.createElement("section"); sec.id = "appMenuSettings";
      const h = document.createElement("h3"); h.textContent = "App menu"; sec.append(h);
      settingsRows((title, sub) => {
        const l = document.createElement("label"); l.className = "row";
        const sp = document.createElement("span"); sp.textContent = title; const sm = document.createElement("small"); sm.textContent = sub; sm.style.display = "block"; sp.append(sm);
        const box = document.createElement("input"); box.type = "checkbox"; box.className = "switch"; l.append(sp, box); sec.append(l); return box;
      });
      const addons = [...core.querySelectorAll("section")].find(x => /Add-ons/.test(x.textContent));
      addons ? core.insertBefore(sec, addons) : core.append(sec);
    }
  }
  try { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addSettings); else addSettings(); } catch {}
  // The two offers (home screen, pop-ups over other apps) go once he's said yes in Android's settings. Android doesn't
  // tell her page when he comes back from there, so while the drawer is open she looks again every couple of seconds.
  let recheck = 0;
  const hints = () => { hint.hidden = isHome(); pipHint.hidden = !pipOff(); setupCard(); };
  // (app 2.7) What makes the phone hers, each step a button; Android asks him on its own page for each, and nothing
  // changes until he says yes there. A step goes from the list once it's done (her app and her phone controls say
  // which are), and each has a Skip for the ones he doesn't want.
  const setup = dr.querySelector(".setup");
  let herState = {}, phoneState = null, phoneAt = 0;
  async function lookPhone() {                              // (her tones, her voice and her lock screen are the phone's own settings)
    if (Date.now() - phoneAt < 15000) return; phoneAt = Date.now();
    try { const r = await fetch("/api/look/state"); const j = await r.json(); phoneState = j && !j.error && "tts" in j ? j : null; } catch { phoneState = null; }
    setupCard(true);
  }
  // (v2.25) A step she finishes from her chat ("Done: …") counts as done too, even if the phone's settings read
  // differently a moment later, and the whole card goes once nothing is left.
  function setupCard(fromLook) {
    if (typeof A.her !== "function") { setup.hidden = true; return; }
    if (!fromLook) lookPhone();
    try { herState = JSON.parse(A.her()) || {}; } catch { herState = {}; }
    const s = herState, P = phoneState, H = window.Hers || {};
    const asked = k => store.get(k, false);
    const steps = [
      ["assistant", !s.assistant, "Her as the phone's assistant", "Holding Home, or swiping up from a bottom corner, brings her up.", "Choose", () => A.openSetting("assistant")],
      ["notes", !s.notes, "Her notifications", "Her own notification panel, and callers and texts read out in her voice (on the phone only).", "Allow", () => A.openSetting("notes")],
      ["tts", !s.tts && !P?.tts, "Her voice for the phone", "Other apps then speak in her voice. Samsung's list may not offer her: she can set it with your OK on her pop-up.", "Set it", () => H.voice ? H.voice() : A.openSetting("tts")],
      ["keys", !s.keys, "Her voice typing", s.keysOn ? "It's on: pick it from the keyboard button when you'd rather talk." : "Switch on \"Nessari voice typing\" in the keyboard list.", s.keysOn ? "" : "Turn on", () => A.openSetting("keys")],
      ["wallpaper", !s.wallpaper && !asked("wallpaperSet") && !!H.wallpaper, "Her wallpaper", "Her colours and a line from her, on the home and lock screens.", "Set", () => H.wallpaper()],
      ["tones", (P ? !(P.ringtone && P.notification) : !asked("tonesAsked")) && !asked("tonesSet") && !!H.tones, "Her ringtone and notification sound", "She'll ask on her pop-up before she changes them.", "Set", () => H.tones()],
      ["lock", (P ? !P.lock : !asked("lockAsked")) && !asked("lockSet") && !!H.lock, "Her lock screen", "Message previews hidden there (it says only which app). She'll ask first.", "Set", () => H.lock()],
    ].filter(x => x[1] && x[4] && !asked("skip." + x[0]));
    setup.hidden = !steps.length;
    if (!steps.length) return;
    setup.querySelector("summary").textContent = `Make the phone hers (${steps.length} left)`;
    const rows = setup.querySelector(".rows"); rows.textContent = "";
    for (const [id, , t, sub, b, go] of steps) {
      const r = document.createElement("div"); r.className = "row";
      const sp = document.createElement("span"); sp.textContent = t; const sm = document.createElement("small"); sm.textContent = sub; sp.append(sm);
      const bt = document.createElement("button"); bt.type = "button"; bt.className = "go"; bt.textContent = b;
      bt.onclick = () => { try { go(); } catch {} phoneAt = 0; setTimeout(setupCard, 500); };
      const sk = document.createElement("button"); sk.type = "button"; sk.className = "skip"; sk.textContent = "Skip"; sk.setAttribute("aria-label", "Skip: " + t);
      sk.onclick = () => { store.set("skip." + id, true); setupCard(true); };
      r.append(sp, bt, sk); rows.append(r);
    }
  }
  function show() {
    load(true); msg.textContent = ""; find.value = "";
    hints();
    render(); dr.hidden = false; list.scrollTop = 0;
    clearInterval(recheck); recheck = setInterval(() => { if (dr.hidden) clearInterval(recheck); else hints(); }, 2000);
  }
  function hide() { dr.hidden = true; find.blur(); clearInterval(recheck); }
  function open(a) {
    counts[a.pkg] = (counts[a.pkg] || 0) + 1; store.set("counts", counts);
    try { A.openApp(a.pkg, a.cls); } catch { msg.textContent = "Couldn't open " + a.label + "."; return; }
    setTimeout(hide, 300);                                  // (closed behind the app, so Home comes back to her face)
  }

  btn.onclick = show;
  dr.querySelector('[data-go="notes"]').onclick = () => { hide(); window.Hers?.notes?.(); };
  dr.querySelector(".x.close").onclick = hide;            // (v2.23: the bell used to take this, so × did nothing and 🔔 just closed the drawer)
  hint.querySelector("button").onclick = () => { try { A.chooseHome(); } catch {} };
  pipHint.querySelector("button").onclick = () => { try { A.allowPip(); } catch {} };
  find.addEventListener("input", () => { msg.textContent = ""; render(); });
  find.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const first = list.querySelector(".app"); if (first) first.click(); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !dr.hidden) { hints(); load(true); render(); } });   // (back from Settings, or an app was added)

  // Back closes the drawer first; Home closes it and leaves her face showing.
  const prevBack = window.onAppBack;
  Object.defineProperty(window, "onAppBack", { configurable: true,
    get: () => () => { if (!dr.hidden) { hide(); return true; } return !!(inner && inner()); },
    set: f => { inner = f; } });
  let inner = prevBack;
  window.onAppHome = () => { hide(); };
  window.onAppFailed = ev => { if (!dr.hidden) msg.textContent = "Android wouldn't open that app" + (ev?.error ? " (" + ev.error + ")" : "") + "."; };

  // ---- "open YouTube", "show my apps": straight away, when it's clear which app ----
  function best(name) {
    const q = norm(name).replace(/^(?:the|my) /, "").replace(/ app$/, "");
    if (!q) return null;
    const list = load(false);
    const h = HERS.find(x => norm(x.name) === q || x.also.includes(q));
    if (h) { const a = list.find(x => x.pkg === h.pkg); if (a) return { ...a, label: h.name }; }
    return list.find(a => norm(a.label) === q) || (() => { const s = list.filter(a => norm(a.label).startsWith(q)); return s.length === 1 ? s[0] : null; })();
  }
  window.Home = { show, hide, apps: () => load(true).map(a => a.label), open: name => { const a = best(name); if (a) open(a); return a ? a.label : ""; },
    pkgOf: name => HERS.find(h => norm(h.name) === norm(name))?.pkg || "", has: pkg => load(false).some(a => a.pkg === pkg),
    mark: k => store.set(k, true), recheck: () => { phoneAt = 0; setupCard(); } };
  if (window.Quick?.before) Quick.before.push((text, low) => {
    if (/^(?:show|open)(?: me)? (?:my |the |all )?(?:apps|app drawer|drawer)$|^(?:app drawer|my apps|all apps)$/.test(low)) { show(); return "Here are your apps."; }
    const m = low.match(/^(?:open|launch|start|go to|bring up)(?: up)? (?:the |my )?(.{2,40}?)(?: app)?$/);
    if (!m) return null;
    const a = best(m[1]); if (!a) return null;                // (not clear which: her phone controls or her brain take it)
    open(a); return `Opening ${a.label}.`;
  });
})();
