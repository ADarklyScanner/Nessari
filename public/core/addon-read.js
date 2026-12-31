/* Add-on: Reading. "Read this" takes one picture with the back camera, reads the words in it with the phone's own
   text reader (tesseract, /api/ocr), and she says what it says. The camera is open only for that moment.
   "Save that" in the next three minutes puts it in her notes. Nothing goes online. */
(() => {
  const on = () => window.Addons?.on("read");
  const ASK = () => Addons.list.find(a => a.id === "read").asks;
  let last = null;
  // one still from the back camera, as a JPEG
  async function snap() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
    catch { try { window.NessariApp?.askPerms(false, true); } catch {} throw new Error("camera"); }
    try {
      const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = stream;
      await v.play().catch(() => {});
      await new Promise(r => setTimeout(r, 900));          // (a moment for the camera to focus and set its light)
      const c = document.createElement("canvas"); c.width = v.videoWidth || 1280; c.height = v.videoHeight || 720;
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("camera")), "image/jpeg", 0.9));
    } finally { stream.getTracks().forEach(t => t.stop()); }
  }
  Quick.after.unshift(async (text, low) => {
    if (!on()) return null;
    if (ASK().test(low)) {
      let img; try { img = await snap(); } catch { return "I can't open my camera. Allow it for me, then ask again."; }
      const r = await fetch("/api/ocr", { method: "POST", headers: { "content-type": "image/jpeg" }, body: img }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (!r || !r.ok) return r && r.status === 503 ? window.NessariApp?.solo ? "My text reader isn't answering." : "My text reader isn't installed. In Termux run: pkg install tesseract" : "I couldn't read it just now.";
      const body = String(j.text || "").replace(/\s*\n\s*/g, ". ").replace(/\s+/g, " ").replace(/\.\s*\./g, ".").trim();
      if (!body) return "I can't make out any words. Hold it closer, flat, and in better light.";
      last = { text: body, at: Date.now() };
      return "It says: " + body;
    }
    if (last && Date.now() - last.at < 180000 && /^(?:save (?:that|it|this)|note (?:that|it) down|write (?:that|it) down|keep (?:that|it))$/.test(low)) {
      const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      await writeFile("notes/notes.md", `- [${day}] (read from a label) ${last.text}\n`, true); last = null;
      return "Saved to your notes.";
    }
    return null;
  });
})();
