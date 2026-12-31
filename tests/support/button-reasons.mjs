// What the button sweep (tests/buttons.test.mjs) is allowed to find, and why. Anything not written here fails the test.

// Controls the sweep leaves alone because something else tests them properly: they reload or switch her whole page.
export const SKIPPED_IN_SWEEP = ["btnTryCore", "btnDefaults"];   // buttons.test.mjs: "Try the new Nessari…", "Put settings back…"

// The only server errors her own page may get back when nothing from the phone is attached (each is a 5xx on purpose
// when there's no Termux, no voice engine or no internet).
export const OFF_PHONE_5XX = [["/api/say", 503], ["/api/web/read", 502], ["/api/web/reddit", 502], ["/api/weather/place", 502], ["/api/news", 502]];

// Controls that, operated every way the sweep can, show nothing: [pattern on "<screen> | <tag>#<id>…", why, where it's really tested]
export const NO_EFFECT = [
  [/^\(face\) \| button#stopBtn/, "STOP is only on screen when she has a body to stop; the sweep has none", "STOP flow test (shows it with a body)"],
  [/^talk \| button#sideClear/, "clears a side chat that's empty here", "the new page's side chat flow test"],
  [/^tricks \| input#trTorch/, "switches the phone's torch, which isn't here", "phone only"],
  [/^voice \| select#setRecognizer/, "no speech services here to choose between", "phone only"],
  [/^brain \| select#brainModel/, "no brain files here to choose between", "phone only"],
  [/^phone \| button#btnAppSettings/, "opens Android's own settings", "phone only"],
  [/^\(face\) \| button:submit/, "Send with nothing typed does nothing, on purpose", "typing to her (flow test)"],
  [/^talk \| button#picBtn/, "opens the phone's picture chooser, which the sweep can't see into", "file chooser opened: operated by hand on the phone"],
  [/^talk \| button:submit/, "Send with nothing typed does nothing, on purpose", "typing to her (flow test)"],
  [/^phone \| button#btnPlace/, "needs the phone's location, which isn't here", "phone only"],
  [/^\/core\/index\.html \| canvas#face/, "her face is a picture, not a control", "drawn on the new page"],
  [/^\/core\/index\.html \| p#hers/, "a line of text that can be tapped to select it", "the new page (flow test)"],
  [/^\/remote\.html \| input#pin/, "typing a PIN does nothing until Connect", "remote PIN flow test"],
  [/^\/tags\.html \| input#from/, "a box on the sheet; Print uses it", "tags page"],
  [/^\/tags\.html \| button:submit/, "Print opens the phone's print screen", "phone only"],
];

// Controls that can't be re-found after the first action because their screen changes under them.
export const NOT_OPERATED = [
  [/^voice \| select#setRecognizer/, "a choice with no choices here (the phone's speech services), so there's nothing to pick", "phone only"],
  [/^brain \| select#brainModel/, "a choice with no choices here (brain files on the phone), so there's nothing to pick", "phone only"],
  [/^\(face\) \| button#stopBtn/, "STOP closes the panel and moves to the face", "STOP flow test"],
];
