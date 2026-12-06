// Facts (what each source says) and gaps (what is known, missing, uncertain or contradictory).
// Deterministic, no AI. A fact never overwrites a value Noah set himself (job.humanSet).

const ROWS = ["Start", "End", "Days", "Arrive", "Out by", "Walkthrough (tentative)", "Est. hours", "Your pay", "Paid"];
const LISTS = ["included", "notIncluded", "different", "prep", "checklist", "callNoah"];
const TEXTS = ["address", "access", "summary", "notes"];
const BEFORE = { location: "Location", paintPickup: "Paint pickup", driveTime: "Drive time" };
export const FACT_KEYS = [...ROWS, ...LISTS, ...TEXTS, ...Object.keys(BEFORE), "sub", "paint", "question", "note", "type", "customer", "customerStatus", "scopeDecision"];

const SOURCE_NAMES = { paintscout: "PaintScout", notion: "Notion", plaud: "Plaud recording", gmail: "Gmail", calendar: "Calendar", texts: "Texts", noah: "Noah", "sw-label": "SW label", photo: "Photo", sub: "Sub" };
export const sourceName = (s) => SOURCE_NAMES[s] || s || "Unknown";

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
// Compare values loosely: "Fri, Dec 18" = "2026-12-18" = "12/18"; "$900" = "900"; case and spacing ignored.
export function norm(key, v) {
  const s = String(v ?? "").trim().toLowerCase();
  if (["Start", "End"].includes(key)) {
    let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${+m[2]}-${+m[3]}`;
    m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})/);
    if (m) return `${MONTHS[m[1]]}-${+m[2]}`;
    m = s.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (m) return `${+m[1]}-${+m[2]}`;
  }
  if (["Your pay", "Days", "Est. hours"].includes(key)) {
    const m = s.replace(/,/g, "").match(/\d+(\.\d+)?/);
    if (m) return String(+m[0]);
  }
  return s.replace(/[^a-z0-9]+/g, " ").trim();
}

const empty = (v) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
const row = (job, k) => (job.schedule || []).find((r) => r[0] === k)?.[1] || "";
const setRow = (job, list, k, v) => {
  job[list] = (job[list] || []).filter((r) => r[0] !== k);
  if (!empty(v)) job[list].push([k, String(v)]);
  const at = (r) => (ROWS.indexOf(r[0]) < 0 ? 99 : ROWS.indexOf(r[0]));
  if (list === "schedule") job.schedule.sort((a, b) => at(a) - at(b));
};

export function getField(job, key) {
  if (ROWS.includes(key)) return row(job, key);
  if (BEFORE[key]) return (job.beforeArrive || []).find((r) => r[0] === BEFORE[key])?.[1] || "";
  if (key === "sub") return job.subName || "";
  if (TEXTS.includes(key)) return job[key] || "";
  if (LISTS.includes(key)) return key === "different" ? (job.different || []).map((d) => d.text) : job[key] || [];
  return undefined;
}
export function setField(job, key, value) {
  if (ROWS.includes(key)) return setRow(job, "schedule", key, value);
  if (BEFORE[key]) return setRow(job, "beforeArrive", BEFORE[key], value);
  if (key === "sub") return void (job.subName = String(value || ""));
  if (TEXTS.includes(key)) return void (job[key] = String(value || ""));
}
const fieldOfKey = (key) => (ROWS.includes(key) ? "schedule" : BEFORE[key] ? "beforeArrive" : key === "sub" ? "subName" : key);

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Record facts and apply the safe ones. Returns { applied:[key], conflicts:[key], recorded:n }.
export function applyFacts(job, facts, by) {
  job.facts = job.facts || {};
  job.humanSet = job.humanSet || {};
  const now = new Date().toISOString();
  const out = { applied: [], conflicts: [], recorded: 0, skipped: [] };
  for (const f of facts) {
    const key = String(f.key || "");
    if (!FACT_KEYS.includes(key)) {
      out.skipped.push(key);
      continue;
    }
    const rec = { value: f.value, source: String(f.source || "unknown").slice(0, 30), ref: String(f.ref || "").slice(0, 300), note: String(f.note || "").slice(0, 300), confidence: ["high", "medium", "low"].includes(f.confidence) ? f.confidence : "medium", at: now, by };
    const store = key === "paint" ? `paint|${slug(f.value?.surface)}` : key;
    const list = (job.facts[store] = job.facts[store] || []);
    const same = list.find((x) => JSON.stringify(x.value) === JSON.stringify(rec.value) && x.source === rec.source && x.ref === rec.ref);
    if (same) continue;
    list.push(rec);
    if (list.length > 20) list.splice(0, list.length - 20);
    out.recorded++;
    if (key === "scopeDecision") {
      // A source says outright whose work a PaintScout line is: {item, sub: true|false}. High confidence only.
      const v = rec.value || {};
      const id = "scope:" + slug(v.item).slice(0, 60);
      if (rec.confidence === "high" && v.item && !(job.answered || {})[id]) {
        job.answered = { ...(job.answered || {}), [id]: { at: now, answer: v.sub ? "yes" : "no", by, source: rec.source, ref: rec.ref } };
        if (v.sub && !(job.included || []).some((x) => slug(x) === slug(v.item))) job.included = [...(job.included || []), String(v.item)];
        out.applied.push(key);
      }
      continue;
    }
    if (f.apply === false || ["question", "note", "type", "customer", "customerStatus"].includes(key)) continue;
    if (rec.confidence === "low") continue; // low-confidence facts are only shown, never applied
    if (key === "paint") {
      if (applyPaint(job, rec.value)) out.applied.push(store);
      continue;
    }
    if (LISTS.includes(key)) {
      const v = String(rec.value || "").trim();
      if (!v) continue;
      if (key === "different") {
        job.different = job.different || [];
        if (!job.different.some((d) => slug(d.text) === slug(v))) {
          job.different.push({ text: v, photos: [] });
          out.applied.push(key);
        }
      } else {
        job[key] = job[key] || [];
        if (!job[key].some((x) => slug(x) === slug(v))) {
          job[key].push(v);
          out.applied.push(key);
        }
      }
      continue;
    }
    if (job.humanSet[key]) continue;
    const cur = getField(job, key);
    if (empty(cur)) {
      setField(job, key, rec.value);
      out.applied.push(key);
    } else if (norm(key, cur) !== norm(key, rec.value)) out.conflicts.push(key);
  }
  return out;
}

function applyPaint(job, v) {
  if (!v || !v.surface) return false;
  job.paint = job.paint || [];
  let p = job.paint.find((x) => slug(x.surface) === slug(v.surface));
  if (!p) {
    p = { surface: String(v.surface) };
    job.paint.push(p);
  }
  let changed = false;
  for (const k of ["color", "swatch", "product", "sheen", "coats", "orderNumber", "notes"]) {
    if (!empty(v[k]) && empty(p[k]) && !job.humanSet?.[`paint|${slug(v.surface)}|${k}`]) {
      p[k] = String(v[k]);
      changed = true;
    }
  }
  return changed;
}

// What a sub work order needs (from the work-order skill). stage: "send" = before the link goes to a sub,
// "sign" = only needed once the sub accepts (address, access).
const REQUIRED = [
  { key: "Start", label: "Start date", stage: "send" },
  { key: "End", label: "End date", stage: "send" },
  { key: "Days", label: "Number of days", stage: "send" },
  { key: "Arrive", label: "Arrival time", stage: "send" },
  { key: "Out by", label: "Out-by time", stage: "send" },
  { key: "Walkthrough (tentative)", label: "Walkthrough time", stage: "send" },
  { key: "Est. hours", label: "Estimated hours", stage: "send" },
  { key: "sub", label: "Sub", stage: "send" },
  { key: "Your pay", label: "Sub pay", stage: "send" },
  { key: "Paid", label: "When the sub gets paid", stage: "send" },
  { key: "location", label: "City", stage: "send" },
  { key: "paintPickup", label: "Paint pickup", stage: "send" },
  { key: "summary", label: "Job summary", stage: "send" },
  { key: "included", label: "What is included", stage: "send" },
  { key: "notIncluded", label: "What is not included", stage: "send" },
  { key: "address", label: "Street address", stage: "sign" },
  { key: "access", label: "How they get in", stage: "sign" },
];

const srcList = (facts) => facts.map((f) => ({ value: f.value, source: f.source, name: sourceName(f.source), ref: f.ref, note: f.note, confidence: f.confidence, at: f.at }));

export function computeGaps(job) {
  const facts = job.facts || {};
  const human = job.humanSet || {};
  const items = [];
  for (const r of REQUIRED) {
    const cur = getField(job, r.key);
    const fs = facts[r.key] || [];
    const usable = fs.filter((f) => f.confidence !== "low");
    const distinct = [...new Map(usable.map((f) => [norm(r.key, f.value), f])).values()];
    const it = { key: r.key, label: r.label, stage: r.stage, value: cur, sources: srcList(fs) };
    if (human[r.key] && !empty(cur)) it.state = "known";
    else if (distinct.length > 1) it.state = "conflict";
    else if (empty(cur)) it.state = fs.length ? "uncertain" : "missing";
    else if (usable.length && distinct.length === 1 && norm(r.key, distinct[0].value) !== norm(r.key, cur) && !LISTS.includes(r.key)) it.state = "conflict";
    else if (!usable.length && fs.length) it.state = "uncertain";
    else it.state = "known";
    if (it.state === "conflict") it.options = distinct.map((f) => ({ value: f.value, name: sourceName(f.source), ref: f.ref }));
    items.push(it);
  }

  // Paint: at least one entry, and each needs color, sheen, product, coats.
  const paint = job.paint || [];
  if (!paint.length) items.push({ key: "paint", label: "Paint (color, sheen, product, coats)", stage: "send", state: "missing", value: "", sources: [] });
  for (const p of paint) {
    const missing = ["color", "sheen", "product", "coats"].filter((k) => empty(p[k]) && empty(p.detail));
    const pf = facts[`paint|${slug(p.surface)}`] || [];
    const conflicts = [];
    const unsureParts = [];
    for (const k of ["color", "sheen", "product", "coats"]) {
      if (human[`paint|${slug(p.surface)}|${k}`] || human.paint) continue;
      const withK = pf.filter((f) => f.confidence !== "low" && !empty(f.value?.[k]));
      const vals = [...new Set(withK.map((f) => slug(f.value[k])))];
      if (vals.length > 1) conflicts.push(k);
      else if (!empty(p[k]) && withK.length && withK.every((f) => f.confidence !== "high")) unsureParts.push(k);
    }
    items.push({
      key: `paint|${slug(p.surface)}`, label: `Paint for ${p.surface}`, stage: "send",
      state: conflicts.length ? "conflict" : missing.length ? "missing" : unsureParts.length ? "uncertain" : "known", missingParts: missing, conflictParts: conflicts, unsureParts,
      value: [p.color, p.product, p.sheen, p.coats && `${p.coats} coats`].filter(Boolean).join(" · "), sources: srcList(pf),
    });
  }

  // Photos
  const nPhotos = (job.photos || []).length + (job.different || []).reduce((n, d) => n + (d.photos || []).length, 0);
  items.push({ key: "photos", label: "Photos", stage: "send", state: nPhotos ? "known" : "missing", value: nPhotos ? `${nPhotos}` : "", sources: [] });

  // Questions a source raised, and scope lines the importer would not decide alone.
  const answered = job.answered || {};
  const custom = [];
  for (const f of facts.question || []) {
    const id = "q:" + slug(f.value).slice(0, 60);
    if (!answered[id]) custom.push({ id, text: String(f.value), source: sourceName(f.source), ref: f.ref });
  }
  for (const u of job.scopeToConfirm || []) {
    const id = "scope:" + slug(u.item).slice(0, 60);
    const short = u.text.length > 140 ? u.text.slice(0, 140).replace(/\s+\S*$/, "") + "..." : u.text;
    if (!answered[id]) custom.push({ id, text: `PaintScout line "${u.item}" (${short}). Is this the sub's work?`, source: "PaintScout", ref: u.item });
  }

  return { items, custom, questions: questionsFor(job, items, custom), counts: count(items, custom) };
}

const count = (items, custom) => {
  const c = { known: 0, missing: 0, uncertain: 0, conflict: 0, questions: 0 };
  for (const i of items) c[i.state]++;
  c.questions = custom.length;
  return c;
};

// Turn gaps into the fewest plain questions. Grouped (dates together, pay together), "send" stage first.
function questionsFor(job, items, custom) {
  const by = Object.fromEntries(items.map((i) => [i.key, i]));
  const open = (k) => by[k] && by[k].state !== "known";
  const q = [];
  const sub = job.subName || "the sub";
  const opt = (i) => i.options.map((o) => `${o.value} (${o.name})`).join(" or ");
  const ask = (id, keys, text, stage = "send") => q.push({ id, keys, text, stage });

  for (const k of ["Start", "End", "Days"]) if (by[k]?.state === "conflict") ask(`c:${k}`, [k], `${by[k].label}: ${opt(by[k])}?`);
  const dates = ["Start", "End", "Days"].filter((k) => open(k) && by[k].state !== "conflict");
  if (dates.length) ask("dates", dates, `Dates: ${dates.map((k) => by[k].label.toLowerCase()).join(", ")}?`);
  const times = ["Arrive", "Out by"].filter(open);
  if (times.length) ask("times", times, times.length === 2 ? "Arrive and out-by times?" : `${by[times[0]].label}?`);
  if (open("Walkthrough (tentative)")) ask("walk", ["Walkthrough (tentative)"], "Walkthrough time (usually right when they finish)?");
  if (open("sub")) ask("sub", ["sub"], by.sub.state === "conflict" ? `Sub: ${opt(by.sub)}?` : "Which sub?");
  const money = ["Your pay", "Paid"].filter(open);
  if (money.length)
    ask("pay", money, by["Your pay"]?.state === "conflict" ? `${sub}'s pay: ${opt(by["Your pay"])}?` : money.length === 2 ? `${cap(sub)}'s pay, and when it's paid?` : money[0] === "Your pay" ? `${cap(sub)}'s pay?` : "When is the sub paid?");
  if (open("Est. hours")) ask("hours", ["Est. hours"], by["Est. hours"].state === "conflict" ? `Estimated hours: ${opt(by["Est. hours"])}?` : "Estimated crew hours?");
  const paintOpen = items.filter((i) => (i.key === "paint" || i.key.startsWith("paint|")) && i.state !== "known");
  if (paintOpen.length) {
    if (paintOpen.some((i) => i.key === "paint")) ask("paint", ["paint"], "Paint: color, sheen, product and coats for each surface?");
    else {
      const job0 = job;
      const parts = paintOpen.map((i) => {
        const surf = i.label.replace(/^Paint for /, "");
        const p = (job0.paint || []).find((x) => `paint|${slug(x.surface)}` === i.key) || {};
        const bits = [];
        const and = (l) => l.join(", ").replace(/, ([^,]*)$/, " and $1");
        if ((i.missingParts || []).length) bits.push(`${surf}: ${and(i.missingParts)}?`);
        if ((i.conflictParts || []).length) bits.push(`${surf}: sources disagree on ${and(i.conflictParts)}.`);
        if ((i.unsureParts || []).length) bits.push(`Confirm ${surf.toLowerCase()}: ${i.unsureParts.map((k) => (k === "coats" && /^\d+$/.test(String(p[k])) ? `${p[k]} coats` : p[k])).filter(Boolean).join(", ")}.`);
        return bits.join(" ");
      });
      ask("paint", paintOpen.map((i) => i.key), `Paint. ${parts.join(" ")}`);
    }
  }
  if (open("paintPickup")) ask("pickup", ["paintPickup"], "Paint pickup: who, which store, what day?");
  if (open("location")) ask("location", ["location"], "Which city is the job in?");
  for (const k of ["summary", "included", "notIncluded"]) if (open(k)) ask(k, [k], `${by[k].label}?`);
  for (const c of custom) ask(c.id, [], c.text);
  if (open("photos")) ask("photos", ["photos"], "Add at least one photo of each area (upload on the work order).");
  for (const k of ["address", "access"]) if (open(k)) ask(k, [k], `${by[k].label}? (needed once the sub accepts)`, "sign");
  return q;
}
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
