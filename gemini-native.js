// (v2.30) Her Gemini talks for the new "AQ." keys. AI Studio's keys since May 2026 ("auth keys") are turned down by
// Gemini's OpenAI-style address ("Missing or invalid Authorization header"), while Google's own address,
// models/{model}:generateContent, takes them in its x-goog-api-key header, as Google's docs show. Her pages and the
// rest of her server still speak the OpenAI-style format, so each request is put into Google's own format here and
// the answer back into the OpenAI-style one: text, pictures, her tools and their results. "AIza" keys go as before.

const THOUGHTLESS = "skip_thought_signature_validator";   // (Google's documented stand-in when a tool call has no signature)

export const isAuthKey = key => /^AQ\./.test(String(key || ""));

function parts(content) {
  if (content == null) return [];
  if (typeof content === "string") return content ? [{ text: content }] : [];
  return content.flatMap(c => {
    if (c?.type === "text") return c.text ? [{ text: c.text }] : [];
    if (c?.type === "image_url") {
      const m = String(c.image_url?.url || "").match(/^data:([^;,]+);base64,(.+)$/s);
      return m ? [{ inlineData: { mimeType: m[1], data: m[2] } }] : [{ text: "(a picture at " + (c.image_url?.url || "?") + ")" }];
    }
    return [];
  });
}
const argsOf = s => { try { const a = JSON.parse(s || "{}"); return a && typeof a === "object" && !Array.isArray(a) ? a : { value: a }; } catch { return { text: String(s || "") }; } };

/** An OpenAI-style chat request, as Google's generateContent wants it. */
export function toNative(body = {}, model = "") {
  const system = [], contents = [], names = {};
  const add = (role, ps) => { if (!ps.length) return; const last = contents[contents.length - 1]; if (last && last.role === role) last.parts.push(...ps); else contents.push({ role, parts: ps }); };
  for (const m of body.messages || []) {
    if (m.role === "system" || m.role === "developer") { system.push(...parts(m.content)); continue; }
    if (m.role === "assistant") {
      const ps = parts(m.content);
      for (const c of m.tool_calls || []) {
        names[c.id] = c.function?.name;
        ps.push({ functionCall: { name: c.function?.name, args: argsOf(c.function?.arguments) }, thoughtSignature: c.extra_content?.google?.thought_signature || THOUGHTLESS });
      }
      add("model", ps); continue;
    }
    if (m.role === "tool") {
      const out = typeof m.content === "string" ? m.content : parts(m.content).map(p => p.text || "").join("\n");
      add("user", [{ functionResponse: { name: names[m.tool_call_id] || m.name || "tool", response: { result: out } } }]); continue;
    }
    add("user", parts(m.content));
  }
  const out = { contents };
  if (system.length) out.systemInstruction = { parts: system };
  const decl = (body.tools || []).filter(t => t?.type === "function" && t.function?.name).map(t => ({ name: t.function.name, description: t.function.description || "", ...(t.function.parameters ? { parameters: t.function.parameters } : {}) }));
  if (decl.length) out.tools = [{ functionDeclarations: decl }];
  const gc = {};
  if (body.max_tokens != null || body.max_completion_tokens != null) gc.maxOutputTokens = body.max_completion_tokens ?? body.max_tokens;
  if (body.temperature != null) gc.temperature = body.temperature;
  if (body.top_p != null) gc.topP = body.top_p;
  if (body.stop) gc.stopSequences = [].concat(body.stop);
  if (body.reasoning_effort) {                                  // (keep thinking short: she talks out loud)
    const e = body.reasoning_effort === "none" ? "low" : body.reasoning_effort;
    if (/gemini-3/.test(model)) gc.thinkingConfig = { thinkingLevel: e === "high" ? "high" : "low" };
    else if (/2\.5/.test(model)) gc.thinkingConfig = { thinkingBudget: { low: 512, medium: 4096, high: 16384 }[e] ?? 512 };
  }
  // (v2.32) Google counts Gemini's thinking inside maxOutputTokens, so a 400-token answer that first thought for 400
  // tokens was cut off mid-sentence. The room asked for is the room for her words: her thinking gets room on top.
  if (gc.maxOutputTokens != null) gc.maxOutputTokens += thinkRoom(model, gc.thinkingConfig);
  if (Object.keys(gc).length) out.generationConfig = gc;
  return out;
}
/** Room for a model's thinking, on top of the room for its answer: none for models that don't think. */
export function thinkRoom(model = "", think) {
  if (!/gemini-(2\.5|[3-9])|gemini-.*-latest/.test(model)) return 0;
  if (think?.thinkingBudget != null) return think.thinkingBudget;
  return think?.thinkingLevel === "low" ? 2048 : 8192;
}

const FINISH = { STOP: "stop", MAX_TOKENS: "length", SAFETY: "content_filter", RECITATION: "content_filter", PROHIBITED_CONTENT: "content_filter", BLOCKLIST: "content_filter", SPII: "content_filter" };
/** Google's answer, as an OpenAI-style one. */
export function fromNative(j = {}, model = "") {
  const c = (j.candidates || [])[0] || {};
  let text = "", n = 0; const calls = [];
  for (const p of c.content?.parts || []) {
    if (p.thought) continue;
    if (typeof p.text === "string") text += p.text;
    if (p.functionCall) calls.push({ id: `call_${Date.now().toString(36)}_${n++}`, type: "function", function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args || {}) },
      ...(p.thoughtSignature ? { extra_content: { google: { thought_signature: p.thoughtSignature } } } : {}) });
  }
  const message = { role: "assistant", content: text || (calls.length ? null : "") };
  if (calls.length) message.tool_calls = calls;
  const u = j.usageMetadata || {};
  return { id: j.responseId || "gemini", object: "chat.completion", model: j.modelVersion || model,
    choices: [{ index: 0, message, finish_reason: calls.length ? "tool_calls" : FINISH[c.finishReason] || (c.finishReason ? String(c.finishReason).toLowerCase() : "stop") }],
    usage: { prompt_tokens: u.promptTokenCount || 0, completion_tokens: u.candidatesTokenCount || 0, total_tokens: u.totalTokenCount || 0 } };
}

/** One chat with Gemini, OpenAI-style in and out, whichever kind of key. Gives back { ok, status, text() }. */
export async function geminiChat({ fetch: f, base, key, model, body, ms = 90000 }) {
  if (!isAuthKey(key)) {
    const room = body.max_tokens != null ? { max_tokens: body.max_tokens + (body.reasoning_effort === "low" ? Math.min(2048, thinkRoom(model, { thinkingBudget: 1024 })) : thinkRoom(model)) } : {};   // (the same, Google's OpenAI-style way: "low" thinks up to 1,024)
    const r = await f(`${base}/openai/chat/completions`, { method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" }, body: JSON.stringify({ model, ...body, ...room }) }, ms);
    const t = await r.text(); return { ok: r.ok, status: r.status, text: async () => t };
  }
  const r = await f(`${base}/models/${encodeURIComponent(model)}:generateContent`, { method: "POST", headers: { "x-goog-api-key": key, "content-type": "application/json" }, body: JSON.stringify(toNative(body, model)) }, ms);
  const t = await r.text();
  if (!r.ok) return { ok: false, status: r.status, text: async () => t };
  let j = {}; try { j = JSON.parse(t); } catch { return { ok: false, status: 502, text: async () => JSON.stringify({ error: { message: "Gemini's answer wasn't readable" } }) }; }
  if (!(j.candidates || []).length && j.promptFeedback?.blockReason) return { ok: false, status: 400, text: async () => JSON.stringify({ error: { message: "Gemini wouldn't answer that (" + j.promptFeedback.blockReason + ")" } }) };
  const out = JSON.stringify(fromNative(j, model));
  return { ok: true, status: 200, text: async () => out };
}
