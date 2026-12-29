// Her own life (life.js on her server): the page that shows it, the short copy that goes in her prompt, and telling
// the server when the phone is on the charger. The offline brain's copy only changes between talks, so a page read
// in the background doesn't make it read all her notes again mid-conversation.
(() => {
  const el = s => document.querySelector(s);
  const hers = () => ["nessari", "default"].includes(window.saveSlug ? saveSlug() : "nessari");
  let full = "", short = "", at = 0;
  const post = async body => (await fetch("/api/life", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  async function refresh() {
    try {
      const talking = Date.now() - (window.lastSpokeAt || 0) < 30 * 60000;
      const a = await (await fetch("/api/life?max=900")).json();
      full = a.note || "";
      if (!talking || !at) { short = (await (await fetch("/api/life?max=450")).json()).note || ""; at = Date.now(); }
    } catch {}
  }
  const tellCharger = () => navigator.getBattery?.().then(b => post({ charging: b.charging })).catch(() => {});

  const item = (text, small, forget) => {
    const li = document.createElement("li"), sp = document.createElement("span");
    sp.textContent = text;
    if (small) { const s = document.createElement("small"); s.textContent = small; sp.append(s); }
    li.append(sp);
    if (forget) { const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Drop this question"); x.onclick = forget; li.append(x); }
    return li;
  };
  const STATE = { finished: "finished", dropped: "gave up on it" };
  function show(v) {
    el("#ownOn").checked = v.on;
    const ask = el("#ownAsk"), shelf = el("#ownShelf");
    ask.textContent = ""; shelf.textContent = "";
    for (const q of v.questions) ask.append(item(q.text, q.book, async () => show(await post({ forget: q.id }))));
    if (!v.questions.length) ask.append(item("Nothing right now."));
    for (const b of v.shelf) {
      const li = item(b.title, `${STATE[b.state] || `${b.pages} page${b.pages === 1 ? "" : "s"} read` + (b.stalled ? ", stalled" : "")} · ${b.like}/10`);
      const d = document.createElement("details"), sum = document.createElement("summary"); sum.textContent = b.think.at(-1)?.text || ""; d.append(sum);
      for (const t of b.think.slice(0, -1).reverse()) { const p = document.createElement("p"); p.textContent = `Earlier: ${t.text}`; d.append(p); }
      li.querySelector("span").append(d); shelf.append(li);
    }
    if (!v.shelf.length) shelf.append(item("Nothing read yet."));
  }
  async function render() { try { show(await (await fetch("/api/life")).json()); el("#ownSay").textContent = ""; } catch { el("#ownSay").textContent = "Couldn't reach her."; } }
  el("#ownOn").onchange = async e => { show(await post({ on: e.target.checked })); at = 0; refresh(); };
  el("#ownRead").onclick = async () => {
    const b = el("#ownRead"); b.disabled = true; el("#ownSay").textContent = "Reading…";
    try { const v = await post({ read: true }); show(v); el("#ownSay").textContent = v.error || ""; at = 0; refresh(); }
    catch { el("#ownSay").textContent = "Couldn't reach her."; }
    b.disabled = false;
  };

  window.OwnLife = { render, note: offline => hers() ? (offline ? short : full) : "", heard: reply => { if (hers()) post({ heard: reply }).catch(() => {}); } };
  refresh(); tellCharger();
  setInterval(() => { refresh(); tellCharger(); }, 5 * 60000);
})();
