// PaintScout quote -> draft work order fields. Deterministic, no AI.
// Allow-list only: nothing is copied from the quote unless it is named here.
// Never copied: any price or total, customer phone or email, terms, discounts, option or archived items.

const RED = /color:\s*(#d0021b|#ff0000|#e00|rgb\(\s*208\s*,\s*2\s*,\s*27\s*\)|red)/i;
const SECTION = /^(surfaces|application|excluded|materials(\s*\+\s*cleanup)?|notes?)\s*:?\s*$/i;
const MONEY_LINE = /\$|quoted price|included in the (quoted )?price|price\b|deposit|discount|invoice|payment/i;
const FLOOR = /^(downstairs|upstairs|main floor|main level|first floor|second floor|third floor|basement|lower level|upper level)$/i;
const NOTES_HEADER = /^(job notes|notes|special notes|crew notes|important)$/i;
// Noah's standard template lines: customer wording for prep, cleanup and products. Never scope.
const TEMPLATE = /^(interior|exterior)\s+(preparation|prep|products?( and application)?)\s*$/i;
const NON_PAINT = /\b(repair|replace|replacement|carpentr\w*|install\w*|rot|rotted|drywall|demo\w*|framing)\b/i;
const ASSUMED = /^(clean\s*up|cleanup)\b/i; // things every sub already does (Noah's rule)

const clean = (s) =>
  String(s ?? "")
    .replace(/ /g, " ")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const titleCase = (s) => clean(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// Text lines of an item's description, with a flag for lines Noah colored red (his "pay attention" marker).
function lines(item) {
  const out = [];
  const html = String(item.descriptionHtml || "");
  if (html) {
    for (const p of html.split(/<\/p>|<br\s*\/?>/i)) {
      const red = RED.test(p);
      const text = clean(p.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
      if (text) out.push({ text, red });
    }
  } else {
    for (const l of String(item.description || "").split(/\n/)) {
      const text = clean(l);
      if (text) out.push({ text, red: false });
    }
  }
  return out;
}

// Split "a, b (see Option B), c" on commas outside parentheses.
function splitList(s) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map(clean).filter(Boolean).map((x) => x.replace(/^and\s+/i, ""));
}
const isAreaHeader = (t) => t.length <= 60 && t === t.toUpperCase() && /[A-Z]/.test(t) && !/^[•\-*]/.test(t);
const bullet = (t) => /^[•\-*]\s*/.test(t);
const unbullet = (t) => clean(t.replace(/^[•\-*]\s*/, ""));

// One quote item -> parts.
function parseItem(item) {
  const r = { name: clean(item.name), included: "", surfaces: [], application: [], excluded: [], red: [], loose: [], notes: [] };
  let floor = "";
  r.categories = new Set();
  let area = "";
  let sub = ""; // a plain sub-area line inside Surfaces ("Main two-story house"); ends with that section
  let sec = "";
  r.sections = new Set();
  for (const { text, red } of lines(item)) {
    if (/^[=_\-*~]{3,}$/.test(text)) continue;
    if (/^included:/i.test(text)) {
      r.included = clean(text.replace(/^included:\s*/i, ""));
      continue;
    }
    if (SECTION.test(text)) {
      sec = text.toLowerCase().startsWith("materials") ? "materials" : text.toLowerCase().replace(/[^a-z]/g, "");
      r.sections.add(sec);
      sub = "";
      continue;
    }
    if (isAreaHeader(text) && FLOOR.test(text)) {
      floor = titleCase(text);
      area = "";
      sub = "";
      sec = "";
      continue;
    }
    if (isAreaHeader(text) && NOTES_HEADER.test(text)) {
      sec = "jobnotes";
      area = "";
      continue;
    }
    if (isAreaHeader(text)) {
      area = titleCase(text) + (floor ? ` (${floor.toLowerCase()})` : "");
      if (isCategory(area, r.name)) r.categories.add(normLabel(area));
      sub = "";
      sec = "";
      continue;
    }
    // Inline exclusions: "Excluded: Front door, ceiling (see Option B)"
    const inl = text.match(/^excluded:\s*(.+)$/i);
    if (inl) {
      const where0 = sub || (area && !/^all rooms/i.test(area) ? area : "");
      for (const part of splitList(inl[1])) r.excluded.push({ area: where0, thing: cap(part), categoryHeader: false });
      continue;
    }
    // A non-bullet line inside Surfaces can be a sub-area ("Main two-story house").
    if (!bullet(text) && sec === "surfaces" && text.length <= 50 && !/[.:]$/.test(text)) {
      sub = cap(text);
      continue;
    }
    const t = bullet(text) ? unbullet(text) : text;
    if (red) r.red.push(t);
    if (sec === "materials") continue; // customer-facing money language lives here
    if (MONEY_LINE.test(t)) continue;
    const where = sub || (area && !/^all rooms$/i.test(area) ? area : "");
    if (sec === "jobnotes") {
      r.notes.push(t);
      continue;
    }
    // Bullets right under a room header, with no section word, are that room's surfaces.
    if (!sec && where && bullet(text)) sec = "surfaces";
    if (sec === "surfaces") r.surfaces.push(where ? `${where}: ${t}` : t);
    else if (sec === "application") {
      if (!ASSUMED.test(t)) r.application.push(t);
    } else if (sec === "excluded") r.excluded.push({ area: where, thing: t, categoryHeader: isCategory(area, r.name) });
    else if (!red) r.loose.push(t);
  }
  return r;
}

const STOP = new Set(["main", "room", "rooms", "repaint", "paint", "painting", "including", "with", "only", "where", "needed", "the", "and", "for", "all", "plus", "each", "after"]);
const stem = (w) => (w === "hallways" || w === "hallway" ? "hall" : w.replace(/ies$/, "y").replace(/s$/, ""));
function keywordsOf(s) {
  return new Set(
    clean(s)
      .toLowerCase()
      .replace(/\(.*?\)/g, " ")
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map(stem),
  );
}
const SALES = /\s*\(([^)]*(quoted separately|option|see )[^)]*)\)/gi;
const parts = (t) => clean(t.replace(SALES, "")).split(/,\s*(?:and\s+)?|\s+and\s+/i).map(clean).filter(Boolean);

// "BASEBOARD" under the line "Baseboard Repaint" names the line, not a room: same words both ways.
function isCategory(area, name) {
  const a = keywordsOf(area || "");
  const n = keywordsOf(name || "");
  return a.size > 0 && a.size === n.size && [...a].every((w) => n.has(w));
}

// Is a thing covered by an included line? With a room, the line must mention that room;
// otherwise one accepted line name must contain every word.
// Is a thing covered by an included line?
// - A room named in the thing itself ("Dining room crown") wins over the section's room.
// - A line counts for a room only if its label is that exact room, or it is a trade line
//   ("Baseboard: ... living room, kitchen") that names the room in its text.
const normLabel = (x) => clean(x).toLowerCase();
function covered(thing, area, includedLines, itemNames, roomWords, categories) {
  const k = [...keywordsOf(thing)];
  if (!k.length) return false;
  const own = k.filter((w) => roomWords.has(w));
  const areaWords = [...keywordsOf(String(area || "").replace(/\(.*?\)/g, ""))].filter((w) => !["downstair", "upstair"].includes(w));
  for (const line of includedLines) {
    const i = line.indexOf(":");
    const pfx = i > -1 ? line.slice(0, i) : "";
    const lk = keywordsOf(line);
    if (!k.every((w) => lk.has(w))) continue;
    const trade = !pfx || categories.has(normLabel(pfx));
    if (own.length) {
      if (own.every((w) => keywordsOf(pfx).has(w)) || (trade && own.every((w) => lk.has(w)))) return true;
    } else if (area) {
      if (normLabel(pfx) === normLabel(area) || (trade && areaWords.length && areaWords.every((w) => lk.has(w)))) return true;
    } else return true;
  }
  const need = own.length ? own : area ? areaWords : [];
  return itemNames.some((n) => {
    const nk = keywordsOf(n);
    return k.every((w) => nk.has(w)) && need.every((w) => nk.has(w));
  });
}

// Item exclusions mean "not part of this line", not always "not part of the job".
// Drop the parts another accepted line covers, strip sales wording, remove repeats.
function settleExclusions(excluded, includedLines, itemNames, categories) {
  const roomWords = new Set();
  for (const e of excluded) if (e.area && !e.categoryHeader) keywordsOf(e.area).forEach((w) => roomWords.add(w));
  for (const l of includedLines) if (l.includes(":")) keywordsOf(l.split(":")[0]).forEach((w) => roomWords.add(w));
  ["window", "trim", "baseboard", "crown", "molding", "ceiling", "wall", "door", "siding", "fascia", "soffit"].forEach((w) => roomWords.delete(w));
  const keep = [];
  const dropped = [];
  for (const e of excluded) {
    const sales = SALES.test(e.thing);
    SALES.lastIndex = 0;
    let text = clean(e.thing.replace(SALES, ""));
    if (sales || e.categoryHeader) {
      const ps = parts(e.thing);
      const area = e.categoryHeader ? "" : e.area;
      const left = ps.filter((p) => !covered(p, area, includedLines, itemNames, roomWords, categories));
      if (!left.length) {
        dropped.push(`${e.area ? e.area + ": " : ""}${e.thing}`);
        continue;
      }
      if (left.length < ps.length) dropped.push(`${e.area ? e.area + ": " : ""}${ps.filter((p) => !left.includes(p)).join(", ")}`);
      text = left.length === ps.length ? text : left.join(" and ");
    }
    keep.push({ area: e.categoryHeader ? "" : e.area, text: cap(text) });
  }
  // Repeats: same text, or a smaller line inside a bigger one for the same room.
  const out = [];
  for (const k of keep) {
    const kw = keywordsOf(k.text);
    const bigger = keep.some((o) => o !== k && o.area === k.area && o.text !== k.text && [...kw].every((w) => keywordsOf(o.text).has(w)) && keywordsOf(o.text).size > kw.size);
    const line = k.area ? `${k.area}: ${k.text}` : k.text;
    if (!bigger && !out.includes(line)) out.push(line);
  }
  return { keep: out, dropped };
}

// Near-duplicate prep lines: keep the fuller one.
function settlePrep(lines) {
  const out = [];
  for (const l of lines) {
    const kw = keywordsOf(l);
    if (lines.some((o) => o !== l && [...kw].every((w) => keywordsOf(o).has(w)) && keywordsOf(o).size > kw.size)) continue;
    if (!out.some((o) => o.toLowerCase() === l.toLowerCase())) out.push(l);
  }
  return out;
}

const typeOf = (q) => {
  const id = String(q.quoteType?.id || "").toLowerCase();
  const label = clean(q.quoteType?.label || "");
  if (id === "int" || /interior/i.test(label)) return "Interior";
  if (id === "ext" || /exterior/i.test(label)) return "Exterior";
  return label.replace(/^residential\s+/i, "") || "Job";
};

const numbersOf = (q) => {
  const n = new Set();
  const add = (v) => {
    const x = Number(v);
    if (Number.isFinite(x) && x >= 100) {
      n.add(String(Math.round(x)));
      n.add(x.toFixed(2).replace(/\.00$/, ""));
    }
  };
  for (const v of Object.values(q.totals || {})) if (typeof v === "number") add(v);
  for (const list of ["items", "optionItems", "archivedItems", "additionalWorkItems", "pendingItems"])
    for (const it of q[list] || []) {
      add(it.price);
      for (const s of it.subItems || []) add(s.price);
    }
  return [...n];
};

// Main entry. Returns { fields, facts, photos, priceNumbers, links, notes }.
export function fromPaintScout(q) {
  if (!q || typeof q !== "object" || !q.id) throw new Error("Not a PaintScout quote (no id).");
  const type = typeOf(q);
  const contact = q.contact || {};
  const last = clean(contact.lastName) || clean(contact.firstName) || "Customer";
  const ja = q.jobAddress || {};
  const street = clean(ja.address) || clean(contact.address);
  const city = clean(ja.city) || clean(contact.city);
  const state = clean(ja.province || ja.state) || clean(contact.state);
  const zip = clean(ja.postal || ja.zip) || clean(contact.zip);
  const address = street ? [street, city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
  const src = { source: "paintscout", ref: `quote #${q.number ?? ""} ${q.id}`.trim() };

  const all = (q.items || []).filter((i) => i && (i.name || i.description || i.descriptionHtml));
  const templates = all.filter((i) => TEMPLATE.test(clean(i.name)));
  const items = all.filter((i) => !TEMPLATE.test(clean(i.name)));
  const parsed = items.map(parseItem);
  // From the products template: "Walls: 2 coats of [Product Name]" gives surfaces and coats, never a product.
  const templatePaint = [];
  for (const t of templates)
    for (const { text } of lines(t)) {
      const m = text.match(/^([^:]{2,60}):\s*(\d+)\s+coats?\b/i);
      if (m) templatePaint.push({ surface: clean(m[1]), coats: m[2] });
    }

  const surfaces = [];
  const application = [];
  let excluded = [];
  const different = [];
  const photos = [];
  const unsure = [];
  for (let i = 0; i < parsed.length; i++) {
    const p = parsed[i];
    const it = items[i];
    for (const s of p.surfaces) if (!surfaces.includes(s)) surfaces.push(s);
    for (const a of p.application) if (!application.some((x) => x.toLowerCase() === a.toLowerCase())) application.push(a);
    excluded.push(...p.excluded);
    const files = (it.files || []).filter((f) => /^https:\/\//.test(f.src || "")).map((f) => ({ url: f.src, title: clean(f.title || ""), item: p.name }));
    // Item with no Surfaces section. Painting work: its name becomes the included line.
    // Other trades (repair, carpentry): never put in the sub's scope automatically; ask.
    // A prep-only line (Application but no Surfaces) adds prep, not scope.
    p.prepOnly = !p.surfaces.length && p.sections.has("application");
    if (!p.surfaces.length && p.name && !p.prepOnly) {
      if (NON_PAINT.test([p.name, p.included].join(" "))) {
        unsure.push({ item: p.name, text: clean([p.included, ...p.loose, ...p.red].join(" ")), files });
        continue;
      }
      surfaces.push(p.name);
    }
    if (p.red.length) different.push({ text: p.red.join(" "), item: p.name, files });
    else photos.push(...files);
    if (clean(it.crewNote)) different.push({ text: clean(it.crewNote), item: p.name, files: [], crewNote: true });
    for (const n of p.notes) different.push({ text: n, item: p.name, files: [], jobNote: true });
  }
  const names = parsed.filter((p) => !p.prepOnly && !unsure.some((u) => u.item === p.name)).map((p) => p.name);
  const categories = new Set(parsed.flatMap((p) => [...p.categories]));
  const settled = settleExclusions(excluded, surfaces, names, categories);
  excluded = settled.keep;
  const prep = settlePrep(application);

  const first = parsed[0] || {};
  const others = parsed.slice(1).filter((p) => names.includes(p.name)).map((p) => p.name);
  const summary = clean([first.included || first.name, others.length ? `Also: ${others.join("; ")}.` : ""].filter(Boolean).join(" "));

  const hours = Number(q.totals?.hours) || items.reduce((n, i) => n + (Number(i.hours) || 0), 0);

  // Products from the work-order view (materials), never prices.
  const paint = [];
  for (const it of q.items || []) {
    for (const m of it.materials || []) {
      const product = clean(m.label || m.name || m.product?.label || "");
      if (!product) continue;
      paint.push({ surface: clean(m.surface || it.name || ""), product, color: clean(m.color || ""), sheen: clean(m.sheen || "") });
    }
  }

  const fields = {
    title: `${type} Repaint · ${last}`,
    status: "draft",
    address,
    beforeArrive: city ? [["Location", city]] : [],
    summary,
    included: surfaces,
    notIncluded: excluded,
    prep,
    callNoah: ["Rotten or soft wood", "Customer asks for extra work", "Running behind"],
  };
  if (hours > 0) fields.schedule = [["Est. hours", String(Math.round(hours * 10) / 10)]];

  const facts = [
    { key: "type", value: type, confidence: "high", ...src },
    { key: "customer", value: last, confidence: "high", ...src },
    { key: "customerStatus", value: q.status || "", confidence: "high", ...src },
  ];
  if (address) facts.push({ key: "address", value: address, confidence: "high", ...src });
  if (city) facts.push({ key: "location", value: city, confidence: "high", ...src });
  if (hours > 0) facts.push({ key: "Est. hours", value: String(Math.round(hours * 10) / 10), confidence: "medium", note: "PaintScout estimated hours", ...src });
  for (const p of paint) facts.push({ key: "paint", value: p, confidence: "medium", note: "From PaintScout materials", ...src });
  for (const p of templatePaint) facts.push({ key: "paint", value: p, confidence: "medium", note: "From the quote's standard products text (product not named)", ...src });
  const allFiles = items.reduce((n, i) => n + (i.files || []).length, 0);
  if (allFiles > 8) facts.push({ key: "note", value: `PaintScout has ${allFiles} photos on this quote; the first 8 were copied to the draft`, confidence: "high", ...src });
  for (const d of settled.dropped) facts.push({ key: "note", value: `Dropped exclusion "${d}" because another accepted line covers it`, confidence: "high", ...src });
  const declinedOptions = (q.optionItems || []).map((o) => clean(o.name)).filter(Boolean);
  if (declinedOptions.length && q.status === "accepted")
    facts.push({ key: "note", value: `Options not in the accepted quote: ${declinedOptions.join("; ")}`, confidence: "high", ...src });

  return {
    fields,
    different,
    photos,
    unsure,
    paint,
    facts,
    priceNumbers: numbersOf(q),
    links: { paintscoutQuoteId: q.id, paintscoutQuoteNumber: q.number ?? null, paintscoutContactId: q.contactId || contact.id || "" },
    customerStatus: q.status || "",
  };
}
