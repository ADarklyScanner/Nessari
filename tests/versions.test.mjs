// Her version numbers agree: the changelog's newest entry, package.json, and her app's own number in its three places.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = f => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("package.json follows the changelog (v1.03 is 1.0.3)", () => {
  const v = read("CHANGELOG.md").match(/^## \S+ · v(\d+)\.(\d)(\d) ·/m);
  assert.ok(v, "no version in the changelog's newest entry");
  assert.equal(JSON.parse(read("package.json")).version, `${+v[1]}.${v[2]}.${v[3]}`);
});
test("her app's version is the same in app/version, the manifest and MainActivity", () => {
  const want = read("app/version").trim();
  assert.match(read("app/AndroidManifest.xml"), new RegExp(`android:versionName="${want.replace(".", "\\.")}"`));
  assert.match(read("app/src/com/darkly/nessari/MainActivity.java"), new RegExp(`VERSION = "${want.replace(".", "\\.")}"`));
});
test("install.sh copies every file her server imports (v1.12's car.js wasn't, and her server couldn't start)", () => {
  const copied = read("install.sh").match(/^cp -r .*"\$DEST\/"$/m)?.[0] || "";
  for (const [, f] of read("server.js").matchAll(/^import .* from "\.\/([\w-]+\.js)";$/gm))
    assert.ok(copied.includes(`"$SRC/${f}"`), `install.sh doesn't copy ${f}`);
});
