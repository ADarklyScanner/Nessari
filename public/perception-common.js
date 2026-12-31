// Shared by the perception worker (normal case) and the main page (fallback if workers fail).
// Builds the MediaPipe tasks and turns their results into plain data that can cross to the page.
export const BASE = new URL("./vendor/mediapipe/", import.meta.url).href;
export const ABASE = new URL("./vendor/mediapipe-audio/", import.meta.url).href;
export const TBASE = new URL("./vendor/mediapipe-text/", import.meta.url).href;

// Sentences as numbers, so memories can be found by meaning rather than exact words (MediaPipe Text Embedder).
export async function makeTextTask(useModule) {
  const tm = await import(TBASE + "text_bundle.mjs");
  const files = await tm.FilesetResolver.forTextTasks(TBASE + "wasm", useModule);
  return tm.TextEmbedder.createFromOptions(files, { baseOptions: { modelAssetPath: TBASE + "universal_sentence_encoder.tflite" } });
}
export function embedTexts(task, texts) {
  return texts.map(t => { const e = task.embed(String(t).slice(0, 300)).embeddings?.[0]; return Array.from(e?.floatEmbedding || e?.quantizedEmbedding || []); });
}

// Faces load at once: she looks for faces from the first moment. The rest (hands, objects, body, scene memory) load
// the first time a look asks for them, and are let go again after 5 minutes nobody asked (each is its own copy of
// the engine, with its own memory). Loading all five together, as her camera came on, was the moment Android
// most often ended Termux for memory; and with nobody about only faces and the odd object check are wanted.
const LAZY = { hand: "gesture_recognizer.task", obj: "efficientdet_lite0.tflite", pose: "pose_landmarker_lite.task", embed: "mobilenet_v3_small.tflite" };
const IDLE_MS = 5 * 60000;
export async function makeVisionTasks(useModule) {
  const mp = await import(BASE + "vision_bundle.mjs");
  const files = await mp.FilesetResolver.forVisionTasks(BASE + "wasm", useModule);
  // In the background worker the engine's loader is imported once, and the engine clears self.ModuleFactory after
  // each task it makes, so every task after the first (hands, objects, body, scene memory, and the CPU try after a
  // failed GPU one) failed with "ModuleFactory not set.". It's put back before each one.
  const loader = useModule ? (await import(files.wasmLoaderPath).catch(() => null))?.default : null;
  const ready = () => { if (loader && !self.ModuleFactory) self.ModuleFactory = loader; };
  const make = async (Cls, model, opts) => {
    for (const delegate of ["GPU", "CPU"]) {
      ready();
      try { return await Cls.createFromOptions(files, { baseOptions: { modelAssetPath: BASE + model, delegate }, runningMode: "VIDEO", ...opts }); }
      catch (e) { if (delegate === "CPU") throw e; }
    }
  };
  const makers = {
    hand: () => make(mp.GestureRecognizer, LAZY.hand, { numHands: 2 }),
    obj: () => make(mp.ObjectDetector, LAZY.obj, { scoreThreshold: 0.45, maxResults: 8 }),
    pose: () => make(mp.PoseLandmarker, LAZY.pose, { numPoses: 1 }),
    embed: () => { ready(); return mp.ImageEmbedder.createFromOptions(files, { baseOptions: { modelAssetPath: BASE + LAZY.embed }, runningMode: "IMAGE", quantize: true }); }
  };
  const t = { face: await make(mp.FaceLandmarker, "face_landmarker.task", { numFaces: 4, outputFaceBlendshapes: true }) };
  // (what is there to load: the file is on the phone; a model that won't load is marked missing on the first try)
  const there = async k => { try { return (await fetch(BASE + LAZY[k], { method: "HEAD" })).status !== 404; } catch { return true; } };
  const lazy = { makers, loading: {}, used: {}, missing: {} };
  for (const k of Object.keys(LAZY)) { t[k] = null; if (!(await there(k))) lazy.missing[k] = true; }
  Object.defineProperty(t, "lazy", { value: lazy, enumerable: false });
  return t;
}
// An image embedding as plain numbers. Asked for quantized (smaller), it comes as bytes that are really -128..127;
// read as 0..255, every picture looked much like every other.
export const vecOf = e => !e ? [] : e.floatEmbedding ? Array.from(e.floatEmbedding)
  : e.quantizedEmbedding ? Array.from(new Int8Array(e.quantizedEmbedding.buffer, e.quantizedEmbedding.byteOffset, e.quantizedEmbedding.length)) : [];
// What each task can do, for the page (true: it's there, loaded or not).
export const haveTasks = t => Object.fromEntries(["face", ...Object.keys(LAZY)].map(k => [k, k === "face" ? !!t.face : !!t[k] || !t.lazy?.missing[k]]));
// The task, loading it first if need be (for one-off uses such as remembering a scene).
export async function ensure(t, k) {
  const z = t.lazy; if (!z || t[k] || z.missing[k] || !z.makers[k]) return t[k];
  z.loading[k] ||= z.makers[k]().then(x => { t[k] = x; }, e => { z.missing[k] = true; z.why = String(e?.message || e).slice(0, 120); }).finally(() => { delete z.loading[k]; });
  await z.loading[k]; z.used[k] = Date.now();
  return t[k];
}
// Start loading what a look asks for and let go what hasn't been asked for in a while. A look that asks for a task
// still loading simply goes without it.
function tend(t, want) {
  const z = t.lazy; if (!z) return;
  const at = Date.now();
  for (const k of Object.keys(LAZY)) {
    if (want[k]) { z.used[k] = at; if (!t[k]) ensure(t, k); }
    else if (t[k] && at - (z.used[k] || 0) > IDLE_MS) { const x = t[k]; t[k] = null; try { x.close?.(); } catch {} }
  }
}

export async function makeAudioTask(useModule) {
  const am = await import(ABASE + "audio_bundle.mjs");
  const files = await am.FilesetResolver.forAudioTasks(ABASE + "wasm", useModule);
  return am.AudioClassifier.createFromOptions(files, { baseOptions: { modelAssetPath: ABASE + "yamnet.tflite" }, maxResults: 4, scoreThreshold: 0.25 });
}

const pt = p => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility });
const cats = c => (c || []).map(k => ({ categoryName: k.categoryName, score: k.score }));

// Run whichever tasks were asked for on one frame. Everything returned is plain, clonable data.
// w,h = the frame size, so object boxes come back as 0..1 fractions whatever the frame size was.
export function detect(t, src, ts, want, w, h) {
  const out = {};
  tend(t, want);
  if (want.face && t.face) {
    const r = t.face.detectForVideo(src, ts);
    out.face = { faceLandmarks: (r.faceLandmarks || []).map(lm => lm.map(pt)),
      faceBlendshapes: (r.faceBlendshapes || []).map(b => ({ categories: cats(b.categories) })) };
  }
  if (want.hand && t.hand) {
    const r = t.hand.recognizeForVideo ? t.hand.recognizeForVideo(src, ts + 1) : t.hand.detectForVideo(src, ts + 1);
    out.hand = { gestures: (r.gestures || []).map(cats), landmarks: (r.landmarks || []).map(l => l.map(pt)) };
  }
  if (want.pose && t.pose) {
    const r = t.pose.detectForVideo(src, ts + 2);
    out.pose = { landmarks: (r.landmarks || []).map(l => l.map(pt)) };
    try { r.close?.(); } catch {}
  }
  if (want.obj && t.obj) {
    const r = t.obj.detectForVideo(src, ts + 3);
    out.obj = { detections: (r.detections || []).map(d => ({ categories: cats(d.categories),
      box: { x: d.boundingBox.originX / w, y: d.boundingBox.originY / h, w: d.boundingBox.width / w, h: d.boundingBox.height / h } })) };
  }
  if (want.embed && t.embed) {
    const e = t.embed.embed(src).embeddings?.[0];
    if (e) out.embed = vecOf(e);
  }
  return out;
}

export function classify(task, data, rate) {
  const res = task.classify(data, rate);
  return cats(res?.[0]?.classifications?.[0]?.categories);
}
