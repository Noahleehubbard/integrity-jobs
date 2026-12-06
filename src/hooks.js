// PaintScout webhook receiver: POST /hooks/paintscout/<secret>
// No AI here. A full quote in the event builds or updates the draft right away. An event with only an id
// is queued, and the draft skill (or a scheduled Claude task) fetches the quote through the PaintScout connector.

import { sha256 } from "./agent.js";
import { upsertFromPaintScout } from "./drafts.js";
import { writeLog } from "./store.js";

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "Cache-Control": "no-store" } });

// Secret URL management (admin only). Only the hash is stored.
export async function createHookSecret(env) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const secret = "psh_" + [...crypto.getRandomValues(new Uint8Array(32))].map((b) => chars[b % chars.length]).join("");
  await env.JOBS.put("hook:paintscout", JSON.stringify({ hash: await sha256(secret), created: new Date().toISOString() }));
  return secret;
}
export async function hookInfo(env) {
  const h = await env.JOBS.get("hook:paintscout", "json");
  return h ? { created: h.created } : null;
}
export async function deleteHookSecret(env) {
  await env.JOBS.delete("hook:paintscout");
}

// Drop anything that looks like money before keeping a copy of the event.
function stripMoney(v, depth = 0) {
  if (depth > 12) return null;
  if (Array.isArray(v)) return v.map((x) => stripMoney(x, depth + 1));
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      if (/price|total|amount|balance|tax|discount|payment|deposit|rate|cost|materials?Price|labor/i.test(k)) continue;
      if (/^(email|phone|phoneNumber|alternateEmail|alternatePhoneNumber|terms|termsHtml)$/i.test(k)) continue;
      o[k] = stripMoney(x, depth + 1);
    }
    return o;
  }
  return v;
}

// Find the quote object in whatever shape PaintScout sends.
function findQuote(body) {
  const cands = [body?.data?.quote, body?.quote, body?.data?.object, body?.data, body?.payload?.quote, body?.payload, body?.object, body];
  for (const c of cands) if (c && typeof c === "object" && typeof c.id === "string" && ("items" in c || "quoteType" in c || "number" in c)) return c;
  return null;
}

export async function handlePaintScoutHook(request, env, url, secret) {
  if (request.method !== "POST") return json({ error: "POST only" }, 405);
  const stored = env.JOBS ? await env.JOBS.get("hook:paintscout", "json") : null;
  if (!stored || !secret || (await sha256(secret)) !== stored.hash) return json({ error: "Not found" }, 404);

  const raw = await request.text();
  if (raw.length > 2_000_000) return json({ error: "Too large" }, 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  const eventId = request.headers.get("x-paintscout-event-id") || body.eventId || body.id_event || "";
  const event = String(request.headers.get("x-paintscout-event") || body.event || body.type || body.eventType || "").toLowerCase();
  if (eventId && (await env.JOBS.get(`psev:${eventId}`))) return json({ ok: true, duplicate: true });

  const quote = findQuote(body);
  const quoteId = quote?.id || body.quoteId || body.data?.quoteId || body.data?.id || "";
  const at = new Date().toISOString();
  const headers = {};
  for (const [k, v] of request.headers) if (/^x-paintscout|^content-type|^user-agent/i.test(k) && !/signature/i.test(k)) headers[k] = v;
  const record = { at, event, eventId, quoteId, headers, hasSignature: !!request.headers.get("x-paintscout-signature"), body: stripMoney(body) };
  await env.JOBS.put(`psevent:${String(9999999999999 - Date.now()).padStart(13, "0")}`, JSON.stringify(record).slice(0, 200000), { expirationTtl: 30 * 86400 });
  if (eventId) await env.JOBS.put(`psev:${eventId}`, "1", { expirationTtl: 30 * 86400 });

  if (event === "ping" || /test/.test(event)) return json({ ok: true, ping: true });

  // Which events make or touch a draft. Created/draft quotes are still being built: wait for "sent".
  const makes = /sent|accept/.test(event) || (!event && quote?.status && /sent|viewed|accepted/.test(quote.status));
  const touches = makes || /updat|edit|change|declin|status|view/.test(event);
  if (!touches) return json({ ok: true, ignored: event || "unknown event" });

  if (quote && Array.isArray(quote.items)) {
    try {
      const existing = await env.JOBS.get(`link:psq:${String(quote.id).toLowerCase()}`);
      if (!existing && !makes) return json({ ok: true, ignored: "no draft yet for this quote" });
      const r = await upsertFromPaintScout(env, url.origin, quote, { by: "paintscout", event });
      return json({ ok: true, draft: r.id, created: r.created });
    } catch (e) {
      console.log("hook import failed", e && e.stack);
      await queue(env, quoteId, event, at, String(e && e.message));
      return json({ ok: true, queued: true });
    }
  }
  if (quoteId) await queue(env, quoteId, event, at, "event had no quote items");
  return json({ ok: true, queued: !!quoteId });
}

// Quotes waiting for the draft skill to fetch through the PaintScout connector.
async function queue(env, quoteId, event, at, reason) {
  await env.JOBS.put(`pending:psq:${quoteId}`, JSON.stringify({ quoteId, event, at, reason }), { expirationTtl: 30 * 86400 });
  await writeLog(env, { at, by: "paintscout", job: "", action: "queued-quote", fields: [quoteId, event].filter(Boolean) });
}

export async function listPending(env) {
  const r = await env.JOBS.list({ prefix: "pending:psq:" });
  return (await Promise.all(r.keys.map((k) => env.JOBS.get(k.name, "json")))).filter(Boolean);
}
export async function clearPending(env, quoteId) {
  await env.JOBS.delete(`pending:psq:${quoteId}`);
}
export async function listEvents(env, limit = 20) {
  const r = await env.JOBS.list({ prefix: "psevent:", limit });
  return (await Promise.all(r.keys.map((k) => env.JOBS.get(k.name, "json")))).filter(Boolean).map((e) => ({ at: e.at, event: e.event, quoteId: e.quoteId, hasSignature: e.hasSignature, headers: e.headers }));
}
