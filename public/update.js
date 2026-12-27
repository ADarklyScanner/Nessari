// Her Update button (v2.10), on both screens: asks her server to fetch her newest code, then loads the new page.
window.wireUpdate = (button, note) => {
  if (!button || !note) return;
  const say = t => { note.textContent = t; note.hidden = !t; };
  const boot = async () => (await (await fetch("/api/status")).json()).boot;
  button.onclick = async () => {
    button.disabled = true;
    try {
      say("Checking for a newer me…");
      const before = await boot();
      const r = await fetch("/api/update", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = await r.json();
      if (j.state === "current") return say("I'm already up to date.");
      if (j.state === "offline") return say("I couldn't reach GitHub. Is the internet on?");
      if (j.state !== "updating") return say(j.error || "The update didn't start.");
      say("Updating. I'll come back by myself in a minute or two.");
      for (const until = Date.now() + 6 * 60000; Date.now() < until;) {
        await new Promise(done => setTimeout(done, 3000));
        const now = await boot().catch(() => null);
        if (now && now !== before) return location.reload();
      }
      say("This is taking too long. Open Termux and type: robot-update");
    } catch (e) { say("Couldn't update (" + e.message + ")."); }
    finally { button.disabled = false; }
  };
};
