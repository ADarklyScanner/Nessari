// Darkly's other phone thinking for her (friend.js): where she looks for it, and how she knows it's a brain.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { wifiAddrs, candidates, knock } from "../friend.js";

test("her own Wi-Fi addresses, not the toy car's", () => {
  const ifaces = { lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }], wlan0: [{ family: "IPv4", address: "192.168.183.40", internal: false }],
    rmnet0: [{ family: "IPv4", address: "10.20.30.40", internal: false }], wlan1: [{ family: "IPv4", address: "172.16.11.100", internal: false }] };
  assert.deepEqual(wifiAddrs(ifaces), ["192.168.183.40"]);
});
test("she looks at the gateway first, then where she found it last, then .1 and the old hotspot address", () => {
  assert.deepEqual(candidates(["192.168.183.40"], "192.168.183.95", "10.0.0.7"), ["192.168.183.95", "10.0.0.7", "192.168.183.1", "192.168.43.1"]);
  assert.deepEqual(candidates(["192.168.43.12"]), ["192.168.43.1"]);
  assert.deepEqual(candidates(["192.168.43.1"], "", ""), [], "never herself");
});

test("a llama-server is a brain; a router's page on the same port isn't", async t => {
  // knock() always uses port 8080; these check what it makes of the answers, on a stand-in at that port if it's free
  const s = await new Promise(res => { const x = http.createServer((q, r) => { const routes = { "/health": { status: "ok" }, "/v1/models": { data: [{ id: "/sdcard/models/Aion-RP-Llama-3.1-8B.Q4_K_M.gguf" }] }, "/props": { default_generation_settings: { n_ctx: 8192 } } }; const b = routes[q.url]; if (!b) { r.writeHead(404); return r.end(); } r.writeHead(200); r.end(JSON.stringify(b)); }); x.on("error", () => res(null)); x.listen(8080, "127.0.0.1", () => res(x)); });
  if (!s) return t.skip("port 8080 is busy here");
  try {
    assert.deepEqual(await knock("127.0.0.1"), { url: "http://127.0.0.1:8080", model: "Aion-RP-Llama-3.1-8B.Q4_K_M.gguf", nctx: 8192 });
  } finally { s.close(); }
  const router = await new Promise(res => { const x = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end("<html>Router login</html>"); }); x.on("error", () => res(null)); x.listen(8080, "127.0.0.1", () => res(x)); });
  if (!router) return;
  try { assert.equal(await knock("127.0.0.1"), null); } finally { router.close(); }
});
test("nobody there: no brain, quickly", async () => {
  const t0 = Date.now();
  assert.equal(await knock("127.0.0.9", 800), null);
  assert.ok(Date.now() - t0 < 3000);
});
