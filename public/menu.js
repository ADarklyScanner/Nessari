// The settings list (v2.20): finding a setting by name, and the small conveniences that live in it.
(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const find = $("#find"), results = $("#findList"), nav = $("#tabs");

  // ---- find a setting: every name, button and heading on every page, searched as he types ----
  function everything() {
    const out = [];
    for (const page of $$("#panel > .tab")) {
      const tab = page.id.slice(4); if (tab === "home" || tab === "talk") continue;
      for (const el of page.querySelectorAll("label b, label > span, summary, h3, button, .check, .pick")) {
        if (el.closest("[hidden]:not(.tab)") || el.closest("#fileList, #logList, .memList, .seg, #dpad")) continue;
        const own = el.matches("label") ? el.querySelector("b")?.textContent || el.textContent : el.textContent;
        const name = own.replace(/\s+/g, " ").replace(/[›▶◀▲▼■]/g, "").trim();
        if (name.length > 2 && name.length < 70 && !out.some(o => o.tab === tab && o.name === name)) out.push({ tab, name, el });
      }
    }
    return out;
  }
  function go({ tab, el }) {
    find.value = ""; search();
    showTab(tab);
    for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    const row = el.closest("label, .row") || el;
    row.scrollIntoView({ block: "center" }); row.classList.add("found"); setTimeout(() => row.classList.remove("found"), 2500);
  }
  function search() {
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
    results.hidden = !words.length; nav.hidden = !!words.length; results.textContent = "";
    if (!words.length) return;
    const titles = tab => TAB_TITLES[tab] || tab;
    const hits = everything().filter(o => words.every(w => (o.name + " " + titles(o.tab)).toLowerCase().includes(w))).slice(0, 12);
    for (const h of hits) {
      const b = document.createElement("button"), s = document.createElement("span"), n = document.createElement("b"), where = document.createElement("small");
      n.textContent = h.name; where.textContent = titles(h.tab); s.append(n, where); b.type = "button"; b.append(s); b.onclick = () => go(h); results.append(b);
    }
    if (!hits.length) results.textContent = "Nothing by that name.";
  }
  find.oninput = search;

  // ---- text size, volume ----
  const size = () => { const z = Number(settings.textSize) || 1; for (const id of ["#panel", "#caption"]) $(id).style.zoom = z === 1 ? "" : z; };
  bindSetting("#setTextSize", "textSize"); bindSetting("#setVolume", "volume", Number); bindSetting("#setUpdateCheck", "updateCheck");
  $("#setTextSize").addEventListener("change", size); size();

  // ---- hush ----
  const hush = $("#btnHush");
  const hushed = () => { const left = Manners.quietLeft(); hush.textContent = left ? `Quiet for ${Math.ceil(left / 60000)} more min. Tap to end` : "Hush for an hour"; };
  hush.onclick = () => { Manners.quiet(Manners.quietLeft() ? 0 : 60, "button"); hushed(); };
  setInterval(hushed, 15000); hushed();

  // ---- a report to paste when something's wrong: versions, her brain, what failed. Nothing either of you said. ----
  async function report() {
    const get = u => fetch(u).then(r => r.json()).catch(() => ({}));
    const [s, solo, logs] = await Promise.all([get("/api/status"), window.NessariApp?.solo ? get("/api/solo") : {}, get("/api/logs?n=300")]);
    let app = ""; try { app = window.NessariApp?.solo ? "Solo " + window.NessariApp.soloVersion() : ""; } catch {}
    const bad = (logs.entries || []).filter(e => ["error", "brain", "life", "memory", "boot"].includes(e.kind)).slice(-25)
      .map(e => `${String(e.t || "").slice(5, 19)} ${e.kind} ${e.where || ""} ${String(e.detail || "").slice(0, 200)}`);
    return [`Nessari ${s.version || "?"} ${app} (${s.host || "?"})`, `brain setting: ${settings.brain}; offline: ${s.localName || "none"} ${s.localStage || ""}`,
      solo.brain ? "brain says: " + solo.brain : "", s.localError ? "last error: " + s.localError : "", "", ...bad].filter((l, i) => l || i === 4).join("\n");
  }
  $("#btnReport").onclick = async () => {
    const text = await report();
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement("textarea"); t.value = text; document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
    $("#reportSay").textContent = "Copied. Paste it to whoever's fixing her.";
  };

  // ---- settings as they came (her memory, personality, books and life aren't settings, and stay) ----
  $("#btnDefaults").onclick = async () => {
    if (!confirm("Put every setting back to how it came?\n\nWhat she remembers, her personality and her books stay.")) return;
    settings = { ...DEFAULTS, voiceFix1: true, attendName: 1, talkFix1: 1, offlineFirst1: 1, quiet1: 1, _at: Date.now() };
    localStorage.setItem("robot-settings", JSON.stringify(settings)); await pushSettings(); location.reload();
  };

  // ---- which version, and whether there's a newer one ----
  fetch("/api/status").then(r => r.json()).then(s => { let v = s.version ? "Nessari " + s.version : ""; try { if (window.NessariApp?.solo) v += " · Solo " + window.NessariApp.soloVersion(); } catch {} $("#verLine").textContent = v; }).catch(() => {});
  if ($("#btnFull") && window.NessariApp) $("#btnFull").hidden = true;          // (her app is already full screen: the switch above does the rest)
  const daily = async () => {
    if (!settings.updateCheck || Date.now() - (Number(localStorage.getItem("nessari-update-look")) || 0) < 86400000) return;
    const found = await window.checkForUpdate?.();
    if (found && !found.fresh) try { localStorage.setItem("nessari-update-look", String(Date.now())); } catch {}
  };
  setTimeout(daily, 8000);
})();
