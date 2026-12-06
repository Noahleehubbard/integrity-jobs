// The sub's job page: a mobile job briefing. English or Spanish (?lang=es).
// Only fields listed in buildView reach the page. Address and access are blank until the sub signs (see loadJob).

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const LABELS = {
  en: {
    callNoah: "Call Noah", yourPay: "Your pay", terms: "Payment terms", dates: "Dates", day: "day", days: "days", arrive: "Arrive", outBy: "Out by",
    hours: "Est. hours", walk: "Walkthrough (tentative)", address: "Address", access: "Access", sentOnAccept: "Sent when you accept",
    maps: "Open in Maps", different: "Different on this job", green: "Green = paint", red: "Red = do not paint", scope: "Scope",
    included: "Included", notIncluded: "Not included", photos: "Photos", paint: "Paint", coat: "coat", coats: "coats", order: "Order",
    notes: "Notes", prep: "Prep and application", beforeLeave: "Before you leave", contact: "When to contact Noah", call: "Call", text: "Text",
    offer: "Job offer. Review it, then accept at the bottom.", signedBy: "Accepted and signed by", accept: "Accept this job",
    acceptLine: "I accept this job as written above", afterSignAddr: "After you sign, the address and access show on this page.",
    afterSignText: "After you sign, Noah will text you the address.", name: "Your full name", signHere: "Sign with your finger above.",
    clear: "Clear", acceptBtn: "Accept and sign", sending: "Sending...", typeName: "Type your full name.", signFirst: "Sign in the box first.",
    noConn: "No connection. Try again.", ask: "Ask about this job", askHint: "Ask anything about this job. English o español.",
    placeholder: "Type your question", send: "Send", close: "Close", more: "More details", noTrans: "",
    for: "for", to: "to", photo: "Photo",
  },
  es: {
    callNoah: "Llamar", yourPay: "Tu pago", terms: "Forma de pago", dates: "Fechas", day: "día", days: "días", arrive: "Llegada", outBy: "Salida",
    hours: "Horas estimadas", walk: "Revisión final (tentativa)", address: "Dirección", access: "Acceso", sentOnAccept: "Se envía cuando aceptes",
    maps: "Abrir en mapas", different: "Diferente en este trabajo", green: "Verde = pintar", red: "Rojo = no pintar", scope: "Trabajo",
    included: "Incluido", notIncluded: "No incluido", photos: "Fotos", paint: "Pintura", coat: "mano", coats: "manos", order: "Pedido",
    notes: "Notas", prep: "Preparación y aplicación", beforeLeave: "Antes de irte", contact: "Cuándo contactar a Noah", call: "Llamar", text: "Mensaje",
    offer: "Oferta de trabajo. Revísala y acepta al final.", signedBy: "Aceptado y firmado por", accept: "Aceptar este trabajo",
    acceptLine: "Acepto este trabajo tal como está escrito arriba", afterSignAddr: "Después de firmar, la dirección y el acceso aparecen en esta página.",
    afterSignText: "Después de firmar, Noah te manda la dirección por texto.", name: "Tu nombre completo", signHere: "Firma con tu dedo arriba.",
    clear: "Borrar", acceptBtn: "Aceptar y firmar", sending: "Enviando...", typeName: "Escribe tu nombre completo.", signFirst: "Firma en el cuadro primero.",
    noConn: "Sin conexión. Intenta otra vez.", ask: "Pregunta sobre este trabajo", askHint: "Pregunta lo que quieras sobre este trabajo. English o español.",
    placeholder: "Escribe tu pregunta", send: "Enviar", close: "Cerrar", more: "Más detalles",
    noTrans: "No se pudo traducir el texto del trabajo ahora. Se muestra en inglés.", for: "por", to: "a", photo: "Foto",
  },
};

const SHEEN_ES = { flat: "Mate", matte: "Mate", matt: "Mate", eggshell: "Cáscara de huevo", satin: "Satinado", "semi-gloss": "Semibrillante", "semi gloss": "Semibrillante", semigloss: "Semibrillante", gloss: "Brillante", "high gloss": "Alto brillo", "low sheen": "Bajo brillo", "low-sheen": "Bajo brillo", pearl: "Perlado", velvet: "Aterciopelado", "low lustre": "Bajo lustre", lustre: "Lustre" };
const SHEEN_RE = new RegExp(`^(${Object.keys(SHEEN_ES).map((k) => k.replace("-", "\\-")).join("|")})$`, "i");

// Split a paint entry into surface, color, product, sheen, coats, order and notes. Uses structured fields if present.
function paintSpec(p) {
  const s = {
    surface: p.surface || "", swatch: /^#[0-9a-fA-F]{3,8}$/.test(p.swatch || "") ? p.swatch : "", color: p.color || "",
    product: p.product || "", sheen: p.sheen || "", coats: p.coats != null ? String(p.coats) : "", order: p.orderNumber || p.order || "", notes: p.notes || "",
  };
  if (!s.product && !s.sheen && !s.coats && p.detail) {
    let d = String(p.detail);
    const i = d.indexOf(". ");
    if (i > -1) {
      if (!s.notes) s.notes = d.slice(i + 2).trim();
      d = d.slice(0, i);
    }
    const rest = [];
    for (const t of d.split(/\s+·\s+/).map((x) => x.trim()).filter(Boolean)) {
      if (!s.coats && /\bcoats?\b/i.test(t)) s.coats = (t.match(/\d+/) || [t])[0];
      else if (!s.sheen && SHEEN_RE.test(t)) s.sheen = t;
      else if (!s.order && /\b(order|formula)\b/i.test(t)) s.order = t;
      else rest.push(t);
    }
    s.product = rest.join(" · ");
  }
  return s;
}

// Everything the page shows, as plain strings, so it can be translated in one pass.
export function buildView(job) {
  const sched = job.schedule || [];
  const get = (k) => sched.find((r) => r[0] === k)?.[1] || "";
  const KNOWN = ["Start", "End", "Days", "Arrive", "Out by", "Walkthrough (tentative)", "Est. hours", "Your pay", "Paid"];
  const title = String(job.title || "");
  const parts = title.split(" · ");
  const groups = [];
  for (const p of job.paint || []) {
    const s = paintSpec(p);
    const key = JSON.stringify([s.swatch, s.color, s.product, s.sheen, s.coats, s.order, s.notes]);
    const g = groups.find((x) => x.key === key);
    if (g) {
      if (s.surface && !g.surfaces.includes(s.surface)) g.surfaces.push(s.surface);
    } else groups.push({ key, ...s, surfaces: s.surface ? [s.surface] : [] });
  }
  return {
    type: parts.length > 1 ? parts[0] : "",
    customer: parts.length > 1 ? parts.slice(1).join(" · ") : title,
    pay: get("Your pay"), terms: get("Paid"), start: get("Start"), end: get("End"), days: get("Days"),
    arrive: get("Arrive"), out: get("Out by"), hours: get("Est. hours"), walk: get("Walkthrough (tentative)"),
    extra: sched.filter((r) => !KNOWN.includes(r[0]) && r[1]).map((r) => [r[0], r[1]]),
    before: (job.beforeArrive || []).filter((r) => r[1]).map((r) => [r[0], r[1]]),
    accepted: !!job.accepted, acceptedBy: job.acceptedBy || "", acceptedAt: job.acceptedAt || "",
    hasAddress: !!job._hasAddress || !!String(job.address || "").trim(), address: job.accepted ? job.address || "" : "", access: job.accepted ? job.access || "" : "",
    summary: job.summary || "", included: [...(job.included || [])], notIncluded: [...(job.notIncluded || [])], prep: [...(job.prep || [])],
    different: (job.different || []).map((d) => ({ text: d.text || "", photos: d.photos || [] })).filter((d) => d.text || d.photos.length),
    markupKey: !!job.markupKey, photos: job.photos || [],
    paint: groups.map(({ key, surface, ...g }) => g),
    notes: job.notes || "", checklist: [...(job.checklist || [])], callNoah: [...(job.callNoah || [])],
  };
}

// Text fields that get translated. Each entry: [get, set]. Names, addresses, pay, colors and products stay as written.
export function translatable(v) {
  const L = [];
  const f = (o, k) => o[k] && L.push([() => o[k], (x) => (o[k] = x)]);
  ["type", "terms", "start", "end", "days", "arrive", "out", "hours", "walk", "access", "summary", "notes"].forEach((k) => f(v, k));
  for (const r of [...v.extra, ...v.before]) {
    f(r, 0);
    f(r, 1);
  }
  for (const a of [v.included, v.notIncluded, v.prep, v.checklist, v.callNoah]) a.forEach((_, i) => f(a, i));
  v.different.forEach((d) => f(d, "text"));
  for (const g of v.paint) {
    g.surfaces.forEach((_, i) => f(g.surfaces, i));
    f(g, "notes");
  }
  return L;
}

const PHONE_RE = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g;
const linkify = (s) => esc(s).replace(PHONE_RE, (m) => `<a href="tel:+1${m.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")}">${m}</a>`);
const telOf = (p) => "+1" + String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

export function renderPage(id, v, env, lang, note) {
  const T = LABELS[lang] || LABELS.en;
  const es = lang === "es";
  const phone = env.NOAH_PHONE || "";
  const tel = telOf(phone);
  const photo = (f) => `/photos/${id}/${encodeURIComponent(f)}`;
  let pi = 0;
  const thumb = (f) => `<button class="th" data-i="${pi++}" data-src="${photo(f)}" aria-label="${T.photo}"><img src="${photo(f)}" alt="" loading="lazy"></button>`;
  const list = (arr, cls, mark) => `<ul class="ticks">${arr.map((x) => `<li><span class="mk ${cls}">${mark}</span><span>${linkify(x)}</span></li>`).join("")}</ul>`;
  const coatsText = (c) => (/^\d+$/.test(c) ? `${c} ${c === "1" ? T.coat : T.coats}` : c);
  const sheenText = (s) => (es ? SHEEN_ES[s.toLowerCase()] || s : s);
  const daysText = (d) => (/^\d+$/.test(d) ? `${d} ${d === "1" ? T.day : T.days}` : d);

  const out = [];

  // Hero
  const signedDate = v.acceptedAt ? new Date(v.acceptedAt).toLocaleDateString(es ? "es-US" : "en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : "";
  out.push(`<section class="hero">${v.type ? `<div class="type">${esc(v.type)}</div>` : ""}<h1>${esc(v.customer)}</h1>
<div class="status ${v.accepted ? "ok" : ""}">${v.accepted ? `<span class="dot"></span>${T.signedBy} ${esc(v.acceptedBy)}${signedDate ? ` · ${esc(signedDate)}` : ""}` : `<span class="dot"></span>${T.offer}`}</div></section>`);
  if (note) out.push(`<div class="note">${esc(note)}</div>`);

  // Overview
  const dateLine = [v.start, v.end].filter(Boolean).join(` ${T.to} `);
  let facts = "";
  if (v.pay || v.terms)
    facts += `<div class="payrow">${v.pay ? `<div><div class="lbl">${T.yourPay}</div><div class="pay">${esc(v.pay)}</div></div>` : ""}${v.terms ? `<div class="terms"><div class="lbl">${T.terms}</div><div>${linkify(v.terms)}</div></div>` : ""}</div>`;
  let grid = "";
  if (dateLine || v.days) grid += `<div class="f wide"><div class="lbl">${T.dates}</div><div class="v">${esc(dateLine || "")}${v.days ? `<span class="days">${esc(daysText(v.days))}</span>` : ""}</div></div>`;
  if (v.arrive) grid += `<div class="f"><div class="lbl">${T.arrive}</div><div class="v">${esc(v.arrive)}</div></div>`;
  if (v.out) grid += `<div class="f"><div class="lbl">${T.outBy}</div><div class="v">${esc(v.out)}</div></div>`;
  if (grid) facts += `<div class="fgrid">${grid}</div>`;
  const sec = [v.hours && [T.hours, v.hours], v.walk && [T.walk, v.walk], ...v.extra].filter(Boolean);
  if (sec.length) facts += `<dl class="minor">${sec.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${linkify(x)}</dd></div>`).join("")}</dl>`;
  // Where
  let where = "";
  if (v.accepted && v.address)
    where += `<div class="wrow"><div class="lbl">${T.address}</div><a class="addr" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}" target="_blank" rel="noopener">${esc(v.address)}</a><a class="maps" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}" target="_blank" rel="noopener">${T.maps} →</a></div>`;
  else if (!v.accepted) where += `<div class="wrow"><div class="lbl">${T.address}</div><div class="muted">${T.sentOnAccept}</div></div>`;
  if (v.accepted && v.access) where += `<div class="wrow"><div class="lbl">${T.access}</div><div>${linkify(v.access)}</div></div>`;
  else if (!v.accepted) where += `<div class="wrow"><div class="lbl">${T.access}</div><div class="muted">${T.sentOnAccept}</div></div>`;
  for (const [k, x] of v.before) where += `<div class="wrow"><div class="lbl">${esc(k)}</div><div>${linkify(x)}</div></div>`;
  if (where) facts += `<div class="where">${where}</div>`;
  if (facts) out.push(`<section class="card facts">${facts}</section>`);

  // Different on this job
  if (v.different.length) {
    let d = `<h2 class="gold">${T.different}</h2>`;
    if (v.markupKey) d += `<div class="key"><span><i class="ring g"></i>${T.green}</span><span><i class="ring r"></i>${T.red}</span></div>`;
    for (const item of v.different) {
      if (item.text) d += `<p class="diff">${linkify(item.text)}</p>`;
      if (item.photos.length) d += `<div class="thumbs big">${item.photos.map(thumb).join("")}</div>`;
    }
    out.push(`<section class="callout">${d}</section>`);
  }

  // Scope + photos
  let s = "";
  if (v.summary) s += `<p class="summary">${linkify(v.summary)}</p>`;
  if (v.included.length || v.notIncluded.length)
    s += `<div class="cols">${v.included.length ? `<div><h3>${T.included}</h3>${list(v.included, "ok", "✓")}</div>` : ""}${v.notIncluded.length ? `<div><h3>${T.notIncluded}</h3>${list(v.notIncluded, "no", "✕")}</div>` : ""}</div>`;
  if (v.prep.length) s += `<h3>${T.prep}</h3><ul class="checks plain">${v.prep.map((x) => `<li><span class="dotm"></span><span>${linkify(x)}</span></li>`).join("")}</ul>`;
  if (v.photos.length) s += `<div class="thumbs" style="margin-top:16px">${v.photos.map(thumb).join("")}</div>`;
  if (s) out.push(`<section class="block"><h2>${T.scope}</h2>${s}</section>`);

  // Paint
  if (v.paint.length)
    out.push(`<section class="block"><h2>${T.paint}</h2><div class="specs">${v.paint
      .map((g) => {
        const line = [g.product, g.sheen && sheenText(g.sheen), g.coats && coatsText(g.coats)].filter(Boolean).map(esc).join(" · ");
        return `<div class="spec"><span class="sw"${g.swatch ? ` style="background:${g.swatch}"` : ""}></span><div><div class="surf">${esc(g.surfaces.join(", "))}</div>${g.color ? `<div class="color">${esc(g.color)}</div>` : ""}${line ? `<div class="pline">${line}</div>` : ""}${g.order ? `<div class="pline">${/^(order|pedido)\b/i.test(g.order) ? "" : T.order + ": "}${esc(g.order)}</div>` : ""}${g.notes ? `<div class="pline">${linkify(g.notes)}</div>` : ""}</div></div>`;
      })
      .join("")}</div></section>`);

  if (v.notes) out.push(`<section class="block"><h2>${T.notes}</h2><p>${linkify(v.notes)}</p></section>`);
  if (v.checklist.length) out.push(`<section class="block"><h2>${T.beforeLeave}</h2><ul class="checks">${v.checklist.map((c) => `<li><span class="cb"></span><span>${linkify(c)}</span></li>`).join("")}</ul></section>`);

  // Contact
  out.push(`<section class="block contact" id="contact"><h2>${T.contact}</h2>${v.callNoah.length ? list(v.callNoah, "warn", "!") : ""}
<div class="cbtns"><a class="btn" href="tel:${tel}">${T.call} ${esc(phone)}</a><a class="btn ghost" href="sms:${tel}">${T.text}</a></div></section>`);

  if (!v.accepted) out.push(acceptSection(v, T));

  const other = es ? "en" : "es";
  return `<!doctype html>
<html lang="${es ? "es" : "en"}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<title>${esc(v.customer)} · Integrity Painting Co, LLC</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600&family=Barlow:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{--navy:#2A3B66;--gold:#C9A24E;--gold2:#8A6A22;--ink:#1A2233;--mut:#646A78;--faint:#9AA0AC;--line:#E6E2D9;--bg:#F7F5F0;--green:#2E7D32;--red:#C0392B;color-scheme:light}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font:400 17px/1.5 'Barlow',system-ui,sans-serif;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
a{color:var(--navy)}
button{font:inherit;color:inherit;cursor:pointer}
.bar{position:sticky;top:0;z-index:30;background:rgba(247,245,240,.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.barin{max-width:760px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:10px}
.mark{font-family:'Cinzel',Georgia,serif;font-weight:600;font-size:13px;letter-spacing:1.4px;color:var(--navy);white-space:nowrap;margin-right:auto;overflow:hidden;text-overflow:ellipsis;min-width:0}
.lang{flex:none;display:flex;border:1px solid var(--line);border-radius:999px;overflow:hidden;font-size:14px;font-weight:600}
.lang a{padding:4px 10px;text-decoration:none;color:var(--mut)}
.lang a.on{background:var(--navy);color:#fff}
.callb{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:#fff;border:1px solid var(--line);text-decoration:none;font-size:14.5px;font-weight:600;color:var(--navy);white-space:nowrap}
.callb svg{width:15px;height:15px}
main{max-width:760px;margin:0 auto;padding:20px 16px 120px;display:flex;flex-direction:column;gap:26px}
.hero h1{margin:2px 0 6px;font-size:32px;line-height:1.1;font-weight:700;letter-spacing:-.3px}
.type{color:var(--mut);font-size:16px;font-weight:500}
.status{display:flex;align-items:center;gap:8px;font-size:15px;color:var(--gold2)}
.status.ok{color:var(--green)}
.dot{width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
.note{font-size:14px;color:var(--mut);background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 12px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:18px}
.lbl{font-size:13px;color:var(--mut);font-weight:500;margin-bottom:2px}
.payrow{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;padding-bottom:14px;border-bottom:1px solid #F0EDE6;margin-bottom:14px;flex-wrap:wrap}
.pay{font-size:34px;font-weight:700;line-height:1;color:var(--navy);letter-spacing:-.5px}
.terms{font-size:15.5px;flex-basis:100%}
@media(min-width:560px){.terms{text-align:right;flex-basis:auto;max-width:55%}}
.fgrid{display:grid;grid-template-columns:1fr 1fr;gap:14px 16px}
.f.wide{grid-column:1/-1}
.v{font-size:18px;font-weight:600;line-height:1.3}
.days{display:inline-block;margin-left:8px;font-size:14px;font-weight:500;color:var(--mut);background:#F3F1EC;border-radius:999px;padding:1px 8px;vertical-align:2px}
dl.minor{margin:14px 0 0;display:flex;flex-wrap:wrap;gap:6px 20px;font-size:14.5px;color:var(--mut)}
dl.minor div{display:flex;gap:6px}dl.minor dt{font-weight:500}dl.minor dd{margin:0;color:var(--ink)}
.where{margin-top:14px;padding-top:14px;border-top:1px solid #F0EDE6;display:flex;flex-direction:column;gap:12px;font-size:16px}
.addr{font-size:18px;font-weight:600;text-decoration:none;color:var(--ink);display:block}
.maps{font-size:14.5px;font-weight:600;text-decoration:none}
.muted{color:var(--mut)}
h2{margin:0 0 12px;font-size:20px;font-weight:700;letter-spacing:-.2px}
h3{margin:0 0 8px;font-size:15px;font-weight:600;color:var(--mut)}
p{margin:0}
.summary{font-size:18px;margin-bottom:16px}
.callout{background:#FFFBF1;border:1px solid #EBDDB8;border-left:4px solid var(--gold);border-radius:14px;padding:16px 18px;display:flex;flex-direction:column;gap:12px}
.callout h2{margin:0;color:var(--gold2)}
.diff{font-size:18px;font-weight:600;line-height:1.4}
.key{display:flex;gap:18px;flex-wrap:wrap;font-size:15px}.key span{display:flex;align-items:center;gap:7px}
.ring{width:16px;height:16px;border-radius:50%;border:3px solid;display:inline-block}.ring.g{border-color:#2E9E3E}.ring.r{border-color:#D93A2B}
.cols{display:grid;grid-template-columns:1fr;gap:18px;margin-bottom:16px}
@media(min-width:560px){.cols{grid-template-columns:1fr 1fr}}
.ticks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:7px}
.ticks li{display:flex;gap:10px;align-items:baseline;line-height:1.35}
.mk{width:14px;flex:none;font-weight:700;font-size:15px}.mk.ok{color:var(--green)}.mk.no{color:var(--red)}.mk.warn{color:var(--gold2)}
.thumbs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
@media(min-width:560px){.thumbs{grid-template-columns:repeat(4,1fr)}}
.thumbs.big{grid-template-columns:1fr 1fr}
.th{padding:0;border:0;background:#ECE9E2;border-radius:10px;overflow:hidden;aspect-ratio:4/3;display:block}
.thumbs.big .th{aspect-ratio:auto}
.th img{width:100%;height:100%;object-fit:cover;display:block}
.thumbs.big .th img{height:auto;max-height:420px;object-fit:contain;background:#ECE9E2}
.specs{display:flex;flex-direction:column}
.spec{display:flex;gap:14px;padding:12px 0;border-top:1px solid var(--line)}
.spec:first-child{border-top:0;padding-top:0}
.sw{width:44px;height:44px;border-radius:10px;border:1px solid rgba(0,0,0,.1);flex:none;background:repeating-linear-gradient(45deg,#F1EEE7,#F1EEE7 6px,#E6E2D9 6px,#E6E2D9 12px)}
.surf{font-weight:600;font-size:17px}.color{font-size:16px}.pline{font-size:15px;color:var(--mut)}
.checks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.checks li{display:flex;gap:12px;align-items:center}
.cb{width:20px;height:20px;border:2px solid var(--line);border-radius:5px;flex:none}
.checks.plain{gap:7px}.checks.plain li{align-items:baseline}.dotm{width:6px;height:6px;border-radius:50%;background:var(--faint);flex:none;transform:translateY(-3px)}
.contact .ticks{margin-bottom:14px}
.cbtns{display:flex;gap:8px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 16px;border-radius:12px;background:var(--navy);color:#fff;border:1px solid var(--navy);text-decoration:none;font-weight:600;font-size:16px}
.btn.ghost{background:#fff;color:var(--navy);border-color:var(--line)}
.acc{border-top:4px solid var(--gold)}
.acc h2{margin-bottom:8px}
.agree{font-size:17px;line-height:1.45;margin-bottom:6px}
.hint{font-size:14.5px;color:var(--mut)}
.acc input{width:100%;font:inherit;font-size:17px;padding:12px;border:1px solid #CFCAC0;border-radius:10px;margin:14px 0 10px;background:#fff;color:var(--ink)}
.sigwrap{position:relative;border:1px solid #CFCAC0;border-radius:10px;background:#fff;overflow:hidden}
#sig{display:block;width:100%;height:160px;touch-action:none;cursor:crosshair}
.sigline{position:absolute;left:14px;right:14px;bottom:34px;border-bottom:1px solid #D6D1C6;pointer-events:none}
.sigx{position:absolute;left:14px;bottom:38px;color:#A39C8E;font-size:18px;pointer-events:none}
.clear{position:absolute;top:8px;right:8px;font-size:14px;padding:4px 10px;background:#fff;color:var(--navy);border:1px solid var(--line);border-radius:8px}
.accbtn{width:100%;margin-top:14px;background:var(--green);border-color:var(--green);font-size:18px;padding:14px}
.accbtn:disabled{opacity:.6}
.accerr{color:var(--red);font-size:15px;margin-top:8px}
/* ask */
.fab{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:40;display:flex;align-items:center;gap:8px;padding:12px 18px;border-radius:999px;border:0;background:var(--navy);color:#fff;font-weight:600;font-size:16px;box-shadow:0 6px 20px rgba(26,34,51,.25)}
.fab svg{width:18px;height:18px}
.sheet{position:fixed;z-index:50;left:0;right:0;bottom:0;background:#fff;border-radius:18px 18px 0 0;box-shadow:0 -10px 40px rgba(26,34,51,.25);display:flex;flex-direction:column;max-height:78vh;padding-bottom:env(safe-area-inset-bottom)}
@media(min-width:700px){.sheet{left:auto;right:20px;bottom:20px;width:400px;border-radius:16px;max-height:70vh}}
.sheet[hidden],.lb[hidden],.fab[hidden],.lb .nav[hidden]{display:none}
.shead{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--line);font-weight:700}
.x{width:34px;height:34px;border:0;border-radius:50%;background:#F3F1EC;font-size:20px;line-height:1}
.chat{flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;min-height:120px}
.msg{padding:10px 12px;border-radius:14px;font-size:16px;line-height:1.4;white-space:pre-wrap;max-width:88%}
.msg.q{background:var(--navy);color:#fff;align-self:flex-end;border-bottom-right-radius:4px}
.msg.a{background:#F3F1EC;align-self:flex-start;border-bottom-left-radius:4px}
.msg.h{background:none;color:var(--mut);padding:0;font-size:15px}
.askrow{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line)}
.askrow textarea{flex:1;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #CFCAC0;border-radius:12px;resize:none;height:46px;color:var(--ink)}
.askrow button{border:0;border-radius:12px;background:var(--navy);color:#fff;font-weight:600;padding:0 16px}
.askrow button:disabled{opacity:.5}
/* lightbox */
.lb{position:fixed;inset:0;z-index:60;background:rgba(10,14,24,.94);display:flex;align-items:center;justify-content:center}
.lb img{max-width:100%;max-height:100%;object-fit:contain}
.lb .x{position:absolute;top:calc(12px + env(safe-area-inset-top));right:12px;background:rgba(255,255,255,.15);color:#fff}
.lb .nav{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:44px;border:0;border-radius:50%;background:rgba(255,255,255,.15);color:#fff;font-size:22px}
.lb .pv{left:10px}.lb .nx{right:10px}
.lb .cnt{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom));left:0;right:0;text-align:center;color:#ddd;font-size:14px}
@media(min-width:760px){main{padding-top:32px}.hero h1{font-size:38px}}
</style></head>
<body>
<header class="bar"><div class="barin"><span class="mark">Integrity Painting</span>
<div class="lang"><a href="?lang=en" data-l="en" class="${es ? "" : "on"}">EN</a><a href="?lang=es" data-l="es" class="${es ? "on" : ""}">ES</a></div>
<a class="callb" href="tel:${tel}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>${T.callNoah}</a>
</div></header>
<main>
${out.join("\n")}
</main>
<button class="fab" id="fab"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>${T.ask}</button>
<div class="sheet" id="sheet" hidden role="dialog" aria-label="${T.ask}">
<div class="shead"><span>${T.ask}</span><button class="x" id="shx" aria-label="${T.close}">×</button></div>
<div class="chat" id="chat"><div class="msg h">${T.askHint}</div></div>
<div class="askrow"><textarea id="q" maxlength="500" placeholder="${T.placeholder}"></textarea><button id="send">${T.send}</button></div>
</div>
<div class="lb" id="lb" hidden><img id="lbimg" alt=""><button class="nav pv" id="lbp" aria-label="Previous">‹</button><button class="nav nx" id="lbn" aria-label="Next">›</button><button class="x" id="lbx" aria-label="${T.close}">×</button><div class="cnt" id="lbc"></div></div>
<script>
(function(){
try{var qs=new URLSearchParams(location.search),stored=localStorage.getItem('ipcLang');if(!qs.get('lang')&&stored==='${other}'&&'${other}'==='es'){location.replace('?lang=es');return}}catch(e){}
document.querySelectorAll('[data-l]').forEach(function(a){a.addEventListener('click',function(){try{localStorage.setItem('ipcLang',a.dataset.l)}catch(e){}})});
var NOAH='${esc(phone)}';
/* chat */
var fab=document.getElementById('fab'),sheet=document.getElementById('sheet'),q=document.getElementById('q'),btn=document.getElementById('send'),chat=document.getElementById('chat'),hist=[];
function open(){sheet.hidden=false;fab.hidden=true;setTimeout(function(){q.focus()},50)}
function close(){sheet.hidden=true;fab.hidden=false}
fab.onclick=open;document.getElementById('shx').onclick=close;
function add(t,c){var d=document.createElement('div');d.className='msg '+c;d.textContent=t;chat.append(d);chat.scrollTop=chat.scrollHeight;return d}
function send(){var t=q.value.trim();if(!t||btn.disabled)return;btn.disabled=true;add(t,'q');q.value='';var w=add('...','a');
fetch(location.pathname.replace(/\\/$/,'')+'/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({q:t,history:hist.slice(-6)})}).then(function(r){return r.json().then(function(j){w.textContent=j.answer||NOAH;if(r.ok)hist.push({role:'user',text:t},{role:'model',text:j.answer})})}).catch(function(){w.textContent='${T.noConn} '+NOAH}).then(function(){btn.disabled=false})}
btn.onclick=send;q.addEventListener('keydown',function(e){if(e.key==='Enter'&&!e.shiftKey&&window.innerWidth>760){e.preventDefault();send()}});
/* lightbox */
var ths=[].slice.call(document.querySelectorAll('.th')),lb=document.getElementById('lb'),img=document.getElementById('lbimg'),cnt=document.getElementById('lbc'),cur=0;
function show(i){cur=(i+ths.length)%ths.length;img.src=ths[cur].dataset.src;cnt.textContent=(cur+1)+' / '+ths.length;document.getElementById('lbp').hidden=document.getElementById('lbn').hidden=ths.length<2}
ths.forEach(function(t,i){t.onclick=function(){show(i);lb.hidden=false}});
document.getElementById('lbx').onclick=function(){lb.hidden=true};
document.getElementById('lbp').onclick=function(e){e.stopPropagation();show(cur-1)};
document.getElementById('lbn').onclick=function(e){e.stopPropagation();show(cur+1)};
lb.onclick=function(e){if(e.target===lb)lb.hidden=true};
var sx=0;lb.addEventListener('touchstart',function(e){sx=e.touches[0].clientX},{passive:true});lb.addEventListener('touchend',function(e){var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>50)show(cur+(dx<0?1:-1))});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){lb.hidden=true;if(!sheet.hidden)close()}if(!lb.hidden&&e.key==='ArrowRight')show(cur+1);if(!lb.hidden&&e.key==='ArrowLeft')show(cur-1)});
})();
</script>
</body></html>`;
}

function acceptSection(v, T) {
  const dates = [v.start, v.end].filter(Boolean).join(` ${T.to} `);
  const line = [[v.type, v.customer].filter(Boolean).join(" · "), dates, v.pay ? `${T.for} ${v.pay}` : ""].filter(Boolean).join(", ");
  return `<section class="card acc"><h2>${T.accept}</h2>
<div class="agree">${T.acceptLine}: ${esc(line)}.</div>
<div class="hint">${v.hasAddress ? T.afterSignAddr : T.afterSignText}</div>
<input id="accName" placeholder="${T.name}" autocomplete="name">
<div class="sigwrap"><canvas id="sig"></canvas><div class="sigline"></div><div class="sigx">✕</div><button type="button" class="clear" id="sigClear">${T.clear}</button></div>
<div class="hint" style="margin-top:6px">${T.signHere}</div>
<button id="accBtn" class="btn accbtn">${T.acceptBtn}</button>
<div id="accErr" class="accerr"></div>
</section>
<script>
(function(){var c=document.getElementById('sig'),x=c.getContext('2d');var drawing=false,ink=0,last=null;
function size(){var r=c.getBoundingClientRect(),d=window.devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;x.setTransform(d,0,0,d,0,0);x.lineWidth=2.5;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#1A2233';ink=0}
size();window.addEventListener('resize',function(){if(!ink)size()});
var pt=function(e){var r=c.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}};
c.addEventListener('pointerdown',function(e){drawing=true;last=pt(e);c.setPointerCapture(e.pointerId)});
c.addEventListener('pointermove',function(e){if(!drawing)return;var p=pt(e);x.beginPath();x.moveTo(last.x,last.y);x.lineTo(p.x,p.y);x.stroke();ink+=Math.hypot(p.x-last.x,p.y-last.y);last=p});
['pointerup','pointercancel','pointerleave'].forEach(function(v){c.addEventListener(v,function(){drawing=false})});
document.getElementById('sigClear').onclick=function(){x.clearRect(0,0,c.width,c.height);ink=0};
var btn=document.getElementById('accBtn'),err=document.getElementById('accErr');
btn.onclick=function(){var name=document.getElementById('accName').value.trim();err.textContent='';
if(name.length<3){err.textContent='${T.typeName}';return}if(ink<40){err.textContent='${T.signFirst}';return}
btn.disabled=true;btn.textContent='${T.sending}';
fetch(location.pathname.replace(/\\/$/,'')+'/accept',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:name,signature:c.toDataURL('image/png'),lang:document.documentElement.lang})}).then(function(r){return r.json().then(function(j){
if(r.ok){location.reload();return}err.textContent=j.error||'${T.noConn}';btn.disabled=false;btn.textContent='${T.acceptBtn}'})}).catch(function(){err.textContent='${T.noConn}';btn.disabled=false;btn.textContent='${T.acceptBtn}'})};})();
</script>`;
}
