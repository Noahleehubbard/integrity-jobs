// Spanish version of a job page. Gemini translates the job's own text once per version; the result is cached in KV.
// Safety: every translated string must keep exactly the same numbers as the English, or the English is kept.

import { translatable } from "./page.js";

const PROMPT_VERSION = "v2";
const digits = (s) => (String(s).match(/\d+/g) || []).sort().join(",");

async function sha(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// Translates the view in place. Returns false only if translation was not available at all.
export async function toSpanish(env, id, view) {
  const items = translatable(view);
  if (!items.length) return true;
  const src = items.map(([g]) => String(g()));
  const key = `trans:${id}:${await sha(PROMPT_VERSION + JSON.stringify(src))}`;
  let out = env.JOBS ? await env.JOBS.get(key, "json") : null;
  if (!out) {
    out = await callGemini(env, src);
    if (!out) return false;
    if (env.JOBS) await env.JOBS.put(key, JSON.stringify(out), { expirationTtl: 180 * 86400 });
  }
  // A string whose numbers changed stays in English.
  items.forEach(([, set], i) => {
    const t = typeof out[i] === "string" ? out[i].replace(/\s*[\u2014\u2013]\s*/g, ", ").trim() : "";
    if (t && digits(t) === digits(src[i])) set(t);
  });
  return true;
}

async function callGemini(env, src) {
  if (!env.GEMINI_API_KEY) return null;
  const system = `You translate a house painting work order from English to Latin American Spanish for a painting crew.
Input: a JSON array of strings. Output: a JSON array of strings, same length, same order, one translation per input.
Rules:
- Translate meaning faithfully. Do not add, remove, explain or summarize anything.
- Keep every number, time, date number, dollar amount, measurement, paint color name, color code, product name, brand name, person's name and street name exactly as written.
- Short day and month names become Spanish (Wed, Dec 16 -> mié, 16 dic).
- Use simple everyday words that Spanish-speaking painters in the US use. Talk to the painter as "tú", never "usted" or "ustedes".
- Trade terms: use these, keeping the English word in parentheses the first time it appears in each string:
  siding = revestimiento (siding); trim = molduras (trim); fascia = fascia; soffit = sofito (soffit); caulk = calafateo (caulk);
  gutters = canaletas; shutters = contraventanas (shutters); railings = barandales; drywall = tablaroca (drywall);
  baseboards = zócalos (baseboards); primer = primer; coat of paint = mano; walkthrough = revisión final.
- No dashes as punctuation.`;
  const models = [...new Set([env.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"].filter(Boolean))];
  for (const model of models) for (const thinkingOff of [true, false]) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: JSON.stringify(src) }] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json", ...(thinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        console.log(`translate error model=${model} thinkingOff=${thinkingOff} status=${res.status} ${(await res.text()).slice(0, 300)}`);
        if (res.status === 400 && thinkingOff) continue;
        break;
      }
      const data = await res.json();
      const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      const arr = JSON.parse(text);
      if (Array.isArray(arr) && arr.length === src.length) return arr;
      console.log(`translate bad shape model=${model} len=${Array.isArray(arr) ? arr.length : "x"} want=${src.length}`);
      break;
    } catch (e) {
      console.log(`translate failed model=${model} ${e}`);
      break;
    }
  }
  return null;
}
