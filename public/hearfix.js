// Words her hearing gets wrong, put right before she reads what was said.
//
// Both ways she hears (her own whisper and the phone's speech service) write some words as other, real words:
// "use your anime voice" came through as "use your amine voice", and she then had to guess. Each entry is a whole
// word or phrase as it was heard, and what was meant. Only whole words are changed, and the first letter keeps its
// case. Add to the list when the check-up's "What was said" shows a word coming through wrong, or tell her:
// "when you hear amine, I mean anime" (kept on the phone, along with the list below; "forget the correction
// for amine" takes one back off, and "what words do you correct" reads them out).
(() => {
  "use strict";
  const FIXES = [
    ["amine", "anime"], ["amines", "anime"], ["an amine", "an anime"],            // (heard 2026-10-14: "Use your amine voice")
    ["azazael", "Azazel"], ["azazell", "Azazel"], ["azazle", "Azazel"], ["azazal", "Azazel"],    // (her pet rock's name, spelled her way)
    ["nasari", "Nessari"], ["nassari", "Nessari"], ["nesari", "Nessari"], ["nessary", "Nessari"], ["nesary", "Nessari"],
    ["nazari", "Nessari"], ["nessarie", "Nessari"], ["ness ari", "Nessari"], ["nessa ray", "Nessari"]     // (her own name, as his phone writes it: v2.17)
  ];
  const KEY = "nessari-hear-fixes";
  const store = (() => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } })();
  let mine = []; try { mine = JSON.parse(store?.getItem(KEY) || "[]").filter(x => Array.isArray(x) && x.length === 2); } catch {}
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let rules = [];
  const build = () => {
    const all = [...FIXES.filter(([w]) => !mine.some(([m]) => m.toLowerCase() === w.toLowerCase())), ...mine];
    rules = all.sort((a, b) => b[0].length - a[0].length)                  // (longer phrases first: "an amine" before "amine")
      .map(([wrong, right]) => [new RegExp(`(^|[^A-Za-z'])(${esc(wrong).replace(/ /g, "\\s+")})(?=$|[^A-Za-z'])`, "gi"), right]);
  };
  const save = () => { try { store?.setItem(KEY, JSON.stringify(mine)); } catch {} build(); };
  build();
  const keepCase = (was, now) => (/^[A-Z]/.test(was) && /^[a-z]/.test(now) ? now[0].toUpperCase() + now.slice(1) : now);
  const words = s => String(s || "").replace(/^["'\s]+|["'.,!?\s]+$/g, "").replace(/\s+/g, " ");
  const HearFix = {
    list: FIXES,
    get mine() { return mine.slice(); },
    /** One he taught her: what she heard, and what he meant. */
    add(wrong, right) {
      wrong = words(wrong); right = words(right);
      if (!wrong || !right || wrong.toLowerCase() === right.toLowerCase() || wrong.length > 40 || right.length > 40) return false;
      mine = mine.filter(([w]) => w.toLowerCase() !== wrong.toLowerCase()); mine.push([wrong, right]); save(); return true;
    },
    remove(wrong) {
      const n = mine.length; wrong = words(wrong).toLowerCase();
      mine = mine.filter(([w, r]) => w.toLowerCase() !== wrong && r.toLowerCase() !== wrong); save(); return mine.length < n;
    },
    /** What he says to teach her one, take one back, or hear them all. A sentence, or null when it isn't one of these. */
    command(text) {
      const t = String(text || "").trim();
      let m = t.match(/^(?:when|if) you hear ["']?(.+?)["']?,? (?:i|he|we) (?:mean|meant|said|say) ["']?(.+?)["']?[.!]*$/i)
        || t.match(/^you (?:heard|hear) ["']?(.+?)["']?,? (?:but )?i (?:said|meant|say|mean) ["']?(.+?)["']?[.!]*$/i);
      if (m) return HearFix.add(m[1], m[2]) ? `Got it. When I hear "${words(m[1])}", I'll take it as "${words(m[2])}".` : "I didn't catch both words. Say: when you hear this, I mean that.";
      if ((m = t.match(/^(?:forget|drop|remove|delete) (?:the |that |your )?correction (?:for|of|about) ["']?(.+?)["']?[.!]*$/i)))
        return HearFix.remove(m[1]) ? `Done. I'll hear "${words(m[1])}" as it comes again.` : `I don't have a correction you taught me for "${words(m[1])}".`;
      if (/^(?:what|which) words do you (?:correct|fix|change)\b|^(?:read|list|show) (?:me )?(?:your|the) (?:word )?corrections\b/i.test(t)) {
        const own = mine.map(([w, r]) => `"${w}" as "${r}"`);
        return own.length ? `The ones you taught me: ${own.join(", ")}. I also always hear "amine" as "anime" and fix how Azazel's name gets spelled.`
          : `None from you yet. I always hear "amine" as "anime" and fix how Azazel's name gets spelled. To teach me one, say: when you hear this, I mean that.`;
      }
      return null;
    },
    fix(text) {
      let out = String(text ?? "");
      for (const [re, right] of rules) out = out.replace(re, (_, pre, was) => pre + keepCase(was, right));
      return out;
    }
  };
  if (typeof window !== "undefined") {
    window.HearFix = HearFix;
    // (quick.js loads after this file: the command joins her quick answers once the page is up)
    addEventListener("DOMContentLoaded", () => { window.Quick?.before.push(async (text, low, raw) => HearFix.command(text) || HearFix.command(raw)); });
  }
  if (typeof globalThis !== "undefined") globalThis.HearFix = HearFix;
})();
