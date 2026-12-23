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

// Turn any id form into single-verse ids: "LUK.2.9", "LUK.2.9-10", "LUK.2.9-LUK.2.10", "LUK.2.9+LUK.2.10".
// A range across chapters is kept as its two ends (API.Bible reads that as the full range).
function expandIds(raw) {
  const out = [];
  for (const part of (Array.isArray(raw) ? raw : String(raw).split("+")).map((x) => String(x).trim()).filter(Boolean)) {
    const m = part.match(/^([1-3]?[A-Z]{2,3})\.(\d+)\.(\d+)(?:-(?:([1-3]?[A-Z]{2,3})\.)?(?:(\d+)\.)?(\d+))?$/i);
    if (!m) { out.push(part); continue; }
    const [, book, ch, v1, book2, ch2, v2] = m;
    if (!v2) { out.push(`${book}.${ch}.${v1}`); continue; }
    if ((book2 && book2.toUpperCase() !== book.toUpperCase()) || (ch2 && ch2 !== ch)) { out.push(`${book}.${ch}.${v1}`, `${book2 ?? book}.${ch2 ?? ch}.${v2}`); continue; }
    for (let v = +v1; v <= +v2; v++) out.push(`${book}.${ch}.${v}`);
  }
  return out;
}

async function votdIds() {
  const votd = await yv(`/verse_of_the_days/${dayOfYear(londonDate())}`);
  return expandIds(votd.passage_id ?? votd.usfm ?? votd.reference);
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

// ---------- scenes: 20 layouts, each drawn fresh in the verse's colours ----------
// Every image = one scene x one colour mood, with the details (shapes, positions) generated from the date.
const SEA_LAND = ["#1f4a57", "#163a46", "#0e2a33"];
const f1 = (n) => n.toFixed(1);
function smooth(rand, baseY, amp, waves, phase = rand() * 6.28) {
  let d = `M -20 ${H}`;
  for (let x = -20; x <= W + 20; x += 20) {
    const y = baseY + Math.sin(x / W * Math.PI * waves + phase) * amp + Math.sin(x / W * Math.PI * waves * 2.3 + phase * 1.7) * amp * 0.25;
    d += ` L ${x} ${f1(y)}`;
  }
  return d + ` L ${W + 20} ${H} Z`;
}
const mistBand = (y, h, op) => `<rect x="0" y="${f1(y)}" width="${W}" height="${h}" fill="#fff" opacity="${op.toFixed(2)}" filter="url(#blur)"/>`;
function waterLines(r, top, color, n = 40) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const y = top + 20 + r() * (H - top - 20), w = 60 + r() * 360, x = r() * W;
    s += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="3" fill="${color}" opacity="${(0.05 + r() * 0.12).toFixed(2)}"/>`;
  }
  return s;
}
function pine(x, base, h) {
  const w = h * 0.34;
  return `M ${f1(x)} ${f1(base - h)} L ${f1(x + w * 0.5)} ${f1(base - h * 0.55)} L ${f1(x + w * 0.3)} ${f1(base - h * 0.55)} L ${f1(x + w * 0.7)} ${f1(base - h * 0.15)} L ${f1(x + w * 0.1)} ${f1(base - h * 0.15)} L ${f1(x + w * 0.1)} ${f1(base)} L ${f1(x - w * 0.1)} ${f1(base)} L ${f1(x - w * 0.1)} ${f1(base - h * 0.15)} L ${f1(x - w * 0.7)} ${f1(base - h * 0.15)} L ${f1(x - w * 0.3)} ${f1(base - h * 0.55)} L ${f1(x - w * 0.5)} ${f1(base - h * 0.55)} Z `;
}

const SCENES = {
  mountains({ r, land, hz, mist, rough }) {
    let s = "";
    land.forEach((col, i) => {
      s += `<path d="${ridge(r, hz + i * 230, [220, 150, 100][i], rough)}" fill="${col}"/>`;
      if (i < 2) s += mistBand(hz + i * 230 + 40, 160, mist * 0.35);
    });
    return s;
  },
  peak({ r, land, hz, sunCol }) {
    const px = 300 + r() * 600, top = hz - 650 - r() * 200, base = hz + 260;
    const L = px - 650 - r() * 200, R = px + 650 + r() * 200;
    let s = `<path d="M ${f1(L)} ${base} L ${f1(px - 120)} ${f1(top + 160)} L ${f1(px)} ${f1(top)} L ${f1(px + 140)} ${f1(top + 190)} L ${f1(R)} ${base} Z" fill="${land[0]}"/>`;
    s += `<path d="M ${f1(px - 120)} ${f1(top + 160)} L ${f1(px)} ${f1(top)} L ${f1(px + 140)} ${f1(top + 190)} L ${f1(px + 60)} ${f1(top + 150)} L ${f1(px)} ${f1(top + 210)} L ${f1(px - 60)} ${f1(top + 150)} Z" fill="${sunCol}" opacity="0.55"/>`;
    s += mistBand(base - 120, 200, 0.12);
    s += `<path d="${ridge(r, base + 120, 90, 0.3)}" fill="${land[1]}"/><path d="${ridge(r, base + 420, 70, 0.3)}" fill="${land[2]}"/>`;
    return s;
  },
  rolling({ r, land, hz, mist }) {
    let s = "";
    land.forEach((col, i) => { s += `<path d="${smooth(r, hz + i * 260, 90 - i * 15, 1.2 + r() * 1.2)}" fill="${col}"/>`; if (i < 2) s += mistBand(hz + i * 260 + 60, 140, mist * 0.3); });
    return s;
  },
  dunes({ r, land, hz, sunCol }) {
    let s = "";
    for (let i = 0; i < 4; i++) {
      const base = hz + i * 210, col = land[Math.min(i, 2)];
      s += `<path d="${smooth(r, base, 70 + i * 10, 0.8 + r() * 0.8)}" fill="${col}"/>`;
      s += `<path d="${smooth(r, base + 4, 70 + i * 10, 0.8 + r() * 0.8)}" fill="none" stroke="${sunCol}" stroke-width="3" opacity="0.18"/>`;
    }
    return s;
  },
  sea({ r, t, hz, sunX, sunCol }) {
    let s = `<linearGradient id="seaG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.sky[2]}"/><stop offset="0.25" stop-color="${t.sky[1]}"/><stop offset="1" stop-color="${t.land?.[2] ?? "#0c2a35"}"/></linearGradient>
      <rect x="0" y="${f1(hz)}" width="${W}" height="${f1(H - hz)}" fill="url(#seaG)"/>`;
    for (let i = 0; i < 26; i++) {
      const y = hz + Math.pow(i / 26, 1.6) * (H - hz), amp = 4 + i * 1.6, wl = 120 + i * 18, ph = r() * wl;
      let d = `M -20 ${f1(y)}`;
      for (let x = -20; x <= W + 40; x += 20) d += ` L ${x} ${f1(y + Math.sin((x + ph) / wl * Math.PI * 2) * amp)}`;
      s += `<path d="${d}" fill="none" stroke="#e6f4f1" stroke-width="${f1(1 + i * 0.12)}" opacity="${(0.10 + i * 0.006).toFixed(3)}"/>`;
    }
    return s + `<rect x="${f1(sunX - 90)}" y="${f1(hz)}" width="180" height="700" fill="${sunCol}" opacity="0.12" filter="url(#blur)"/>`;
  },
  lake({ r, t, land, hz, sunX, sunCol }) {
    const ly = hz + 260;
    let s = `<path d="${ridge(r, hz, 160, 0.3)}" fill="${land[0]}"/><path d="${ridge(r, hz + 130, 90, 0.3)}" fill="${land[1]}"/>`;
    s += `<rect x="0" y="${f1(ly)}" width="${W}" height="${f1(H - ly)}" fill="${t.sky[1]}" opacity="0.9"/>` + waterLines(r, ly, "#fff");
    return s + `<rect x="${f1(sunX - 70)}" y="${f1(ly)}" width="140" height="600" fill="${sunCol}" opacity="0.15" filter="url(#blur)"/>`;
  },
  oceanSunrise({ r, t, hz, sunX, sunCol }) {
    let s = `<circle cx="${f1(sunX)}" cy="${f1(hz)}" r="${f1(120 + r() * 60)}" fill="${sunCol}" opacity="0.9"/>`;
    s += `<rect x="0" y="${f1(hz)}" width="${W}" height="${f1(H - hz)}" fill="${t.land?.[1] ?? SEA_LAND[1]}"/>`;
    for (let i = 0; i < 60; i++) {
      const y = hz + 10 + Math.pow(r(), 1.5) * (H - hz), w = 30 + r() * 220 * (1 + (y - hz) / 600);
      s += `<rect x="${f1(sunX - w / 2 + (r() - 0.5) * 120)}" y="${f1(y)}" width="${f1(w)}" height="4" fill="${sunCol}" opacity="${(0.15 + r() * 0.35).toFixed(2)}"/>`;
    }
    return s;
  },
  forest({ r, land, hz, mist }) {
    let s = `<path d="${ridge(r, hz - 40, 120, 0.25)}" fill="${land[0]}" opacity="0.8"/>`;
    [[hz + 160, 150, land[1]], [hz + 420, 260, land[2]]].forEach(([base, h, col], li) => {
      let d = "";
      for (let x = -40; x < W + 40; x += 28 + r() * 30) d += pine(x, base + r() * 40, h * (0.6 + r() * 0.6));
      s += `<path d="${d}" fill="${col}"/><rect x="0" y="${f1(base + 20)}" width="${W}" height="${f1(H - base)}" fill="${col}"/>`;
      if (li === 0) s += mistBand(base - 30, 160, mist * 0.4);
    });
    return s;
  },
  mesas({ r, land, hz }) {
    let s = "";
    [[hz, land[0]], [hz + 250, land[1]], [hz + 520, land[2]]].forEach(([base, col]) => {
      let d = `M -20 ${H} L -20 ${f1(base)}`, x = -20;
      while (x < W + 20) {
        const w = 220 + r() * 320, h = 60 + r() * Math.min(200, w * 0.45), slope = 25 + r() * w * 0.2;
        d += ` L ${f1(x + slope)} ${f1(base - h)} L ${f1(x + w - slope)} ${f1(base - h)} L ${f1(x + w)} ${f1(base)} L ${f1(x + w + 40 + r() * 200)} ${f1(base)}`;
        x += w + 40 + r() * 200;
      }
      s += `<path d="${d} L ${W + 20} ${H} Z" fill="${col}"/>`;
    });
    return s;
  },
  fogValley({ r, land, hz }) {
    let s = "";
    for (let i = 0; i < 7; i++) {
      const col = land[Math.min(2, Math.floor(i / 2.5))];
      s += `<path d="${ridge(r, hz - 150 + i * 150, 110 - i * 8, 0.35)}" fill="${col}" opacity="${(0.45 + i * 0.08).toFixed(2)}"/>`;
      s += mistBand(hz - 110 + i * 150, 90, 0.10);
    }
    return s;
  },
  starfield({ r, land, hz }) {
    let s = `<ellipse cx="${W / 2}" cy="${f1(hz * 0.45)}" rx="900" ry="140" fill="#fff" opacity="0.10" filter="url(#blur)" transform="rotate(${f1(-35 + r() * 70)} ${W / 2} ${f1(hz * 0.45)})"/>`;
    for (let i = 0; i < 260; i++) s += `<circle cx="${f1(r() * W)}" cy="${f1(r() * (hz + 200))}" r="${f1(0.6 + r() * 2.2)}" fill="#fff" opacity="${(0.2 + r() * 0.7).toFixed(2)}"/>`;
    return s + `<path d="${smooth(r, hz + 420, 40, 1.5)}" fill="${land[2]}"/>`;
  },
  aurora({ r, land, hz, sunCol }) {
    let s = "";
    const cols = ["#7fffd4", sunCol, "#9be7ff"];
    for (let i = 0; i < 3; i++) {
      let d = "", y0 = 400 + i * 220 + r() * 120;
      for (let x = -40; x <= W + 40; x += 40) d += `${x === -40 ? "M" : "L"} ${x} ${f1(y0 + Math.sin(x / 300 + i + r() * 0.3) * 90)} `;
      s += `<path d="${d}" fill="none" stroke="${cols[i]}" stroke-width="${f1(70 + r() * 60)}" opacity="0.22" filter="url(#blur)"/>`;
    }
    for (let i = 0; i < 120; i++) s += `<circle cx="${f1(r() * W)}" cy="${f1(r() * hz)}" r="${f1(0.6 + r() * 1.8)}" fill="#fff" opacity="${(0.2 + r() * 0.6).toFixed(2)}"/>`;
    return s + `<path d="${ridge(r, hz + 250, 120, 0.4)}" fill="${land[2]}"/>`;
  },
  rays({ r, land, hz, sunCol }) {
    const ox = r() < 0.5 ? -100 : W + 100, oy = -150;
    let s = "";
    for (let i = 0; i < 7; i++) {
      const a = (ox < 0 ? 0.35 : 2.79) + (ox < 0 ? 1 : -1) * i * 0.13 + r() * 0.05, len = 3200, sp = 0.025 + r() * 0.03;
      s += `<path d="M ${ox} ${oy} L ${f1(ox + Math.cos(a - sp) * len)} ${f1(oy + Math.sin(a - sp) * len)} L ${f1(ox + Math.cos(a + sp) * len)} ${f1(oy + Math.sin(a + sp) * len)} Z" fill="${sunCol}" opacity="${(0.05 + r() * 0.07).toFixed(2)}"/>`;
    }
    return s + `<path d="${smooth(r, hz + 100, 80, 1.4)}" fill="${land[1]}"/><path d="${smooth(r, hz + 380, 60, 1.1)}" fill="${land[2]}"/>`;
  },
  clouds({ r, land, hz, sunCol }) {
    let s = "";
    for (let i = 0; i < 9; i++) {
      const cx = r() * W, cy = 200 + r() * (hz - 200), rx = 220 + r() * 380;
      s += `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(rx * 0.28)}" fill="${i % 3 ? "#fff" : sunCol}" opacity="${(0.08 + r() * 0.14).toFixed(2)}" filter="url(#blur)"/>`;
    }
    return s + `<path d="${smooth(r, hz + 330, 30, 1)}" fill="${land[2]}"/>`;
  },
  bokeh({ r, t, sunCol }) {
    let s = "";
    for (let i = 0; i < 38; i++) {
      const rad = 30 + r() * 160;
      s += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H)}" r="${f1(rad)}" fill="${[sunCol, "#fff", t.sky[2]][i % 3]}" opacity="${(0.05 + r() * 0.13).toFixed(2)}" filter="url(#soft)"/>`;
    }
    return s;
  },
  islands({ r, t, land, hz, sunCol }) {
    let s = `<rect x="0" y="${f1(hz)}" width="${W}" height="${f1(H - hz)}" fill="${t.sky[1]}" opacity="0.95"/>` + waterLines(r, hz, "#fff", 50);
    for (let i = 0; i < 3; i++) {
      const cx = r() * W, w = 140 + r() * 360, h = 60 + r() * 220, y = hz + 10 + i * 40;
      s += `<path d="M ${f1(cx - w / 2)} ${f1(y)} Q ${f1(cx - w / 4)} ${f1(y - h)} ${f1(cx)} ${f1(y - h * 0.9)} Q ${f1(cx + w / 4)} ${f1(y - h)} ${f1(cx + w / 2)} ${f1(y)} Z" fill="${land[i]}"/>`;
      s += `<path d="M ${f1(cx - w / 2)} ${f1(y)} Q ${f1(cx)} ${f1(y + h * 0.5)} ${f1(cx + w / 2)} ${f1(y)} Z" fill="${land[i]}" opacity="0.25"/>`;
    }
    return s;
  },
  field({ r, land, hz, sunCol }) {
    let s = `<path d="${smooth(r, hz, 60, 1)}" fill="${land[0]}"/><path d="${smooth(r, hz + 300, 50, 1.3)}" fill="${land[1]}"/>`;
    let d = "";
    for (let i = 0; i < 420; i++) {
      const x = r() * W, base = H - r() * 380, h = 80 + r() * 220, lean = (r() - 0.5) * 70;
      d += `M ${f1(x)} ${f1(base)} Q ${f1(x + lean * 0.3)} ${f1(base - h * 0.6)} ${f1(x + lean)} ${f1(base - h)} `;
    }
    return s + `<rect x="0" y="${H - 420}" width="${W}" height="420" fill="${land[2]}"/><path d="${d}" fill="none" stroke="${land[2]}" stroke-width="5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${sunCol}" stroke-width="1.2" opacity="0.15"/>`;
  },
  minimal({ r, land, hz, sunX, sunCol }) {
    return `<circle cx="${f1(sunX)}" cy="${f1(hz - 260 - r() * 300)}" r="${f1(36 + r() * 30)}" fill="${sunCol}" opacity="0.85"/>
      <rect x="0" y="${f1(hz + 200)}" width="${W}" height="${f1(H - hz - 200)}" fill="${land[1]}"/><rect x="0" y="${f1(hz + 200)}" width="${W}" height="3" fill="${sunCol}" opacity="0.3"/>`;
  },
  cliffs({ r, t, land, hz }) {
    const left = r() < 0.5, edge = 380 + r() * 300;
    let s = `<rect x="0" y="${f1(hz + 150)}" width="${W}" height="${f1(H - hz)}" fill="${t.sky[1]}" opacity="0.95"/>` + waterLines(r, hz + 150, "#fff", 45);
    let d = left ? `M -20 ${f1(hz - 400)}` : `M ${W + 20} ${f1(hz - 400)}`;
    for (let y = hz - 400; y <= H; y += 60) { const x = edge + (r() - 0.5) * 70 + (y - hz) * 0.08; d += ` L ${f1(left ? x : W - x)} ${f1(y)}`; }
    d += left ? ` L -20 ${H} Z` : ` L ${W + 20} ${H} Z`;
    return s + `<path d="${d}" fill="${land[1]}"/><path d="${ridge(r, hz + 160, 40, 0.3)}" fill="${land[0]}" opacity="0.5" transform="translate(0,-10)"/>`;
  },
  moonWater({ r, t, hz, sunX }) {
    const my = 500 + r() * 400;
    return `<circle cx="${f1(sunX)}" cy="${f1(my)}" r="260" fill="url(#sun)" opacity="0.35"/><circle cx="${f1(sunX)}" cy="${f1(my)}" r="${f1(60 + r() * 30)}" fill="#f3f1e6"/>
      <rect x="0" y="${f1(hz)}" width="${W}" height="${f1(H - hz)}" fill="${t.land?.[2] ?? SEA_LAND[2]}"/>` + waterLines(r, hz, "#f3f1e6", 30) +
      `<rect x="${f1(sunX - 60)}" y="${f1(hz)}" width="120" height="${f1(H - hz)}" fill="#f3f1e6" opacity="0.10" filter="url(#blur)"/>`;
  },
};
const SCENE_NAMES = Object.keys(SCENES);

function background(themeName, seed, sceneName) {
  const t = THEMES[themeName], r = rng(seed);
  r(); r(); // let the seed settle so neighbouring dates/slots diverge
  const scene = sceneName ?? SCENE_NAMES[Math.floor(r() * SCENE_NAMES.length)];
  const hz = 1450 + r() * 300, sunX = 220 + r() * 760;
  const sunCol = t.sun ?? "#dfe8ec", land = t.land ?? SEA_LAND;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${t.sky[0]}"/><stop offset="0.55" stop-color="${t.sky[1]}"/><stop offset="1" stop-color="${t.sky[2]}"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${sunCol}" stop-opacity="0.95"/><stop offset="0.12" stop-color="${sunCol}" stop-opacity="0.7"/><stop offset="1" stop-color="${sunCol}" stop-opacity="0"/>
    </radialGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="40"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="${Math.floor(r() * 999)}"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.06 0"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  const skyScene = !["bokeh"].includes(scene);
  if (t.stars && skyScene && !["starfield", "aurora"].includes(scene))
    for (let i = 0; i < (themeName === "night" ? 200 : 60); i++)
      s += `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * hz * (themeName === "night" ? 0.9 : 0.5)).toFixed(0)}" r="${(0.8 + r() * 2).toFixed(1)}" fill="#fff" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`;
  if (t.moon && skyScene && scene !== "moonWater") {
    const mx = 760 + r() * 240, my = 420 + r() * 220;
    s += `<circle cx="${mx}" cy="${my}" r="300" fill="url(#sun)" opacity="0.3"/><mask id="cres"><rect width="${W}" height="${H}" fill="#fff"/><circle cx="${mx + 30}" cy="${my - 16}" r="62" fill="#000"/></mask><circle cx="${mx}" cy="${my}" r="70" fill="#f3f1e6" mask="url(#cres)"/>`;
  } else if (t.sun && skyScene && !["oceanSunrise", "minimal", "moonWater", "starfield", "aurora"].includes(scene)) {
    s += `<circle cx="${f1(sunX)}" cy="${f1(hz - 40)}" r="${themeName === "sunrise" ? 600 : 460}" fill="url(#sun)"/>`;
  }
  if (t.rain) for (let i = 0; i < 130; i++) {
    const x = r() * W, y = r() * hz, len = 60 + r() * 90;
    s += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - len * 0.18).toFixed(0)}" y2="${(y + len).toFixed(0)}" stroke="#cfdbe2" stroke-width="1.6" opacity="${(0.08 + r() * 0.12).toFixed(2)}"/>`;
  }
  s += SCENES[scene]({ r, t, land, hz, sunX, sunCol, mist: t.mist ?? 0.25, rough: themeName === "storm" ? 0.55 : 0.3 });
  return s + `<rect width="${W}" height="${H}" filter="url(#grain)"/></svg>`;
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

export async function render({ text, ref, seed, theme, scene }) {
  theme = theme ?? pickTheme(text);
  const bg = "data:image/svg+xml;base64," + Buffer.from(background(theme, seed, scene)).toString("base64");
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

  // Default first; if that service fails, fall back to a YouVersion translation.
  const backups = versions.filter((v) => /^\d+$/.test(v.key) && v.key !== defVersion.key);
  const short = (ab) => ab.replace(/UK\d*$|\d+$/, "") || ab;
  async function getVerse(ids, version) {
    if (version) return { verse: await version.fetch(ids), label: version.label };
    for (const v of [defVersion, ...backups]) {
      try {
        const verse = await v.fetch(ids);
        if (v !== defVersion) status.fallback = `Used ${v.abbreviation} because ${label || "the default"} failed`;
        return { verse, label: v === defVersion ? label : short(v.abbreviation) };
      } catch (e) { console.log(`${ids[0]} via ${v.abbreviation || v.key} failed: ${e}`); }
    }
    throw new Error(`No translation could supply ${ids.join("+")}`);
  }
  let morningLabel = label;

  for (const slot of SLOTS) {
    let verse = null, verseLabel = label;
    if (slot === "morning") {
      try { ({ verse, label: verseLabel } = await getVerse(morningIds)); }
      catch (e) {
        console.log(String(e));
        while (!verse && remaining.length) { // verse of the day unavailable: use one from your list
          const pick = remaining.splice(0, 1)[0];
          try { ({ verse, label: verseLabel } = await getVerse(pick.ids, pick.version)); status.fallback = "Verse of the day unavailable; used one from your list"; } catch {}
        }
      }
      if (!verse) throw new Error("Could not get any morning verse");
      morning = verse; morningLabel = verseLabel;
    } else {
      while (!verse && remaining.length) {
        const pick = remaining.splice(Math.floor(r() * remaining.length), 1)[0];
        try { ({ verse, label: verseLabel } = await getVerse(pick.ids, pick.version)); }
        catch (e) { console.log(String(e)); skipped.push({ line: pick.line, reason: "Couldn't be fetched" + (pick.version ? ` in ${pick.version.label}` : "") }); }
      }
      if (!verse) { verse = morning; verseLabel = morningLabel; } // list empty or used up: repeat the morning verse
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
    const { png, theme, size } = await render({ text: args.text, ref: args.ref ?? "", seed: args.seed ?? londonDate(), theme: args.theme, scene: args.scene });
    fs.writeFileSync(out, png);
    console.log(`${args.ref} -> ${out} (theme ${theme}, ${size}px)`);
  } else {
    await buildDay();
  }
}
