/* Her home screen (app 2.1).
   When he picks her as the phone's home screen (Android asks which home screen to use), Home brings her up and this
   drawer opens everything else: every app on the phone, the ones he opens most at the top, a search box, and a tap to
   open. A long press opens that app's Android settings. Saying or typing "open <app>" opens it straight away when the
   name is clear, without the phone controls; "show my apps" opens the drawer.

   Only in her own app 2.1 or newer (window.NessariApp.apps); in a browser or an older app, nothing here runs.
   Used by both her screens: the new one (core) and the classic one. */
(() => {
  "use strict";
  const A = window.NessariApp;
  if (!A || typeof A.apps !== "function") return;
  const store = { get: (k, d) => { try { const v = localStorage.getItem("nessari.home." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
                  set: (k, v) => { try { localStorage.setItem("nessari.home." + k, JSON.stringify(v)); } catch {} } };
  const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

  let apps = [], loadedAt = 0;
  const counts = store.get("counts", {});
  function load(force) {
    if (!force && apps.length && Date.now() - loadedAt < 30000) return apps;
    try { apps = JSON.parse(A.apps()) || []; } catch { apps = []; }
    apps.sort((a, b) => a.label.localeCompare(b.label));
    loadedAt = Date.now();
    return apps;
  }
  const isHome = () => { try { return !!A.isHome(); } catch { return false; } };

  // ---- the drawer ----
  const css = document.createElement("style");
  css.textContent = `
    #homeBtn{position:fixed;left:calc(10px + env(safe-area-inset-left));top:calc(10px + env(safe-area-inset-top));z-index:9000;width:42px;height:42px;
      border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(20,16,30,.55);display:grid;place-items:center;opacity:.6;padding:0}
    #homeBtn:active{opacity:1}
    #homeBtn i{display:grid;grid-template-columns:repeat(3,5px);gap:4px}#homeBtn i b{width:5px;height:5px;border-radius:50%;background:#efe6fa}
    #drawer{position:fixed;inset:0;z-index:9001;background:rgba(8,6,14,.96);color:#efe6fa;display:flex;flex-direction:column;
      padding:calc(12px + env(safe-area-inset-top)) 12px calc(12px + env(safe-area-inset-bottom));font:15px/1.3 system-ui,sans-serif}
    #drawer[hidden]{display:none}
    #drawer .top{display:flex;gap:8px;align-items:center}
    #drawer input{flex:1;min-width:0;height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:#151021;color:inherit;padding:0 14px;font:inherit}
    #drawer .x{height:44px;min-width:44px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:none;color:inherit;font-size:20px}
    #drawer .hint{margin:10px 2px 0;padding:10px 12px;border-radius:12px;background:#22163a;display:flex;gap:10px;align-items:center}
    #drawer .hint[hidden]{display:none}
    #drawer .hint button{margin-left:auto;border:0;border-radius:10px;padding:8px 12px;background:#e07ae0;color:#111;font:inherit;font-weight:600}
    #drawer h3{margin:16px 4px 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.55;font-weight:600}
    #drawer .list{overflow-y:auto;flex:1;margin-top:4px;-webkit-overflow-scrolling:touch}
    #drawer .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px 4px}
    #drawer .app{display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 2px;border-radius:14px;border:0;background:none;color:inherit;font:inherit;font-size:12px}
    #drawer .app:active{background:rgba(255,255,255,.08)}
    #drawer .app img,#drawer .app span.ph{width:48px;height:48px;border-radius:12px}
    #drawer .app span.ph{background:rgba(255,255,255,.08)}
    #drawer .app em{font-style:normal;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #drawer .msg{margin:8px 4px;color:#fd8;min-height:1em}`;
  document.head.append(css);

  const btn = document.createElement("button");
  btn.id = "homeBtn"; btn.title = "Apps"; btn.setAttribute("aria-label", "Apps");
  btn.innerHTML = "<i>" + "<b></b>".repeat(9) + "</i>";
  const dr = document.createElement("div");
  dr.id = "drawer"; dr.hidden = true;
  dr.innerHTML = `<div class="top"><input id="appFind" type="search" placeholder="Find an app" autocomplete="off" enterkeyhint="go"><button class="x" aria-label="Close">×</button></div>
    <div class="hint" hidden><span>Make Nessari your home screen?</span><button type="button">Choose</button></div>
    <div class="hint pip" hidden><span>Let her pop up over other apps when she's busy or needs you?</span><button type="button">Allow</button></div>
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
      if (src === undefined) { try { src = A.appIcon(el.dataset.pkg, el.dataset.cls) || ""; } catch { src = ""; } icons.set(key, src); }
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
  function section(title, items) {
    if (!items.length) return;
    if (title) { const h = document.createElement("h3"); h.textContent = title; list.append(h); }
    const g = document.createElement("div"); g.className = "grid"; g.append(...items.map(tile)); list.append(g);
  }
  function render() {
    list.textContent = "";
    const q = norm(find.value);
    if (q) {
      const hits = apps.filter(a => norm(a.label).includes(q)).sort((a, b) => (norm(b.label).startsWith(q) - norm(a.label).startsWith(q)) || a.label.localeCompare(b.label));
      if (hits.length) section("", hits); else msg.textContent = "No app called that.";
      return;
    }
    const most = apps.filter(a => counts[a.pkg]).sort((a, b) => counts[b.pkg] - counts[a.pkg]).slice(0, 8);
    section(most.length ? "Most used" : "", most);
    section(most.length ? "All apps" : "", apps);
  }
  // The two offers (home screen, pop-ups over other apps) go once he's said yes in Android's settings. Android doesn't
  // tell her page when he comes back from there, so while the drawer is open she looks again every couple of seconds.
  let recheck = 0;
  const hints = () => { hint.hidden = isHome(); pipHint.hidden = !pipOff(); };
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
  dr.querySelector(".x").onclick = hide;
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
    return list.find(a => norm(a.label) === q) || (() => { const s = list.filter(a => norm(a.label).startsWith(q)); return s.length === 1 ? s[0] : null; })();
  }
  window.Home = { show, hide, apps: () => load(true).map(a => a.label), open: name => { const a = best(name); if (a) open(a); return a ? a.label : ""; } };
  if (window.Quick?.before) Quick.before.push((text, low) => {
    if (/^(?:show|open)(?: me)? (?:my |the |all )?(?:apps|app drawer|drawer)$|^(?:app drawer|my apps|all apps)$/.test(low)) { show(); return "Here are your apps."; }
    const m = low.match(/^(?:open|launch|start|go to|bring up)(?: up)? (?:the |my )?(.{2,40}?)(?: app)?$/);
    if (!m) return null;
    const a = best(m[1]); if (!a) return null;                // (not clear which: her phone controls or her brain take it)
    open(a); return `Opening ${a.label}.`;
  });
})();
