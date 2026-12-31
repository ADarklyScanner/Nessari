// Which offline brain she thinks with, on both screens: every brain file on the phone by its full name, size and
// folder. While a new one is copied into her app and loaded, the line under it says how far along it is.
window.wireBrains = (row, select, detail, note) => {
  if (!row || !select) return () => {};
  const get = async (u, opt) => { const r = await fetch(u, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
  const say = (el, t) => { el.textContent = t || ""; el.hidden = !t; };
  const size = mb => mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb + " MB";
  const where = m => `${size(m.mb)} · ${m.folder}`;
  // (the colour is the grade out of 100 from all its parts; loading alone earns none)
  const mark = m => {
    if (m.tried === "crashed") return "❌ crashed";
    const g = m.grade;
    if (g?.score != null) return `${g.score >= 80 ? "🟩" : g.score >= 65 ? "🟨" : g.score >= 45 ? "🟧" : "🟥"} ${g.score}${g.n < 5 ? " (early)" : ""}`;
    return m.tried === "worked" ? "⬜ loads, no answer yet" : "⬜ not tried";
  };
  const NAMED = { speed: "Speed", stays: "Stays herself", reliable: "Reliable", yours: "Your vote" };
  const why = m => {
    const g = m?.grade; if (!g) return "";
    const parts = Object.entries(NAMED).map(([k, label]) => `${label} ${g.parts[k] == null ? "–" : g.parts[k] + "/10"}`).join(" · ");
    return `${parts}${g.n ? `. About ${g.secs} s an answer` : ""}${g.wrong.length ? ". Often " + g.wrong.join(", ") : ""}`;
  };
  // his thumbs, for the one that's picked
  const thumbs = document.createElement("div"); thumbs.className = "row"; thumbs.hidden = true;
  for (const [up, text] of [[true, "👍 Good brain"], [false, "👎 Bad brain"]]) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = text;
    b.onclick = async () => { try { await get("/api/brain/rate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: select.value, up }) }); } catch {} fill(); };
    thumbs.append(b);
  }
  detail?.after?.(thumbs);
  let watching = 0, shown = "";
  async function fill() {
    let b; try { b = await get("/api/brain/models"); } catch { return null; }
    row.hidden = !b.list.length;
    const now = JSON.stringify(b.list.map(m => [m.id, m.mb, m.folder, m.tried, m.grade?.score, m.grade?.n]));
    if (now !== shown) { shown = now; select.textContent = ""; for (const m of b.list) select.append(new Option(`${mark(m)} · ${m.name} · ${where(m)}`, m.id)); }
    if (b.pickedId) select.value = b.pickedId;
    const m = b.list.find(x => x.id === select.value);
    say(detail, m ? `${mark(m)}: ${m.name} (${where(m)})${why(m) ? "\n" + why(m) : ""}` : "");
    if (detail?.style) detail.style.whiteSpace = "pre-line";
    thumbs.hidden = !m;                  // (in full: the closed list cuts a long name off)
    if (!watching) say(note, b.note);
    return b;
  }
  async function watch(name) {
    const me = ++watching, until = Date.now() + 8 * 60000;
    while (me === watching && Date.now() < until) {
      const b = await fill();
      if (b) {
        const label = b.list.find(m => m.name === name)?.label || name;
        if (b.note) { say(note, b.note); break; }
        if (b.picked !== name) break;
        if (b.copying?.of) say(note, `Getting ${label} ready inside her app: ${Math.floor(100 * b.copying.got / b.copying.of)}%`);
        else if (b.copyError) say(note, `Her app couldn't get ${label} yet (${b.copyError}). ${window.NessariApp?.solo ? "She keeps trying." : "Open Termux and it carries on."}`);
        else if (b.ready) { say(note, `She's thinking with ${label} now.`); setTimeout(() => { if (me === watching || !watching) say(note, ""); }, 8000); break; }
        else say(note, `Starting ${label}. Her first answer takes a little longer.`);
      }
      await new Promise(r => setTimeout(r, 2000));
    }
    if (me === watching) watching = 0;
  }
  select.onchange = async () => {
    try { const r = await get("/api/brain/model", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: select.value }) }); watch(r.picked); }
    catch (err) { say(note, "Couldn't switch her brain (" + err.message + ")."); fill(); }
  };
  return fill;
};
