#!/data/data/com.termux/files/usr/bin/bash
# robot-measure: one look at how she's really doing on this phone, the numbers the v2.0 rebuild is judged by.
#   - how long from "hello" to her first word, timed live now, plus the last answers she gave (both Nessaris)
#   - how much memory the phone has free
#   - how many times she restarted in the last day (Android closing her is the usual reason)
#   - whether her phone controls are paired, so robot-dedicate can stop Android closing her
# Takes under two minutes. Nothing is changed. The result is kept in data/logs/measure.log and sent with robot-send.
#   robot-measure          measure and send
#   robot-measure --here   measure only, keep it on the phone
DIR="$HOME/robot"; D="$DIR/data"; LOG="$D/logs/robot-log.jsonl"; OUT="$D/logs/measure.log"; URL="http://127.0.0.1:3000"
mkdir -p "$D/logs"
timeout 60 node "$DIR/robot-hand.js" snapshot >/dev/null 2>&1      # (her server inside her app writes her log there: its newest copy first)
{
echo "== How Nessari is doing: $(date '+%Y-%m-%d %H:%M') =="

# --- memory ---
node -e '
const m = Object.fromEntries(require("fs").readFileSync("/proc/meminfo","utf8").split("\n").map(l => l.split(/:\s+/)).filter(a => a[1]).map(([k,v]) => [k, parseInt(v)]));
const gb = k => (m[k] / 1048576).toFixed(1);
console.log(`Memory: ${gb("MemAvailable")} GB free of ${gb("MemTotal")} GB` + (m.SwapTotal ? ` (swap ${gb("SwapFree")} of ${gb("SwapTotal")} GB free)` : ""));
' 2>/dev/null || echo "Memory: couldn't read it"

# --- restarts, and her last first-word times, from her own log ---
node -e '
const fs = require("fs"), [file] = process.argv.slice(1);
let lines = []; try { lines = fs.readFileSync(file, "utf8").trim().split("\n"); } catch {}
const day = Date.now() - 864e5, rows = [];
for (const l of lines.slice(-20000)) { try { const j = JSON.parse(l); if (Date.parse(j.t) > day) rows.push(j); } catch {} }
const boots = rows.filter(r => r.kind === "boot" && r.port);
console.log(`Restarts in the last day: ${boots.length}` + (boots.length > 3 ? "  (more than a few: Android is probably closing her; robot-dedicate stops that)" : ""));
const speed = rows.filter(r => r.kind === "speed" && r.firstMs > 0);
if (!speed.length) console.log("No timed answers in the last day yet.");
for (const where of ["classic", "core", "core side chat"]) {
  const s = speed.filter(r => r.where === where).map(r => r.firstMs).sort((a, b) => a - b);
  if (!s.length) continue;
  const mid = s[Math.floor(s.length / 2)], name = where === "classic" ? "Classic Nessari" : where === "core" ? "New Nessari" : "New Nessari, side chat";
  console.log(`${name}: first word after ${(mid / 1000).toFixed(1)} s on a typical answer (fastest ${(s[0] / 1000).toFixed(1)} s, slowest ${(s[s.length - 1] / 1000).toFixed(1)} s, ${s.length} answers)`);
}
const errs = rows.filter(r => r.kind === "error").length;
if (errs) console.log(`Problems logged in the last day: ${errs}`);
' "$LOG"

# --- a live hello, timed (a side chat, so it isn't remembered) ---
if curl -s -m 3 "$URL/api/status" >/dev/null 2>&1; then
  echo "Saying hello to her now (a side chat, not remembered)..."
  node -e '
(async () => {
  const t0 = Date.now(); let first = 0, text = "", err = "";
  try {
    const r = await fetch(process.argv[1] + "/api/core/say", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Hello", side: true }), signal: AbortSignal.timeout(150000) });
    const dec = new TextDecoder(); let buf = "";
    for await (const c of r.body) { buf += dec.decode(c, { stream: true }); let i;
      while ((i = buf.indexOf("\n\n")) >= 0) { const l = buf.slice(0, i).replace(/^data:\s?/, ""); buf = buf.slice(i + 2);
        try { const e = JSON.parse(l); if (e.w && !first && e.w.trim()) first = Date.now(); if (e.done) { text = e.text || ""; err = e.error || ""; } } catch {} } }
  } catch (e) { err = e.message; }
  if (first) console.log(`Hello to first word, live: ${((first - t0) / 1000).toFixed(1)} s; whole answer ${((Date.now() - t0) / 1000).toFixed(1)} s. She said: "${text.slice(0, 160)}"`);
  else console.log("Hello to first word, live: no answer (" + (err || "nothing came back") + ")");
})();
' "$URL"
else
  echo "Hello to first word, live: her server isn't running (start her with: robot)"
fi

# --- can robot-dedicate keep Android from closing her? ---
if [ -n "$(node "$DIR/adb-find.js" 2>/dev/null)" ]; then echo "Phone controls: paired, so robot-dedicate can keep Android from closing her."
else echo "Phone controls: not paired. Run robot-dedicate once (it asks for one pairing code from Wireless debugging), so Android stops closing her."; fi
} 2>&1 | tee "$OUT"

[ "$1" = "--here" ] || bash "$DIR/robot-send.sh" "$OUT"
