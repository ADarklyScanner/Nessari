// Words her hearing gets wrong, put right before she reads what was said.
//
// Both ways she hears (her own whisper and the phone's speech service) write some words as other, real words:
// "use your anime voice" came through as "use your amine voice", and she then had to guess. Each entry is a whole
// word or phrase as it was heard, and what was meant. Only whole words are changed, and the first letter keeps its
// case. Add to the list when the check-up's "What was said" shows a word coming through wrong.
(() => {
  "use strict";
  const FIXES = [
    ["amine", "anime"], ["amines", "anime"], ["an amine", "an anime"],            // (heard 2026-10-14: "Use your amine voice")
    ["azazael", "Azazel"], ["azazell", "Azazel"], ["azazle", "Azazel"], ["azazal", "Azazel"]     // (her pet rock's name, spelled her way)
  ];
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = FIXES.sort((a, b) => b[0].length - a[0].length)            // (longer phrases first: "an amine" before "amine")
    .map(([wrong, right]) => [new RegExp(`(^|[^A-Za-z'])(${esc(wrong).replace(/ /g, "\\s+")})(?=$|[^A-Za-z'])`, "gi"), right]);
  const keepCase = (was, now) => (/^[A-Z]/.test(was) && /^[a-z]/.test(now) ? now[0].toUpperCase() + now.slice(1) : now);
  const HearFix = {
    list: FIXES,
    fix(text) {
      let out = String(text ?? "");
      for (const [re, right] of rules) out = out.replace(re, (_, pre, was) => pre + keepCase(was, right));
      return out;
    }
  };
  if (typeof window !== "undefined") window.HearFix = HearFix;
  if (typeof globalThis !== "undefined") globalThis.HearFix = HearFix;
})();
