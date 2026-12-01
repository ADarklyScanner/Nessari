// (v2.26) His Gemini key, pasted in her settings (Brain tab on the classic page, ⋯ on the new one). The key goes
// to her server on this phone, which checks it with Google and keeps it in ~/.robot-gemini-key; the page never
// shows it again, only whether one is saved.
(() => {
  if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
  const $ = id => document.getElementById(id);
  const form = $("gkForm"), input = $("gkInput"), state = $("gkState"), clear = $("gkClear"), testB = $("gkTest"), msg = $("gkMsg");
  if (!form || !input) return;
  const say = t => { if (msg) msg.textContent = t || ""; };
  const req = (method, body) => fetch("/api/gemini-key", { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
    .then(r => r.json().catch(() => ({ error: "Her server didn't answer properly." })));
  const after = () => { try { window.refreshStatus?.(); } catch {} };
  async function show() {
    try {
      const j = await (await fetch("/api/gemini-key")).json();
      state.textContent = j.saved ? "A Gemini key is saved on this phone. Paste a new one to replace it." : j.count ? "Gemini's key comes from Termux's settings. Paste one here to use your own." : "No Gemini key yet. Paste one to turn Gemini on.";
      input.placeholder = j.saved ? "•••••••• saved" : "Paste your Gemini API key";
      if (clear) clear.hidden = !j.saved;
      if (testB) testB.hidden = !j.saved;
    } catch { state.textContent = "Her server isn't answering, so the key can't be changed right now."; }
  }
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const key = input.value.trim(); if (!key) return say("Paste the key first.");
    say("Checking it with Google…");
    const j = await req("POST", { key }).catch(() => ({ error: "Her server isn't answering." }));
    if (j.ok) input.value = "";
    say(j.said || j.error); show(); after();
  });
  if (testB) testB.addEventListener("click", async () => {         // (v2.28: the saved key, checked again, with what really went wrong)
    say("Checking it with Google…");
    const j = await req("POST", { check: true }).catch(() => ({ error: "Her server isn't answering." }));
    say(j.said || j.error); after();
  });
  if (clear) clear.addEventListener("click", async () => {
    if (!confirm("Remove the Gemini key from this phone?")) return;
    const j = await req("DELETE").catch(() => ({ error: "Her server isn't answering." }));
    say(j.said || j.error); show(); after();
  });
  show();
})();
