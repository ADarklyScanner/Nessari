// The classic screen's "What she remembers" page, its side chat switch and its offline brain list.
(() => {
  const el = s => document.querySelector(s);
  // Her notes about him are the "- " lines of her memory file: one fact to a line, dated when she learned it herself.
  const lines = () => String(memory || "").split("\n");
  async function write(all) { memory = all.join("\n"); await writeFile(memFile(), memory); }
  const item = (text, small, forget) => {
    const li = document.createElement("li"), sp = document.createElement("span");
    sp.textContent = text;
    if (small) { const s = document.createElement("small"); s.textContent = small; sp.append(s); }
    li.append(sp);
    if (forget) { const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Forget this"); x.onclick = forget; li.append(x); }
    return li;
  };
  const day = d => { const t = new Date(d); return isNaN(t) ? "" : t.toLocaleDateString([], { month: "short", day: "numeric" }); };
  async function add(text) {
    text = String(text || "").replace(/\s+/g, " ").trim(); if (!text) return;
    // Right after she starts, before her personality has loaded, her notes' file isn't known yet: a fact taught in
    // those first seconds went to "memories/default.md", which she never reads again. Wait for her to be loaded.
    for (let i = 0; i < 50 && !personality; i++) await new Promise(r => setTimeout(r, 100));
    const line = `- ${new Date().toISOString().slice(0, 10)}: ${text}\n`;
    await writeFile(memFile(), line, true); memory += line;
  }
  // Facts she learned on the new screen are kept apart from these. Each is brought over once, so both are one list
  // here (one he removes stays removed).
  async function bringOver() {
    if (saveSlug() !== "nessari" && saveSlug() !== "default") return;
    let facts = []; try { facts = (await (await fetch("/api/core/state")).json()).facts || []; } catch { return; }
    const taken = new Set(settings.coreTaken || []), fresh = facts.filter(f => !taken.has(f.id));
    if (!fresh.length) return;
    for (const f of fresh.reverse()) { if (!String(memory).includes(f.text)) await add(f.text); taken.add(f.id); }
    settings.coreTaken = [...taken].slice(-400); saveSettings();
  }
  async function render() {
    try { await loadMemory(); await bringOver(); } catch {}
    const ul = el("#memList"); ul.textContent = "";
    const all = lines();
    for (let i = all.length - 1; i >= 0; i--) {
      if (!all[i].trim() || /^#/.test(all[i])) continue;
      const m = all[i].match(/^-\s*(?:(\d{4}-\d\d-\d\d):\s*)?(.*)$/), line = all[i];
      ul.append(item(m ? m[2] : line, m?.[1] ? day(m[1] + "T12:00") : "", async e => {
        e.target.closest("li").remove();
        const now = lines(), at = now.lastIndexOf(line);
        if (at >= 0) { now.splice(at, 1); await write(now); }
      }));
    }
    if (!ul.children.length) ul.append(item("Nothing yet. She'll remember as you talk."));
    const talks = (window.Talk?.state?.diary || []).slice(-10).reverse(), box = el("#talkNotes");
    box.textContent = ""; el("#talkNone").hidden = !!talks.length;
    for (const d of talks) box.append(item(d.text, day(d.at)));
  }
  el("#teach").onsubmit = async e => { e.preventDefault(); const t = el("#teachText").value; el("#teachText").value = ""; await add(t); render(); };

  const on = el("#sideOn"), tools = el("#sideTools"), tab = el("#tab-talk");
  const show = v => { on.checked = v; tools.hidden = !v; tab.classList.toggle("side", v); el("#typeBox").placeholder = v ? "Side chat (not remembered)" : "Type to her instead of talking"; };
  on.onchange = async () => show(await sideChat.set(on.checked));
  el("#sideKeep").onclick = async () => { await sideChat.keep(); show(false); };
  el("#sideClear").onclick = () => sideChat.clear();

  document.addEventListener("solo-brains", () => window.Memory.brains());      // (Nessari Solo: solo.js)
  window.Memory = { render, brains: wireBrains(el("#modelRow"), el("#brainModel"), el("#modelFile"), el("#modelNote")) };
})();
