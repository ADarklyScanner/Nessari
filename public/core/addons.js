/* v2.03: add-ons for the new Nessari. Each one is off until he switches it on under ⋯ > Add-ons, and its own
   file is only loaded once it's on, so an add-on that's off costs the phone nothing. The switches are kept in her
   settings (settings.addons), so they stay put across restarts and updates.
   When an add-on is off and he asks for what it does, she says where to switch it on instead of guessing.
   Add-ons register their jobs with Quick (quick.js) like the desk jobs, and check Addons.on(id) each time. */
(() => {
  const LIST = [
    { id: "read", name: "Reading", what: "Hold something up and say \"read this\". Back camera and the offline text reader.", src: "/core/addon-read.js",
      asks: /^(?:read (?:this|that|it)(?: to me| out| out loud| aloud)?|what does (?:this|that|it) say|read (?:me )?(?:this|that|the) (?:label|sign|page|text|note|letter|box|screen|paper|package|bottle|card|receipt)(?: to me)?|can you read (?:this|that))$/ }
  ];
  let on = {}, loaded = new Set();
  const A = window.Addons = { list: LIST, on: id => !!on[id] };
  const load = a => { if (loaded.has(a.id)) return; loaded.add(a.id); const s = document.createElement("script"); s.src = a.src; document.body.appendChild(s); };
  async function save() {
    const cur = await (await fetch("/api/settings")).json().catch(() => ({}));
    await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...cur, addons: { ...on }, _at: Date.now() }) });
  }
  A.set = async (id, v) => { const a = LIST.find(x => x.id === id); if (!a) return; on[id] = !!v; if (v) load(a); render(); await save().catch(() => {}); };
  // the rows under ⋯ > Add-ons
  function render() {
    const box = document.querySelector("#addons"); if (!box) return;
    box.textContent = "";
    for (const a of LIST) {
      const row = document.createElement("label"), t = document.createElement("span"), small = document.createElement("small"), sw = document.createElement("input");
      row.className = "row addon"; t.textContent = a.name; small.textContent = a.what; t.append(small);
      sw.type = "checkbox"; sw.className = "switch"; sw.checked = !!on[a.id]; sw.onchange = () => A.set(a.id, sw.checked);
      row.append(t, sw); box.append(row);
    }
  }
  // off, and he asked for it: say where it is
  if (window.Quick) Quick.after.push(async (text, low) => {
    const a = LIST.find(x => !on[x.id] && x.asks.test(low));
    return a ? `${a.name} is switched off. Turn it on under ⋯, in Add-ons.` : null;
  });
  A.ready = (async () => {
    try { on = { ...((await (await fetch("/api/settings")).json()).addons || {}) }; } catch {}
    for (const a of LIST) if (on[a.id]) load(a);
    render();
  })();
})();
