// Draft work orders built from PaintScout, then enriched with facts from other sources.
// Rules: never publish (status stays "draft" until Noah marks it sent), never change a job a sub has
// seen or signed (only flag it), never let a customer price reach a sub-visible field.

import { getJob } from "./admin.js";
import { saveJob, newJobId, rnd } from "./store.js";
import { fromPaintScout } from "./paintscout.js";
import { applyFacts, computeGaps } from "./gaps.js";

const SUB_VISIBLE = ["title", "schedule", "beforeArrive", "address", "access", "summary", "different", "included", "notIncluded", "prep", "paint", "checklist", "callNoah", "notes"];
const PS_OWNED = ["title", "summary", "included", "notIncluded", "prep", "address"];
const h = (v) => JSON.stringify(v ?? null);

// ---------- links (permanent ids, never names) ----------

const LINK_KINDS = { paintscoutQuoteId: "psq", paintscoutContactId: "psc", notionCustomerId: "ncu", plaudIds: "plaud", gmailThreadIds: "gmail", calendarEventIds: "cal" };

export async function findByLink(env, kind, value) {
  const k = LINK_KINDS[kind] || kind;
  if (!value) return null;
  const v = await env.JOBS.get(`link:${k}:${String(value).toLowerCase()}`);
  if (!v) return null;
  const ids = v.startsWith("[") ? JSON.parse(v) : [v];
  return ids;
}

export async function setLinks(env, id, job, links) {
  job.links = job.links || {};
  for (const [name, k] of Object.entries(LINK_KINDS)) {
    if (links[name] == null) continue;
    const vals = Array.isArray(links[name]) ? links[name].map(String) : [String(links[name])];
    if (Array.isArray(links[name]) || name.endsWith("Ids")) job.links[name] = [...new Set([...(job.links[name] || []), ...vals])].slice(0, 50);
    else job.links[name] = vals[0];
    for (const v of vals) {
      if (!v) continue;
      const key = `link:${k}:${v.toLowerCase()}`;
      if (k === "psc") {
        const cur = JSON.parse((await env.JOBS.get(key)) || "[]");
        if (!cur.includes(id)) await env.JOBS.put(key, JSON.stringify([...cur, id]));
      } else await env.JOBS.put(key, id);
    }
  }
  if (links.paintscoutQuoteNumber != null) job.links.paintscoutQuoteNumber = links.paintscoutQuoteNumber;
  return job.links;
}

// ---------- customer price guard ----------

export async function priceNumbers(env, id) {
  return JSON.parse((await env.JOBS.get(`psprice:${id}`)) || "[]");
}

// Any customer price number (from the PaintScout quote) found in a field a sub can see.
export function priceLeaks(job, numbers) {
  const leaks = [];
  for (const f of SUB_VISIBLE) {
    if (job[f] == null) continue;
    let text = JSON.stringify(f === "schedule" ? (job[f] || []).filter((r) => r[0] !== "Your pay") : job[f]);
    text = text.replace(/(\d),(\d{3})/g, "$1$2");
    for (const n of numbers) {
      if (String(n).length < 3) continue;
      if (new RegExp(`(^|[^\\d.])${n.replace(".", "\\.")}([^\\d]|$)`).test(text)) leaks.push(`${f} contains ${n}`);
    }
  }
  // Sub pay equal to a customer price is almost always a mix-up.
  const pay = String((job.schedule || []).find((r) => r[0] === "Your pay")?.[1] || "").replace(/[^\d.]/g, "");
  if (pay && numbers.includes(String(Math.round(+pay))) && +pay >= 100) leaks.push(`Sub pay ${pay} equals a customer price in the quote`);
  return leaks;
}

// ---------- import / upsert ----------

async function storePhoto(env, id, url, prefix) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!res || !res.ok) return null;
  const type = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (!/^image\//.test(type)) return null;
  const buf = await res.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > 8 * 1024 * 1024) return null;
  const ext = { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[type] || "jpg";
  const name = `${prefix}-${Date.now().toString(36)}${rnd(4)}.${ext}`;
  await env.JOBS.put(`photo:${id}:${name}`, buf, { metadata: { type } });
  return name;
}

// Create or update the draft for a PaintScout quote. by = "paintscout" (webhook) or "agent:<name>".
export async function upsertFromPaintScout(env, origin, quote, { by, notionPageId, fetchPhotos = true, event = "" }) {
  const imp = fromPaintScout(quote);
  const existing = await findByLink(env, "paintscoutQuoteId", imp.links.paintscoutQuoteId);
  let id = existing?.[0] || null;
  let prev = id ? await getJob(env, origin, id) : null;
  if (id && !prev) id = null; // link to a deleted job: start fresh

  if (!id) {
    id = newJobId(imp.fields.title.split(" · ").pop() + " " + imp.fields.title.split(" ")[0].slice(0, 3));
    const job = { accepted: false, schedule: [], beforeArrive: [], included: [], notIncluded: [], paint: [], photos: [], different: [], checklist: [], callNoah: [], prep: [], ...imp.fields };
    job.different = imp.different.map((d) => ({ text: d.text, photos: [] }));
    job.markupKey = false;
    job.scopeToConfirm = imp.unsure;
    job.customerStatus = imp.customerStatus;
    job.psOwned = Object.fromEntries(PS_OWNED.map((f) => [f, h(job[f])]));
    job.enrichment = { needed: true, reason: `Created from PaintScout quote #${imp.links.paintscoutQuoteNumber}${event ? ` (${event})` : ""}`, since: new Date().toISOString() };
    await setLinks(env, id, job, imp.links);
    if (notionPageId) job.notionPageId = notionPageId;
    applyFacts(job, imp.facts, by);
    if (fetchPhotos) await importPhotos(env, id, job, imp);
    await env.JOBS.put(`psprice:${id}`, JSON.stringify(imp.priceNumbers));
    const { job: saved } = await saveJob(env, id, job, { by, prev: null, action: "create-draft" });
    return { id, created: true, job: saved, gaps: computeGaps(saved), leaks: priceLeaks(saved, imp.priceNumbers) };
  }
  await env.JOBS.put(`psprice:${id}`, JSON.stringify([...new Set([...(await priceNumbers(env, id)), ...imp.priceNumbers])]));

  const job = structuredClone(prev);
  job.customerStatus = imp.customerStatus;
  const changed = [];
  const kept = [];
  if (job.status === "draft") {
    job.psOwned = job.psOwned || {};
    for (const f of PS_OWNED) {
      if (h(job[f]) === h(imp.fields[f])) continue;
      const untouched = !job.psOwned[f] || h(job[f]) === job.psOwned[f];
      if (untouched && !(job.humanSet || {})[f]) {
        job[f] = imp.fields[f];
        job.psOwned[f] = h(imp.fields[f]);
        changed.push(f);
      } else kept.push(f);
    }
    for (const d of imp.different) if (!(job.different || []).some((x) => x.text === d.text)) (job.different = job.different || []).push({ text: d.text, photos: [] });
    job.scopeToConfirm = imp.unsure;
    if (kept.length) applyFacts(job, [{ key: "note", value: `PaintScout quote changed (${kept.join(", ")}) but your edited version was kept`, source: "paintscout", confidence: "high" }], by);
    if (fetchPhotos) await importPhotos(env, id, job, imp);
  } else {
    // Sent to a sub or signed: never change the work order, only flag what PaintScout now says.
    for (const f of PS_OWNED) if (h(job[f]) !== h(imp.fields[f]) && f !== "title") changed.push(f);
    job.paintscoutChanged = changed.length ? { at: new Date().toISOString(), fields: changed, quoteNumber: imp.links.paintscoutQuoteNumber } : job.paintscoutChanged;
  }
  applyFacts(job, imp.facts, by);
  await setLinks(env, id, job, imp.links);
  if (changed.length || kept.length) job.enrichment = { ...(job.enrichment || {}), needed: true, reason: `PaintScout quote #${imp.links.paintscoutQuoteNumber} changed${event ? ` (${event})` : ""}`, since: new Date().toISOString() };
  const { job: saved } = await saveJob(env, id, job, { by, prev, action: "update-draft" });
  return { id, created: false, changed, kept, job: saved, gaps: computeGaps(saved), leaks: priceLeaks(saved, await priceNumbers(env, id)) };
}

async function importPhotos(env, id, job, imp) {
  job.importedFiles = job.importedFiles || {};
  let n = 0;
  for (const d of imp.different) {
    for (const f of d.files || []) {
      if (job.importedFiles[f.url] || n >= 8) continue;
      const name = await storePhoto(env, id, f.url, "d");
      if (!name) continue;
      n++;
      job.importedFiles[f.url] = name;
      const target = (job.different || []).find((x) => x.text === d.text);
      if (target) target.photos = [...(target.photos || []), name];
      job.markupKey = true;
    }
  }
  for (const f of imp.photos) {
    if (job.importedFiles[f.url] || n >= 8) continue;
    const name = await storePhoto(env, id, f.url, "p");
    if (!name) continue;
    n++;
    job.importedFiles[f.url] = name;
    job.photos = [...(job.photos || []), name];
  }
}

// Gaps plus the price check (needs storage).
export async function gapsFor(env, id, job) {
  const g = computeGaps(job);
  const leaks = priceLeaks(job, await priceNumbers(env, id));
  if (leaks.length) g.leaks = leaks;
  return g;
}
