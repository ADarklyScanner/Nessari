// Which offline brain she thinks with, on both screens: every brain file on the phone by its full name, size and
// folder. While a new one is copied into her app and loaded, the line under it says how far along it is.
window.wireBrains = (row, select, detail, note) => {
  if (!row || !select) return () => {};
  const get = async (u, opt) => { const r = await fetch(u, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
  const say = (el, t) => { el.textContent = t || ""; el.hidden = !t; };
  const size = mb => mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb + " MB";
  const where = m => `${size(m.mb)} · ${m.folder}`;
  // (green is an answer in under half a minute, then yellow, then orange; loading alone earns no colour)
  const mark = m => m.tried === "crashed" ? "❌ crashed" : m.secs ? `${m.secs <= 30 ? "🟩" : m.secs <= 90 ? "🟨" : "🟧"} answers in ${m.secs < 100 ? m.secs + " s" : Math.round(m.secs / 60) + " min"}` : m.tried === "worked" ? "⬜ loads, no answer yet" : "⬜ not tried";
  let watching = 0, shown = "";
  async function fill() {
    let b; try { b = await get("/api/brain/models"); } catch { return null; }
    row.hidden = !b.list.length;
    const now = JSON.stringify(b.list.map(m => [m.id, m.mb, m.folder, m.tried, m.secs]));
    if (now !== shown) { shown = now; select.textContent = ""; for (const m of b.list) select.append(new Option(`${mark(m)} · ${m.name} · ${where(m)}`, m.id)); }
    if (b.pickedId) select.value = b.pickedId;
    const m = b.list.find(x => x.id === select.value);
    say(detail, m ? `${mark(m)}: ${m.name} (${where(m)})` : "");                  // (in full: the closed list cuts a long name off)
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
