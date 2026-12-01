// Macro burst (v2.18): Open Camera for close-ups, its shots filed into the project's own folder.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import * as macro from "../macro.js";
import { parse } from "../hands.js";

test("what he says", () => {
  assert.deepEqual(parse("macro burst"), { act: "macro", project: "" });
  assert.deepEqual(parse("Nessari, macro burst for the pond"), { act: "macro", project: "pond" });
  assert.deepEqual(parse("start macro mode"), { act: "macro", project: "" });
  assert.equal(parse("open camera").act, "open");                       // (his Samsung Camera, as before)
});

test("only new photos and videos from Open Camera's folder count", () => {
  const list = "1700000000 /sdcard/DCIM/OpenCamera/IMG_old.jpg\n1700000100 /sdcard/DCIM/OpenCamera/IMG_1.jpg\n1700000101 /sdcard/DCIM/OpenCamera/IMG_2.dng\n1700000102 /sdcard/DCIM/OpenCamera/.pending-x.jpg\n1700000103 /sdcard/DCIM/OpenCamera/notes.txt";
  assert.deepEqual(macro.newShots(list, 1700000100), ["/sdcard/DCIM/OpenCamera/IMG_1.jpg", "/sdcard/DCIM/OpenCamera/IMG_2.dng"]);
});

test("the folder is the project's, by day", () => {
  assert.match(macro.folderFor("The Pond!", new Date(2026, 11, 1, 9)), /^\/sdcard\/Pictures\/Nessari\/the-pond\/macro-2026-12-01$/);
  assert.equal(macro.slug(""), "macro");
});

test("start opens Open Camera by name, and leaving files the shots", async () => {
  const cmds = [], told = [], scanned = [];
  let front = "net.sourceforge.opencamera";
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "macro-"));
  fs.writeFileSync(path.join(dataDir, ".macro-mode-set"), "1");
  macro.setup({
    dataDir, frontApp: async () => front, scan: async f => scanned.push(...f), log: () => {},
    busy: { needs: () => 1, until: async () => "done", tell: (t, w) => told.push(w) }, trips: { active: () => null },
    shell: async c => {
      cmds.push(c);
      if (c.startsWith("pm path")) return { out: "package:/data/app/oc/base.apk" };
      if (c === "date +%s") return { out: "1700000100\n" };
      if (c.startsWith("stat")) return { out: "1700000050 /sdcard/DCIM/OpenCamera/old.jpg\n1700000110 /sdcard/DCIM/OpenCamera/IMG_a.jpg\n1700000120 /sdcard/DCIM/OpenCamera/IMG_b.jpg" };
      return { out: "" };
    },
  });
  const said = await macro.start("pond");
  assert.match(said, /Open Camera's up for pond/);
  assert.ok(cmds.includes("am start -n net.sourceforge.opencamera/.MainActivity"));
  assert.ok(!cmds.some(c => /sec\.android\.app\.camera|galaxyraw|disable/.test(c)), "never touches his Samsung Camera or Expert RAW");
  front = "com.darkly.nessari";
  const filed = await macro.file();
  assert.match(filed, /Filed 2 shots into Pictures\/Nessari\/pond\/macro-/);
  assert.ok(cmds.some(c => c.startsWith("mv -n '/sdcard/DCIM/OpenCamera/IMG_a.jpg' '/sdcard/DCIM/OpenCamera/IMG_b.jpg' '/sdcard/Pictures/Nessari/pond/macro-")));
  assert.equal(scanned.length, 2);
  assert.equal(macro.active(), null);
  assert.match(await macro.file(), /no macro burst going on/);
});

test("no Open Camera: says where to get it", async () => {
  macro.setup({ dataDir: os.tmpdir(), shell: async () => ({ out: "" }), busy: {}, log: () => {} });
  assert.match(await macro.start(), /isn't on this phone.*F-Droid/);
});
