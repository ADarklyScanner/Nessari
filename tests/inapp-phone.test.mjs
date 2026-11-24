// v2.06 the way her phone runs her, on a computer: her app (the real ServerHost.java, running node from its library
// folder) and Termux (robot-hand.js, termux-helper.js), with a stand-in brain. Then Android "closes Termux" in the
// middle of a conversation (the v2.05 screenshot: "She lost touch with her brain"), and later kills her server.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import { spawn, execFileSync, spawnSync } from "node:child_process";
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const noJava = spawnSync("javac", ["-version"]).status !== 0;
test("her server lives in her app: handed over by Termux, and still answering after Termux is closed", { skip: noJava && "no Java here to run her app's half", timeout: 240000 }, async () => {
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T = fs.mkdtempSync(path.join(os.tmpdir(), "phone-")), TH = path.join(T, "termux"), TR = path.join(TH, "robot"), TD = path.join(TR, "data");
const say = () => {};
const check = (ok, what) => assert.ok(ok, what);
const PORT = 41000 + Math.floor(Math.random() * 8000), DOOR = PORT + 1, HELP = PORT + 2;

// stand-in brain
const readAll = req => new Promise(r => { const b = []; req.on("data", c => b.push(c)); req.on("end", () => r(Buffer.concat(b).toString())); });
let asked = 0;
const brain = http.createServer(async (req, res) => { const body = await readAll(req);
  if (req.url === "/health") return res.end('{"status":"ok"}');
  if (req.url.startsWith("/props")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ n_ctx: 4096, default_generation_settings: { n_ctx: 4096 } })); }
  if (!req.url.startsWith("/v1/chat/completions")) return res.end("{}");
  const j = JSON.parse(body); asked++;
  const ans = "Sounds like a rough week. Amazon will get to it.";
  if (!j.stream) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: ans } }] })); }
  res.setHeader("content-type", "text/event-stream");
  for (const w of ans.split(/(?<= )/)) { res.write("data: " + JSON.stringify({ choices: [{ delta: { content: w } }] }) + "\n\n"); await sleep(30); }
  res.write("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n"); res.end("data: [DONE]\n\n"); });
await new Promise(r => brain.listen(0, "127.0.0.1", r));

// Termux: ~/robot as install.sh lays it out
fs.mkdirSync(path.join(TD, "logs"), { recursive: true });
for (const f of fs.readdirSync(REPO)) if (/\.(js|json|py|md)$/.test(f) && f !== "package-lock.json") fs.copyFileSync(path.join(REPO, f), path.join(TR, f));
for (const d of ["public", "library"]) fs.cpSync(path.join(REPO, d), path.join(TR, d), { recursive: true });
for (const f of fs.readdirSync(path.join(REPO, "scripts"))) fs.copyFileSync(path.join(REPO, "scripts", f), path.join(TR, f));
for (const f of ["body.json", "persona.md", "memory.md"]) fs.copyFileSync(path.join(REPO, "data", f), path.join(TD, f));
fs.writeFileSync(path.join(TD, "config.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(REPO, "data/config.json"), "utf8")), localUrl: `http://127.0.0.1:${brain.address().port}`, whisperUrl: "http://127.0.0.1:9" }, null, 2));
fs.writeFileSync(path.join(TD, "settings.json"), JSON.stringify({ brain: "local", _at: 1 }));
fs.mkdirSync(path.join(TH, "models"), { recursive: true });
const tenv = { ...process.env, HOME: TH, NESSARI_HOST_PORT: String(DOOR), NESSARI_HELPER_PORT: String(HELP) }; delete tenv.ANTHROPIC_API_KEY; delete tenv.GEMINI_API_KEY;

// her app: files, cache, and the library folder robot-app made
const A = path.join(T, "app"), files = path.join(A, "files"), cache = path.join(A, "cache");
fs.mkdirSync(path.join(files, "brain", "models"), { recursive: true }); fs.mkdirSync(cache, { recursive: true });
fs.writeFileSync(path.join(files, "brain", "models", "brain.gguf"), "x");
const PACK = path.join(A, "lib"); fs.mkdirSync(PACK);
fs.symlinkSync(process.execPath, path.join(PACK, "libnode.so"));          // (on the phone: Termux's node, packed by robot-app)
const { codeList } = await import("../apphost.js");
execFileSync("python3", ["-c", "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)\nfor r in sys.argv[3:]: z.write(sys.argv[2]+'/'+r, r)\nz.close()", path.join(PACK, "libnessari-code.so"), REPO, ...codeList(REPO).map(f => f.rel)]);
const cls = path.join(T, "classes"); fs.mkdirSync(cls);
fs.writeFileSync(path.join(T, "Run.java"), `public class Run { public static void main(String[] a) throws Exception { com.darkly.nessari.ServerHost.start(new java.io.File(a[0]), new java.io.File(a[1]), a[2]); Thread.sleep(Long.MAX_VALUE); } }`);
execFileSync("javac", ["-nowarn", "-d", cls, path.join(REPO, "app/src/com/darkly/nessari/ServerHost.java"), path.join(REPO, "app/src/com/darkly/nessari/BrainHost.java"), path.join(T, "Run.java")], { stdio: "ignore" });
const aenv = { ...process.env, PORT: String(PORT), NESSARI_HOST_PORT: String(DOOR), NESSARI_HELPER_PORT: String(HELP) }; delete aenv.ANTHROPIC_API_KEY; delete aenv.GEMINI_API_KEY;
const app = spawn("java", ["-cp", cls, "Run", files, cache, PACK], { env: aenv, stdio: "ignore" });
const up = async (port, p = "/") => { try { await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(250); } return false; };
const status = async () => { try { return await (await fetch(`http://127.0.0.1:${PORT}/api/status`, { signal: AbortSignal.timeout(3000) })).json(); } catch { return null; } };
const talk = async text => { const r = await fetch(`http://127.0.0.1:${PORT}/api/core/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, side: false }), signal: AbortSignal.timeout(60000) }); return (await r.text()); };
const hand = (...a) => { try { return execFileSync("node", [path.join(TR, "robot-hand.js"), ...a], { env: tenv, encoding: "utf8" }); } catch (e) { return "EXIT " + e.status + " " + e.stdout; } };
let helper = null;
try {
  say("her app starts (no Termux handover yet)");
  check(await until(() => up(DOOR, "/api/host/manifest"), 20000), "her app opens its door for Termux");
  check(!(await up(PORT)), "and her server isn't answering for her yet (not handed over)");
  const unpacked = path.join(files, "her", "robot", "apphost.js");
  check(fs.existsSync(unpacked), "her code was unpacked from her app");
  check(fs.lstatSync(path.join(files, "her", "models", "brain.gguf")).isSymbolicLink(), "her app's brain model is linked where her server looks");

  say("robot: Termux's helper, then the handover");
  helper = spawn("node", [path.join(TR, "termux-helper.js")], { env: tenv, stdio: "ignore" });
  check(await until(() => up(HELP, "/status"), 5000), "Termux's helper answers");
  fs.writeFileSync(path.join(TD, "memory.md"), fs.readFileSync(path.join(TD, "memory.md"), "utf8") + "\n- Darkly is waiting on a background check from Amazon.\n");
  hand("snapshot"); hand("push", "--live");
  check(await until(async () => (await status())?.host === "app", 20000), "her server answers from inside her app");
  check(fs.readFileSync(path.join(files, "her/robot/data/memory.md"), "utf8").includes("background check from Amazon"), "her memory came over from Termux");

  say("talking to her");
  const a1 = await talk("Uber went to crap and left is slow and Amazon is taking forever on their background check");
  check(/rough week/.test(a1), "she answers: " + JSON.stringify(a1.slice(-120)));

  say("Android closes Termux (helper and all)");
  helper.kill("SIGKILL"); helper = null; await sleep(300);
  const a2 = await talk("Are you still there?");
  check(/rough week/.test(a2) && !/lost touch/.test(a2), "she still answers with Termux gone: " + JSON.stringify(a2.slice(-120)));
  check((await status())?.host === "app", "her server is still up");

  say("her server itself is killed inside her app");
  const pid = +fs.readFileSync(path.join(files, "her/server.pid"), "utf8");
  process.kill(pid, "SIGKILL");
  check(await until(async () => (await status())?.host === "app", 15000), "her app started her server again by itself");
  const a3 = await talk("Hello again");
  check(/rough week/.test(a3), "and she answers");

  say("robot-doctor / robot-send: her files back to Termux");
  hand("snapshot");
  const appLog = path.join(TD, "logs", "server-app.log");
  check(fs.existsSync(appLog), "her app's server log is in Termux for robot-send");
  check(/Hello again/.test(fs.readFileSync(path.join(TD, "core", "chat.json"), "utf8")), "what was said in her app is in Termux's copy of her chat");

  say("robot-stop");
  hand("stop");
  check(await until(async () => !(await up(PORT)), 10000), "her server stops");
  check(await until(() => up(DOOR, "/api/host/manifest"), 5000), "her app's door stays open for the next robot");
  hand("push", "--live");
  check(await until(async () => (await status())?.host === "app", 20000), "robot brings her back inside her app");
} finally {
  try { helper?.kill(); } catch {}
  app.kill("SIGKILL");
  try { process.kill(+fs.readFileSync(path.join(files, "her/server.pid"), "utf8"), "SIGKILL"); } catch {}
  brain.close();
}
});
