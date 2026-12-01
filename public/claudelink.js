/* Claude and her (the page side of claude-link.js).
   Claude, from his own chat, can talk to her and get her answer back, have her say something, or ask for one of the
   remote page's actions (a trick, a sound, a mood...). The server holds those for this page; this file collects them
   (a request held open on /api/claude-link/next) and answers each one.

   Works on both her screens. On the classic one, what she's asked shows in Chat as "Claude: ...", and her answer is
   the usual answer, said out loud as always. On the new one (core), it goes in like a line of his and her answer shows
   and is read out the same way; the classic page's actions (nessari_do) are only on the classic screen. */
(() => {
  "use strict";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = (v, n = 500) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const classic = typeof transcriptLine === "function" && typeof ask === "function";
  const req = async (u, opts) => { const r = await fetch(u, opts); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };
  const note = detail => { try { if (typeof logEvent === "function") logEvent("error", { where: "claude link", detail }); } catch {} };

  // Talk to her: what she says back (every line of hers until she's done) is the answer.
  async function chatClassic(t) {
    if (typeof busy !== "undefined" && busy) throw new Error("She's in the middle of answering something else. Try again in a moment.");
    const heard = [];
    window.__claudeHears = line => { const l = txt(line, 1500); if (l) heard.push(l); };
    try {
      transcriptLine("act", "Claude: " + t);
      ask("Claude (the AI he uses on his computer) says: " + t, { shown: true });
      const start = Date.now(); let quietSince = 0;
      await sleep(600);
      while (Date.now() - start < 50000) {
        const idle = !busy && !talking;
        if (idle && (heard.length || Date.now() - start > 4000)) { if (!quietSince) quietSince = Date.now(); if (Date.now() - quietSince > 1500) break; }
        else quietSince = 0;
        await sleep(250);
      }
      if (!heard.length) return { answered: false, note: busy ? "She was still thinking when time ran out." : "She didn't say anything back." };
      return { answered: true, said: heard.join("\n") };
    } finally { window.__claudeHears = null; }
  }
  async function chatCore(t) {
    if (window.Core.busy?.()) throw new Error("She's in the middle of answering something else. Try again in a moment.");
    const r = await Promise.race([window.Core.talk("Claude (the AI he uses on his computer) says: " + t), sleep(55000).then(() => null)]);
    if (!r) return { answered: false, note: "She was still thinking when time ran out." };
    if (!r.said) return { answered: false, note: r.note || "She didn't say anything back." };
    return { answered: true, said: r.said, ...(r.note ? { note: r.note } : {}) };
  }
  async function chat(text) {
    const t = txt(text, 800); if (!t) throw new Error("Nothing to say to her.");
    if (classic) return chatClassic(t);
    if (window.Core?.talk) return chatCore(t);
    throw new Error("Her screen isn't ready yet.");
  }

  async function run(c) {
    const a = c.args || {};
    if (c.tool === "nessari_chat") return chat(a.text);
    if (c.tool === "nessari_say") {
      const t = txt(a.text); if (!t) throw new Error("Nothing to say.");
      if (classic) { transcriptLine("bot", t, { why: "Claude asked you to say this" }); await speak(t); window.lastSpokeAt = Date.now(); }
      else if (window.Core?.speak) await window.Core.speak(t);
      else throw new Error("Her screen isn't ready yet.");
      return { said: t };
    }
    if (c.tool === "nessari_do") {
      if (!classic || typeof remoteCommand !== "function") throw new Error("That's only on her classic screen; she's on the new one. Talk to her (nessari_chat) instead.");
      if (!a.what || a.what === "list") return remoteLists();
      transcriptLine("act", `Claude: ${a.what} ${a.arg ?? ""}`);
      return { what: a.what, result: await remoteCommand({ cmd: a.what === "camera" ? "camera" : a.what, arg: a.arg }) };
    }
    throw new Error(`Her page doesn't know "${c.tool}".`);
  }

  (async function loop() {
    for (;;) {
      let cmds = []; const asked = Date.now();
      try { cmds = (await req("/api/claude-link/next")).commands || []; } catch { await sleep(5000); continue; }
      if (!cmds.length && Date.now() - asked < 1000) await sleep(3000);       // (a server that answers at once instead of holding on)
      for (const c of cmds) {
        let out;
        try { out = { id: c.id, ok: true, result: await run(c) }; }
        catch (e) { out = { id: c.id, ok: false, error: String(e.message || e) }; note(out.error); }
        req("/api/claude-link/result", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(out) }).catch(() => {});
      }
    }
  })();
})();
