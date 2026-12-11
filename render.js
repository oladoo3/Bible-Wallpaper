// Verse wallpaper: YouVersion verse of the day + your own list -> 1206x2622 PNGs for iPhone 17 Pro.
// Usage:
//   YVP_APP_KEY=... node render.js                 -> writes docs/morning|afternoon|evening|night.png
//   node render.js --text "..." --ref "Psalm 31:24 NLT" --out sample.png   (offline test)
import fs from "node:fs";
import path from "node:path";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { parse } from "node-html-parser";

const W = 1206, H = 2622;               // iPhone 17 Pro, portrait
const TEXT_TOP = 1040, TEXT_BOTTOM = 2280; // clear of the clock/widgets and the torch/camera buttons
const SIDE = 100;
const API = "https://api.youversion.com/v1";
const TZ = "Europe/London";

// ---------- args ----------
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => {
  if (v.startsWith("--")) a.push([v.slice(2), all[i + 1]]); return a;
}, []));

// ---------- dates ----------
function londonDate() {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return s; // YYYY-MM-DD
}
function dayOfYear(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
}

// ---------- YouVersion ----------
async function yv(pathname) {
  const res = await fetch(API + pathname, { headers: { "X-YVP-App-Key": process.env.YVP_APP_KEY, Accept: "application/json" } });
  if (!res.ok) throw new Error(`YouVersion ${pathname} -> ${res.status} ${await res.text()}`);
  return res.json();
}

async function findBibleId() {
  if (process.env.BIBLE_ID) return process.env.BIBLE_ID;
  const list = await yv("/bibles?language_ranges[]=eng");
  const bibles = list.data ?? list.bibles ?? list;
  const isNlt = (b) => /\bNLT\b/i.test([b.abbreviation, b.local_abbreviation, b.localized_abbreviation, b.title, b.name].join(" "))
    && !/NLTUK|\bUK\b/i.test([b.abbreviation, b.title].join(" "));
  const nlt = bibles.find(isNlt);
  if (!nlt) {
    console.error("NLT is not enabled for this app key. English Bibles available to you:");
    for (const b of bibles) console.error(`  ${b.id}  ${b.abbreviation ?? ""}  ${b.title ?? b.name ?? ""}`);
    throw new Error("Set the BIBLE_ID secret to one of the ids above, or enable NLT for your key on platform.youversion.com.");
  }
  console.log(`Using ${nlt.abbreviation} (id ${nlt.id})`);
  return nlt.id;
}

function cleanVerseHtml(html) {
  if (!/[<>]/.test(html)) return html.replace(/\s+/g, " ").trim();
  const root = parse(html);
  root.querySelectorAll("sup, h1, h2, h3, h4").forEach((n) => n.remove());
  root.querySelectorAll(".nd, .sc").forEach((n) => n.set_content(n.textContent.toUpperCase())); // LORD in small caps
  root.querySelectorAll("[class]").forEach((n) => {
    if (/\b(note|notes|footnote|fn|ft|yv-n|label|vlbl|verse-num|heading|yv-h|crossref|xref)\b/i.test(n.getAttribute("class"))) n.remove();
  });
  return root.textContent.replace(/\s+/g, " ").replace(/\s([,.;:!?’”])/g, "$1").trim();
}

async function votdIds() {
  const votd = await yv(`/verse_of_the_days/${dayOfYear(londonDate())}`);
  const ids = votd.passage_id ?? votd.usfm ?? votd.reference;
  return Array.isArray(ids) ? ids : String(ids).split("+");
}

// Fetch one passage (a list of verse ids) and return { text, ref } without the version label.
async function fetchPassage(bibleId, ids) {
  const parts = [], refs = [];
  for (const id of ids) {
    const p = await yv(`/bibles/${bibleId}/passages/${encodeURIComponent(id)}`);
    const text = cleanVerseHtml(p.content ?? "");
    if (!text) throw new Error(`No text for ${id}`);
    parts.push(text);
    refs.push(p.reference ?? id);
  }
  // "Isaiah 43:18" + "Isaiah 43:19" -> "Isaiah 43:18-19"
  let ref = refs[0];
  if (refs.length > 1) ref = `${refs[0]}-${refs[refs.length - 1].split(":").pop()}`;
  return { text: parts.join(" "), ref };
}

// ---------- your verse list: "Ps 23:1", "1 Cor 13:4-7", "Psalm 23 v1" -> USFM ids ----------
const BOOKS = [
  ["GEN","genesis gen ge gn"],["EXO","exodus exod exo ex"],["LEV","leviticus lev le lv"],["NUM","numbers num nu nm"],["DEU","deuteronomy deut deu dt"],
  ["JOS","joshua josh jos"],["JDG","judges judg jdg jg"],["RUT","ruth rut ru"],["1SA","1samuel 1sam 1sa"],["2SA","2samuel 2sam 2sa"],
  ["1KI","1kings 1kgs 1ki 1kg"],["2KI","2kings 2kgs 2ki 2kg"],["1CH","1chronicles 1chron 1chr 1ch"],["2CH","2chronicles 2chron 2chr 2ch"],
  ["EZR","ezra ezr"],["NEH","nehemiah neh ne"],["EST","esther esth est"],["JOB","job jb"],["PSA","psalms psalm psa ps pss"],["PRO","proverbs prov pro pr prv"],
  ["ECC","ecclesiastes eccl eccles ecc ec qoh"],["SNG","songofsongs songofsolomon song sos sng canticles"],["ISA","isaiah isa is"],["JER","jeremiah jer je"],
  ["LAM","lamentations lam la"],["EZK","ezekiel ezek eze ezk"],["DAN","daniel dan da dn"],["HOS","hosea hos ho"],["JOL","joel joe jl"],["AMO","amos amo am"],
  ["OBA","obadiah obad oba ob"],["JON","jonah jon jnh"],["MIC","micah mic mi"],["NAM","nahum nah na"],["HAB","habakkuk hab hb"],["ZEP","zephaniah zeph zep zp"],
  ["HAG","haggai hag hg"],["ZEC","zechariah zech zec zc"],["MAL","malachi mal ml"],
  ["MAT","matthew matt mat mt"],["MRK","mark mrk mar mk mr"],["LUK","luke luk lk"],["JHN","john jhn jn joh"],["ACT","acts act ac"],["ROM","romans rom ro rm"],
  ["1CO","1corinthians 1cor 1co"],["2CO","2corinthians 2cor 2co"],["GAL","galatians gal ga"],["EPH","ephesians eph ep"],["PHP","philippians phil php pp"],
  ["COL","colossians col"],["1TH","1thessalonians 1thess 1thes 1th"],["2TH","2thessalonians 2thess 2thes 2th"],["1TI","1timothy 1tim 1ti"],["2TI","2timothy 2tim 2ti"],
  ["TIT","titus tit ti"],["PHM","philemon philem phm"],["HEB","hebrews heb he"],["JAS","james jas jm"],["1PE","1peter 1pet 1pe 1pt"],["2PE","2peter 2pet 2pe 2pt"],
  ["1JN","1john 1jn 1jo 1joh"],["2JN","2john 2jn 2jo 2joh"],["3JN","3john 3jn 3jo 3joh"],["JUD","jude jud jd"],["REV","revelation revelations rev re rv"],
];
const BOOK_INDEX = new Map(BOOKS.flatMap(([code, names]) => names.split(" ").map((n) => [n, code])));

export function parseRef(line) {
  let s = line.trim().toLowerCase().replace(/[–—]/g, "-");
  s = s.replace(/^(first|i)\s+/, "1 ").replace(/^(second|ii)\s+/, "2 ").replace(/^(third|iii)\s+/, "3 ");
  s = s.replace(/(\d)\s*(?:vv|v|verses|verse)\.?\s*(\d)/g, "$1:$2").replace(/\./g, " ");
  const m = s.match(/^([1-3]?\s*[a-z ]+?)\s*(\d+)\s*[:]\s*(\d+)(?:\s*-\s*(\d+))?$/);
  if (!m) return null;
  const book = BOOK_INDEX.get(m[1].replace(/\s+/g, ""));
  if (!book) return null;
  const ch = +m[2], from = +m[3], to = m[4] ? +m[4] : from;
  if (to < from || to - from > 7) return null; // keep it lock-screen sized
  const ids = [];
  for (let v = from; v <= to; v++) ids.push(`${book}.${ch}.${v}`);
  return ids;
}

// ---------- theme from the verse ----------
const THEMES = {
  storm:   { words: "strong strength courage courageous battle enemy enemies fear afraid trouble storm war shield fortress refuge rock mighty power warrior stand fight overcome", sky: ["#1d2a33", "#3b4f5c", "#6d8190"], land: ["#2c3b3f", "#1f2b2e", "#141c1e"], sun: null, mist: 0.25, rain: true },
  still:   { words: "peace rest still quiet calm sleep anxious anxiety worry burden weary heavy quietness gentle lie down restore soul", sky: ["#3c4a6b", "#8792b5", "#d9d4e6"], land: ["#5d6788", "#46506f", "#343c57"], sun: "#f4ecf6", lake: true, mist: 0.45 },
  sunrise: { words: "joy joyful rejoice praise sing song glad thank thanks thanksgiving celebrate shout dance delight laugh happy blessed", sky: ["#5a2a4a", "#d0645a", "#f6b36b"], land: ["#7a3c4a", "#5a2a3c", "#3c1c2c"], sun: "#ffe2a8", mist: 0.15 },
  dawn:    { words: "light morning new shine shines lamp day arise renew renewed mercies fresh awake begin beginning bright radiant", sky: ["#4d6a8f", "#c9a7b3", "#f7d8b8"], land: ["#6b7d94", "#4f5f78", "#37445a"], sun: "#fff1d6", mist: 0.35 },
  rose:    { words: "love loved loves mercy grace gracious kind kindness compassion forgive forgiven heart tender faithful faithfulness unfailing cherish", sky: ["#3e2c4a", "#9a5d7a", "#e7b0a8"], land: ["#6e4560", "#52344a", "#392336"], sun: "#ffd9cf", mist: 0.3 },
  night:   { words: "night star stars heavens heaven darkness dark moon sky skies created creation glory eternal everlasting universe", sky: ["#070b1d", "#14204a", "#2c3a6e"], land: ["#121a35", "#0c1228", "#070b1b"], moon: true, stars: true, mist: 0.12 },
  sea:     { words: "water waters river rivers sea seas waves thirst thirsty living deep deeps rain flood streams fountain spring ocean", sky: ["#0f2e3d", "#2f6b7c", "#9cc7c9"], land: null, sea: true, sun: "#e9f6f2", mist: 0.3 },
  field:   { words: "grow seed fruit harvest bread vine branch branches plant planted tree trees root roots pasture pastures shepherd sheep flock field bloom", sky: ["#2f4a5a", "#b9a27a", "#f2d49a"], land: ["#5f7a3c", "#465e2c", "#2f4220"], sun: "#fff0c4", mist: 0.25 },
  horizon: { words: "hope wait waiting trust faith promise promises future plan plans believe patient patience endure endurance hold expect", sky: ["#163a46", "#4f7d7f", "#e0b77e"], land: ["#2f5257", "#203c41", "#152a2e"], sun: "#ffe6b8", mist: 0.3, stars: true },
};

function pickTheme(text) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  let best = "horizon", score = 0;
  for (const [name, t] of Object.entries(THEMES)) {
    const set = new Set(t.words.split(" "));
    const s = words.filter((w) => set.has(w)).length;
    if (s > score) { best = name; score = s; }
  }
  return best;
}

// ---------- seeded randomness ----------
function rng(seedStr) {
  let h = 2166136261;
  for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}

function ridge(rand, baseY, amp, roughness) {
  const pts = []; let y = baseY + (rand() - 0.5) * amp;
  for (let x = -20; x <= W + 20; x += 40) {
    y += (rand() - 0.5) * amp * roughness;
    y = Math.max(baseY - amp, Math.min(baseY + amp, y));
    pts.push([x, y]);
  }
  // smooth with quadratic curves
  let d = `M -20 ${H} L ${pts[0][0]} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q ${pts[i][0]} ${pts[i][1].toFixed(1)} ${mx} ${my.toFixed(1)}`;
  }
  return d + ` L ${W + 20} ${H} Z`;
}

function background(themeName, seed) {
  const t = THEMES[themeName], r = rng(seed);
  const horizon = 1500 + r() * 250;
  const sunX = 250 + r() * 700;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${t.sky[0]}"/><stop offset="0.55" stop-color="${t.sky[1]}"/><stop offset="1" stop-color="${t.sky[2]}"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${t.sun ?? "#fff"}" stop-opacity="0.95"/>
      <stop offset="0.12" stop-color="${t.sun ?? "#fff"}" stop-opacity="0.7"/>
      <stop offset="1" stop-color="${t.sun ?? "#fff"}" stop-opacity="0"/>
    </radialGradient>
    <filter id="blur"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${Math.floor(r() * 999)}"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.06 0"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>`;

  if (t.stars) {
    const n = themeName === "night" ? 220 : 60;
    for (let i = 0; i < n; i++) {
      const y = r() * horizon * (themeName === "night" ? 0.95 : 0.5);
      s += `<circle cx="${(r() * W).toFixed(0)}" cy="${y.toFixed(0)}" r="${(0.8 + r() * 2.2).toFixed(1)}" fill="#fff" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`;
    }
  }
  if (t.moon) {
    const mx = 820 + r() * 200, my = 480 + r() * 200;
    s += `<circle cx="${mx}" cy="${my}" r="300" fill="url(#sun)" opacity="0.35"/>
    <mask id="cres"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="${mx + 30}" cy="${my - 16}" r="62" fill="#000"/></mask>
    <circle cx="${mx}" cy="${my}" r="70" fill="#f3f1e6" mask="url(#cres)"/>`;
  }
  if (t.sun) s += `<circle cx="${sunX}" cy="${horizon - 40}" r="${themeName === "sunrise" ? 620 : 480}" fill="url(#sun)"/>`;
  if (t.rain) {
    for (let i = 0; i < 140; i++) {
      const x = r() * W, y = r() * horizon, len = 60 + r() * 90;
      s += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - len * 0.18).toFixed(0)}" y2="${(y + len).toFixed(0)}" stroke="#cfdbe2" stroke-width="1.6" opacity="${(0.08 + r() * 0.12).toFixed(2)}"/>`;
    }
  }

  if (t.sea) {
    s += `<linearGradient id="seaG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.sky[2]}"/><stop offset="0.25" stop-color="#3f7f8c"/><stop offset="1" stop-color="#0c2a35"/></linearGradient>
    <rect x="0" y="${horizon}" width="${W}" height="${H - horizon}" fill="url(#seaG)"/>`;
    for (let i = 0; i < 26; i++) {
      const y = horizon + Math.pow(i / 26, 1.6) * (H - horizon);
      const amp = 4 + i * 1.6, wl = 120 + i * 18, ph = r() * wl;
      let d = `M -20 ${y.toFixed(1)}`;
      for (let x = -20; x <= W + 40; x += 20) d += ` L ${x} ${(y + Math.sin((x + ph) / wl * Math.PI * 2) * amp).toFixed(1)}`;
      d += ` L ${W + 40} ${H} L -20 ${H} Z`;
      s += `<path d="${d}" fill="#0b2731" opacity="0.07"/><path d="${d.split(" L " + (W + 40) + " " + H)[0]}" fill="none" stroke="#e6f4f1" stroke-width="${(1 + i * 0.12).toFixed(1)}" opacity="${(0.10 + i * 0.006).toFixed(3)}"/>`;
    }
    if (t.sun) s += `<rect x="${sunX - 90}" y="${horizon}" width="180" height="700" fill="${t.sun}" opacity="0.12" filter="url(#blur)"/>`;
  } else {
    const layers = t.land;
    const amps = themeName === "storm" || themeName === "night" ? [260, 180, 120] : [140, 110, 80];
    layers.forEach((col, i) => {
      const base = horizon + i * 230;
      s += `<path d="${ridge(r, base, amps[i], themeName === "storm" ? 0.55 : 0.28)}" fill="${col}"/>`;
      if (i < layers.length - 1) s += `<rect x="0" y="${base + 40}" width="${W}" height="160" fill="#fff" opacity="${(t.mist * 0.35).toFixed(2)}" filter="url(#blur)"/>`;
    });
    if (t.lake) {
      const ly = horizon + 330;
      s += `<rect x="0" y="${ly}" width="${W}" height="${H - ly}" fill="${t.sky[1]}" opacity="0.85"/>`;
      for (let i = 0; i < 40; i++) {
        const y = ly + 20 + r() * (H - ly - 20), w = 80 + r() * 380, x = r() * W;
        s += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="3" fill="#fff" opacity="${(0.06 + r() * 0.12).toFixed(2)}"/>`;
      }
      s += `<rect x="${sunX - 70}" y="${ly}" width="140" height="600" fill="${t.sun}" opacity="0.15" filter="url(#blur)"/>`;
    }
  }
  s += `<rect width="${W}" height="${H}" filter="url(#grain)"/></svg>`;
  return s;
}

// ---------- text fitting ----------
function wrapLines(text, size, width) {
  const avg = size * 0.475; // Source Serif 4 average advance per character
  const maxChars = Math.floor(width / avg);
  const lines = []; let line = "";
  for (const w of text.split(" ")) {
    if ((line + " " + w).trim().length > maxChars) { lines.push(line); line = w; } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.length;
}
function fitSize(text) {
  const width = W - SIDE * 2, avail = TEXT_BOTTOM - TEXT_TOP - 150;
  for (let size = 96; size >= 40; size -= 2) {
    if (wrapLines(text, size, width) * size * 1.3 <= avail) return size;
  }
  return 40;
}

// ---------- render ----------
const font = (f) => fs.readFileSync(path.join("node_modules/@fontsource", f));
const FONTS = [
  { name: "Serif", data: font("source-serif-4/files/source-serif-4-latin-400-normal.woff"), weight: 400, style: "normal" },
  { name: "Sans", data: font("inter/files/inter-latin-500-normal.woff"), weight: 500, style: "normal" },
  { name: "Sans", data: font("inter/files/inter-latin-600-normal.woff"), weight: 600, style: "normal" },
];

export async function render({ text, ref, seed, theme }) {
  theme = theme ?? pickTheme(text);
  const bg = "data:image/svg+xml;base64," + Buffer.from(background(theme, seed)).toString("base64");
  const size = fitSize(text);
  const h = (type, style, children) => ({ type, props: { style, children } });

  const tree = h("div", { width: W, height: H, display: "flex", position: "relative" }, [
    { type: "img", props: { src: bg, width: W, height: H, style: { position: "absolute", left: 0, top: 0 } } },
    h("div", { position: "absolute", left: 0, top: 0, width: W, height: H, backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0) 30%, rgba(0,0,0,0.32) 50%, rgba(0,0,0,0.38) 80%, rgba(0,0,0,0.15) 100%)" }),
    h("div", { position: "absolute", left: SIDE, top: TEXT_TOP, width: W - SIDE * 2, height: TEXT_BOTTOM - TEXT_TOP, display: "flex", flexDirection: "column", justifyContent: "center" }, [
      h("div", { fontFamily: "Sans", fontWeight: 600, fontSize: 40, color: "rgba(255,255,255,0.92)", marginBottom: 40, letterSpacing: 0.5 }, ref),
      h("div", { fontFamily: "Serif", fontSize: size, lineHeight: 1.3, color: "#fff", textShadow: "0 2px 18px rgba(0,0,0,0.35)" }, text),
    ]),
  ]);

  const svg = await satori(tree, { width: W, height: H, fonts: FONTS });
  return { png: new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng(), theme, size };
}

// ---------- main ----------
// Slots: morning = YouVersion verse of the day; the rest are picked at random from verses.txt.
const SLOTS = ["morning", "afternoon", "evening", "night"];

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

// ---------- other sources: ESV (Crossway) and API.Bible (NLT, NKJV, ...) ----------
const ESV_KEY = process.env.ESV_API_KEY, ABS_KEY = process.env.API_BIBLE_KEY;
const ABS = "https://rest.api.bible/v1";

function bookName(code) {
  if (code === "SNG") return "Song of Solomon";
  const n = BOOKS.find((b) => b[0] === code)[1].split(" ")[0].replace(/^(\d)/, "$1 ");
  return n.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
function humanRef(ids) {
  const [b, c, v1] = ids[0].split(".");
  const v2 = ids[ids.length - 1].split(".")[2];
  return `${bookName(b)} ${c}:${v1}${ids.length > 1 ? "-" + v2 : ""}`;
}
async function esvPassage(ids) {
  const q = humanRef(ids);
  const opts = "include-passage-references=false&include-verse-numbers=false&include-first-verse-numbers=false&include-footnotes=false&include-footnote-body=false&include-headings=false&include-short-copyright=false&include-passage-horizontal-lines=false&include-heading-horizontal-lines=false";
  const res = await fetch(`https://api.esv.org/v3/passage/text/?q=${encodeURIComponent(q)}&${opts}`, { headers: { Authorization: `Token ${ESV_KEY}` } });
  if (!res.ok) throw new Error(`ESV ${q} -> ${res.status}`);
  const j = await res.json();
  const text = (j.passages?.[0] ?? "").replace(/\s+/g, " ").trim();
  if (!text) throw new Error(`No ESV text for ${q}`);
  return { text, ref: (j.canonical ?? q).replace(/[–—]/g, "-") };
}
async function abs(pathname) {
  const res = await fetch(ABS + pathname, { headers: { "api-key": ABS_KEY, Accept: "application/json" } });
  if (!res.ok) throw new Error(`API.Bible ${pathname} -> ${res.status} ${await res.text()}`);
  return res.json();
}
async function absPassage(bibleId, ids) {
  const pid = ids.length > 1 ? `${ids[0]}-${ids[ids.length - 1]}` : ids[0];
  const r = await abs(`/bibles/${bibleId}/passages/${pid}?content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=false`);
  const text = String(r.data?.content ?? "").replace(/¶/g, "").replace(/\[\d+\]/g, "").replace(/\s+/g, " ").trim();
  if (!text) throw new Error(`No text for ${pid}`);
  return { text, ref: (r.data?.reference ?? humanRef(ids)).replace(/[–—]/g, "-") };
}

// All versions you can use: YouVersion, plus ESV and API.Bible when their keys are set.
async function allVersions() {
  const out = [];
  const list = await yv("/bibles?language_ranges[]=eng").catch(() => null);
  for (const b of list ? (list.data ?? list.bibles ?? list) : [])
    out.push({ key: String(b.id), abbreviation: b.abbreviation ?? "", title: b.title ?? b.name ?? "", fetch: (ids) => fetchPassage(b.id, ids) });
  if (ESV_KEY) out.push({ key: "esv", abbreviation: "ESV", title: "English Standard Version (Crossway)", fetch: esvPassage });
  if (ABS_KEY) {
    const r = await abs("/bibles?language=eng").catch((e) => { console.log(String(e)); return null; });
    const seen = new Set(out.map((v) => v.abbreviation.toUpperCase()));
    for (const b of r?.data ?? []) {
      const ab = b.abbreviationLocal || b.abbreviation || "";
      if (!ab || seen.has(ab.toUpperCase())) continue;
      seen.add(ab.toUpperCase());
      out.push({ key: `abs:${b.id}`, abbreviation: ab, title: `${b.nameLocal || b.name} (API.Bible)`, fetch: (ids) => absPassage(b.id, ids) });
    }
  }
  return out;
}

async function buildDay() {
  const date = londonDate();
  const config = readJson("config.json", {});
  const versions = await allVersions();
  fs.writeFileSync("docs/bibles.json", JSON.stringify(versions.map(({ key, abbreviation, title }) => ({ id: key, abbreviation, title })), null, 1));

  // Your default version (morning verse, and list lines without a version).
  const defKey = String(config.bibleId || (await findBibleId()));
  const defVersion = versions.find((v) => v.key === defKey) ?? { key: defKey, abbreviation: "", fetch: (ids) => fetchPassage(defKey, ids) };
  const label = config.label || defVersion.abbreviation || "";

  // Your list: one reference per line; blank lines and lines starting with # are ignored.
  // Optional version at the end of a line, e.g. "John 3:16 AMP" or "Lam 3:22-23 ESV".
  const lines = fs.existsSync("verses.txt") ? fs.readFileSync("verses.txt", "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : [];
  const skipped = [], pool = [];
  const findVersion = (tok) => {
    const t = tok.toUpperCase(), ab = (v) => v.abbreviation.toUpperCase();
    return versions.find((v) => ab(v) === t) ?? versions.find((v) => ab(v).startsWith(t)) ?? versions.find((v) => ab(v).replace(/^ENG/, "").startsWith(t));
  };
  for (const line of lines) {
    let ids = parseRef(line), version = null;
    if (!ids) {
      const m = line.match(/^(.*\d)\s+([A-Za-z][A-Za-z0-9]{1,11})$/);
      const refIds = m && parseRef(m[1]);
      if (refIds) {
        const v = findVersion(m[2]);
        if (!v) { skipped.push({ line, reason: `Version ${m[2].toUpperCase()} isn't available` }); continue; }
        ids = refIds; version = { fetch: v.fetch, label: m[2].toUpperCase() };
      }
    }
    if (ids) pool.push({ line, ids, version }); else skipped.push({ line, reason: "Not recognised as a reference" });
  }

  const morningIds = await votdIds();
  const r = rng(date + "|picks");
  const remaining = pool.filter((p) => p.version || p.ids.join("+") !== morningIds.join("+"));
  const status = { date, bible: { id: defKey, label }, slots: {}, skipped, listSize: pool.length };
  let morning = null;

  for (const slot of SLOTS) {
    let verse = null, verseLabel = label;
    if (slot === "morning") {
      verse = morning = await defVersion.fetch(morningIds);
    } else {
      while (!verse && remaining.length) {
        const pick = remaining.splice(Math.floor(r() * remaining.length), 1)[0];
        try {
          verse = await (pick.version?.fetch ?? defVersion.fetch)(pick.ids);
          if (pick.version) verseLabel = pick.version.label;
        } catch (e) { console.log(String(e)); skipped.push({ line: pick.line, reason: "Not found in this translation" }); }
      }
      if (!verse) verse = morning; // list empty or used up: repeat the morning verse
    }
    const ref = `${verse.ref} ${verseLabel}`.trim();
    const { png, theme } = await render({ text: verse.text, ref, seed: `${date}|${slot}` });
    fs.writeFileSync(`docs/${slot}.png`, png);
    if (slot === "morning") fs.writeFileSync("docs/today.png", png); // the original single Shortcut keeps working
    status.slots[slot] = { ref, theme, verse: { text: verse.text } };
    console.log(`${date} ${slot}: ${ref} (${theme})`);
  }
  fs.writeFileSync("docs/status.json", JSON.stringify(status, null, 2));
  fs.writeFileSync("docs/today.json", JSON.stringify({ date, text: morning.text, ref: status.slots.morning.ref, theme: status.slots.morning.theme }, null, 2));
  if (skipped.length) console.log("Skipped:", skipped.map((s) => s.line).join(", "));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  if (args.text) {
    const out = args.out ?? "sample.png";
    const { png, theme, size } = await render({ text: args.text, ref: args.ref ?? "", seed: args.seed ?? londonDate(), theme: args.theme });
    fs.writeFileSync(out, png);
    console.log(`${args.ref} -> ${out} (theme ${theme}, ${size}px)`);
  } else {
    await buildDay();
  }
}
