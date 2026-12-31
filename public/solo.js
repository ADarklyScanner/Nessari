// Nessari Solo's own panel (app/solo), on both screens, under "Offline brain": hand her a brain file or a book from
// the phone, pick her voice, bring over what the other Nessari remembers, and give her a key for an online brain.
// Nowhere else: without that app around the page this file does nothing.
(() => {
  const app = window.NessariApp;
  if (typeof app?.addBrain !== "function") return;
  const NAMES = { emily: "Emily, woman", sarah: "Sarah, woman", lily: "Lily, woman", jessica: "Jessica, woman", olivia: "Olivia, woman", alex: "Alex, man", james: "James, man", robert: "Robert, man", sam: "Sam, man", daniel: "Daniel, man" };
  const nice = v => NAMES[String(v).replace(/^en_US-/, "")] || v;
  const post = async (u, body) => { const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
  const mk = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const line = () => mk("p", { className: "muted", hidden: true });
  const say = (el, t) => { el.textContent = t || ""; el.hidden = !t; };
  const button = (text, act) => { const b = mk("button", { type: "button", textContent: text }); b.onclick = async () => { b.disabled = true; try { await act(b); } finally { b.disabled = false; } }; return b; };
  const mb = n => n >= 1073741824 ? (n / 1073741824).toFixed(1) + " GB" : Math.round(n / 1048576) + " MB";
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // a button that fetches her a first brain, shown only while she has none (first open, and under Offline brain)
  window.SoloBrain = { offer(at) {
    const note = line(), btn = mk("button", { type: "button", textContent: "Get her a brain (1.9 GB download)", hidden: true });
    const small = mk("p", { className: "muted", textContent: "Llama 3.2 from Meta. Built with Llama. Use Wi-Fi.", hidden: true });
    btn.onclick = async () => { btn.disabled = true; try { await post("/api/solo/brain/get"); } catch (e) { say(note, e.message); } tick(); };
    const tick = async () => {
      if (!at.isConnected) return;
      let has = true, s = null;
      try { has = !!(await (await fetch("/api/brain/models")).json()).list.length; s = (await (await fetch("/api/solo")).json()).starter; } catch {}
      const going = s && !s.done && !s.error;
      btn.hidden = small.hidden = has || going; btn.disabled = false;
      say(note, going ? `Downloading her brain: ${s.of ? Math.floor(100 * s.got / s.of) + "% of " + mb(s.of) : mb(s.got)}. Keep Nessari open.` : s?.error || (s?.done ? "Her brain is in." : ""));
      if (going) setTimeout(tick, 1000); else if (s?.done) document.dispatchEvent(new Event("solo-brains"));
    };
    at.append(btn, small, note); setTimeout(tick, 0);       // (once the screen it sits on is in place)
  } };

  function build() {
    const after = document.querySelector("#modelNote"); if (!after || document.querySelector("#soloBox")) return;
    const box = mk("div", { id: "soloBox" });

    // ---- a file handed to her: Android's own file picker, then a copy into this app ----
    const fileNote = line(); let watching = 0;
    const state = () => { try { return JSON.parse(app.adding()); } catch { return {}; } };
    async function watch(what) {
      const brain = what === true;
      const me = ++watching, began = Date.now(); let seen = state().busy;
      while (me === watching) {
        const s = state();
        if (s.busy) { seen = true; say(fileNote, `Copying ${s.count > 1 ? s.at + " of " + s.count + ", " : ""}${s.name} into this app: ${s.of ? Math.floor(100 * s.got / s.of) + "% of " + mb(s.of) : mb(s.got)}. Keep Nessari open.`); if (s.count && s.brains) keep(); }
        else if (s.done && s.count) { await finish(s); break; }
        else if (s.error) { say(fileNote, s.error); break; }
        else if (s.done) {
          say(fileNote, brain ? `${s.done} is in. Pick it under "Offline brain" if she isn't using it yet. The copy in your Downloads can go.` : `${s.done} is on her shelf.`);
          if (brain) { await sleep(1500); document.dispatchEvent(new Event("solo-brains")); }
          break;
        } else if (!seen && Date.now() - began > 10 * 60000) break;
        await sleep(600);
      }
    }
    const pick = what => async () => { say(fileNote, ""); what ? app.addBrain() : app.addBook(); await sleep(400); watch(what); };
    // ---- one button: find what she can use on the phone, all ticked, and put each where it goes ----
    let kept = false;
    const keep = () => { if (kept) return; kept = true; post("/api/solo/brain/keep").catch(() => { kept = false; }); };
    async function finish(s) {
      if (s.brains) { keep(); await sleep(1500); document.dispatchEvent(new Event("solo-brains")); }
      let layered = ""; const has = await fetch("/api/solo").then(r => r.json()).then(j => j.layer).catch(() => null);
      if (s.voices.length && !has) { try { await post("/api/solo/voice", { name: s.voices.at(-1) }); layered = " Her voice layer is on."; } catch (e) { layered = " " + e.message; } }
      const n = s.count - s.fails.length;
      say(fileNote, `${n} ${n === 1 ? "file is" : "files are"} in.${layered}${s.fails.length ? " Not added: " + s.fails.join("; ") : ""}`);
    }
    const results = mk("div", { hidden: true });
    const info = () => { try { return JSON.parse(app.findings()); } catch { return { list: [] }; } };
    async function findFiles() {
      results.hidden = true;
      if (!app.mayLook()) {
        say(fileNote, "Turn on \"Allow access to manage all files\" for Nessari, then come back.");
        app.askToLook();
        for (const until = Date.now() + 3 * 60000; !app.mayLook();) { if (Date.now() > until) return show(); await sleep(700); }
      }
      app.search(); await show();
    }
    async function show() {
      say(fileNote, "Looking through the phone…"); await sleep(300);
      let f = info(); while (f.busy) { await sleep(500); f = info(); }
      say(fileNote, ""); results.textContent = ""; results.hidden = false;
      const boxes = f.list.map(x => ({ x, c: mk("input", { type: "checkbox", checked: true }) }));
      const total = mk("p", { className: "muted" });
      const add = mk("button", { type: "button" });
      const sum = () => {
        const on = boxes.filter(b => b.c.checked), size = on.reduce((n, b) => n + b.x.size, 0);
        add.textContent = `Add ${on.length}`; add.disabled = !on.length;
        say(total, `${mb(size)} to copy, ${mb(f.free)} free.${size > f.free ? " Untick some: they won't all fit." : ""}`);
      };
      add.onclick = async () => {
        const ids = boxes.filter(b => b.c.checked).map(b => b.x.id).join(",");
        results.hidden = true; kept = false;
        if (await fetch("/api/brain/models").then(r => r.json()).then(j => j.pickedId).catch(() => "")) keep();      // (she stays on the one she has)
        app.addFound(ids); await sleep(400); watch("found");
      };
      for (const b of boxes) { b.c.onchange = sum; results.append(mk("label", { style: "display:flex;flex-direction:row;gap:12px;align-items:center;margin:10px 0" }, b.c, mk("span", { textContent: `${b.x.name} · ${mb(b.x.size)} · ${b.x.kind === "voice" ? "voice layer" : "brain"} · ${b.x.where}` }))); }
      if (!boxes.length) results.append(mk("p", { className: "muted", textContent: "Nothing new found." })); else { sum(); results.append(total); }
      results.append(mk("div", { className: "row" }, ...(boxes.length ? [add] : []), button("Look in Termux or another folder", async () => {
        const before = app.findings(); results.hidden = true; say(fileNote, "In the menu at the top left, pick Termux (or a folder), then \"Use this folder\".");
        app.addFolder();
        for (const until = Date.now() + 3 * 60000; Date.now() < until;) { await sleep(800); const now = info(); if (now.busy) return show(); if (app.findings() !== before) break; }
        await show();
      }), button("Pick one by hand", pick(true))));
    }
    const removeBrain = button("Remove a brain", async () => {
      let list; try { list = await (await fetch("/api/brain/models")).json(); } catch { return; }
      const others = list.list.length > 1 ? list.list.filter(m => m.id !== list.pickedId) : list.list;
      if (!others.length) return say(fileNote, "There's no brain here to remove.");
      let m = others[0];
      if (others.length > 1) { const n = prompt("Which one? Type its number.\n\n" + others.map((o, i) => `${i + 1}. ${o.name} (${mb(o.mb * 1048576)})`).join("\n")); m = others[Number(n) - 1]; if (!m) return; }
      if (!confirm(`Remove ${m.name} (${mb(m.mb * 1048576)}) from this app?${m.id === list.pickedId ? " It's her only offline brain." : ""}`)) return;
      try { await post("/api/solo/brain/remove", { id: m.id }); say(fileNote, `${m.name} is gone.`); document.dispatchEvent(new Event("solo-brains")); } catch (e) { say(fileNote, "I couldn't remove it: " + e.message); }
    });
    box.append(mk("div", { className: "row" }, button("Find files for her", findFiles), button("Add a book", pick(false)), removeBrain), fileNote, results);
    // her trained voice (the nessari-…-lora.gguf the training notebook makes)
    const layerNote = line();
    const removeLayer = button("Remove her voice layer", async () => { if (confirm("Take the voice layer off and delete it from this app?")) { await post("/api/solo/voice", {}); say(layerNote, ""); removeLayer.hidden = true; } });
    removeLayer.hidden = true;
    box.append(mk("div", { className: "row" }, removeLayer), layerNote);
    // how her brain is doing, for as long as the panel is open
    const brainNote = line(); box.prepend(brainNote);
    const look = async () => { if (!box.offsetParent) return; try { const s = await (await fetch("/api/solo")).json(); say(brainNote, s.brain || ""); removeLayer.hidden = !s.layer; say(layerNote, !s.layer ? "" : s.layer.refused ? `${s.layer.name} doesn't fit this brain, so she's running without it. It goes on Llama 3.1 8B.` : `Voice layer: ${s.layer.name}`); } catch {} };
    setInterval(look, 4000); new IntersectionObserver(look).observe(box);
    if (state().busy) watch(/\.gguf$/i.test(state().name));

    // ---- her voice (the classic screen has its own picker in Settings > Voice and hearing) ----
    if (!document.querySelector("#setVoice")) {
      const sel = mk("select", {}), note = line();
      fetch("/api/status").then(r => r.json()).then(async s => {
        for (const v of s.piper || []) sel.append(new Option(nice(v), v));
        const set = await (await fetch("/api/settings")).json().catch(() => ({})); if (s.piper?.includes(set.piperVoice)) sel.value = set.piperVoice;
      }).catch(() => {});
      sel.onchange = async () => {
        try {
          const cur = await (await fetch("/api/settings")).json(); await post("/api/settings", { ...cur, piperVoice: sel.value, _at: Date.now() });
          document.dispatchEvent(new CustomEvent("solo-voice", { detail: sel.value }));
          say(note, "One moment…");
          const r = await fetch("/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "This is how I sound now.", voice: sel.value, rate: cur.rate || 1 }) });
          if (!r.ok) throw new Error((await r.json()).error || r.status);
          await new Audio(URL.createObjectURL(await r.blob())).play(); say(note, "");
        } catch (e) { say(note, "That didn't work: " + e.message); }
      };
      box.append(mk("label", { className: "row" }, mk("span", { textContent: "Which voice" }), sel), note);
    }

    // ---- everything the other Nessari remembers ----
    const bringNote = line();
    box.append(mk("div", { className: "row" }, button("Bring her memory over", async () => {
      if (!confirm("Copy everything the other Nessari remembers (memory, talks, personality, settings) into this one?\n\nOpen the other Nessari first and leave it running. Nothing changes over there. What this one has learned so far is replaced; one copy of it is kept.")) return;
      say(bringNote, "Asking the other Nessari. This can take a minute…");
      try {
        const before = (await (await fetch("/api/status")).json()).boot, j = await post("/api/solo/bring");
        say(bringNote, `${j.files} files copied. I'm starting again with them…`);
        for (const until = Date.now() + 90000; Date.now() < until;) { await sleep(1500); const b = await fetch("/api/status").then(r => r.json()).then(s => s.boot).catch(() => null); if (b && b !== before) { try { localStorage.removeItem("robot-settings"); } catch {} return location.reload(); } }
        say(bringNote, "That's taking long. Close the app and open it again.");
      } catch (e) { say(bringNote, e.message); }
    }), mk("span", { className: "muted", textContent: "From the Nessari you already have." })), bringNote);

    // ---- keys for the online brains (without one she simply stays offline) ----
    const keyNote = line();
    const key = kind => button(kind === "claude" ? "Claude key" : "Gemini key", async () => {
      const k = prompt(`Paste your ${kind === "claude" ? "Claude" : "Gemini"} key. It is kept in this app, on this phone, and used only to reach ${kind === "claude" ? "Claude" : "Gemini"}.`); if (!k?.trim()) return;
      try { await post("/api/solo/key", { kind, key: k.trim() }); say(keyNote, "Saved."); } catch (e) { say(keyNote, e.message); }
    });
    box.append(mk("div", { className: "row" }, key("claude"), key("gemini"), mk("span", { className: "muted", textContent: "Only for online brains." })), keyNote);
    let v = ""; try { v = app.soloVersion(); } catch {}
    box.append(mk("p", { className: "muted", textContent: `Nessari Solo ${v}. ` }, mk("a", { href: "/licences.txt", textContent: "Licences", style: "color:inherit" })));
    const firstBrain = mk("div"); box.prepend(firstBrain); window.SoloBrain.offer(firstBrain);
    after.after(box);
  }
  build();
})();
