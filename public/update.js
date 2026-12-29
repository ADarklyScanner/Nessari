// Her Update button (v2.10), on both screens: asks her server to fetch her newest code, then loads the new page.
window.wireUpdate = (button, note) => {
  if (!button || !note) return;
  const say = t => { note.textContent = t; note.hidden = !t; };
  const solo = !!window.NessariApp?.solo;
  const newer = (a, b) => { const x = String(a).split("."), y = String(b).split("."); for (let i = 0; i < 3; i++) if (+(x[i] || 0) !== +(y[i] || 0)) return +(x[i] || 0) > +(y[i] || 0); return false; };
  // Is there a newer one on GitHub? Nessari Solo is updated by installing a newer app file, so it's the newest
  // released file that counts; the Termux one updates itself, so it's the newest code. null: couldn't look.
  async function look() {
    try {
      if (solo) {
        // (the one released last is the newest: GitHub's list isn't in that order, and numbers like 1.10 and 1.1.01 don't sort)
        const list = await (await fetch("https://api.github.com/repos/ADarklyScanner/Nessari/releases?per_page=100")).json();
        const rel = list.filter(r => r.tag_name?.startsWith("solo-v")).sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)))[0]; if (!rel) return null;
        const v = rel.tag_name.slice(6), file = rel.assets?.find(a => a.name.endsWith(".apk"));
        return { v, fresh: v !== window.NessariApp.soloVersion(), url: file?.browser_download_url || rel.html_url };
      }
      const there = (await (await fetch("https://raw.githubusercontent.com/ADarklyScanner/Nessari/main/package.json", { cache: "no-store" })).json()).version;
      const here = (await (await fetch("/api/status")).json()).version;
      return { v: there, fresh: !!here && newer(there, here) };
    } catch { return null; }
  }
  const offer = found => {                                               // (Solo: a link to the app file itself)
    say(`Version ${found.v} is out. Tap below, then open the file to install it over this one. `);
    const a = document.createElement("a"); a.href = found.url; a.textContent = "Download it"; a.style.color = "inherit"; note.append(a);
  };
  window.checkForUpdate = async () => { const found = await look(); if (found?.fresh) { button.textContent = "Update available"; if (solo) offer(found); } return found; };
  const boot = async () => (await (await fetch("/api/status")).json()).boot;
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const ask = async () => (await fetch("/api/update", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
  // Termux does the updating. If Android has closed it, her app starts it (the same as "Wake her up") and asks again.
  const askWaking = async () => {
    let j = await ask().catch(() => null);
    if (j && !j.asleep) return j;
    if (!window.NessariApp?.startHer) return j || { error: "Open Termux and type: robot" };
    say("Waking Termux first…");
    window.NessariApp.startHer();
    for (let i = 0; i < 10 && (!j || j.asleep); i++) { await wait(6000); j = await ask().catch(() => j); }
    return j && !j.asleep ? j : { error: "Termux didn't wake. Open it, type: robot, then press Update again." };
  };
  button.onclick = async () => {
    if (solo) {
      button.disabled = true; say("Looking…");
      const found = await look(); button.disabled = false;
      return !found ? say("I couldn't reach GitHub. Is the internet on?") : found.fresh ? offer(found) : say("This is the newest one.");
    }
    button.disabled = true;
    try {
      say("Checking for a newer me…");
      const before = await boot().catch(() => null);      // (none: her server was closed along with Termux)
      const j = await askWaking();
      if (j.state === "current") return say("I'm already up to date.");
      if (j.state === "offline") return say("I couldn't reach GitHub. Is the internet on?");
      if (j.state !== "updating") return say(j.error || "The update didn't start.");
      say("Updating. I'll come back by myself in a minute or two.");
      for (const until = Date.now() + 6 * 60000; Date.now() < until;) {
        await wait(3000);
        const now = await boot().catch(() => null);
        if (now && now !== before) return location.reload();
      }
      say("This is taking too long. Open Termux and type: robot-update");
    } catch (e) { say("Couldn't update (" + e.message + ")."); }
    finally { button.disabled = false; }
  };
};
