/* Who's who: the button under the mute button.

   Tap it and every personality pops up with where its save left off; tap one to switch to it.
   Each personality has its own save (what was said, its notes about him, what it has asked and been told), so
   switching never carries one's conversation into another's. ↺ starts that one's save over; what was in it is
   put away in old-saves/, not thrown out.

   Shared by all of them, because they're about the house and not about a conversation: lists, timers, alarms,
   the people she knows by face, where things are, and the settings. */
(() => {
  "use strict";
  const $ = s => document.querySelector(s);
  const W = window.Who = { open: false };
  const ICON = { woman: "👩", oldman: "👴", puppy: "🐶", robot: "🤖" };
  const ago = t => { const m = (Date.now() - t) / 60000; return m < 2 ? "just now" : m < 60 ? Math.round(m) + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : m < 2880 ? "yesterday" : Math.round(m / 1440) + " days ago"; };
  const clean = s => String(s || "").replace(/\[mood:\w+\]\s*/g, "").replace(/\s+/g, " ").trim();
  const real = h => (Array.isArray(h) ? h : []).filter(m => typeof m.content === "string" && m.content && !m.auto);

  // Everyone she can be: the four she came with, any he made himself, and for each the newest version of it
  // (how he last left it, not how it came).
  W.cast = async () => {
    const out = new Map(), me = saveKeyOf(personality);    // (keyed by save: a renamed personality is still one row)
    for (const p of Object.values(PRESETS)) out.set(slugOf(p.name), { slug: slugOf(p.name), name: p.name, figure: figureOf(p) });
    try {
      for (const it of (await api("/api/files?path=personalities")).items || []) {
        if (it.dir || !/\.json$/.test(it.name)) continue;
        // (a kept personality is filed under its save key; older copies were filed under the name, and still count)
        try { const p = JSON.parse(await readFile("personalities/" + it.name)); if (p?.name && (saveKeyOf(p) + ".json" === it.name || slugOf(p.name) + ".json" === it.name)) out.set(saveKeyOf(p), { slug: saveKeyOf(p), name: p.name, figure: figureOf(p) }); } catch {}
      }
    } catch {}
    out.set(me, { slug: me, name: personality.name, figure: figureOf(personality), now: true });
    const at = {};
    try { for (const it of (await api("/api/files?path=conversations")).items || []) at[it.name.replace(/\.json$/, "")] = it.at || 0; } catch {}
    const rows = [...out.values()];
    await Promise.all(rows.map(async r => {
      let h = []; try { h = r.now ? history : JSON.parse(await readFile(convPath(r.slug))); } catch {}
      h = real(h);
      const last = [...h].reverse().find(m => m.role === "assistant");
      r.at = at[r.slug] || 0; r.said = h.filter(m => m.role === "user").length; r.last = clean(last?.content);
    }));
    return rows.sort((a, b) => (b.now ? 1 : 0) - (a.now ? 1 : 0) || (b.last ? 1 : 0) - (a.last ? 1 : 0) || (a.last ? b.at - a.at : 0));
  };

  // Putting a save away and starting that personality fresh.
  W.startOver = async r => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");        // (to the second, so two in one minute don't share a folder)
    // The copies go under fixed names. For everyone but Nessari the conversation file and the talk file are both
    // called <slug>.json, so keeping the original names would have had one copy written over the other.
    const files = [[memPath(r.slug), "memory.md"], [convPath(r.slug), "conversation.json"], [Talk.fileOf(r.slug), "talk.json"]];
    for (const [f, keepAs] of files) {
      // a file that isn't there is fine; one that couldn't be read is not put away, so the save is left as it is
      let old = ""; try { old = await readFile(f); } catch (e) { if (e?.status !== 404) { logEvent("error", { where: "start over", detail: `${f} couldn't be read, so nothing was started over: ${e.message}` }); return; } }
      if (old.trim() && !/^(?:\[\]|\{\})$/.test(old.trim())) { try { await writeFile(`old-saves/${r.slug}-${stamp}/${keepAs}`, old); } catch (e) { logEvent("error", { where: "start over", detail: `the copy of ${f} couldn't be put away, so nothing was started over: ${e.message}` }); return; } }
    }
    if (r.now) await clearSave();
    else { await writeFile(files[0][0], ""); await writeFile(files[1][0], "[]"); await writeFile(files[2][0], "{}"); }
    try { window.Mind?.dropLoops?.(r.slug); } catch {}
  };

  const say = async text => { try { transcriptLine("bot", text); await speak(text); window.lastSpokeAt = Date.now(); } catch {} };
  W.pick = async r => {
    W.close();
    if (r.now) return;
    const now = await Tricks.becomePersona(r.name);
    if (!now) return;
    W.mark();
    say(Tricks.hello?.(now) || `${now} here.`);
  };

  let pop = null, btn = null;
  W.mark = () => { if (btn) { btn.textContent = ICON[figureOf(personality)] || "👤"; btn.setAttribute("aria-label", `Switch personality (now ${personality.name})`); } };
  W.close = () => { W.open = false; if (pop) pop.hidden = true; };
  W.show = async () => {
    const rows = await W.cast();
    pop.innerHTML = "";
    for (const r of rows) {
      const row = document.createElement("div"); row.className = "who-row" + (r.now ? " now" : "");
      const go = document.createElement("button"); go.className = "who-pick"; go.dataset.who = r.slug;
      const ic = document.createElement("span"); ic.className = "who-ic"; ic.textContent = ICON[r.figure] || "👤";
      const tx = document.createElement("span"); tx.className = "who-tx";
      const b = document.createElement("b"); b.textContent = r.name + (r.now ? " · on now" : "");
      const sm = document.createElement("small");
      sm.textContent = r.last ? `${r.at ? ago(r.at) + " · " : ""}“${r.last.length > 64 ? r.last.slice(0, 62).trim() + "…" : r.last}”` : "new";
      tx.append(b, sm); go.append(ic, tx); go.onclick = () => W.pick(r);
      const again = document.createElement("button"); again.className = "who-new"; again.textContent = "↺"; again.dataset.over = r.slug;
      again.setAttribute("aria-label", `Start ${r.name}'s save over`); again.hidden = !r.last && !r.said;
      again.onclick = async e => {
        e.stopPropagation();
        if (!confirm(`Start ${r.name} over?`)) return;
        await W.startOver(r); W.show();
      };
      row.append(go, again); pop.append(row);
    }
    pop.hidden = false; W.open = true;
  };

  function build() {
    const mute = $("#muteBtn"); if (!mute || btn) return;
    btn = document.createElement("button"); btn.id = "whoBtn"; btn.className = "ghost";
    pop = document.createElement("div"); pop.id = "whoPop"; pop.hidden = true;
    mute.before(btn); document.querySelector("#faceView").append(pop);
    btn.onclick = e => { e.stopPropagation(); if (W.open) W.close(); else W.show(); };
    document.addEventListener("click", e => { if (W.open && !e.target.closest("#whoPop, #whoBtn")) W.close(); }, true);
    W.mark();
  }
  // by voice: "switch" / "who's there" brings up the list; "start over" asks first, with buttons
  const voice = () => { const q = window.Quick; if (!q) return setTimeout(voice, 400); q.before.push(async (text, low) => {
    if (/^(?:switch|switch (?:personality|character|who you are)|who(?:'s| is) (?:there|in there)|show (?:me )?(?:the |your )?(?:saves|characters|personalities|list|others))$/.test(low)) { await W.show(); return "Tap one."; }
    if (/^(?:start over|start (?:this|your|the) save over|new save|wipe (?:this|your) save|forget everything)$/.test(low)) {
      const me = (await W.cast()).find(r => r.now); if (!me) return null;
      if (settings.picks === false || !window.Picks) { const yes = confirm(`Start ${me.name} over?`); if (yes) await W.startOver(me); return yes ? "Done." : "Okay."; }
      window.Picks?.show([{ label: "Start over", run: async () => { window.Picks?.hide(); await W.startOver(me); } }, { label: "Cancel", run: () => window.Picks?.hide() }], 20000);
      return `Start ${me.name} over?`;
    }
    return null;
  }); };
  voice();
  const wait = () => { if (typeof personality === "undefined" || !personality || !window.Tricks) return setTimeout(wait, 300); build(); };
  wait();
  setInterval(() => { if (btn && !W.open) W.mark(); }, 4000);          // (she can also be switched by voice, a swipe or the controller)
})();
