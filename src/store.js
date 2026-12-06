// Every job write goes through saveJob: meta fields, version history, accepted snapshot, change log.

export const ID_RE = /^[a-z0-9][a-z0-9-]{2,60}$/;
export const KEEP_VERSIONS = 50;

// Fields only the system sets. Agents may not write these.
export const SYSTEM_FIELDS = [
  "updatedAt", "updatedBy", "fieldUpdatedAt", "acceptedSnapshot", "changedSinceAccepted", "changedFields",
  "accepted", "acceptedBy", "acceptedAt",
  // Draft machinery: written only through the drafts/facts/links endpoints.
  "links", "facts", "humanSet", "psOwned", "importedFiles", "enrichment", "scopeToConfirm", "customerStatus", "paintscoutChanged", "answered",
];
const CARRY = ["links", "facts", "humanSet", "psOwned", "importedFiles", "enrichment", "scopeToConfirm", "customerStatus", "paintscoutChanged", "answered"];
const META = new Set(["updatedAt", "updatedBy", "fieldUpdatedAt", "changedSinceAccepted", "changedFields"]);

// Schedule rows that count as dates, times and pay for the accepted snapshot.
const SNAP_ROWS = ["Start", "End", "Days", "Arrive", "Out by", "Walkthrough (tentative)", "Your pay", "Paid"];

export const rnd = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

export function newJobId(base) {
  const slug = String(base || "job").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "job";
  return `${slug}-${rnd(6)}`;
}

// All job ids in KV (skips version keys like job:<id>:v:<time>).
export async function listJobIds(env, extra = []) {
  const ids = new Set(extra);
  let cursor;
  do {
    const r = await env.JOBS.list({ prefix: "job:", cursor });
    for (const k of r.keys) {
      const rest = k.name.slice(4);
      if (!rest.includes(":")) ids.add(rest);
    }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return [...ids];
}

// Notion page id from an id or URL: the last 32-hex id (dashes optional), lowercased, no dashes.
export const normNotion = (v) => {
  const all = String(v || "").toLowerCase().match(/(?<![0-9a-f])[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}(?![0-9a-f])/g);
  return all ? all[all.length - 1].replace(/-/g, "") : "";
};

export function snapshotOf(job) {
  const get = (k) => (job.schedule || []).find((r) => r[0] === k)?.[1] || "";
  const schedule = {};
  for (const k of SNAP_ROWS) schedule[k] = get(k);
  return {
    schedule,
    summary: job.summary || "",
    included: job.included || [],
    notIncluded: job.notIncluded || [],
    different: (job.different || []).map((d) => d.text || ""),
    paint: (job.paint || []).map((p) => ({ surface: p.surface || "", color: p.color || "", detail: p.detail || "" })),
  };
}

function diffSnapshot(a, b) {
  const out = [];
  for (const k of SNAP_ROWS) if ((a.schedule?.[k] || "") !== (b.schedule?.[k] || "")) out.push(k);
  for (const k of ["summary", "included", "notIncluded", "different", "paint"])
    if (JSON.stringify(a[k] ?? "") !== JSON.stringify(b[k] ?? "")) out.push(k);
  return out;
}

// Write a job. prev = the job before this write (null for new). by = "admin", "wizard", "agent:<name>", "sub:<name>".
export async function saveJob(env, id, job, { by, prev, action = "edit" }) {
  const now = new Date().toISOString();
  prev = prev || null;

  // Keep system-held fields the writer did not send.
  if (prev) {
    if (job.notionPageId === undefined && prev.notionPageId) job.notionPageId = prev.notionPageId;
    for (const k of CARRY) if (job[k] === undefined && prev[k] !== undefined) job[k] = prev[k];
    if (job.accepted && !job.acceptedSnapshot && prev.acceptedSnapshot) job.acceptedSnapshot = prev.acceptedSnapshot;
  }
  if (!job.accepted) delete job.acceptedSnapshot;

  // Which fields changed.
  const keys = new Set([...Object.keys(job), ...Object.keys(prev || {})]);
  const changed = [];
  for (const k of keys) {
    if (META.has(k)) continue;
    if (JSON.stringify(job[k]) !== JSON.stringify(prev?.[k])) changed.push(k);
  }

  const fu = { ...(prev?.fieldUpdatedAt || {}) };
  for (const k of changed) {
    if (job[k] === undefined) delete fu[k];
    else fu[k] = now;
  }

  job.updatedAt = now;
  job.updatedBy = by;
  job.fieldUpdatedAt = fu;
  // Status: draft (not sent yet), offer (sent, waiting on sub), accepted (signed), completed, or a custom word.
  if (job.accepted && (!job.status || job.status === "offer" || job.status === "draft")) job.status = "accepted";
  else if (!job.accepted && (!job.status || job.status === "accepted")) job.status = "offer";
  job.subName = job.subName || job.acceptedBy || "";
  if (job.notionPageId) job.notionPageId = normNotion(job.notionPageId) || String(job.notionPageId);

  // Accepted snapshot check.
  if (job.accepted && job.acceptedSnapshot) {
    const cf = diffSnapshot(job.acceptedSnapshot, snapshotOf(job));
    job.changedSinceAccepted = cf.length > 0;
    job.changedFields = cf;
  } else {
    delete job.changedSinceAccepted;
    delete job.changedFields;
  }

  // Save the previous version, then the new one.
  if (prev) {
    const vkey = `job:${id}:v:${String(Date.now()).padStart(13, "0")}${rnd(3)}`;
    const meta = { savedAt: now, by: String(by).slice(0, 80), was: prev.updatedAt || "", wasBy: String(prev.updatedBy || "").slice(0, 80), fields: changed.join(",").slice(0, 600) };
    await env.JOBS.put(vkey, JSON.stringify(prev), { metadata: meta });
  }
  await env.JOBS.put(`job:${id}`, JSON.stringify(job));

  // Notion index.
  if (prev?.notionPageId && prev.notionPageId !== job.notionPageId) await env.JOBS.delete(`notion:${normNotion(prev.notionPageId)}`);
  if (job.notionPageId && normNotion(job.notionPageId)) await env.JOBS.put(`notion:${normNotion(job.notionPageId)}`, id);

  // Change log (kept a year).
  await writeLog(env, { at: now, by, job: id, action, fields: changed });

  if (prev) await trimVersions(env, id);
  return { job, changed };
}

// Log keys sort newest first.
export async function writeLog(env, entry) {
  await env.JOBS.put(`log:${String(9999999999999 - Date.now()).padStart(13, "0")}${rnd(4)}`, JSON.stringify(entry), { expirationTtl: 365 * 86400 });
}

export async function listVersions(env, id) {
  const out = [];
  let cursor;
  do {
    const r = await env.JOBS.list({ prefix: `job:${id}:v:`, cursor });
    out.push(...r.keys);
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return out; // oldest first
}

async function trimVersions(env, id) {
  const v = await listVersions(env, id);
  const extra = v.length - KEEP_VERSIONS;
  for (let i = 0; i < extra; i++) await env.JOBS.delete(v[i].name);
}

// Clean text everywhere: no em or en dashes.
export function noDashes(v) {
  if (typeof v === "string") return v.replace(/(\S)[\u2014\u2013](\S)/g, "$1-$2").replace(/\s*[\u2014\u2013]\s*/g, ", ");
  if (Array.isArray(v)) return v.map(noDashes);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, noDashes(x)]));
  return v;
}
