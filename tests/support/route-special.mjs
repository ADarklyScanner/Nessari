// Routes the table doesn't ask in the usual way, and why. Each has its own test in routes.test.mjs.
export const SPECIAL = new Set([
  "/api/update",        // would run her real updater on this very folder: asked only without the right header (415) and with a fake helper
  "/api/host/stop",     // stops the brain host
  "/api/car/video",     // her car's live picture: stays open
  "/api/darkly/next",   // held open until Darkly Agent asks for something
  "/api/local-stream",  // her words arriving a few at a time
]);
// Answers that stay open on purpose: asked for a moment, then left.
export const OPEN = new Set(["/api/remote/rtc", "/api/music/file"]);

// The ways her one server runs: on its own (Termux, a computer), as the Nessari Solo app, and as the app that hands work to Termux.
export const MODES = { plain: {}, solo: { NESSARI_SOLO: "1" }, app: { NESSARI_HOST: "app" } };
