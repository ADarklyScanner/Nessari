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

  function build() {
    const after = document.querySelector("#modelNote"); if (!after || document.querySelector("#soloBox")) return;
    const box = mk("div", { id: "soloBox" });

    // ---- a file handed to her: Android's own file picker, then a copy into this app ----
    const fileNote = line(); let watching = 0;
    const state = () => { try { return JSON.parse(app.adding()); } catch { return {}; } };
    async function watch(what) {
      const brain = what === true, voice = what === "voice";
      const me = ++watching, began = Date.now(); let seen = state().busy;
      while (me === watching) {
        const s = state();
        if (s.busy) { seen = true; say(fileNote, `Copying ${s.name} into this app: ${s.of ? Math.floor(100 * s.got / s.of) + "% of " + mb(s.of) : mb(s.got)}. Keep Nessari open.`); }
        else if (s.error) { say(fileNote, s.error); break; }
        else if (s.done) {
          if (voice) { try { await post("/api/solo/voice", { name: s.done }); say(fileNote, `${s.done} is in. Her brain restarts with it: it needs to be on the brain it was trained on (Llama 3.1 8B).`); } catch (e) { say(fileNote, e.message); } break; }
          say(fileNote, brain ? `${s.done} is in. Pick it under "Offline brain" if she isn't using it yet. The copy in your Downloads can go.` : `${s.done} is on her shelf.`);
          if (brain) { await sleep(1500); document.dispatchEvent(new Event("solo-brains")); }
          break;
        } else if (!seen && Date.now() - began > 10 * 60000) break;
        await sleep(600);
      }
    }
    const pick = what => async () => { say(fileNote, ""); what === "voice" ? app.addVoice() : what ? app.addBrain() : app.addBook(); await sleep(400); watch(what); };
    const removeBrain = button("Remove a brain", async () => {
      let list; try { list = await (await fetch("/api/brain/models")).json(); } catch { return; }
      const others = list.list.length > 1 ? list.list.filter(m => m.id !== list.pickedId) : list.list;
      if (!others.length) return say(fileNote, "There's no brain here to remove.");
      let m = others[0];
      if (others.length > 1) { const n = prompt("Which one? Type its number.\n\n" + others.map((o, i) => `${i + 1}. ${o.name} (${mb(o.mb * 1048576)})`).join("\n")); m = others[Number(n) - 1]; if (!m) return; }
      if (!confirm(`Remove ${m.name} (${mb(m.mb * 1048576)}) from this app?${m.id === list.pickedId ? " It's her only offline brain." : ""}`)) return;
      try { await post("/api/solo/brain/remove", { id: m.id }); say(fileNote, `${m.name} is gone.`); document.dispatchEvent(new Event("solo-brains")); } catch (e) { say(fileNote, "I couldn't remove it: " + e.message); }
    });
    box.append(mk("div", { className: "row" }, button("Add a brain file (.gguf)", pick(true)), button("Add a book", pick(false)), removeBrain), fileNote);
    // her trained voice (the nessari-…-lora.gguf the training notebook makes)
    const layerNote = line();
    const removeLayer = button("Remove her voice layer", async () => { if (confirm("Take the voice layer off and delete it from this app?")) { await post("/api/solo/voice", {}); say(layerNote, ""); removeLayer.hidden = true; } });
    removeLayer.hidden = true;
    if (typeof app.addVoice === "function") box.append(mk("div", { className: "row" }, button("Add her voice layer (lora .gguf)", pick("voice")), removeLayer), layerNote);
    // how her brain is doing, for as long as the panel is open
    const brainNote = line(); box.prepend(brainNote);
    const look = async () => { if (!box.offsetParent) return; try { const s = await (await fetch("/api/solo")).json(); say(brainNote, s.brain || ""); removeLayer.hidden = !s.layer; say(layerNote, !s.layer ? "" : s.layer.refused ? `${s.layer.name} doesn't fit this brain, so she's running without it. It goes on Llama 3.1 8B.` : `Voice layer: ${s.layer.name}`); } catch {} };
    setInterval(look, 4000); new IntersectionObserver(look).observe(box);
    if (state().busy) watch(/lora|adapter/i.test(state().name) ? "voice" : /\.gguf$/i.test(state().name));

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
    box.append(mk("p", { className: "muted", textContent: `Nessari Solo ${v}. To update her, install the newer app file over this one. ` }, mk("a", { href: "/licences.txt", textContent: "Licences", style: "color:inherit" })));
    after.after(box);
  }
  build();
})();
