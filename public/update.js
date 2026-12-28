// Her Update button (v2.10), on both screens: asks her server to fetch her newest code, then loads the new page.
window.wireUpdate = (button, note) => {
  if (!button || !note) return;
  if (window.NessariApp?.solo) { button.hidden = true; return; }      // (Nessari Solo is updated by installing a newer app file)
  const say = t => { note.textContent = t; note.hidden = !t; };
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
