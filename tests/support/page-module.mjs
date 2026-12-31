// Loads one of her page scripts (public/*.js) under Node with a clock you control, so date and time logic can be
// asked about any day, including days that don't exist or that the clocks skip. Everything else a page would have
// (the screen, storage, the network) is a stand-in that does nothing; set TZ before the first Date is made.
import fs from "node:fs";
import vm from "node:vm";
import { ROOT } from "./inventory.mjs";
import path from "node:path";

export function loadPageModule(file, { now = Date.now(), globals = {} } = {}) {
  let clock = typeof now === "number" ? now : new Date(now).getTime();
  class Clocked extends Date {
    constructor(...a) { if (a.length === 0) super(clock); else super(...a); }
    static now() { return clock; }
  }
  const store = new Map();
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : any), apply: () => any, construct: () => any });
  const win = { document: { hidden: false, addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => any, body: any },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    fetch: async () => ({ ok: false, status: 404, json: async () => null, text: async () => "" }), navigator: {}, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, clearInterval() {}, addEventListener() {}, ...globals };
  win.window = win; win.globalThis = win;
  const ctx = new Proxy({ console, Date: Clocked, Math, JSON, RegExp, String, Number, Object, Array, Set, Map, Promise, Symbol, Boolean, Error, parseInt, parseFloat, isNaN, Intl, encodeURIComponent, decodeURIComponent, structuredClone }, {
    has: () => true, get: (t, k) => (k in t ? t[k] : k in win ? win[k] : any), set: (t, k, v) => { win[k] = v; return true; } });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, file), "utf8"), ctx);
  return { win, setNow: ms => { clock = typeof ms === "number" ? ms : new Date(ms).getTime(); }, store };
}
