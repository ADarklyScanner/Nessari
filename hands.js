// Hands-free (v2.14): what he says to "Ask Nessari" from any screen, worked out here and done by her app.
//
// Her app (2.3, Listen.java) hears one command over whatever app is in front (the phone's own recognizer, on the
// phone when it can be), sends the words here, and does what comes back: the flashlight, the volume, the battery,
// the time, opening an app, calling back his last missed call (only after his yes, every time). The phone's
// switches (Wi-Fi, battery saver, do not disturb...) and closing what's in the background are done here, through
// her phone controls (phone.js). Anything else goes to her: she comes up and answers it the usual way.
const SWITCH = "(?:the |my )?(wi-?fi|wi fi|bluetooth|mobile data|cellular data|data|airplane mode|flight mode|location|gps|dark mode|dark theme|night mode|do not disturb|dnd|battery saver|power saving(?: mode)?|auto[- ]?rotate|auto rotation|screen rotation|rotation)";
const LIGHT = "(?:the )?(?:flash ?light|torch|flash)";

import "./public/namehear.js";                      // (her name however the recognizer wrote it: "Nasari", "Necessary", ...)
const NameHear = globalThis.NameHear;
let hears = () => ({});                             // her name and the spellings he taught her (personality.json)
export function setup({ name } = {}) { if (typeof name === "function") hears = name; }

export function clean(text) {
  let said = String(text || "");
  try { said = NameHear.strip(said, hears() || {}); } catch {}
  return said.toLowerCase().replace(/[.!?,]+$/g, "").replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:hey|ok|okay|hi) )?nessari[, ]*/, "")
    .replace(/^(?:(?:please|can you|could you|would you|will you|just|go ahead and)[, ]+)+/, "")
    .replace(/[, ]+(?:please|for me|now|right now)$/g, "").trim();
}

/** What he said, as something her app can do. act "her": not one of these; she answers it herself. */
export function parse(text) {
  const s = clean(text);
  let m;
  if (!s) return { act: "none" };
  if ((m = s.match(new RegExp(`^(?:turn|switch|put) (on|off) ${LIGHT}$`))) || (m = s.match(new RegExp(`^(?:turn |switch )?${LIGHT} (on|off)$`))))
    return { act: "torch", on: m[1] === "on" };
  if (new RegExp(`^(?:toggle )?${LIGHT}$|^lights?$`).test(s)) return { act: "torch", on: null };
  if (/^(?:(?:turn|put) (?:the )?(?:volume|sound) up|volume up|louder|(?:turn it|make it) louder)$/.test(s)) return { act: "volume", dir: "up" };
  if (/^(?:(?:turn|put) (?:the )?(?:volume|sound) down|volume down|quieter|softer|(?:turn it|make it) (?:quieter|softer))$/.test(s)) return { act: "volume", dir: "down" };
  if (/^(?:mute|silence)(?: (?:the|my))?(?: phone| sound| volume| media)?$/.test(s)) return { act: "volume", dir: "mute" };
  if (/^unmute(?: (?:the|my))?(?: phone| sound| volume| media)?$/.test(s)) return { act: "volume", dir: "unmute" };
  if (/^(?:how much )?battery(?: level| left| percentage)?$|^how(?:'s| is| much is) (?:my |the )?battery(?: left)?$|^what(?:'s| is) (?:my |the )?battery(?: at| level)?$/.test(s)) return { act: "battery" };
  if (/^(?:what time is it|what(?:'s| is) the time|time)$/.test(s)) return { act: "time" };
  if (/^(?:go )?(?:home|to (?:the )?home screen)$|^go to (?:the )?home screen$/.test(s)) return { act: "home" };
  if (/^(?:who (?:called|was that|just called)(?: me)?|who(?:'s| is| was) my (?:last )?missed call)$/.test(s)) return { act: "missed_who" };
  if (/^(?:call|ring|phone|return)(?: back)? (?:my |the |that )?(?:last )?missed call(?: back)?$|^call (?:them|whoever (?:just )?called(?: me)?|back whoever (?:just )?called(?: me)?) back$|^call back (?:them|whoever (?:just )?called(?: me)?)$|^call (?:them|that number) back$/.test(s))
    return { act: "call_missed" };
  if (/^(?:redial|call (?:the )?last number(?: again)?|call (?:them|that number) again)$/.test(s)) return { act: "call_last" };
  if ((m = s.match(new RegExp(`^(?:turn|switch|put) (on|off) ${SWITCH}$`)))) return { act: "switch", what: m[2], to: m[1] };
  if ((m = s.match(new RegExp(`^(?:turn |switch |put )?${SWITCH} (on|off)$`)))) return { act: "switch", what: m[1], to: m[2] };
  if ((m = s.match(new RegExp(`^(enable|disable) ${SWITCH}$`)))) return { act: "switch", what: m[2], to: m[1] === "enable" ? "on" : "off" };
  if (/^(?:close|kill|clear|shut)(?: down| off)? (?:all |every |the |my |other |background |open |running )*(?:apps?|recents|recent apps)(?: in the background)?$|^(?:close|kill) everything$|^free up (?:some )?(?:ram|memory)$/.test(s)) return { act: "close_apps" };
  // macro burst (v2.18): Open Camera for close-ups, its shots filed into the project's folder (macro.js)
  if ((m = s.match(/^(?:start |open |do )?(?:a )?macro(?: burst| mode| shots?| photos?| session)(?: (?:for|on|into|of) (?:the |my )?(.{2,40}))?$/))) return { act: "macro", project: m[1] || "" };
  if ((m = s.match(/^(?:open|launch|bring up) (?:the |my )?(.{2,40}?)(?: app)?$/))) return { act: "open", app: m[1], text: String(text || "").trim() };   // (no app by that name: her app hands it to her)
  return { act: "her", text: String(text || "").trim() };
}

const said = r => { const t = String(r || ""); return /^FAILED: /.test(t) ? t.replace(/^FAILED: /, "").replace(/^./, c => c.toUpperCase()) : t || "Done."; };

/** POST /api/hands {text}: what her app should do, with the switches already done here. */
export async function handle(p, req, res, { send, readBody, direct, macro }) {
  if (p !== "/api/hands" || req.method !== "POST") return false;
  const b = await readBody(req, 8192);
  const a = parse(b.text);
  try {
    if (a.act === "switch") return send(res, 200, { act: "said", said: said(await direct("set", { what: a.what, to: a.to })), did: a });
    if (a.act === "close_apps") return send(res, 200, { act: "said", said: said(await direct("close_apps", {})), did: a });
    if (a.act === "macro" && macro) return send(res, 200, { act: "said", said: await macro({ project: a.project }), did: a });
  } catch (e) { return send(res, 200, { act: "said", said: "I couldn't reach my phone controls: " + e.message }); }
  return send(res, 200, a);
}
