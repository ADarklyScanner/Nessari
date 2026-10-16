package com.darkly.nessari;

import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.hardware.TriggerEvent;
import android.hardware.TriggerEventListener;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.MicrophoneInfo;
import android.os.Build;
import android.os.SystemClock;
import android.util.Pair;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.List;

/**
 * Her phone senses, read straight from Android instead of through Termux:API.
 *
 *   Sensors: every sensor the phone has is listed (list()). The ones that tell her something about the room are kept
 *     open at their slowest pace while her page asks for them (on(true)): the on-change ones (light, proximity, steps)
 *     only report when they change, and the rest are read once a second and handed over in batches, so the processor
 *     isn't woken for each reading. Only the non-wake-up kind: they never wake a sleeping phone. Off when she asks.
 *     Before, every reading started a small program in Termux; this costs next to nothing.
 *   Microphones: Android says where each microphone sits on the phone (mics()). Her page only ever gets one of them
 *     (Chrome mixes them), so direction(true) opens them here, all at once if the phone allows it, and on each sudden
 *     sound works out how much sooner it reached each one. The page turns that into a direction (audiosmarts.js).
 *   Cameras: every camera Android has, front, back and the extra back lenses (cameras()).
 */
class Senses implements SensorEventListener {
    interface Out { void send(String fn, JSONObject o); }

    final Context ctx;
    final Out out;
    final SensorManager sm;
    final AudioManager audio;
    final SharedPreferences prefs;

    Senses(Context c, AudioManager a, SharedPreferences p, Out o) {
        ctx = c; audio = a; prefs = p; out = o;
        sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
    }

    static JSONObject obj(Object... kv) { return MainActivity.obj(kv); }

    // ------------------------------------------------------------------ sensors

    static String kind(Sensor s) {
        String t = s.getStringType();
        return t == null ? "type " + s.getType() : t.replace("android.sensor.", "");
    }

    /** Every sensor Android lists, with what each costs to run. */
    String list() {
        JSONArray a = new JSONArray();
        if (sm == null) return a.toString();
        for (Sensor s : sm.getSensorList(Sensor.TYPE_ALL)) {
            String mode;
            switch (s.getReportingMode()) {
                case Sensor.REPORTING_MODE_ON_CHANGE: mode = "on change"; break;
                case Sensor.REPORTING_MODE_ONE_SHOT: mode = "one shot"; break;
                case Sensor.REPORTING_MODE_SPECIAL_TRIGGER: mode = "special"; break;
                default: mode = "continuous";
            }
            a.put(obj("name", s.getName(), "kind", kind(s), "vendor", s.getVendor(), "mA", s.getPower(),
                "wakeUp", s.isWakeUpSensor(), "mode", mode, "fifo", s.getFifoMaxEventCount()));
        }
        return a.toString();
    }

    // The ones worth having open. (Motion and orientation she already gets through her page, from the same sensors.)
    static final int[] KEEP = { Sensor.TYPE_LIGHT, Sensor.TYPE_PROXIMITY, Sensor.TYPE_PRESSURE, Sensor.TYPE_MAGNETIC_FIELD,
        Sensor.TYPE_AMBIENT_TEMPERATURE, Sensor.TYPE_RELATIVE_HUMIDITY, Sensor.TYPE_STEP_COUNTER };

    final HashMap<String, float[]> latest = new HashMap<String, float[]>();
    final HashMap<String, Long> latestAt = new HashMap<String, Long>();
    boolean sensing;
    double magBase = -1; long magToldAt;
    final TriggerEventListener moved = new TriggerEventListener() {
        @Override public void onTrigger(TriggerEvent e) {
            out.send("sense", obj("t", "moved"));
            if (sensing) arm();                          // one shot: armed again for the next time
        }
    };

    void arm() {
        try { Sensor s = sm.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION); if (s != null) sm.requestTriggerSensor(moved, s); } catch (Throwable t) { }
    }

    synchronized void on(boolean want) {
        if (sm == null || want == sensing) return;
        sensing = want;
        if (!want) {
            try { sm.unregisterListener(this); } catch (Throwable t) { }
            try { Sensor s = sm.getDefaultSensor(Sensor.TYPE_SIGNIFICANT_MOTION); if (s != null) sm.cancelTriggerSensor(moved, s); } catch (Throwable t) { }
            return;
        }
        for (int type : KEEP) {
            Sensor s = sm.getDefaultSensor(type, false);
            if (s == null) s = sm.getDefaultSensor(type);
            if (s == null || s.isWakeUpSensor()) continue;
            boolean onChange = s.getReportingMode() == Sensor.REPORTING_MODE_ON_CHANGE;
            // once a second, handed over every 10 seconds (on-change ones report when they change anyway)
            try { sm.registerListener(this, s, 1000000, onChange ? 0 : 10000000); } catch (Throwable t) { }
        }
        // Samsung's own: the colour-temperature light sensor and the hall sensor (a magnet in a flip cover), if the phone
        // lists them (they aren't Android's standard kinds). Both only report when they change.
        boolean cct = false, hall = false;
        for (Sensor s : sm.getSensorList(Sensor.TYPE_ALL)) {
            String n = (s.getName() + " " + kind(s)).toLowerCase();
            if (s.isWakeUpSensor() || s.getType() == Sensor.TYPE_LIGHT) continue;
            boolean isCct = n.contains("cct") || n.contains("color temp") || n.contains("colour temp"), isHall = n.contains("hall");
            if ((isCct && !cct) || (isHall && !hall)) {
                try { sm.registerListener(this, s, 1000000, 0); } catch (Throwable t) { }
                if (isCct) cct = true; else hall = true;
            }
        }
        arm();
    }

    @Override public void onSensorChanged(SensorEvent e) {
        String k = e.sensor.getType() == Sensor.TYPE_LIGHT || e.sensor.getType() == Sensor.TYPE_PROXIMITY || e.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD
            || e.sensor.getType() == Sensor.TYPE_PRESSURE || e.sensor.getType() == Sensor.TYPE_STEP_COUNTER
            || e.sensor.getType() == Sensor.TYPE_AMBIENT_TEMPERATURE || e.sensor.getType() == Sensor.TYPE_RELATIVE_HUMIDITY ? kind(e.sensor)
            : e.sensor.getName().toLowerCase().contains("hall") ? "hall" : "color temperature";
        synchronized (latest) { latest.put(k, e.values.clone()); latestAt.put(k, SystemClock.elapsedRealtime()); }
        if (e.sensor.getType() == Sensor.TYPE_PROXIMITY) out.send("sense", obj("t", "near", "near", e.values[0] < Math.min(1f, e.sensor.getMaximumRange())));
        if (e.sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD) {
            // A magnet or a lump of iron near the phone: the field jumps well past the Earth's own (25 to 65 microtesla).
            double b = Math.sqrt(e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2]);
            if (magBase < 0) magBase = b;
            long now = SystemClock.elapsedRealtime();
            if (Math.abs(b - magBase) > 80 && now - magToldAt > 15000) { magToldAt = now; out.send("sense", obj("t", "magnet", "uT", Math.round(b), "usual", Math.round(magBase))); }
            magBase = magBase * 0.97 + b * 0.03;
        }
    }
    @Override public void onAccuracyChanged(Sensor s, int a) { }

    /** The latest reading of each sensor that is open, by kind. */
    String values() {
        JSONObject o = new JSONObject();
        long now = SystemClock.elapsedRealtime();
        synchronized (latest) {
            for (String k : latest.keySet()) {
                JSONArray v = new JSONArray();
                for (float f : latest.get(k)) v.put((Object) Double.valueOf(Math.round(f * 100) / 100.0));
                try { o.put(k, obj("v", v, "ageMs", now - latestAt.get(k))); } catch (Exception x) { }
            }
        }
        return o.toString();
    }

    // ------------------------------------------------------------------ cameras

    String cameras() {
        JSONArray a = new JSONArray();
        try {
            CameraManager cm = (CameraManager) ctx.getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics c = cm.getCameraCharacteristics(id);
                Integer f = c.get(CameraCharacteristics.LENS_FACING);
                float[] fl = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
                Boolean flash = c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                Float minFocus = c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
                JSONArray phys = new JSONArray();
                if (Build.VERSION.SDK_INT >= 28) for (String p : c.getPhysicalCameraIds()) phys.put(p);
                a.put(obj("id", id, "facing", f == null ? "?" : f == CameraCharacteristics.LENS_FACING_FRONT ? "front" : f == CameraCharacteristics.LENS_FACING_BACK ? "back" : "external",
                    "focalMm", fl != null && fl.length > 0 ? fl[0] : 0, "flash", flash != null && flash, "autofocus", minFocus != null && minFocus > 0, "lenses", phys));
            }
        } catch (Throwable t) { }
        return a.toString();
    }

    // ------------------------------------------------------------------ microphones

    static String place(int loc) {
        return loc == MicrophoneInfo.LOCATION_MAINBODY ? "phone" : loc == MicrophoneInfo.LOCATION_MAINBODY_MOVABLE ? "phone (movable part)" : loc == MicrophoneInfo.LOCATION_PERIPHERAL ? "plugged in" : "unknown";
    }
    static JSONObject mic(MicrophoneInfo m) {
        MicrophoneInfo.Coordinate3F p = m.getPosition();
        boolean known = p != null && p != MicrophoneInfo.POSITION_UNKNOWN && !Float.isNaN(p.x) && p.x != -Float.MAX_VALUE;
        return obj("id", m.getId(), "desc", m.getDescription(), "where", place(m.getLocation()),
            "x", known ? p.x : null, "y", known ? p.y : null, "z", known ? p.z : null,
            "group", m.getGroup(), "index", m.getIndexInTheGroup(), "directional", m.getDirectionality());
    }
    /** Every microphone Android knows of, and where it sits (metres; x across the screen, y up it, z out of it). */
    String mics() {
        JSONArray a = new JSONArray();
        if (Build.VERSION.SDK_INT < 28) return a.toString();
        try { for (MicrophoneInfo m : audio.getMicrophones()) if (m.getLocation() != MicrophoneInfo.LOCATION_PERIPHERAL) a.put(mic(m)); } catch (Throwable t) { }
        return a.toString();
    }

    // ---- hearing direction: the microphones, opened together ----
    static final int RATE = 48000;
    volatile boolean dirWanted;
    Thread dirThread;
    String dirHow = "not tried";

    synchronized void direction(boolean on) {
        dirWanted = on;
        if (on && dirThread == null) {
            dirThread = new Thread(new Runnable() { public void run() { try { listenForDirection(); } catch (Throwable t) { dirHow = "failed: " + t; out.send("dir", obj("t", "status", "how", dirHow, "channels", 0)); } finally { synchronized (Senses.this) { dirThread = null; } } } }, "Nessari ears");
            dirThread.setPriority(Thread.MIN_PRIORITY);
            dirThread.start();
        }
    }
    String directionStatus() { return dirHow; }
    /** Her page heard its own microphone go silent while this way of listening ran (Android only lets one of the two
     *  have the microphone that way). That way is crossed off, and the next start tries the next one. */
    void directionBad() {
        String name = prefs.getString("dirHow", "");
        direction(false);
        if (name.length() == 0) return;
        String bad = badList();
        prefs.edit().putString("dirBad", bad + name + ";").putString("dirBadFor", MainActivity.VERSION).remove("dirHow").apply();
    }
    String badList() { return MainActivity.VERSION.equals(prefs.getString("dirBadFor", "")) ? prefs.getString("dirBad", "") : ""; }

    // Ways to ask Android for more than one microphone, best first. Asking for three by number is what gets all of a
    // phone's microphones where its maker allows it; stereo gets two (usually top and bottom) on most phones.
    // The plain microphone comes first: it is what her page's own ears use, so it is the likeliest to be shared with them
    // instead of taking the microphone from them (on Android 16 the unprocessed one took it, Oct 16).
    static final int[] SOURCES = { MediaRecorder.AudioSource.MIC, MediaRecorder.AudioSource.CAMCORDER, MediaRecorder.AudioSource.VOICE_RECOGNITION, MediaRecorder.AudioSource.UNPROCESSED };
    static final String[] SOURCE_NAMES = { "mic", "camcorder", "voice recognition", "unprocessed" };

    AudioRecord open(int source, int channels) {
        try {
            AudioFormat.Builder f = new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE);
            if (channels == 2) f.setChannelMask(AudioFormat.CHANNEL_IN_STEREO); else f.setChannelIndexMask((1 << channels) - 1);
            int min = AudioRecord.getMinBufferSize(RATE, channels == 2 ? AudioFormat.CHANNEL_IN_STEREO : AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            AudioRecord r = new AudioRecord.Builder().setAudioSource(source).setAudioFormat(f.build()).setBufferSizeInBytes(Math.max(min * channels, RATE / 5 * channels * 2)).build();
            if (r.getState() != AudioRecord.STATE_INITIALIZED || r.getChannelCount() != channels) { r.release(); return null; }
            return r;
        } catch (Throwable t) { return null; }
    }

    /** How many of the channels are really different microphones (copies of one count once). Even in a quiet room,
     *  each microphone's own hiss is its own, so two real microphones never match sample for sample. -1 = silence:
     *  Android is giving this recording nothing (someone else has the microphone). */
    static int distinct(short[] buf, int frames, int ch) {
        double[] e = new double[ch];
        for (int i = 0; i < frames; i++) for (int c = 0; c < ch; c++) { double v = buf[i * ch + c]; e[c] += v * v; }
        boolean silent = true; for (double v : e) if (v > 0) silent = false;
        if (silent) return -1;
        int n = 0;
        for (int c = 0; c < ch; c++) {
            boolean copy = false;
            for (int d = 0; d < c && !copy; d++) {
                double diff = 0;
                for (int i = 0; i < frames; i++) { double v = buf[i * ch + c] - buf[i * ch + d]; diff += v * v; }
                if (diff < 0.001 * Math.max(e[c], e[d]) + 1) copy = true;
            }
            if (!copy && e[c] > 0) n++;
        }
        return n;
    }

    void listenForDirection() throws Exception {
        // the way that worked before is tried first, so the trying is only done once
        String saved = prefs.getString("dirHow", ""), bad = badList();
        AudioRecord rec = null; int ch = 0, src = -1; String how = "";
        short[] probe = new short[RATE / 2 * 3];
        boolean anySilent = false;
        outer:
        for (int pass = 0; pass < 2 && rec == null; pass++) {
            for (int s = 0; s < SOURCES.length; s++) {
                if (SOURCES[s] == MediaRecorder.AudioSource.UNPROCESSED && !"true".equals(audio.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED))) continue;
                for (int n = 3; n >= 2; n--) {
                    String name = SOURCE_NAMES[s] + " " + n;
                    if ((pass == 0 && !name.equals(saved)) || bad.contains(name + ";")) continue;
                    if (!dirWanted) return;
                    AudioRecord r = open(SOURCES[s], n);
                    if (r == null) continue;
                    try { r.startRecording(); } catch (Throwable t) { r.release(); continue; }
                    int got = 0, frames = RATE / 2;
                    long until = SystemClock.elapsedRealtime() + 1500;
                    while (got < frames * n && SystemClock.elapsedRealtime() < until) { int k = r.read(probe, got, frames * n - got); if (k <= 0) break; got += k; }
                    int real = got >= frames * n ? distinct(probe, frames, n) : 0;
                    if (real == -1) anySilent = true;
                    if (real >= 2) { rec = r; ch = n; src = s; how = name + " (" + real + " different microphones)"; prefs.edit().putString("dirHow", name).apply(); break outer; }
                    try { r.stop(); } catch (Throwable t) { } r.release();
                }
            }
        }
        if (rec == null) {
            dirHow = bad.length() > 0 ? "every way of opening the microphones together took the microphone from her own ears (tried: " + bad.replace(";", ", ") + "the rest gave one)"
                : anySilent ? "silenced: Android gives the microphone to someone else while she listens this way" : "this phone only hands one microphone to apps";
            prefs.edit().remove("dirHow").apply();
            out.send("dir", obj("t", "status", "how", dirHow, "channels", 0));
            return;
        }
        dirHow = how;
        JSONArray map = new JSONArray();     // which microphone each channel is, where Android says
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                for (MicrophoneInfo m : rec.getActiveMicrophones()) {
                    JSONObject o = mic(m); JSONArray chans = new JSONArray();
                    List<Pair<Integer, Integer>> cm = m.getChannelMapping();
                    if (cm != null) for (Pair<Integer, Integer> p : cm) if (p.second != MicrophoneInfo.CHANNEL_MAPPING_PROCESSED) chans.put(p.first);
                    o.put("channels", chans); map.put(o);
                }
            } catch (Throwable t) { }
        }
        out.send("dir", obj("t", "status", "how", how, "channels", ch, "rate", RATE, "mics", map));

        // Listen. Each 10 ms block costs one pass to measure its loudness; only a sudden sound gets more work.
        final int BLOCK = RATE / 100, KEEP = 4096, WIN = 2048, LAG = 40;     // 40 samples at 48 kHz = 28 cm of sound travel: wider than any phone
        short[] buf = new short[BLOCK * ch];
        float[][] ring = new float[ch][KEEP];
        int pos = 0, silentBlocks = 0, waitAfter = -1;
        double floor = 50, prev = 0; long lastOnset = 0;
        try {
            while (dirWanted) {
                int got = 0;
                while (got < buf.length && dirWanted) { int k = rec.read(buf, got, buf.length - got); if (k <= 0) throw new Exception("read " + k); got += k; }
                double e = 0; boolean zero = true;
                for (int i = 0; i < BLOCK; i++) {
                    for (int c = 0; c < ch; c++) { short v = buf[i * ch + c]; ring[c][(pos + i) % KEEP] = v; if (v != 0) zero = false; }
                    double v = buf[i * ch]; e += v * v;
                }
                pos = (pos + BLOCK) % KEEP;
                if (zero) { if (++silentBlocks == 300) out.send("dir", obj("t", "status", "how", "silenced: another app took the microphone", "channels", 0)); continue; }
                if (silentBlocks >= 300) out.send("dir", obj("t", "status", "how", how, "channels", ch, "rate", RATE, "mics", map));
                silentBlocks = 0;
                double rms = Math.sqrt(e / BLOCK);
                long now = SystemClock.elapsedRealtime();
                if (waitAfter >= 0) {                     // enough of the sound has come in: work it out
                    if (--waitAfter == 0) { measure(ring, pos, ch, KEEP, WIN, LAG); waitAfter = -1; }
                } else if (rms > floor * 5 && rms > prev * 2 && rms > 300 && now - lastOnset > 300) {
                    lastOnset = now; waitAfter = (WIN / 2) / BLOCK + 1;
                }
                prev = rms;
                floor = rms < floor ? floor * 0.9 + rms * 0.1 : floor * 0.995 + rms * 0.005;
            }
        } finally {
            try { rec.stop(); } catch (Throwable t) { }
            rec.release();
        }
    }

    // How much sooner the sound reached each microphone than the first one, and how loud it was at each.
    void measure(float[][] ring, int pos, int ch, int KEEP, int WIN, int LAG) {
        float[][] w = new float[ch][WIN];
        double[] level = new double[ch];
        for (int c = 0; c < ch; c++) {
            float last = 0;
            for (int i = 0; i < WIN; i++) {
                float v = ring[c][(pos - WIN + i + KEEP) % KEEP];
                w[c][i] = v - last; last = v;            // the change from sample to sample: the sharp start of the sound, not its hum
                level[c] += w[c][i] * w[c][i];
            }
        }
        JSONArray lags = new JSONArray(), lv = new JSONArray();
        for (int c = 0; c < ch; c++) lv.put((Object) Double.valueOf(Math.round(10 * Math.log10(level[c] + 1) * 10) / 10.0));
        for (int a = 0; a < ch; a++) for (int b = a + 1; b < ch; b++) {
            double best = -1e30, sum = 0; int bestLag = 0;
            for (int l = -LAG; l <= LAG; l++) {
                double s = 0;
                for (int i = LAG; i < WIN - LAG; i++) s += w[a][i] * w[b][i + l];
                if (s > best) { best = s; bestLag = l; }
                sum += Math.abs(s);
            }
            double sharp = best / (sum / (2 * LAG + 1) + 1e-9);
            lags.put(new JSONArray().put(a).put(b).put(bestLag).put((Object) Double.valueOf(Math.round(sharp * 100) / 100.0)));   // positive: it reached a first, by that many samples
        }
        out.send("dir", obj("t", "sound", "lags", lags, "levels", lv, "rate", RATE));
    }
}
