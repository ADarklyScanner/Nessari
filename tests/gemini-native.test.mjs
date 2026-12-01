// (v2.30) Her talks with Gemini for "AQ." keys: OpenAI-style requests put into Google's own format, and back.
import test from "node:test";
import assert from "node:assert/strict";
import { toNative, fromNative, geminiChat, isAuthKey } from "../gemini-native.js";

test("an OpenAI-style chat, with a picture, her tools and their results, in Google's own format", () => {
  const n = toNative({
    messages: [
      { role: "system", content: "You are her." },
      { role: "user", content: [{ type: "text", text: "What's this?" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,QUJD" } }] },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "look", arguments: '{"what":"room"}' }, extra_content: { google: { thought_signature: "SIG" } } }] },
      { role: "tool", tool_call_id: "c1", content: "a lamp" },
      { role: "user", content: "And now?" },
    ],
    tools: [{ type: "function", function: { name: "look", description: "Look around", parameters: { type: "object", properties: { what: { type: "string" } } } } }],
    max_tokens: 300, temperature: 1.15, reasoning_effort: "low",
  }, "gemini-3-flash");
  assert.deepEqual(n.systemInstruction, { parts: [{ text: "You are her." }] });
  assert.deepEqual(n.contents[0], { role: "user", parts: [{ text: "What's this?" }, { inlineData: { mimeType: "image/jpeg", data: "QUJD" } }] });
  assert.deepEqual(n.contents[1], { role: "model", parts: [{ functionCall: { name: "look", args: { what: "room" } }, thoughtSignature: "SIG" }] });
  assert.deepEqual(n.contents[2], { role: "user", parts: [{ functionResponse: { name: "look", response: { result: "a lamp" } } }, { text: "And now?" }] });
  assert.deepEqual(n.tools, [{ functionDeclarations: [{ name: "look", description: "Look around", parameters: { type: "object", properties: { what: { type: "string" } } } }] }]);
  assert.deepEqual(n.generationConfig, { maxOutputTokens: 300 + 2048, temperature: 1.15, thinkingConfig: { thinkingLevel: "low" } });
});

test("Google's answer back in the OpenAI style: text without her thoughts, and her tool calls", () => {
  const o = fromNative({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking…", thought: true }, { text: "Let me look." }, { functionCall: { name: "look", args: { what: "door" } }, thoughtSignature: "S2" }] } }] }, "m");
  const msg = o.choices[0].message;
  assert.equal(msg.content, "Let me look."); assert.equal(o.choices[0].finish_reason, "tool_calls");
  assert.equal(msg.tool_calls[0].function.name, "look"); assert.deepEqual(JSON.parse(msg.tool_calls[0].function.arguments), { what: "door" });
  assert.equal(msg.tool_calls[0].extra_content.google.thought_signature, "S2");
  assert.equal(fromNative({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "Hi" }] } }] }).choices[0].finish_reason, "length");
});

test("which address each kind of key goes to, and what it's sent in", async () => {
  assert.equal(isAuthKey("AQ.Ab123"), true); assert.equal(isAuthKey("AIzaSy123"), false);
  const calls = [];
  const fake = async (url, opts) => { calls.push({ url, h: opts.headers, b: JSON.parse(opts.body) });
    return { ok: true, status: 200, text: async () => url.includes(":generateContent") ? '{"candidates":[{"content":{"parts":[{"text":"Hi"}]}}]}' : '{"choices":[{"message":{"content":"Hey"}}]}' }; };
  const a = await geminiChat({ fetch: fake, base: "B", key: "AQ.k", model: "gemini-2.5-flash", body: { messages: [{ role: "user", content: "Hi?" }] } });
  assert.equal(JSON.parse(await a.text()).choices[0].message.content, "Hi");
  assert.equal(calls[0].url, "B/models/gemini-2.5-flash:generateContent"); assert.deepEqual(calls[0].h, { "x-goog-api-key": "AQ.k", "content-type": "application/json" });
  const b = await geminiChat({ fetch: fake, base: "B", key: "AIzaK", model: "gemini-2.5-flash", body: { messages: [{ role: "user", content: "Hi?" }] } });
  assert.equal(JSON.parse(await b.text()).choices[0].message.content, "Hey");
  assert.equal(calls[1].url, "B/openai/chat/completions"); assert.equal(calls[1].h.authorization, "Bearer AIzaK"); assert.equal(calls[1].b.model, "gemini-2.5-flash");
  const blocked = await geminiChat({ fetch: async () => ({ ok: true, status: 200, text: async () => '{"promptFeedback":{"blockReason":"SAFETY"}}' }), base: "B", key: "AQ.k", model: "m", body: {} });
  assert.equal(blocked.ok, false); assert.match(JSON.parse(await blocked.text()).error.message, /SAFETY/);
});

test("(v2.32) her thinking gets room of its own, so a short answer isn't cut off mid-sentence", () => {
  assert.equal(toNative({ max_tokens: 400, reasoning_effort: "low" }, "gemini-2.5-flash").generationConfig.maxOutputTokens, 400 + 512);
  assert.equal(toNative({ max_tokens: 400 }, "gemini-3.8-flash").generationConfig.maxOutputTokens, 400 + 8192);
  assert.equal(toNative({ max_tokens: 400 }, "gemma-3-27b-it").generationConfig.maxOutputTokens, 400, "a model that doesn't think gets no extra");
});
