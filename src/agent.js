// Agent access: REST API at /api/v1 and an MCP server at /mcp. Both use agent keys.
// Agent keys can list, read, find by Notion page, create, edit, add photos, link Notion.
// They can NOT delete jobs, read signatures, manage keys, or use /admin/api.

import { getJob } from "./admin.js";
import { ID_RE, SYSTEM_FIELDS, saveJob, listJobIds, newJobId, normNotion, noDashes, rnd } from "./store.js";
import { upsertFromPaintScout, findByLink, setLinks, priceNumbers, priceLeaks, gapsFor } from "./drafts.js";
import { applyFacts } from "./gaps.js";
import { listPending, clearPending } from "./hooks.js";

const STATIC_JOBS = ["holden-ext-r3ta1s"];
const MAX_JOB_BYTES = 200 * 1024;
const MAX_PHOTO = 8 * 1024 * 1024;

const json = (o, status = 200) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { "content-type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

class ApiError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// ---------- keys ----------

export async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createKey(env, name) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const key = "ipc_" + [...crypto.getRandomValues(new Uint8Array(36))].map((b) => chars[b % chars.length]).join("");
  const hash = await sha256(key);
  await env.JOBS.put(`agentkey:${hash}`, JSON.stringify({ name, created: new Date().toISOString() }));
  return { key, hash };
}

export async function listKeys(env) {
  const out = [];
  let cursor;
  do {
    const r = await env.JOBS.list({ prefix: "agentkey:", cursor });
    for (const k of r.keys) {
      const v = await env.JOBS.get(k.name, "json");
      if (v) out.push({ hash: k.name.slice(9), name: v.name, created: v.created });
    }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return out.sort((a, b) => (a.created < b.created ? 1 : -1));
}

export async function revokeKey(env, hash) {
  if (!/^[0-9a-f]{64}$/.test(hash)) return false;
  await env.JOBS.delete(`agentkey:${hash}`);
  return true;
}

async function agentFromKey(env, key) {
  if (!env.JOBS || !/^ipc_[A-Za-z0-9]{30,60}$/.test(key || "")) return null;
  const hash = await sha256(key);
  const v = await env.JOBS.get(`agentkey:${hash}`, "json");
  return v ? { name: v.name, hash } : null;
}

async function rateLimit(env, agent) {
  if (!env.AGENT_LIMIT) return;
  const { success } = await env.AGENT_LIMIT.limit({ key: `agent:${agent.hash}` });
  if (!success) throw new ApiError(429, "Rate limit: 60 requests per minute per key. Wait a minute.");
}

// ---------- validation ----------

const strArr = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
const pairs = (v) => Array.isArray(v) && v.every((r) => Array.isArray(r) && r.length === 2 && r.every((x) => typeof x === "string"));
const SHAPES = {
  title: (v) => typeof v === "string",
  summary: (v) => typeof v === "string",
  address: (v) => typeof v === "string",
  access: (v) => typeof v === "string",
  notes: (v) => typeof v === "string",
  markupKey: (v) => typeof v === "boolean",
  schedule: pairs,
  beforeArrive: pairs,
  included: strArr,
  notIncluded: strArr,
  photos: strArr,
  checklist: strArr,
  callNoah: strArr,
  prep: strArr,
  different: (v) => Array.isArray(v) && v.every((d) => d && typeof d === "object" && typeof (d.text ?? "") === "string" && strArr(d.photos ?? [])),
  paint: (v) => Array.isArray(v) && v.every((p) => p && typeof p === "object" && ["surface", "swatch", "color", "detail", "product", "sheen", "coats", "orderNumber", "notes"].every((k) => p[k] === undefined || typeof p[k] === "string")),
  status: (v) => typeof v === "string",
  subName: (v) => typeof v === "string",
  notionPageId: (v) => typeof v === "string",
};

// Fields a sub can see on the job page or through its question box.
const SUB_VISIBLE = ["title", "schedule", "beforeArrive", "address", "access", "summary", "different", "included", "notIncluded", "prep", "paint", "checklist", "callNoah", "notes"];

function guardSubVisible(job, env) {
  const noah = String(env.NOAH_PHONE || "").replace(/\D/g, "");
  const problems = [];
  for (const f of SUB_VISIBLE) {
    if (job[f] === undefined) continue;
    const text = JSON.stringify(f === "different" ? (job[f] || []).map((d) => d.text) : job[f]);
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) problems.push(`${f}: has an email address`);
    for (const m of text.match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g) || []) {
      const d = m.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      if (d !== noah) problems.push(`${f}: has a phone number (${m.trim()})`);
    }
    if (f !== "schedule" && /\$\s?\d/.test(text)) problems.push(`${f}: has a dollar amount. Sub pay goes only in schedule "Your pay".`);
  }
  if (problems.length)
    throw new ApiError(400, "Blocked: subs can see this field. Never put customer price, phone or email where subs can see it. Put private info in a custom field instead.", { problems });
}

function checkFields(fields, { creating }) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new ApiError(400, "fields must be an object.");
  const bad = Object.keys(fields).filter((k) => SYSTEM_FIELDS.includes(k));
  if (bad.length) throw new ApiError(400, `These fields are set by the system and cannot be written: ${bad.join(", ")}.`);
  const errs = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) errs.push(`${k}: bad field name`);
    else if (v === null) {
      if (creating) errs.push(`${k}: null not allowed when creating`);
    } else if (SHAPES[k] && !SHAPES[k](v)) errs.push(`${k}: wrong shape (see GET /api/v1)`);
  }
  if (errs.length) throw new ApiError(400, "Invalid fields.", { problems: errs });
}

// ---------- operations (shared by REST and MCP) ----------

const summaryOf = (id, j, origin) => {
  const get = (k) => (j.schedule || []).find((r) => r[0] === k)?.[1] || "";
  return {
    id, title: j.title || id, status: j.status || (j.accepted ? "accepted" : "offer"), subName: j.subName || j.acceptedBy || "",
    accepted: !!j.accepted, start: get("Start"), end: get("End"), pay: get("Your pay"),
    notionPageId: j.notionPageId || "", updatedAt: j.updatedAt || "", updatedBy: j.updatedBy || "",
    changedSinceAccepted: !!j.changedSinceAccepted, changedFields: j.changedFields || [], link: `${origin}/job/${id}`,
  };
};

async function mustJob(env, origin, id) {
  if (!ID_RE.test(String(id || ""))) throw new ApiError(400, "Bad job id.");
  const job = await getJob(env, origin, id);
  if (!job) throw new ApiError(404, "Job not found.");
  return job;
}

export const ops = {
  async listJobs(env, origin, { updatedSince, status } = {}) {
    let since = 0;
    if (updatedSince) {
      since = Date.parse(updatedSince);
      if (isNaN(since)) throw new ApiError(400, "updatedSince must be an ISO date/time.");
    }
    const jobs = [];
    for (const id of await listJobIds(env, STATIC_JOBS)) {
      const j = await getJob(env, origin, id);
      if (!j) continue;
      if (since && !(j.updatedAt && Date.parse(j.updatedAt) > since)) continue;
      const s = summaryOf(id, j, origin);
      if (status && s.status !== status) continue;
      jobs.push(s);
    }
    jobs.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return { count: jobs.length, jobs };
  },

  async getJob(env, origin, { id }) {
    const job = await mustJob(env, origin, id);
    return { id, link: `${origin}/job/${id}`, job };
  },

  async findByNotion(env, origin, { notionPageId }) {
    const n = normNotion(notionPageId);
    if (!n) throw new ApiError(400, "notionPageId must be a Notion page id or URL.");
    let id = await env.JOBS.get(`notion:${n}`);
    let job = id ? await getJob(env, origin, id) : null;
    if (!job || normNotion(job.notionPageId) !== n) {
      job = null;
      for (const jid of await listJobIds(env, STATIC_JOBS)) {
        const j = await getJob(env, origin, jid);
        if (j && normNotion(j.notionPageId) === n) {
          id = jid;
          job = j;
          break;
        }
      }
    }
    if (!job) throw new ApiError(404, "No job linked to that Notion page.");
    return { id, link: `${origin}/job/${id}`, job };
  },

  async createJob(env, origin, agent, { id, job }) {
    job = noDashes(job || {});
    checkFields(job, { creating: true });
    if (!job.title) throw new ApiError(400, "title is required.");
    guardSubVisible(job, env);
    if (id) {
      if (!ID_RE.test(id)) throw new ApiError(400, "id must be lowercase letters, numbers and dashes, 3 to 61 chars.");
      if (await getJob(env, origin, id)) throw new ApiError(409, "A job with that id already exists.");
    } else id = newJobId(job.title.replace(/repaint|·/gi, " "));
    const full = { accepted: false, schedule: [], beforeArrive: [], included: [], notIncluded: [], paint: [], photos: [], different: [], checklist: [], callNoah: [], ...job };
    if (JSON.stringify(full).length > MAX_JOB_BYTES) throw new ApiError(413, "Job too large.");
    const { job: saved } = await saveJob(env, id, full, { by: `agent:${agent.name}`, prev: null, action: "create" });
    return { id, link: `${origin}/job/${id}`, job: saved };
  },

  async updateJob(env, origin, agent, { id, baseUpdatedAt, fields }) {
    if (baseUpdatedAt === undefined) throw new ApiError(400, "baseUpdatedAt is required. Use the job's current updatedAt (empty string if it has none).");
    const prev = await mustJob(env, origin, id);
    if (String(baseUpdatedAt || "") !== String(prev.updatedAt || ""))
      throw new ApiError(409, "Stale: the job changed since you read it. Re-apply your change to this current job and retry with its updatedAt.", { current: prev });
    fields = noDashes(fields || {});
    checkFields(fields, { creating: false });
    if (!Object.keys(fields).length) throw new ApiError(400, "No fields to change.");
    if (prev.status === "draft" && "status" in fields && fields.status !== "draft")
      throw new ApiError(403, "Drafts are published only by Noah (Mark as sent on the dashboard). Agents cannot change a draft's status.");
    const job = structuredClone(prev);
    for (const [k, v] of Object.entries(fields)) {
      if (v === null) delete job[k];
      else job[k] = v;
    }
    if (!job.title) throw new ApiError(400, "title cannot be removed.");
    guardSubVisible(Object.fromEntries(Object.keys(fields).filter((k) => fields[k] !== null).map((k) => [k, job[k]])), env);
    if (JSON.stringify(job).length > MAX_JOB_BYTES) throw new ApiError(413, "Job too large.");
    const leaks = priceLeaks(job, await priceNumbers(env, id));
    if (leaks.length) throw new ApiError(400, "Blocked: a customer price from the PaintScout quote would show to the sub.", { problems: leaks });
    const { job: saved, changed } = await saveJob(env, id, job, { by: `agent:${agent.name}`, prev });
    return { id, changed, job: saved };
  },

  async linkNotion(env, origin, agent, { id, notionPageId }) {
    const n = normNotion(notionPageId);
    if (!n) throw new ApiError(400, "notionPageId must be a Notion page id or URL.");
    const prev = await mustJob(env, origin, id);
    const other = await env.JOBS.get(`notion:${n}`);
    if (other && other !== id && (await getJob(env, origin, other))?.notionPageId === n)
      throw new ApiError(409, `That Notion page is already linked to job ${other}.`);
    const job = { ...structuredClone(prev), notionPageId: n };
    const { job: saved } = await saveJob(env, id, job, { by: `agent:${agent.name}`, prev, action: "link-notion" });
    return { id, notionPageId: n, job: saved };
  },

  async importPaintScout(env, origin, agent, { quote, notionPageId }) {
    if (!quote || typeof quote !== "object") throw new ApiError(400, "Send quote: the PaintScout quote JSON (getQuote, display work-order or quote).");
    let r;
    try {
      r = await upsertFromPaintScout(env, origin, quote, { by: `agent:${agent.name}`, notionPageId: notionPageId ? normNotion(notionPageId) || notionPageId : undefined });
    } catch (e) {
      throw new ApiError(400, String(e.message || e));
    }
    await clearPending(env, quote.id);
    return { id: r.id, created: r.created, changed: r.changed, kept: r.kept, link: `${origin}/job/${r.id}`, status: r.job.status, gaps: summarizeGaps(r.gaps), leaks: r.leaks };
  },

  async listDrafts(env, origin) {
    const drafts = [];
    for (const id of await listJobIds(env, STATIC_JOBS)) {
      const j = await getJob(env, origin, id);
      if (!j || j.status !== "draft") continue;
      const g = await gapsFor(env, id, j);
      drafts.push({ ...summaryOf(id, j, origin), links: j.links || {}, enrichment: j.enrichment || null, counts: g.counts, openQuestions: g.questions.length });
    }
    return { drafts, pendingQuotes: await listPending(env) };
  },

  async addFacts(env, origin, agent, { id, facts }) {
    if (!Array.isArray(facts) || !facts.length) throw new ApiError(400, "facts must be a non-empty array of {key, value, source, ref, confidence, note, apply}.");
    if (facts.length > 100) throw new ApiError(400, "At most 100 facts per call.");
    const prev = await mustJob(env, origin, id);
    const job = structuredClone(prev);
    const res = applyFacts(job, noDashes(facts), `agent:${agent.name}`);
    if (prev.status !== "draft" && res.applied.length) {
      // A job a sub has seen or signed is never changed by facts: keep the evidence, drop the edits.
      const keep = structuredClone(prev);
      keep.facts = job.facts;
      return await finishFacts(env, origin, agent, id, prev, keep, { ...res, applied: [], note: "Job is not a draft: facts recorded, nothing applied." });
    }
    guardSubVisible(Object.fromEntries(res.applied.filter((k) => !k.startsWith("paint|")).map((k) => [fieldKey(k), job[fieldKey(k)]]).filter(([, v]) => v !== undefined)), env);
    const leaks = priceLeaks(job, await priceNumbers(env, id));
    if (leaks.length) throw new ApiError(400, "Blocked: a customer price from the PaintScout quote would show to the sub.", { problems: leaks });
    return await finishFacts(env, origin, agent, id, prev, job, res);
  },

  async getGaps(env, origin, { id }) {
    const job = await mustJob(env, origin, id);
    const g = await gapsFor(env, id, job);
    return { id, status: job.status, title: job.title, ...g };
  },

  async setJobLinks(env, origin, agent, { id, links }) {
    if (!links || typeof links !== "object") throw new ApiError(400, "links must be an object.");
    const prev = await mustJob(env, origin, id);
    const job = structuredClone(prev);
    const clean = {};
    for (const k of ["paintscoutQuoteId", "paintscoutContactId", "notionCustomerId", "paintscoutQuoteNumber"]) if (links[k] != null) clean[k] = String(links[k]).slice(0, 80);
    for (const k of ["plaudIds", "gmailThreadIds", "calendarEventIds"]) if (Array.isArray(links[k])) clean[k] = links[k].map((x) => String(x).slice(0, 120)).slice(0, 50);
    if (clean.paintscoutQuoteId) {
      const other = await findByLink(env, "paintscoutQuoteId", clean.paintscoutQuoteId);
      if (other && other[0] && other[0] !== id && (await getJob(env, origin, other[0]))) throw new ApiError(409, `That PaintScout quote is already linked to job ${other[0]}.`);
    }
    await setLinks(env, id, job, clean);
    if (links.notionPageId) job.notionPageId = normNotion(links.notionPageId) || job.notionPageId;
    const { job: saved } = await saveJob(env, id, job, { by: `agent:${agent.name}`, prev, action: "links" });
    return { id, links: saved.links, notionPageId: saved.notionPageId || "" };
  },

  async findByLinkOp(env, origin, { kind, value }) {
    if (kind === "notionPageId") return ops.findByNotion(env, origin, { notionPageId: value });
    const ids = await findByLink(env, kind, value);
    const jobs = [];
    for (const jid of ids || []) {
      const j = await getJob(env, origin, jid);
      if (j) jobs.push(summaryOf(jid, j, origin));
    }
    if (!jobs.length) throw new ApiError(404, "No job linked to that id.");
    return { jobs };
  },

  async markEnriched(env, origin, agent, { id, sources, note }) {
    const prev = await mustJob(env, origin, id);
    const job = structuredClone(prev);
    job.enrichment = { needed: false, at: new Date().toISOString(), by: `agent:${agent.name}`, sources: Array.isArray(sources) ? sources.map(String).slice(0, 20) : [], note: String(note || "").slice(0, 500) };
    const { job: saved } = await saveJob(env, id, job, { by: `agent:${agent.name}`, prev, action: "enriched" });
    return { id, enrichment: saved.enrichment };
  },

  async addPhoto(env, origin, agent, { id, url, base64, contentType, slot = "photos", n = 0 }) {
    const prev = await mustJob(env, origin, id);
    let buf, type;
    if (url) {
      if (!/^https:\/\//i.test(url)) throw new ApiError(400, "url must start with https://");
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (!res || !res.ok) throw new ApiError(400, `Could not download the photo (${res ? res.status : "no response"}).`);
      type = (res.headers.get("content-type") || "").split(";")[0].trim();
      if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(type)) throw new ApiError(400, `Not an image (${type || "unknown type"}).`);
      if (Number(res.headers.get("content-length") || 0) > MAX_PHOTO) throw new ApiError(413, "Photo too big (8 MB max).");
      buf = await res.arrayBuffer();
    } else if (base64) {
      const m = String(base64).match(/^data:(image\/[a-z+]+);base64,(.*)$/i);
      type = (m ? m[1] : contentType || "image/jpeg").toLowerCase();
      if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(type)) throw new ApiError(400, "contentType must be an image type.");
      try {
        const bin = atob((m ? m[2] : base64).replace(/\s/g, ""));
        buf = Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
      } catch {
        throw new ApiError(400, "base64 is not valid.");
      }
    } else throw new ApiError(400, "Send url or base64.");
    if (!buf.byteLength || buf.byteLength > MAX_PHOTO) throw new ApiError(413, "Photo empty or too big (8 MB max).");
    const ext = { "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[type] || "jpg";
    const isDiff = slot === "diff" || slot === "different";
    const name = `${isDiff ? "d" : "p"}-${Date.now().toString(36)}${rnd(4)}.${ext}`;
    await env.JOBS.put(`photo:${id}:${name}`, buf, { metadata: { type } });
    const job = structuredClone(prev);
    if (isDiff) {
      const i = Math.max(0, parseInt(n, 10) || 0);
      job.different = job.different || [];
      if (!job.different[i]) job.different[i] = { text: "", photos: [] };
      job.different[i].photos = [...(job.different[i].photos || []), name];
    } else job.photos = [...(job.photos || []), name];
    const { job: saved } = await saveJob(env, id, job, { by: `agent:${agent.name}`, prev, action: "add-photo" });
    return { id, file: name, url: `${origin}/photos/${id}/${name}`, job: saved };
  },
};

const fieldKey = (k) => (["Start", "End", "Days", "Arrive", "Out by", "Walkthrough (tentative)", "Est. hours", "Your pay", "Paid"].includes(k) ? "schedule" : ["location", "paintPickup", "driveTime"].includes(k) ? "beforeArrive" : k === "sub" ? "subName" : k);

const summarizeGaps = (g) => ({ counts: g.counts, questions: g.questions, leaks: g.leaks || [] });

async function finishFacts(env, origin, agent, id, prev, job, res) {
  const { job: saved } = await saveJob(env, id, job, { by: `agent:${agent.name}`, prev, action: "facts" });
  const g = await gapsFor(env, id, saved);
  return { id, recorded: res.recorded, applied: res.applied, conflicts: res.conflicts, skipped: res.skipped, note: res.note, gaps: summarizeGaps(g) };
}

// ---------- REST ----------

const API_HELP = {
  name: "Integrity Painting Co, LLC work order API",
  auth: "Authorization: Bearer <agent key>",
  endpoints: {
    "GET /api/v1/jobs?updatedSince=ISO&status=offer|accepted|...": "List jobs (summaries), newest change first.",
    "GET /api/v1/jobs/<id>": "Read one job (full JSON).",
    "GET /api/v1/jobs/by-notion/<notionPageId or URL>": "Find the job linked to a Notion page.",
    "POST /api/v1/jobs": "Create. Body: { id?, job: {title, ...fields} }",
    "PATCH /api/v1/jobs/<id>": "Edit. Body: { baseUpdatedAt, fields: {field: value, field2: null to remove} }. 409 + current job if stale.",
    "POST /api/v1/jobs/<id>/photos": "Add photo. Body: { url } or { base64, contentType }, optional slot: photos|diff, n: which 'different' note.",
    "PUT /api/v1/jobs/<id>/notion": "Link a Notion page. Body: { notionPageId }",
    "POST /api/v1/drafts/paintscout": "Build or update the draft for a PaintScout quote. Body: { quote: <getQuote JSON>, notionPageId? }. Prices are never copied.",
    "GET /api/v1/drafts": "Drafts with enrichment state and open question counts, plus PaintScout quotes waiting to be fetched (from the webhook).",
    "POST /api/v1/jobs/<id>/facts": "Record what a source says. Body: { facts: [{ key, value, source, ref, confidence: high|medium|low, note, apply? }] }. Never overwrites what Noah set. Drafts only get values applied.",
    "GET /api/v1/jobs/<id>/gaps": "Known / missing / uncertain / conflict per work order field, plus the questions for Noah.",
    "PUT /api/v1/jobs/<id>/links": "Permanent ids: { paintscoutQuoteId, paintscoutContactId, notionCustomerId, notionPageId, plaudIds[], gmailThreadIds[], calendarEventIds[] }",
    "GET /api/v1/jobs/by-link/<kind>/<value>": "kind: paintscoutQuoteId | paintscoutContactId | notionCustomerId | plaudIds | gmailThreadIds | calendarEventIds | notionPageId",
    "POST /api/v1/jobs/<id>/enriched": "Mark a draft enriched. Body: { sources: [..], note }",
  },
  factKeys: "Start, End, Days, Arrive, Out by, Walkthrough (tentative), Est. hours, Your pay, Paid, sub, location, paintPickup, driveTime, address, access, summary, notes, included, notIncluded, different, prep, checklist, callNoah, paint ({surface, color, swatch, product, sheen, coats, orderNumber, notes}), question (text for Noah), scopeDecision ({item, sub}), note",
  fields: {
    title: "string, e.g. 'Interior Repaint · Smith'",
    schedule: "[[label, value]] labels: Start, End, Days, Arrive, Out by, Walkthrough (tentative), Est. hours, Your pay, Paid",
    beforeArrive: "[[label, value]] e.g. Location, Paint pickup",
    address: "string, hidden from sub until signed", access: "string, hidden from sub until signed",
    summary: "string", different: "[{text, photos[]}] job nuances", markupKey: "boolean, shows green/red photo key",
    included: "string[]", notIncluded: "string[]", paint: "[{surface, swatch '#hex', color, product, sheen, coats, orderNumber, notes}] (detail = older free-text form)",
    photos: "string[] file names (use the photos endpoint to add)", checklist: "string[]", callNoah: "string[]", notes: "string", prep: "string[] prep and application steps",
    status: "offer | accepted | any custom word (offer/accepted are set automatically)", subName: "string", notionPageId: "string",
    custom: "Any other camelCase field is stored and never shown to subs.",
  },
  rules: [
    "Subs see title, schedule, beforeArrive, summary, different, included, notIncluded, paint, checklist, callNoah, notes (and address/access after signing).",
    "Never put customer price, phone or email in those. Writes with emails, non-Noah phone numbers, or $ outside schedule are rejected.",
    "No em dashes. System fields (updatedAt, updatedBy, fieldUpdatedAt, accepted*, changed*) are read-only.",
  ],
};

export async function handleApi(request, env, url) {
  const parts = url.pathname.split("/").filter(Boolean).slice(2); // after api/v1
  const origin = url.origin;
  try {
    if (!env.JOBS) throw new ApiError(500, "Storage not connected.");
    const auth = request.headers.get("authorization") || "";
    const agent = await agentFromKey(env, auth.replace(/^Bearer\s+/i, "").trim());
    if (!agent) throw new ApiError(401, "Missing or wrong agent key. Use Authorization: Bearer <key>.");
    await rateLimit(env, agent);
    const m = request.method;
    const body = async () => {
      try {
        return await request.json();
      } catch {
        throw new ApiError(400, "Body must be JSON.");
      }
    };

    if (parts.length === 0 && m === "GET") return json(API_HELP);
    if (parts[0] === "drafts" && parts.length === 1 && m === "GET") return json(await ops.listDrafts(env, origin));
    if (parts[0] === "drafts" && parts[1] === "paintscout" && m === "POST") {
      const b = await body();
      return json(await ops.importPaintScout(env, origin, agent, { quote: b.quote || b, notionPageId: b.notionPageId }), 201);
    }
    if (parts[0] !== "jobs") throw new ApiError(404, "Unknown endpoint. GET /api/v1 for the list.");
    if (parts[1] === "by-link" && parts.length === 4 && m === "GET") return json(await ops.findByLinkOp(env, origin, { kind: parts[2], value: decodeURIComponent(parts[3]) }));
    if (parts.length === 1 && m === "GET")
      return json(await ops.listJobs(env, origin, { updatedSince: url.searchParams.get("updatedSince"), status: url.searchParams.get("status") }));
    if (parts.length === 1 && m === "POST") {
      const b = await body();
      return json(await ops.createJob(env, origin, agent, { id: b.id, job: b.job }), 201);
    }
    if (parts.length === 3 && parts[1] === "by-notion" && m === "GET") return json(await ops.findByNotion(env, origin, { notionPageId: decodeURIComponent(parts[2]) }));
    const id = parts[1];
    if (parts.length === 2 && m === "GET") return json(await ops.getJob(env, origin, { id }));
    if (parts.length === 2 && m === "PATCH") {
      const b = await body();
      const fields = b.fields || Object.fromEntries(Object.entries(b).filter(([k]) => k !== "baseUpdatedAt"));
      return json(await ops.updateJob(env, origin, agent, { id, baseUpdatedAt: b.baseUpdatedAt, fields }));
    }
    if (parts.length === 3 && parts[2] === "photos" && m === "POST") return json(await ops.addPhoto(env, origin, agent, { id, ...(await body()) }), 201);
    if (parts.length === 3 && parts[2] === "notion" && (m === "PUT" || m === "POST")) return json(await ops.linkNotion(env, origin, agent, { id, ...(await body()) }));
    if (parts.length === 3 && parts[2] === "facts" && m === "POST") return json(await ops.addFacts(env, origin, agent, { id, facts: (await body()).facts }));
    if (parts.length === 3 && parts[2] === "gaps" && m === "GET") return json(await ops.getGaps(env, origin, { id }));
    if (parts.length === 3 && parts[2] === "links" && (m === "PUT" || m === "POST")) return json(await ops.setJobLinks(env, origin, agent, { id, links: await body() }));
    if (parts.length === 3 && parts[2] === "enriched" && m === "POST") return json(await ops.markEnriched(env, origin, agent, { id, ...(await body()) }));
    if (m === "DELETE") throw new ApiError(403, "Agent keys cannot delete jobs.");
    throw new ApiError(404, "Unknown endpoint. GET /api/v1 for the list.");
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
    console.log("api error", e && e.stack);
    return json({ error: "Server error." }, 500);
  }
}

// ---------- MCP (streamable HTTP, stateless, JSON responses) ----------

const FIELD_DOC = `Job fields: title (string), schedule [[label,value]] with labels Start, End, Days, Arrive, Out by, Walkthrough (tentative), Est. hours, Your pay, Paid (shown to subs as Payment terms); beforeArrive [[label,value]]; address and access (hidden from the sub until signed); summary; different [{text, photos[]}]; markupKey (bool); included[]; notIncluded[]; paint [{surface, swatch "#hex", color, product, sheen, coats, orderNumber, notes}]; checklist[]; callNoah[]; notes; status; subName; notionPageId. Any other camelCase field is a private custom field subs never see. Never put customer price, phone or email in sub-visible fields. No em dashes.`;

const TOOLS = [
  {
    name: "list_jobs",
    description: "List Integrity Painting Co, LLC sub work orders (summaries: id, title, status, subName, dates, pay, notionPageId, updatedAt, changedSinceAccepted, link). Newest change first.",
    inputSchema: { type: "object", properties: { updatedSince: { type: "string", description: "ISO time; only jobs changed after this" }, status: { type: "string", description: "offer, accepted, or a custom status" } } },
    annotations: { readOnlyHint: true },
    run: (env, o, a, i) => ops.listJobs(env, o, i),
  },
  {
    name: "get_job",
    description: "Read one work order's full JSON, including updatedAt (needed for update_job).",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: (env, o, a, i) => ops.getJob(env, o, i),
  },
  {
    name: "find_job_by_notion",
    description: "Find the work order linked to a Notion page (page id or URL).",
    inputSchema: { type: "object", properties: { notionPageId: { type: "string" } }, required: ["notionPageId"] },
    annotations: { readOnlyHint: true },
    run: (env, o, a, i) => ops.findByNotion(env, o, i),
  },
  {
    name: "create_job",
    description: "Create a new sub work order. Returns its id and the sub link. " + FIELD_DOC,
    inputSchema: { type: "object", properties: { job: { type: "object", description: "Job fields; title required" }, id: { type: "string", description: "Optional id; random suffix added if omitted" } }, required: ["job"] },
    run: (env, o, a, i) => ops.createJob(env, o, a, i),
  },
  {
    name: "update_job",
    description: "Edit fields on a work order. Pass baseUpdatedAt = the job's updatedAt from get_job; if the job changed since, you get an error with the current job: re-apply and retry. Set a field to null to remove it. Arrays are replaced whole. " + FIELD_DOC,
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, baseUpdatedAt: { type: "string", description: "updatedAt from get_job (empty string if none)" }, fields: { type: "object" } },
      required: ["id", "baseUpdatedAt", "fields"],
    },
    run: (env, o, a, i) => ops.updateJob(env, o, a, i),
  },
  {
    name: "add_photo",
    description: "Add a photo to a work order from an https URL or base64. slot 'photos' (job photos, default) or 'diff' (marked-up photo under a 'different on this job' note; n = which note, default 0).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, url: { type: "string" }, base64: { type: "string" }, contentType: { type: "string" }, slot: { type: "string", enum: ["photos", "diff"] }, n: { type: "integer" } },
      required: ["id"],
    },
    run: (env, o, a, i) => ops.addPhoto(env, o, a, i),
  },
  {
    name: "link_notion",
    description: "Link a work order to a Notion page (page id or URL).",
    inputSchema: { type: "object", properties: { id: { type: "string" }, notionPageId: { type: "string" } }, required: ["id", "notionPageId"] },
    run: (env, o, a, i) => ops.linkNotion(env, o, a, i),
  },
  {
    name: "import_paintscout_quote",
    description: "Build or update the DRAFT work order for a PaintScout quote. Pass the full JSON from the PaintScout connector's getQuote (display work-order is best). Prices, customer phone and email are never copied. Returns the draft id and the questions still open. Drafts are invisible to subs until Noah marks them sent.",
    inputSchema: { type: "object", properties: { quote: { type: "object", description: "PaintScout getQuote response body" }, notionPageId: { type: "string", description: "Notion Job page id or URL, if known" } }, required: ["quote"] },
    run: (env, o, a, i) => ops.importPaintScout(env, o, a, i),
  },
  {
    name: "list_drafts",
    description: "Draft work orders with their enrichment state and open question counts, plus PaintScout quotes the webhook queued for fetching.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: (env, o, a, i) => ops.listDrafts(env, o),
  },
  {
    name: "add_facts",
    description: "Record what a source says about a work order, with where it came from. Each fact: {key, value, source (paintscout|notion|plaud|gmail|calendar|texts|noah|sw-label|photo), ref (page id, recording id + time, thread id), confidence (high|medium|low), note, apply (default true)}. Keys: Start, End, Days, Arrive, Out by, Walkthrough (tentative), Est. hours, Your pay, Paid, sub, location, paintPickup, driveTime, address, access, summary, notes, included, notIncluded, different (job-specific instruction), prep, checklist, callNoah, paint (object {surface, color, swatch, product, sheen, coats, orderNumber, notes}), question (a question only Noah can answer), scopeDecision ({item, sub: true|false} when a source says outright whose work a PaintScout line is, e.g. Notion says a carpenter does the repair), note. Only drafts get values applied; low-confidence facts are shown, never applied; nothing Noah set is overwritten; disagreeing sources become a conflict question. Never invent a value: if no source says it, do not send a fact.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, facts: { type: "array", items: { type: "object" } } }, required: ["id", "facts"] },
    run: (env, o, a, i) => ops.addFacts(env, o, a, i),
  },
  {
    name: "get_gaps",
    description: "For one work order: every required field marked known, missing, uncertain or conflict (with the sources behind it), and the short list of questions to ask Noah.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: (env, o, a, i) => ops.getGaps(env, o, i),
  },
  {
    name: "set_links",
    description: "Store permanent ids on a work order so systems match by id, never by name: paintscoutQuoteId, paintscoutQuoteNumber, paintscoutContactId, notionCustomerId, notionPageId (the Notion Job), plaudIds[], gmailThreadIds[], calendarEventIds[].",
    inputSchema: { type: "object", properties: { id: { type: "string" }, links: { type: "object" } }, required: ["id", "links"] },
    run: (env, o, a, i) => ops.setJobLinks(env, o, a, i),
  },
  {
    name: "find_job_by_link",
    description: "Find work orders by a permanent id. kind: paintscoutQuoteId | paintscoutContactId | notionCustomerId | notionPageId | plaudIds | gmailThreadIds | calendarEventIds.",
    inputSchema: { type: "object", properties: { kind: { type: "string" }, value: { type: "string" } }, required: ["kind", "value"] },
    annotations: { readOnlyHint: true },
    run: (env, o, a, i) => ops.findByLinkOp(env, o, i),
  },
  {
    name: "mark_enriched",
    description: "After gathering facts for a draft, mark it enriched so scheduled runs skip it until PaintScout changes again.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, sources: { type: "array", items: { type: "string" } }, note: { type: "string" } }, required: ["id"] },
    run: (env, o, a, i) => ops.markEnriched(env, o, a, i),
  },
];

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export async function handleMcp(request, env, url, keyFromPath) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS" };
  const out = (o, status = 200) => new Response(o === null ? null : JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json", "Cache-Control": "no-store" } });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  const key = keyFromPath || (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const agent = env.JOBS ? await agentFromKey(env, key) : null;
  if (!agent) return out({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Missing or wrong agent key." } }, 401);
  if (request.method === "GET" || request.method === "DELETE") return new Response(null, { status: 405, headers: { ...cors, Allow: "POST" } });
  if (request.method !== "POST") return out({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "POST only." } }, 405);

  let msg;
  try {
    msg = await request.json();
  } catch {
    return out({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const batch = Array.isArray(msg);
  const replies = [];
  for (const m of batch ? msg : [msg]) {
    const r = await mcpOne(env, url.origin, agent, m);
    if (r) replies.push(r);
  }
  if (!replies.length) return new Response(null, { status: 202, headers: cors });
  return out(batch ? replies : replies[0]);
}

async function mcpOne(env, origin, agent, m) {
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return { jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32600, message: "Invalid request" } };
  const isNote = m.id === undefined || m.id === null;
  const ok = (result) => (isNote ? null : { jsonrpc: "2.0", id: m.id, result });
  const err = (code, message) => (isNote ? null : { jsonrpc: "2.0", id: m.id, error: { code, message } });
  const p = m.params || {};

  switch (m.method) {
    case "initialize":
      return ok({
        protocolVersion: PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "integrity-jobs", title: "Integrity Painting Co, LLC Work Orders", version: "1.0.0" },
        instructions: "Sub work orders for Integrity Painting Co, LLC. Read a job with get_job before update_job and pass its updatedAt as baseUpdatedAt. Subs see the job page, so never put customer price, phone or email in sub-visible fields. Jobs cannot be deleted here. Drafts: import_paintscout_quote builds one from a PaintScout quote; add_facts records what Notion, Plaud, Gmail, Calendar or texts say (with source and ref, never invented); get_gaps lists what is still missing and the questions for Noah. Only Noah publishes a draft.",
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === p.name);
      if (!tool) return err(-32602, `Unknown tool: ${p.name}`);
      try {
        await rateLimit(env, agent);
        const result = await tool.run(env, origin, agent, p.arguments || {});
        return ok({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false });
      } catch (e) {
        const body = e instanceof ApiError ? { error: e.message, status: e.status, ...(e.extra || {}) } : { error: "Server error." };
        if (!(e instanceof ApiError)) console.log("mcp error", e && e.stack);
        return ok({ content: [{ type: "text", text: JSON.stringify(body, null, 2) }], isError: true });
      }
    }
    default:
      if (m.method.startsWith("notifications/")) return null;
      return err(-32601, `Method not found: ${m.method}`);
  }
}
