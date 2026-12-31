// Her reach onto the open web: a search, reading a page as plain text, and Reddit read properly (a community's
// latest posts, a post with its comments, a search inside one community). Read-only: she can't post, join or log in
// to anything. Pages come back as text, cut into pages of PAGE characters with the page's links listed after.
// Only the public internet: an address on the phone itself or the home network is refused, so a page can't make her
// server reach into the house.
import dns from "node:dns/promises";
import net from "node:net";

const UA = "Mozilla/5.0 (Linux; Android 14; Nessari) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const PAGE = 6000, MAX_BYTES = 3 * 1024 * 1024;

const privateIp = ip => {
  if (net.isIPv4(ip)) { const [a, b] = ip.split(".").map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127); }
  const l = ip.toLowerCase(); return l === "::1" || l === "::" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168.");
};
async function publicUrl(raw) {
  let u; try { u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + String(raw).replace(/^\/+/, "")); } catch { throw new Error("That isn't a web address."); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only web pages (http or https).");
  if (/^(localhost|.*\.local|.*\.lan|.*\.home)$/i.test(u.hostname)) throw new Error("That's on the home network, not the web.");
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => { throw new Error(`Couldn't find ${u.hostname}.`); });
  if (addrs.some(a => privateIp(a.address))) throw new Error("That's on the home network, not the web.");
  return u;
}
async function get(url, { json = false, ms = 15000 } = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    let u = await publicUrl(url), r;
    for (let hop = 0; hop < 5; hop++) {                       // redirects followed by hand, so each hop is checked too
      r = await fetch(u, { redirect: "manual", signal: c.signal, headers: { "user-agent": UA, accept: json ? "application/json" : "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5", "accept-language": "en" } });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { u = await publicUrl(new URL(r.headers.get("location"), u).href); continue; }
      break;
    }
    if (!r.ok) throw new Error(`${u.hostname} answered ${r.status}${r.status === 403 || r.status === 429 ? " (it's refusing robots or asking us to slow down)" : ""}.`);
    const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > MAX_BYTES) throw new Error("That page is too big to read.");
    const text = buf.toString("utf8");
    return { url: u.href, type: r.headers.get("content-type") || "", body: json ? JSON.parse(text) : text };
  } catch (e) { throw e.name === "AbortError" ? new Error("That site took too long to answer.") : e; }
  finally { clearTimeout(t); }
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©" };
const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);
const strip = s => decode(String(s).replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

// ---- search (DuckDuckGo's plain pages: no key, no account) ----
export async function search(q, n = 8) {
  q = String(q || "").trim(); if (!q) throw new Error("Search for what?");
  const out = [];
  try {
    const { body } = await get("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(q));
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
    for (let m; (m = re.exec(body)) && out.length < n;) {
      let href = decode(m[1]); const ud = href.match(/[?&]uddg=([^&]+)/); if (ud) href = decodeURIComponent(ud[1]); if (href.startsWith("//")) href = "https:" + href;
      if (/duckduckgo\.com\/y\.js|\/\/duckduckgo\.com\/l\/\?.*ad_/.test(href)) continue;          // (ads)
      out.push({ title: strip(m[2]), url: href, snippet: strip(m[3] || "") });
    }
  } catch {}
  if (!out.length) try {                                     // its lighter page, if the first is showing a robot check
    const { body } = await get("https://lite.duckduckgo.com/lite/?q=" + encodeURIComponent(q));
    for (const m of body.matchAll(/<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g)) { if (out.length >= n) break; let href = decode(m[1]); const ud = href.match(/[?&]uddg=([^&]+)/); if (ud) href = decodeURIComponent(ud[1]); out.push({ title: strip(m[2]), url: href, snippet: "" }); }
  } catch {}
  if (!out.length) {                                         // then Bing's results as a feed
    const { body } = await get(`https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&setlang=en-US`);
    for (const m of body.matchAll(/<item>([\s\S]*?)<\/item>/g)) { if (out.length >= n) break; const x = m[1], t = (re => (x.match(re) || [])[1] || "");
      out.push({ title: strip(t(/<title>([\s\S]*?)<\/title>/)), url: decode(t(/<link>([\s\S]*?)<\/link>/)), snippet: strip(t(/<description>([\s\S]*?)<\/description>/)) }); }
  }
  const seen = new Set();                                    // (the same page twice, or the same title twice, once)
  return { query: q, results: out.filter(r => { const k = r.url.replace(/[?#].*$/, "").replace(/\/$/, ""), t = r.title.toLowerCase(); if (!/^https?:/.test(r.url) || seen.has(k) || seen.has(t)) return false; seen.add(k); seen.add(t); return true; }) };
}

// ---- a page as text ----
function pageText(html, base) {
  const title = strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "");
  const desc = strip((html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i) || [])[1] || "");
  let h = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|nav|footer|form|iframe|template)[\s\S]*?<\/\1>/gi, " ");
  const main = h.match(/<(main|article)[\s\S]*?<\/\1>/i); if (main && main[0].length > 800) h = main[0];   // the article, when the page marks one
  const links = [], seen = new Set();
  for (const m of h.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let href; try { href = new URL(decode(m[1]), base).href; } catch { continue; }
    const t = strip(m[2]); if (!/^https?:/.test(href) || t.length < 3 || seen.has(href)) continue; seen.add(href);
    links.push({ text: t.slice(0, 80), url: href }); if (links.length >= 40) break;
  }
  const text = decode(h.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|hr)[^>]*>/gi, "\n").replace(/<li[^>]*>/gi, "\n• ").replace(/<h[1-6][^>]*>/gi, "\n## ").replace(/<[^>]+>/g, " "))
    .replace(/\r/g, "").replace(/[ \t\f\v]+/g, " ").replace(/ *\n */g, "\n").replace(/^(?:•|##)\s*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return { title, desc, text, links };
}
export async function read(url, page = 1) {
  if (/(^|\/\/)(www\.|old\.|new\.|np\.)?reddit\.com\/|redd\.it\/|^r\//i.test(url)) return reddit({ url });
  const r = await get(url);
  const p = /html|xml/.test(r.type) || /^\s*</.test(r.body) ? pageText(r.body, r.url) : { title: "", desc: "", text: r.body.trim(), links: [] };
  const pages = Math.max(1, Math.ceil(p.text.length / PAGE)), i = Math.max(1, Math.min(pages, Math.floor(Number(page) || 1)));
  return { url: r.url, title: p.title, description: p.desc, page: i, of: pages, text: p.text.slice((i - 1) * PAGE, i * PAGE), links: i === 1 ? p.links : [] };
}

// ---- Reddit, through its own JSON (old.reddit as the second try) ----
const subOf = s => (String(s || "").match(/(?:^|\/)r\/([A-Za-z0-9_]{2,30})/) || [null, /^[A-Za-z0-9_]{2,30}$/.test(String(s || "")) ? s : ""])[1];
async function rj(path) {
  try { return (await get("https://www.reddit.com" + path, { json: true })).body; }
  catch { return (await get("https://old.reddit.com" + path, { json: true })).body; }
}
// Reddit's Atom feeds: often still allowed when its JSON is refused. Turned into the same shapes as the JSON.
const tag = (x, t) => (x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "";
const feedHtml = x => strip(decode(tag(x, "content")).replace(/<!--[\s\S]*?-->/g, " ").replace(/<(br|\/p|\/li)[^>]*>/gi, "\n")).replace(/submitted by \/u\/\S+.*$/i, "").trim();
async function feed(path) {
  const { body } = await get("https://www.reddit.com" + path);
  return [...body.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m => {
    const x = m[1], when = Date.parse(tag(x, "published") || tag(x, "updated")) / 1000;
    return { id: tag(x, "id").replace(/^t[13]_/, ""), kind: /<id>t1_/.test(x) ? "t1" : "t3", title: decode(tag(x, "title")), by: decode(tag(tag(x, "author"), "name")).replace(/^\/u\//, ""),
      created_utc: when, url: decode((x.match(/<link href="([^"]+)"/) || [])[1] || ""), text: feedHtml(x) };
  });
}
const ago = s => { const m = Math.round((Date.now() / 1000 - s) / 60); return m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
const postOf = d => ({ title: decode(d.title), by: d.author, when: ago(d.created_utc), score: d.score, comments: d.num_comments, url: "https://www.reddit.com" + d.permalink, id: d.id, flair: d.link_flair_text || "", text: decode(d.selftext || "").slice(0, 600), link: d.is_self ? "" : d.url });
export async function reddit({ sub = "", url = "", sort = "hot", q = "", n = 12 } = {}) {
  // one post: its id from any kind of link (a normal one, redd.it, or the app's share links, which redirect), then
  // Reddit's short form, the long form, and the feed, in that order
  let link = String(url);
  if (/reddit\.com\/r\/[^/]+\/s\/\w+/i.test(link)) { try { link = (await get(link)).url; } catch {} }
  const pm = link.match(/(?:reddit\.com\/(?:r\/[^/]+\/)?comments\/|redd\.it\/)([a-z0-9]{4,10})/i);
  if (pm) {
    const id = pm[1].toLowerCase(), subPart = (link.match(/reddit\.com\/(r\/[^/]+)\//i) || [])[1];
    let j = null, lastErr = null;
    for (const path of [`/comments/${id}.json?limit=30&depth=2&raw_json=1`, subPart ? `/${subPart}/comments/${id}.json?limit=30&depth=2&raw_json=1` : ""].filter(Boolean)) {
      try { j = await rj(path); if (Array.isArray(j) && j[0]?.data?.children?.length) break; j = null; } catch (e) { lastErr = e; }
    }
    if (!j) {
      let es = null; try { es = await feed(`/comments/${id}/.rss`); } catch (e) { lastErr = e; }
      if (!es?.length) throw new Error(/404/.test(lastErr?.message || "") ? "Reddit says that post isn't there: it may have been removed or deleted, or it's in a private community." : (lastErr?.message || "Reddit wouldn't give me that post."));
      const top = es.find(x => x.kind === "t3") || es[0];
      return { kind: "post", post: { title: top.title, by: top.by, when: ago(top.created_utc), score: "?", comments: es.length - 1, url: top.url, id: top.id, flair: "", text: top.text.slice(0, 4000), link: "" },
        comments: es.filter(x => x.kind === "t1").slice(0, 15).map(c => ({ by: c.by, score: "?", when: ago(c.created_utc), text: c.text.slice(0, 700) })) };
    }
    const d = j[0].data.children[0].data, p = postOf(d);
    const comments = (j[1]?.data?.children || []).filter(c => c.kind === "t1").slice(0, 15).map(c => ({ by: c.data.author, score: c.data.score, when: ago(c.data.created_utc), text: decode(c.data.body || "").slice(0, 700) }));
    return { kind: "post", post: { ...p, text: decode(d.selftext || "").slice(0, 4000) }, comments };
  }
  const s = subOf(sub) || subOf(url); if (!s) throw new Error("Which community? (r/ and its name)");
  sort = ["hot", "new", "top", "rising"].includes(sort) ? sort : "hot";
  const path = q ? `/r/${s}/search.json?q=${encodeURIComponent(q)}&restrict_sr=1&sort=new&limit=${n}&raw_json=1` : `/r/${s}/${sort}.json?limit=${n}&raw_json=1${sort === "top" ? "&t=week" : ""}`;
  let j;
  try { j = await rj(path); }
  catch (e) {
    const fpath = q ? `/r/${s}/search.rss?q=${encodeURIComponent(q)}&restrict_sr=1&sort=new` : `/r/${s}/${sort}/.rss`;
    const es = await feed(fpath).catch(() => { throw e; });
    return { kind: "sub", sub: s, sort: q ? "search" : sort, query: q || "", posts: es.filter(x => x.kind === "t3").slice(0, n).map(x => ({ title: x.title, by: x.by, when: ago(x.created_utc), score: "?", comments: "?", url: x.url, id: x.id, flair: "", text: x.text.slice(0, 600), link: "" })) };
  }
  return { kind: "sub", sub: s, sort: q ? "search" : sort, query: q || "", posts: (j.data?.children || []).filter(c => c.kind === "t3" && !c.data.stickied).map(c => postOf(c.data)) };
}
