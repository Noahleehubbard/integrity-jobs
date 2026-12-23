// One permanent page per sub: /s/<token>. Lists only that sub's upcoming jobs.
// Two sources: work orders on this site, and the CRM Jobs database in Notion (needs the NOTION_TOKEN secret).
// Never shown here: pay, customer price, customer first name, phone, notes, other subs, or an address the sub has not signed for.

import { getJob } from "./admin.js";
import { listJobIds, normNotion, rnd } from "./store.js";

const TOKEN_RE = /^[a-z0-9][a-z0-9-]{8,60}$/;
const STATIC_JOBS = ["holden-ext-r3ta1s"];
const CACHE_KEY = "cache:crmjobs";
const FRESH_MS = 5 * 60 * 1000;
const DAY = 864e5;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();

// ---------- sub records ----------

export async function listSubs(env) {
  const out = [];
  let cursor;
  do {
    const r = await env.JOBS.list({ prefix: "sub:", cursor });
    for (const k of r.keys) {
      const v = await env.JOBS.get(k.name, "json");
      if (v) out.push({ token: k.name.slice(4), ...v });
    }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function cleanNames(v) {
  return [...new Set(String(v || "").split(",").map((x) => x.replace(/[^\p{L} .'-]/gu, "").trim().slice(0, 40)).filter((x) => norm(x)))];
}

export async function createSub(env, name, also) {
  const names = cleanNames([name, also].filter(Boolean).join(","));
  if (!names.length) throw new Error("Type the sub's name.");
  const taken = new Set((await listSubs(env)).flatMap((s) => s.names.map(norm)));
  const dup = names.find((n) => taken.has(norm(n)));
  if (dup) throw new Error(`${dup} already has a page.`);
  const token = `${norm(names[0]).split(" ")[0]}-${rnd(12)}`;
  const rec = { name: names[0], names, created: new Date().toISOString() };
  await env.JOBS.put(`sub:${token}`, JSON.stringify(rec));
  return { token, ...rec };
}

export async function deleteSub(env, token) {
  if (!TOKEN_RE.test(token)) return false;
  await env.JOBS.delete(`sub:${token}`);
  return true;
}

// Whose job is it? A full-name match wins. A first-name match counts only when exactly one sub answers to it.
export function ownerOf(subName, subs) {
  const n = norm(subName);
  if (!n) return null;
  const full = subs.filter((s) => s.names.some((x) => norm(x) === n));
  if (full.length) return full.length === 1 ? full[0].token : null;
  const first = n.split(" ")[0];
  const hit = subs.filter((s) => s.names.some((x) => norm(x) === first));
  return hit.length === 1 ? hit[0].token : null;
}

// ---------- CRM (Notion) ----------

export const crmOn = (env) => !!(env.NOTION_TOKEN && env.NOTION_JOBS_SOURCE);

// CRM titles are free text written for Noah, so only the last name and the kind of work are taken from them.
export function safeTitle(title) {
  const t = String(title || "");
  const kind = /\bdeck|fence/i.test(t) ? "Deck" : /\bcabinet/i.test(t) ? "Cabinets" : /\bexterior|siding|shutter|porch|soffit|fascia/i.test(t) ? "Exterior" : /\binterior|\brooms?\b|ceiling|\bwalls?\b|baseboard|bedroom|bathroom|kitchen/i.test(t) ? "Interior" : "";
  const who = t.split(/\s+[-\u2013\u2014]\s+|\s*[(:,\u00b7]/)[0].split(/\b(?:interior|exterior|deck|house|job|repaint|painting|cabinets?)\b/i)[0].trim().split(/\s+/).slice(0, 3);
  const last = (who[who.length - 1] || "").replace(/[^\p{L}'-]/gu, "");
  return { kind, last };
}

async function fetchCrm(env) {
  const base = env.NOTION_API || "https://api.notion.com";
  const res = await fetch(`${base}/v1/data_sources/${env.NOTION_JOBS_SOURCE}/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": "2025-09-03", "content-type": "application/json" },
    body: JSON.stringify({
      page_size: 100,
      filter: { and: [{ property: "Sub", select: { is_not_empty: true } }, { or: [{ property: "Stage", select: { equals: "Booked" } }, { property: "Stage", select: { equals: "In progress" } }] }] },
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Notion ${res.status}`);
  const data = await res.json();
  return (data.results || []).map((p) => {
    const q = p.properties || {};
    const title = (q.Job?.title || []).map((x) => x.plain_text || "").join("");
    return {
      notionPageId: normNotion(p.id), ...safeTitle(title), sub: q.Sub?.select?.name || "", stage: q.Stage?.select?.name || "",
      start: String(q["Job dates"]?.date?.start || "").slice(0, 10), end: String(q["Job dates"]?.date?.end || "").slice(0, 10), confirmed: !!q["Sub confirmed"]?.checkbox,
    };
  });
}

// Cached 5 minutes. If Notion is down, the last good copy is used.
export async function crmJobs(env) {
  if (!crmOn(env)) return { on: false, jobs: [] };
  const c = await env.JOBS.get(CACHE_KEY, "json");
  if (c && Date.now() - c.at < FRESH_MS) return { on: true, at: c.at, jobs: c.jobs };
  try {
    const jobs = await fetchCrm(env);
    const at = Date.now();
    await env.JOBS.put(CACHE_KEY, JSON.stringify({ at, jobs }));
    return { on: true, at, jobs };
  } catch (e) {
    console.log(`crm read failed: ${e}`);
    return { on: true, at: c?.at || 0, jobs: c?.jobs || [], error: "Could not read the CRM." };
  }
}

// ---------- dates ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const etToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const ms = (iso) => Date.parse(`${iso}T12:00:00Z`);

// "Wed, Dec 16" has no year: use the year that puts it closest to today.
export function parseDate(s, today = etToday()) {
  s = String(s || "");
  const iso = s.match(/\d{4}-\d{2}-\d{2}/);
  if (iso) return iso[0];
  const m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/i);
  if (!m) return "";
  const mk = (y) => `${y}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  if (m[3]) return mk(m[3]);
  const y = Number(today.slice(0, 4));
  return [y - 1, y, y + 1].map(mk).sort((a, b) => Math.abs(ms(a) - ms(today)) - Math.abs(ms(b) - ms(today)))[0];
}

// Finished jobs drop off by themselves: 3 days after the end, or 7 after the start when no end is set.
const isPast = (start, end, today) => (end ? ms(end) + 3 * DAY : start ? ms(start) + 7 * DAY : Infinity) < ms(today);

// ---------- the list ----------

export async function loadSources(env, origin) {
  const orders = [];
  for (const id of await listJobIds(env, STATIC_JOBS)) {
    const j = await getJob(env, origin, id);
    if (j) orders.push({ id, j });
  }
  return { orders, crm: await crmJobs(env), subs: await listSubs(env) };
}

export function jobsFor(token, { orders, crm, subs }, today = etToday()) {
  const wo = orders.map(({ id, j }) => {
    const get = (k) => (j.schedule || []).find((r) => r[0] === k)?.[1] || "";
    const parts = String(j.title || "").split(" · ");
    return {
      id, type: parts.length > 1 ? parts[0] : "", name: parts.length > 1 ? parts.slice(1).join(" · ") : parts[0], subName: j.subName || j.acceptedBy || "",
      status: j.status || (j.accepted ? "accepted" : "offer"), accepted: !!j.accepted, start: parseDate(get("Start"), today), end: parseDate(get("End"), today), arrive: get("Arrive"),
      place: j.accepted && j.address ? j.address : (j.beforeArrive || []).find((r) => r[0] === "Location")?.[1] || "", hasAddress: !!(j.accepted && j.address), notion: normNotion(j.notionPageId),
    };
  });
  const near = (a, b) => !a || !b || Math.abs(ms(a) - ms(b)) <= 14 * DAY;
  const used = new Set();
  const out = [];
  const add = (w, running) => {
    if (used.has(w.id)) return;
    used.add(w.id);
    if (!running && isPast(w.start, w.end, today)) return;
    out.push({ link: `/job/${w.id}`, type: w.type, name: w.name, start: w.start, end: w.end, arrive: w.arrive, place: w.place, hasAddress: w.hasAddress, state: w.accepted ? "signed" : "review", running: !!running });
  };
  for (const c of crm.jobs) {
    if (ownerOf(c.sub, subs) !== token) continue;
    const w = wo.find((x) => x.notion && x.notion === c.notionPageId) || wo.find((x) => !x.notion && c.last && norm(x.name).split(" ").pop() === norm(c.last) && near(x.start, c.start));
    // The work order knows better than the CRM who actually has the job.
    if (w && w.subName && ownerOf(w.subName, subs) !== token) continue;
    if (w && w.status === "completed") continue;
    const running = c.stage === "In progress";
    if (w && w.status !== "draft") {
      add(w, running);
      continue;
    }
    if (!running && isPast(c.start, c.end, today)) continue;
    out.push({ link: "", type: c.kind, name: c.last, start: c.start, end: c.end, arrive: "", place: "", hasAddress: false, state: "soon", running });
  }
  for (const w of wo) if (w.status !== "draft" && w.status !== "completed" && ownerOf(w.subName, subs) === token) add(w, false);
  return out.sort((a, b) => (a.start || "9").localeCompare(b.start || "9"));
}

// ---------- the page ----------

const L = {
  en: { hi: "Your jobs", none: "No upcoming jobs right now.", noneSub: "New jobs show up here. Keep this link.", noDate: "Date not set yet", to: "to", arrive: "Arrive", signed: "Accepted", review: "Review and accept", soon: "Details coming soon", now: "Now", maps: "Open in Maps", call: "Call Noah", text: "Text Noah", keep: "This page updates by itself. Dates can change, so check it before each job.", job: "Job" },
  es: { hi: "Tus trabajos", none: "No hay trabajos próximos por ahora.", noneSub: "Los trabajos nuevos aparecen aquí. Guarda este enlace.", noDate: "Fecha por confirmar", to: "a", arrive: "Llegada", signed: "Aceptado", review: "Revisar y aceptar", soon: "Detalles pronto", now: "Ahora", maps: "Abrir en mapas", call: "Llamar a Noah", text: "Mensaje a Noah", keep: "Esta página se actualiza sola. Las fechas pueden cambiar, así que revísala antes de cada trabajo.", job: "Trabajo" },
};
const typeEs = (t) => t.replace(/interior repaint/i, "Pintura interior").replace(/exterior repaint/i, "Pintura exterior").replace(/^cabinets$/i, "Gabinetes").replace(/^deck$/i, "Terraza (deck)");

export function renderSub(token, sub, jobs, env, lang, today = etToday()) {
  const T = L[lang] || L.en;
  const loc = lang === "es" ? "es-US" : "en-US";
  const f = (iso, o) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(loc, { timeZone: "UTC", ...o });
  const phone = env.NOAH_PHONE || "";
  const tel = "+1" + phone.replace(/\D/g, "");
  const q = lang === "es" ? "?lang=es" : "";
  const card = (j) => {
    const now = j.running || (j.start && j.start <= today && (j.end || j.start) >= today);
    const day = { weekday: "short", month: "short", day: "numeric" };
    const when = j.start ? f(j.start, day) + (j.end && j.end !== j.start ? ` ${T.to} ${f(j.end, day)}` : "") : T.noDate;
    const type = lang === "es" ? typeEs(j.type) : j.type;
    const top = `<span class="tile">${j.start ? `<b>${esc(f(j.start, { month: "short" }).replace(".", ""))}</b><i>${esc(f(j.start, { day: "numeric" }))}</i>` : "<i>?</i>"}</span>
<span class="tx"><span class="nm">${esc(j.name || T.job)}</span>${type ? `<span class="ty">${esc(type)}</span>` : ""}<span class="wh">${esc(when)}${j.arrive ? ` · ${T.arrive} ${esc(j.arrive)}` : ""}</span>${j.place && !j.hasAddress ? `<span class="wh">${esc(j.place)}</span>` : ""}
<span class="pills">${now ? `<span class="pill now">${T.now}</span>` : ""}<span class="pill ${j.state}">${T[j.state]}</span></span></span>${j.link ? '<span class="go" aria-hidden="true">›</span>' : ""}`;
    const maps = j.hasAddress ? `<a class="map" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.place)}" target="_blank" rel="noopener"><span>${esc(j.place)}</span><b>${T.maps}</b></a>` : "";
    return `<li class="card">${j.link ? `<a class="main" href="${j.link}${q}">${top}</a>` : `<div class="main">${top}</div>`}${maps}</li>`;
  };
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>${esc(T.hi)} · Integrity Painting Co, LLC</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600&family=Barlow:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{--navy:#2A3B66;--ink:#1A2233;--mut:#5F6573;--line:#E6E2D9;--bg:#F7F5F0;color-scheme:light}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font:400 17px/1.45 'Barlow',system-ui,sans-serif;-webkit-text-size-adjust:100%}
.bar{border-bottom:1px solid var(--line)}.barin{max-width:620px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;gap:12px}
.mark{font:600 13px 'Cinzel',Georgia,serif;letter-spacing:1.4px;color:var(--navy);margin-right:auto}
.lang{display:flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;font-size:14px;font-weight:600}.lang a{padding:6px 12px;text-decoration:none;color:var(--mut)}.lang a.on{background:var(--navy);color:#fff}
main{max-width:620px;margin:0 auto;padding:24px 16px 60px}
h1{font-size:30px;line-height:1.1;margin:0;letter-spacing:-.3px}.who{color:var(--mut);margin:0 0 4px;font-weight:500}
ul{list-style:none;margin:20px 0 0;padding:0;display:flex;flex-direction:column;gap:12px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;overflow:hidden}
.main{display:flex;align-items:center;gap:14px;padding:16px;color:inherit;text-decoration:none}a.main:active{background:#FBFAF6}
.tile{flex:none;align-self:flex-start;width:54px;height:58px;border-radius:12px;background:#EEF0F6;color:var(--navy);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}
.tile b{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.5px}.tile i{font-style:normal;font-size:23px;font-weight:700;margin-top:4px}
.tx{flex:1;min-width:0;display:flex;flex-direction:column}.nm{font-size:19px;font-weight:700;line-height:1.25;overflow-wrap:anywhere}.ty,.wh{font-size:15.5px;color:var(--mut)}.wh{color:var(--ink)}
.pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.pill{font-size:13.5px;font-weight:600;padding:2px 10px;border-radius:999px;background:#F0EEE8;color:var(--mut)}
.signed{background:#EAF4EA;color:#2E6B32}.review{background:#F6EEDB;color:#76591A}.now{background:var(--navy);color:#fff}
.go{flex:none;color:#9AA0AC;font-size:26px;line-height:1}
.map{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 16px;border-top:1px solid #F0EDE6;text-decoration:none;color:var(--ink);font-size:15.5px}.map b{flex:none;color:var(--navy);font-weight:600}
.empty{background:#fff;border:1px solid var(--line);border-radius:16px;padding:32px 20px;text-align:center;margin-top:20px}.empty p{margin:0;font-weight:600}.empty span{color:var(--mut);font-size:15.5px}
.keep{color:var(--mut);font-size:15px;margin:20px 0}
.btns{display:flex;gap:10px}.btns a{flex:1;text-align:center;padding:12px;border-radius:12px;font-weight:600;text-decoration:none;background:var(--navy);color:#fff;border:1px solid var(--navy)}.btns a+a{background:#fff;color:var(--navy)}
</style></head><body>
<div class="bar"><div class="barin"><span class="mark">Integrity Painting</span><span class="lang"><a href="?lang=en" class="${lang === "es" ? "" : "on"}">EN</a><a href="?lang=es" class="${lang === "es" ? "on" : ""}">ES</a></span></div></div>
<main><p class="who">${esc(sub.name)}</p><h1>${T.hi}</h1>
${jobs.length ? `<ul>${jobs.map(card).join("")}</ul>` : `<div class="empty"><p>${T.none}</p><span>${T.noneSub}</span></div>`}
<p class="keep">${T.keep}</p>
<div class="btns"><a href="tel:${tel}">${T.call}</a><a href="sms:${tel}">${T.text}</a></div></main></body></html>`;
}

export async function handleSubPage(env, url, token) {
  if (!env.JOBS || !TOKEN_RE.test(token)) return null;
  const sub = await env.JOBS.get(`sub:${token}`, "json");
  if (!sub) return null;
  const jobs = jobsFor(token, await loadSources(env, url.origin));
  return renderSub(token, sub, jobs, env, url.searchParams.get("lang") === "es" ? "es" : "en");
}

// For the dashboard: every sub with what their page shows right now.
export async function subsOverview(env, origin) {
  const src = await loadSources(env, origin);
  return {
    crm: { on: src.crm.on, at: src.crm.at || 0, error: src.crm.error || "" },
    subs: src.subs.map((s) => ({ token: s.token, name: s.name, names: s.names, link: `${origin}/s/${s.token}`, jobs: jobsFor(s.token, src).map(({ name, type, start, end, state }) => ({ name, type, start, end, state })) })),
  };
}
