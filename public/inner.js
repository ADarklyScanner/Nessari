// Her inner day (inner.js on her server): tells the server what only her page can feel (the light, being picked up),
// and shows how she is, the note she left herself and her last dream, with the switch and two buttons to try it now.
(() => {
  const el = s => document.querySelector(s);
  const post = async body => (await fetch("/api/inner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  let movedAt = 0;

  // The phone's own motion trigger arrives through senses.js; this only listens along, it changes nothing there.
  const S = window.PhoneSenses;
  if (S && typeof S.onEvent === "function") { const was = S.onEvent; S.onEvent = ev => { if (ev && ev.t === "moved") movedAt = Date.now(); return was(ev); }; }

  const lux = () => {
    try {
      const v = S?.values?.() || {}, k = Object.keys(v).find(n => /light/i.test(n) && !/colou?r|temperature|cct/i.test(n));
      const x = k && Array.isArray(v[k]) ? v[k][0] : null;
      return Number.isFinite(x) ? x : null;
    } catch { return null; }
  };
  const tell = () => { const b = {}; const l = lux(); if (l !== null) b.light = l; if (movedAt) b.movedAt = movedAt; if (Object.keys(b).length) post(b).catch(() => {}); };

  const WORD = { curiosity: "Curious", connection: "Wants you", quiet: "Wants quiet", rest: "Needs rest" };
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 90 ? `${Math.max(1, m)} min ago` : m < 2160 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  function show(v) {
    el("#innOn").checked = v.on;
    const d = el("#innDrives"); d.textContent = "";
    for (const [k, w] of Object.entries(WORD)) { const li = document.createElement("li"), sp = document.createElement("span"); sp.textContent = `${w}: ${v.drives[k]}%`; li.append(sp); d.append(li); }
    const b = el("#innBody"); b.textContent = v.body?.words?.length ? `Her body feels ${v.body.words.join(" and ")} (${ago(v.body.at)}).` : "Nothing special to feel right now.";
    const n = el("#innNote"); n.textContent = v.note ? `${v.note.today} Next: ${v.note.next}${v.note.feel ? ` (Felt: ${v.note.feel})` : ""} · ${ago(v.note.at)}` : "She hasn't written herself a note yet.";
    const dr = el("#innDream"); dr.textContent = v.dream ? `${v.dream.text}${v.dream.meant ? `\nShe thinks: ${v.dream.meant}` : ""}\n· ${ago(v.dream.at)}` : "She hasn't dreamed yet.";
  }
  async function render() { try { show(await (await fetch("/api/inner")).json()); } catch { el("#innSay").textContent = "Couldn't reach her."; } }
  async function sit(what, saying) {
    const both = [el("#innDreamNow"), el("#innNoteNow")]; both.forEach(x => x.disabled = true); el("#innSay").textContent = saying;
    try { const v = await post({ [what]: true }); show(v); el("#innSay").textContent = v.error || ""; }
    catch { el("#innSay").textContent = "Couldn't reach her."; }
    both.forEach(x => x.disabled = false);
  }
  if (!el("#innOn")) return;
  el("#innOn").onchange = async e => { show(await post({ on: e.target.checked })); };
  el("#innDreamNow").onclick = () => sit("dream", "Dreaming…");
  el("#innNoteNow").onclick = () => sit("note", "Writing herself a note…");
  window.InnerDay = { render };
  setTimeout(tell, 4000); setInterval(tell, 5 * 60000);
})();
