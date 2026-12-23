// Noah's admin page: /admin
// Drop photos onto a job, remove photos, or paste a new job. Photos are shrunk in the browser
// and stored in Workers KV (binding JOBS). Protected by the ADMIN_KEY secret.

import { ID_RE, saveJob, listJobIds, listVersions, normNotion, writeLog } from "./store.js";
import { createKey, listKeys, revokeKey } from "./agent.js";
import { ADMIN_HTML } from "./admin-ui.js";
import { gapsFor, priceNumbers, priceLeaks } from "./drafts.js";
import { setField } from "./gaps.js";
import { subsOverview, createSub, deleteSub } from "./subs.js";
import { createHookSecret, hookInfo, deleteHookSecret, listEvents, listPending } from "./hooks.js";

export async function getJob(env, origin, id) {
  if (!ID_RE.test(id)) return null;
  if (env.JOBS) {
    const kv = await env.JOBS.get(`job:${id}`, "json");
    if (kv) return kv;
  }
  const res = await env.ASSETS.fetch(new Request(`${origin}/jobs/${id}.json`));
  return res.ok ? await res.json() : null;
}

export async function getBlob(env, bid) {
  if (!env.JOBS || !/^b-[a-z0-9]{6,40}$/.test(bid)) return null;
  const { value, metadata } = await env.JOBS.getWithMetadata(`blob:${bid}`, "arrayBuffer");
  if (!value) return null;
  return new Response(value, { headers: { "content-type": metadata?.type || "image/jpeg", "Cache-Control": "private, max-age=86400" } });
}

export async function getPhoto(env, id, file) {
  if (!env.JOBS) return null;
  if (file.startsWith("b-")) return getBlob(env, file);
  const { value, metadata } = await env.JOBS.getWithMetadata(`photo:${id}:${file}`, "arrayBuffer");
  if (!value) return null;
  return new Response(value, { headers: { "content-type": metadata?.type || "image/jpeg" } });
}

// Turn what the wizard sends into the job page format. Empty fields are left out.
function fromIntake(j, photos) {
  const clean = (v) => String(v ?? "").replace(/\s*[\u2014\u2013]\s*/g, ", ").trim();
  const cap = (v) => { v = clean(v); return v ? v[0].toUpperCase() + v.slice(1) : ""; };
  const pair = (k, v) => (clean(v) ? [k, clean(v)] : null);
  const pay = clean(j.pay);
  const schedule = [
    pair("Start", j.start), pair("End", j.end), pair("Days", j.days), pair("Arrive", j.arrive), pair("Out by", j.out),
    pair("Walkthrough (tentative)", j.walkthrough), pair("Est. hours", j.hours),
    pair("Your pay", pay && /^\d/.test(pay) ? "$" + pay : pay), pair("Paid", j.paid),
  ].filter(Boolean);
  const inc = (j.inc || []).map(cap).filter(Boolean);
  const type = cap(j.type) || "Job";
  const different = (j.different || [])
    .map((d) => ({ text: clean(d.text), photos: (d.photos || []).filter(Boolean) }))
    .filter((d) => d.text || d.photos.length);
  const paint = (j.paints || [])
    .filter((p) => clean(p.surface))
    .map((p) => {
      const coats = clean(p.coats);
      const detail = [clean(p.product), cap(p.sheen), coats ? `${coats} coat${coats === "1" ? "" : "s"}` : ""].filter(Boolean).join(" · ");
      const out = { surface: cap(p.surface), color: clean(p.color), detail: detail + (clean(p.notes) ? `. ${clean(p.notes)}` : "") };
      if (clean(p.product)) out.product = clean(p.product);
      if (clean(p.sheen)) out.sheen = cap(p.sheen);
      if (coats) out.coats = coats;
      if (clean(p.notes)) out.notes = clean(p.notes);
      if (clean(p.order || p.orderNumber)) out.orderNumber = clean(p.order || p.orderNumber);
      return out;
    });
  return {
    accepted: j.accepted === true || /^y/i.test(String(j.accepted || "")),
    title: `${type} Repaint · ${cap(j.name)}`,
    schedule,
    beforeArrive: [pair("Location", j.city), pair("Paint pickup", j.pickup)].filter(Boolean),
    address: clean(j.address),
    access: clean(j.access),
    summary: inc.length ? `${type} repaint: ${inc.join(", ").toLowerCase()}` : "",
    different,
    markupKey: different.some((d) => d.photos.length),
    included: inc,
    notIncluded: (j.exc || []).map(cap).filter(Boolean),
    paint,
    photos: (photos || []).map((p) => p.id).filter(Boolean),
    checklist: [],
    callNoah: ["Rotten or soft wood", "Customer asks for extra work", "Running behind"],
    notes: clean(j.notes),
  };
}

function okKey(request, env) {
  const k = request.headers.get("x-admin-key") || "";
  if (!env.ADMIN_KEY || k.length !== env.ADMIN_KEY.length) return false;
  let diff = 0;
  for (let i = 0; i < k.length; i++) diff |= k.charCodeAt(i) ^ env.ADMIN_KEY.charCodeAt(i);
  return diff === 0;
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "Cache-Control": "no-store" } });

export async function handleAdmin(request, env, url) {
  const path = url.pathname;
  if (path === "/admin" || path === "/admin/" || path === "/jobs" || path === "/jobs/") {
    return new Response(ADMIN_HTML, {
      headers: { "content-type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
    });
  }
  if (!path.startsWith("/admin/api/")) return null;
  if (!env.JOBS) return json({ error: "Storage (JOBS) is not connected yet." }, 500);
  if (!okKey(request, env)) return json({ error: "Wrong admin key." }, 401);

  const id = url.searchParams.get("job") || "";
  const action = path.slice("/admin/api/".length);

  // Wizard photo upload -> { id }
  if (action === "upload" && request.method === "POST") {
    const buf = await request.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 8 * 1024 * 1024) return json({ error: "Photo too big." }, 400);
    const bid = "b-" + Date.now().toString(36) + [...crypto.getRandomValues(new Uint8Array(8))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
    await env.JOBS.put(`blob:${bid}`, buf, { metadata: { type: request.headers.get("content-type") || "image/jpeg" } });
    return json({ id: bid });
  }

  // Wizard "Send" -> builds the job page and returns the sub link
  if (action === "intake" && request.method === "POST") {
    let doc;
    try {
      doc = await request.json();
    } catch {
      return json({ error: "Bad data." }, 400);
    }
    const job = fromIntake(doc.job || {}, doc.photos || []);
    const slug = `${doc.job?.name || "job"}-${(doc.job?.type || "").slice(0, 3)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "job";
    const jid = `${slug}-${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("")}`;
    await saveJob(env, jid, job, { by: "wizard", prev: null, action: "create" });
    await env.JOBS.put(`intake:${jid}`, JSON.stringify(doc));
    await env.JOBS.put("latest", jid);
    return json({ id: jid, link: `${url.origin}/job/${jid}` });
  }

  // Latest job sent from the wizard (for Claude to review)
  if (action === "latest" && request.method === "GET") {
    const jid = await env.JOBS.get("latest");
    if (!jid) return json({ error: "No jobs sent yet." }, 404);
    return json({ id: jid, link: `${url.origin}/job/${jid}`, job: await env.JOBS.get(`job:${jid}`, "json"), intake: await env.JOBS.get(`intake:${jid}`, "json") });
  }

  // All jobs for the list
  if (action === "list" && request.method === "GET") {
    const ids = await listJobIds(env, ["holden-ext-r3ta1s"]);
    const jobs = [];
    for (const jid of ids) {
      const j = await getJob(env, url.origin, jid);
      if (!j) continue;
      const get = (k) => (j.schedule || []).find((r) => r[0] === k)?.[1] || "";
      jobs.push({
        id: jid, title: j.title || jid, accepted: !!j.accepted, start: get("Start"), end: get("End"), pay: get("Your pay"),
        photos: (j.photos || []).length + (j.different || []).reduce((n, d) => n + (d.photos || []).length, 0),
        link: `${url.origin}/job/${jid}`, acceptedBy: j.acceptedBy || "", acceptedAt: j.acceptedAt || "",
        hasAddress: !!(j.address || "").trim(),
        status: j.status || (j.accepted ? "accepted" : "offer"), subName: j.subName || j.acceptedBy || "",
        updatedAt: j.updatedAt || "", updatedBy: j.updatedBy || "", notionPageId: j.notionPageId || "",
        changedSinceAccepted: !!j.changedSinceAccepted, changedFields: j.changedFields || [],
        quoteNumber: j.links?.paintscoutQuoteNumber ?? null, customerStatus: j.customerStatus || "",
        paintscoutChanged: j.paintscoutChanged || null,
        openQuestions: j.status === "draft" ? (await gapsFor(env, jid, j)).questions.filter((q) => q.stage === "send").length : 0,
      });
    }
    jobs.sort((a, b) => ((a.updatedAt || "") < (b.updatedAt || "") ? 1 : -1));
    return json({ jobs });
  }

  // Delete a job (Noah only, from the list)
  if (action === "delete" && request.method === "POST") {
    const old = await env.JOBS.get(`job:${id}`, "json");
    if (old?.notionPageId) await env.JOBS.delete(`notion:${normNotion(old.notionPageId)}`);
    await env.JOBS.delete(`job:${id}`);
    await env.JOBS.delete(`intake:${id}`);
    await writeLog(env, { at: new Date().toISOString(), by: "admin", job: id, action: "delete", fields: [] });
    return json({ ok: true });
  }

  // Set address and access. Body: { address, access }
  if (action === "details" && request.method === "POST") {
    const prev = await getJob(env, url.origin, id);
    if (!prev) return json({ error: "Job not found." }, 404);
    const job = structuredClone(prev);
    const b = await request.json().catch(() => ({}));
    job.address = String(b.address || "").trim();
    job.access = String(b.access || "").trim();
    job.humanSet = { ...(job.humanSet || {}) };
    if (job.address !== (prev.address || "")) job.humanSet.address = new Date().toISOString();
    if (job.access !== (prev.access || "")) job.humanSet.access = new Date().toISOString();
    await saveJob(env, id, job, { by: "admin", prev });
    return json({ job });
  }

  // Signature for an accepted job
  if (action === "signature" && request.method === "GET") {
    const a = await env.JOBS.get(`accept:${id}`, "json");
    return a ? json(a) : json({ error: "Not signed yet." }, 404);
  }

  // Load a job
  if (action === "job" && request.method === "GET") {
    const job = await getJob(env, url.origin, id);
    return job ? json({ job }) : json({ error: "Job not found." }, 404);
  }

  // Save a job (new or replaced). Body: the job JSON. If no id given, one is made.
  if (action === "save" && request.method === "POST") {
    let job;
    try {
      job = await request.json();
    } catch {
      return json({ error: "That is not valid JSON." }, 400);
    }
    let jid = id;
    if (!jid) {
      const base = String(url.searchParams.get("name") || "job").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "job";
      const rnd = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
      jid = `${base}-${rnd}`;
    }
    if (!ID_RE.test(jid)) return json({ error: "Bad job ID." }, 400);
    const old = await getJob(env, url.origin, jid);
    if (old && !url.searchParams.get("keepPhotos")) {
      job.photos = job.photos?.length ? job.photos : old.photos || [];
      if (old.different?.length && job.different?.length && !job.different[0].photos?.length) job.different[0].photos = old.different[0].photos || [];
    }
    await saveJob(env, jid, job, { by: "admin", prev: old ? structuredClone(old) : null, action: old ? "replace" : "create" });
    return json({ id: jid, link: `${url.origin}/job/${jid}` });
  }

  // Add a photo. Query: job, slot=photos|diff, n (which "different" note, default 0)
  if (action === "photo" && request.method === "POST") {
    const prev = await getJob(env, url.origin, id);
    if (!prev) return json({ error: "Job not found." }, 404);
    const job = structuredClone(prev);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > 8 * 1024 * 1024) return json({ error: "Photo too big." }, 400);
    const slot = url.searchParams.get("slot") === "diff" ? "diff" : "photos";
    const name = `${slot === "diff" ? "d" : "p"}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`;
    await env.JOBS.put(`photo:${id}:${name}`, buf, { metadata: { type: request.headers.get("content-type") || "image/jpeg" } });
    if (slot === "diff") {
      const n = Math.max(0, parseInt(url.searchParams.get("n") || "0", 10) || 0);
      job.different = job.different || [];
      if (!job.different[n]) job.different[n] = { text: "", photos: [] };
      job.different[n].photos = [...(job.different[n].photos || []), name];
    } else {
      job.photos = [...(job.photos || []), name];
    }
    await saveJob(env, id, job, { by: "admin", prev, action: "add-photo" });
    return json({ name, job });
  }

  // Remove a photo from the job (the file is kept so it can be put back). Query: job, file
  if (action === "remove" && request.method === "POST") {
    const prev = await getJob(env, url.origin, id);
    if (!prev) return json({ error: "Job not found." }, 404);
    const job = structuredClone(prev);
    const file = url.searchParams.get("file") || "";
    job.photos = (job.photos || []).filter((f) => f !== file);
    for (const d of job.different || []) d.photos = (d.photos || []).filter((f) => f !== file);
    await saveJob(env, id, job, { by: "admin", prev, action: "remove-photo" });
    return json({ job });
  }

  // Put a removed photo back. Query: job, file, slot, n
  if (action === "restore" && request.method === "POST") {
    const prev = await getJob(env, url.origin, id);
    if (!prev) return json({ error: "Job not found." }, 404);
    const job = structuredClone(prev);
    const file = url.searchParams.get("file") || "";
    if (url.searchParams.get("slot") === "diff") {
      const n = parseInt(url.searchParams.get("n") || "0", 10) || 0;
      job.different = job.different || [];
      if (!job.different[n]) job.different[n] = { text: "", photos: [] };
      job.different[n].photos = [...(job.different[n].photos || []), file];
    } else job.photos = [...(job.photos || []), file];
    await saveJob(env, id, job, { by: "admin", prev, action: "restore-photo" });
    return json({ job });
  }

  // Draft check: known / missing / uncertain / conflict, and the questions
  if (action === "gaps" && request.method === "GET") {
    const job = await getJob(env, url.origin, id);
    if (!job) return json({ error: "Job not found." }, 404);
    return json(await gapsFor(env, id, job));
  }

  // Answer a question. Body: { answers: { <key>: value, ... }, questionId?, answer? }
  // Keys are fact keys (Start, Your pay, sub, location, paint|walls|color ...). Noah's answer always wins.
  if (action === "answer" && request.method === "POST") {
    const prev = await getJob(env, url.origin, id);
    if (!prev) return json({ error: "Job not found." }, 404);
    const b = await request.json().catch(() => ({}));
    const job = structuredClone(prev);
    const now = new Date().toISOString();
    job.humanSet = { ...(job.humanSet || {}) };
    for (const [k, raw] of Object.entries(b.answers || {})) {
      const v = String(raw ?? "").replace(/\s*[\u2014\u2013]\s*/g, ", ").trim();
      if (k.startsWith("paint|")) {
        const [, surf, part] = k.split("|");
        job.paint = job.paint || [];
        let p = job.paint.find((x) => String(x.surface).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === surf);
        if (!p && part === "surface") job.paint.push((p = { surface: v }));
        if (p && part && part !== "surface") p[part] = v;
        if (p) job.humanSet[`paint|${surf}|${part}`] = now;
        continue;
      }
      if (k === "paint") {
        // "surface: color, product, sheen, coats" lines
        for (const line of v.split(/\n+/)) {
          const m = line.match(/^([^:]+):\s*(.+)$/);
          if (m) job.paint = [...(job.paint || []).filter((x) => x.surface.toLowerCase() !== m[1].trim().toLowerCase()), { surface: m[1].trim(), color: m[2].trim() }];
        }
        job.humanSet.paint = now;
        continue;
      }
      setField(job, k, v);
      job.humanSet[k] = now;
    }
    if (b.questionId) {
      job.answered = { ...(job.answered || {}), [b.questionId]: { at: now, answer: String(b.answer || "") } };
      if (b.questionId.startsWith("scope:") && /^y/i.test(String(b.answer || ""))) {
        const item = (job.scopeToConfirm || []).find((u) => "scope:" + u.item.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 60) === b.questionId);
        if (item) job.included = [...(job.included || []), item.item];
      }
    }
    const leaks = priceLeaks(job, await priceNumbers(env, id));
    if (leaks.length) return json({ error: "That would show a customer price to the sub: " + leaks.join("; ") }, 400);
    await saveJob(env, id, job, { by: "admin", prev, action: "answer" });
    return json({ job, gaps: await gapsFor(env, id, job) });
  }

  // PaintScout webhook secret URL
  if (action === "hook" && request.method === "GET") return json({ hook: await hookInfo(env), pending: await listPending(env), events: await listEvents(env, 15) });
  if (action === "hookCreate" && request.method === "POST") {
    const secret = await createHookSecret(env);
    return json({ url: `${url.origin}/hooks/paintscout/${secret}` });
  }
  if (action === "hookDelete" && request.method === "POST") {
    await deleteHookSecret(env);
    return json({ ok: true });
  }

  // Private feed link (for Claude). Rotating it retires the old one, including the one in the public repo.
  if (action === "feed" && request.method === "GET") {
    const f = await env.JOBS.get("feedtoken", "json");
    return json({ rotated: !!f, created: f?.created || "" });
  }
  if (action === "feedRotate" && request.method === "POST") {
    const chars = "abcdefghijkmnopqrstuvwxyz23456789";
    const token = [...crypto.getRandomValues(new Uint8Array(28))].map((b) => chars[b % chars.length]).join("");
    const { sha256 } = await import("./agent.js");
    await env.JOBS.put("feedtoken", JSON.stringify({ hash: await sha256(token), created: new Date().toISOString() }));
    return json({ url: `${url.origin}/feed/${token}` });
  }

  // Version history for a job, newest first
  if (action === "history" && request.method === "GET") {
    const v = (await listVersions(env, id)).reverse();
    return json({ versions: v.map((k) => ({ v: k.name.split(":v:")[1], ...(k.metadata || {}) })) });
  }

  // Look at one old version. Query: job, v
  if (action === "version" && request.method === "GET") {
    const v = url.searchParams.get("v") || "";
    if (!/^[0-9a-z]{13,20}$/.test(v)) return json({ error: "Bad version." }, 400);
    const old = await env.JOBS.get(`job:${id}:v:${v}`, "json");
    return old ? json({ job: old }) : json({ error: "Version not found." }, 404);
  }

  // Put an old version back (the current one is saved to history first). Query: job, v
  if (action === "restoreVersion" && request.method === "POST") {
    const v = url.searchParams.get("v") || "";
    if (!/^[0-9a-z]{13,20}$/.test(v)) return json({ error: "Bad version." }, 400);
    const old = await env.JOBS.get(`job:${id}:v:${v}`, "json");
    if (!old) return json({ error: "Version not found." }, 404);
    const prev = await getJob(env, url.origin, id);
    const job = structuredClone(old);
    // Signing is a fact, not an edit: keep the current acceptance.
    if (prev?.accepted) {
      job.accepted = true;
      job.acceptedBy = prev.acceptedBy;
      job.acceptedAt = prev.acceptedAt;
      job.acceptedSnapshot = prev.acceptedSnapshot;
    }
    if (!job.notionPageId) job.notionPageId = undefined;
    await saveJob(env, id, job, { by: "admin (restore)", prev: prev ? structuredClone(prev) : null, action: "restore-version" });
    return json({ job });
  }

  // Change log, newest first. Query: cursor
  if (action === "log" && request.method === "GET") {
    const r = await env.JOBS.list({ prefix: "log:", limit: 40, cursor: url.searchParams.get("cursor") || undefined });
    const items = (await Promise.all(r.keys.map((k) => env.JOBS.get(k.name, "json")))).filter(Boolean);
    return json({ items, cursor: r.list_complete ? "" : r.cursor });
  }

  // Set status. Query: job, status = draft | sent | completed | active
  if (action === "setStatus" && request.method === "POST") {
    const prev = await getJob(env, url.origin, id);
    if (!prev) return json({ error: "Job not found." }, 404);
    const s = url.searchParams.get("status") || "";
    const job = structuredClone(prev);
    if (s === "completed") job.status = "completed";
    else if (s === "draft") {
      if (prev.accepted) return json({ error: "A signed job cannot go back to drafts." }, 400);
      job.status = "draft";
    } else if (s === "sent" || s === "active") job.status = prev.accepted ? "accepted" : "offer";
    else return json({ error: "Unknown status." }, 400);
    await saveJob(env, id, job, { by: "admin", prev, action: "status" });
    return json({ job });
  }

  // Sub pages (/s/<token>)
  if (action === "subs" && request.method === "GET") return json(await subsOverview(env, url.origin));
  if (action === "subCreate" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    try {
      const s = await createSub(env, b.name, b.also);
      return json({ ...s, link: `${url.origin}/s/${s.token}` });
    } catch (e) {
      return json({ error: e.message }, 400);
    }
  }
  if (action === "subDelete" && request.method === "POST")
    return (await deleteSub(env, url.searchParams.get("token") || "")) ? json({ ok: true }) : json({ error: "Bad link." }, 400);

  // Agent keys
  if (action === "keys" && request.method === "GET") return json({ keys: await listKeys(env) });
  if (action === "keyCreate" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    const name = String(b.name || "").trim().replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 40);
    if (name.length < 2) return json({ error: "Give the key a name." }, 400);
    const { key, hash } = await createKey(env, name);
    return json({ key, hash, name, mcpUrl: `${url.origin}/mcp/${key}` });
  }
  if (action === "keyRevoke" && request.method === "POST") {
    const ok = await revokeKey(env, url.searchParams.get("hash") || "");
    return ok ? json({ ok: true }) : json({ error: "Bad key id." }, 400);
  }

  return json({ error: "Unknown action." }, 404);
}
