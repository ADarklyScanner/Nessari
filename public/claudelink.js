/* Claude and her (the page side of claude-link.js).
   Claude, from his own chat, can talk to her and get her answer back, have her say something, or ask for one of the
   remote page's actions (a trick, a sound, a mood...). The server holds those for this page; this file collects them
   (a request held open on /api/claude-link/next) and answers each one.

   What she's asked shows in Chat as "Claude: ...", and her answer is the usual answer, said out loud as always. */
(() => {
  "use strict";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = (v, n = 500) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

  // Talk to her: what she says back (every line of hers until she's done) is the answer.
  async function chat(text) {
    const t = txt(text, 800); if (!t) throw new Error("Nothing to say to her.");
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

  async function run(c) {
    const a = c.args || {};
    if (c.tool === "nessari_chat") return chat(a.text);
    if (c.tool === "nessari_say") {
      const t = txt(a.text); if (!t) throw new Error("Nothing to say.");
      transcriptLine("bot", t, { why: "Claude asked you to say this" }); await speak(t); window.lastSpokeAt = Date.now();
      return { said: t };
    }
    if (c.tool === "nessari_do") {
      if (!a.what || a.what === "list") return remoteLists();
      transcriptLine("act", `Claude: ${a.what} ${a.arg ?? ""}`);
      return { what: a.what, result: await remoteCommand({ cmd: a.what === "camera" ? "camera" : a.what, arg: a.arg }) };
    }
    throw new Error(`Her page doesn't know "${c.tool}".`);
  }

  (async function loop() {
    for (;;) {
      let cmds = [];
      try { cmds = (await api("/api/claude-link/next")).commands || []; } catch { await sleep(5000); continue; }
      for (const c of cmds) {
        let out;
        try { out = { id: c.id, ok: true, result: await run(c) }; }
        catch (e) { out = { id: c.id, ok: false, error: String(e.message || e) }; logEvent("error", { where: "claude link", detail: out.error }); }
        api("/api/claude-link/result", { method: "POST", body: JSON.stringify(out) }).catch(() => {});
      }
    }
  })();
})();
