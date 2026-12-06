// Noah's admin page: /admin
// Drop photos onto a job, remove photos, or paste a new job. Photos are shrunk in the browser
// and stored in Workers KV (binding JOBS). Protected by the ADMIN_KEY secret.

const ID_RE = /^[a-z0-9][a-z0-9-]{2,60}$/;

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
      return { surface: cap(p.surface), color: clean(p.color), detail: detail + (clean(p.notes) ? `. ${clean(p.notes)}` : "") };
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
    await env.JOBS.put(`job:${jid}`, JSON.stringify(job));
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
    const ids = new Set(["holden-ext-r3ta1s"]);
    let cursor;
    do {
      const r = await env.JOBS.list({ prefix: "job:", cursor });
      r.keys.forEach((k) => ids.add(k.name.slice(4)));
      cursor = r.list_complete ? null : r.cursor;
    } while (cursor);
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
      });
    }
    return json({ jobs });
  }

  // Delete a job (Noah only, from the list)
  if (action === "delete" && request.method === "POST") {
    await env.JOBS.delete(`job:${id}`);
    await env.JOBS.delete(`intake:${id}`);
    return json({ ok: true });
  }

  // Set address and access. Body: { address, access }
  if (action === "details" && request.method === "POST") {
    const job = await getJob(env, url.origin, id);
    if (!job) return json({ error: "Job not found." }, 404);
    const b = await request.json().catch(() => ({}));
    job.address = String(b.address || "").trim();
    job.access = String(b.access || "").trim();
    await env.JOBS.put(`job:${id}`, JSON.stringify(job));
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
    await env.JOBS.put(`job:${jid}`, JSON.stringify(job));
    return json({ id: jid, link: `${url.origin}/job/${jid}` });
  }

  // Add a photo. Query: job, slot=photos|diff, n (which "different" note, default 0)
  if (action === "photo" && request.method === "POST") {
    const job = await getJob(env, url.origin, id);
    if (!job) return json({ error: "Job not found." }, 404);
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
    await env.JOBS.put(`job:${id}`, JSON.stringify(job));
    return json({ name, job });
  }

  // Remove a photo from the job (the file is kept so it can be put back). Query: job, file
  if (action === "remove" && request.method === "POST") {
    const job = await getJob(env, url.origin, id);
    if (!job) return json({ error: "Job not found." }, 404);
    const file = url.searchParams.get("file") || "";
    job.photos = (job.photos || []).filter((f) => f !== file);
    for (const d of job.different || []) d.photos = (d.photos || []).filter((f) => f !== file);
    await env.JOBS.put(`job:${id}`, JSON.stringify(job));
    return json({ job });
  }

  // Put a removed photo back. Query: job, file, slot, n
  if (action === "restore" && request.method === "POST") {
    const job = await getJob(env, url.origin, id);
    if (!job) return json({ error: "Job not found." }, 404);
    const file = url.searchParams.get("file") || "";
    if (url.searchParams.get("slot") === "diff") {
      const n = parseInt(url.searchParams.get("n") || "0", 10) || 0;
      job.different = job.different || [];
      if (!job.different[n]) job.different[n] = { text: "", photos: [] };
      job.different[n].photos = [...(job.different[n].photos || []), file];
    } else job.photos = [...(job.photos || []), file];
    await env.JOBS.put(`job:${id}`, JSON.stringify(job));
    return json({ job });
  }

  return json({ error: "Unknown action." }, 404);
}

const ADMIN_HTML = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Work Orders · Integrity Painting Co, LLC</title>
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600&family=Barlow:wght@400;500;600&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;border-radius:0}
body{margin:0;background:#E9E5DC;font-family:'Barlow',system-ui,sans-serif;color:#1A2547;color-scheme:light}
.page{max-width:560px;margin:0 auto;background:#F4F1EA;min-height:100vh;padding:24px 18px 60px;display:flex;flex-direction:column;gap:16px}
.brand{font-family:'Cinzel',Georgia,serif;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#8A6A22}
h1{margin:0;font-family:'Cinzel',Georgia,serif;font-size:28px;color:#2A3B66}
h2{margin:0;font-family:'Cinzel',Georgia,serif;font-size:15px;letter-spacing:1px;text-transform:uppercase;color:#fff;background:#2A3B66;padding:7px 12px}
.card{background:#FBF9F5;display:flex;flex-direction:column}
.card .in{padding:14px;display:flex;flex-direction:column;gap:12px}
input,textarea{font:inherit;font-size:17px;padding:10px;border:2px solid #2A3B66;background:#fff;color:#1A2547;width:100%}
textarea{min-height:160px;font-family:ui-monospace,monospace;font-size:13px}
button{font:inherit;font-size:17px;font-weight:600;padding:11px;border:0;background:#2A3B66;color:#fff;cursor:pointer}
button.alt{background:#fff;color:#2A3B66;border:2px solid #2A3B66}
.drop{border:2px dashed #2A3B66;background:#fff;padding:22px;text-align:center;font-size:17px;cursor:pointer}
.drop.on{background:#E6E9F1}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.ph{position:relative}.ph img{width:100%;height:100px;object-fit:cover;display:block;background:#E8E4DA}
.ph .x{position:absolute;top:4px;right:4px;width:26px;height:26px;padding:0;background:rgba(26,37,71,.85);color:#fff;font-size:16px;line-height:26px}
.ph .n{position:absolute;left:4px;bottom:4px;background:rgba(255,255,255,.9);font-size:12px;padding:1px 5px}
.msg{font-size:16px;color:#5E6472}.err{color:#B3261E}
.row{display:flex;gap:8px}.row>*{flex:1}
a{color:#2A3B66;font-weight:600;word-break:break-all}
.hide{display:none!important}
.list{display:flex;flex-direction:column;gap:10px}
.jc{background:#fff;border:1px solid #DDD7CB;border-left:4px solid #2A3B66;padding:12px;display:flex;flex-direction:column;gap:6px}
.jc.off{border-left-color:#C9A24E}
.jt{font-size:18px;font-weight:600}.jm{font-size:15px;color:#5E6472}
.tag{display:inline-block;font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;padding:2px 6px;background:#E6E9F1;color:#2A3B66;margin-left:6px}
.tag.off{background:#F5EBD3;color:#8A6A22}
.jb{display:flex;gap:6px;flex-wrap:wrap}.jb button,.jb a{font-size:15px;padding:7px 10px;border:2px solid #2A3B66;background:#fff;color:#2A3B66;font-weight:600;text-decoration:none}
.jb .del{border-color:#B3261E;color:#B3261E;margin-left:auto}
</style></head><body><div class="page">
<div><div class="brand">Integrity Painting Co, LLC</div><h1>Work Orders</h1></div>

<div class="card"><h2>Admin key</h2><div class="in">
<input id="key" type="password" placeholder="Admin key" autocomplete="current-password">
<div class="msg">Saved on this device after the first time.</div>
</div></div>

<div class="card"><h2>Work orders</h2><div class="in">
<a href="/new" style="display:block;text-align:center;background:#2A3B66;color:#fff;padding:12px;font-size:17px;text-decoration:none">+ New work order</a>
<div id="list" class="list"></div>
<div id="jobMsg" class="msg"></div>
<input id="job" type="hidden">
</div></div>

<div id="photosArea" class="hide">
<div class="card" style="margin-bottom:16px"><h2>Address and access</h2><div class="in">
<input id="addr" placeholder="Street address (hidden until the sub signs)">
<input id="acc" placeholder="How they get in (hidden until the sub signs)">
<button id="saveAddr">Save</button>
</div></div>
<div class="card"><h2 id="phTitle">Different on this job photos</h2><div class="in">
<div class="drop" data-slot="diff">Drop marked-up photos here, or tap to choose</div>
<div class="grid" id="gDiff"></div>
</div></div>
<div class="card" style="margin-top:16px"><h2>Job photos</h2><div class="in">
<div class="drop" data-slot="photos">Drop job photos here, or tap to choose</div>
<div class="grid" id="gPhotos"></div>
</div></div>
<div class="card" style="margin-top:16px"><h2>Recently removed</h2><div class="in">
<div class="grid" id="gRemoved"></div><div class="msg" id="noRemoved">Nothing removed.</div>
</div></div>
<div class="card" style="margin-top:16px"><div class="in"><div class="msg">Sub's link:</div><a id="link" target="_blank" rel="noopener"></a></div></div>
</div>
<div id="status" class="msg"></div>
<input type="file" id="picker" accept="image/*" multiple class="hide">
</div>
<script>
(()=>{
const $=id=>document.getElementById(id);
const keyEl=$('key');try{keyEl.value=localStorage.getItem('ipcAdminKey')||''}catch(e){}
keyEl.onchange=()=>{try{localStorage.setItem('ipcAdminKey',keyEl.value)}catch(e){}};
let jobId='',job=null,removed=[],pickSlot='photos',queue=Promise.resolve();
const api=(a,q,opt={})=>fetch('/admin/api/'+a+'?'+new URLSearchParams(q),{...opt,headers:{'x-admin-key':keyEl.value,...(opt.headers||{})}}).then(async r=>{const j=await r.json();if(!r.ok)throw new Error(j.error||'Error');return j});
const status=(t,err)=>{$('status').textContent=t;$('status').className='msg'+(err?' err':'')};
const idFrom=v=>{v=v.trim();const m=v.match(/\\/job\\/([a-z0-9-]+)/);return m?m[1]:v};
function render(){
  $('photosArea').classList.remove('hide');
  const link=location.origin+'/job/'+jobId;$('link').href=link;$('link').textContent=link;
  const tile=(f,i,slot)=>'<div class="ph"><img src="/photos/'+jobId+'/'+encodeURIComponent(f)+'" loading="lazy"><span class="n">'+(i+1)+'</span><button class="x" data-f="'+f+'" data-slot="'+slot+'" title="Remove">×</button></div>';
  $('gPhotos').innerHTML=(job.photos||[]).map((f,i)=>tile(f,i,'photos')).join('');
  $('gDiff').innerHTML=((job.different||[])[0]?.photos||[]).map((f,i)=>tile(f,i,'diff')).join('');
  $('gRemoved').innerHTML=removed.map((r,i)=>'<div class="ph"><img src="/photos/'+jobId+'/'+encodeURIComponent(r.f)+'"><button class="x" data-restore="'+i+'" title="Put back">↺</button></div>').join('');
  $('noRemoved').style.display=removed.length?'none':'';
}
async function load(){
  jobId=idFrom($('job').value);if(!jobId)return;
  try{job=(await api('job',{job:jobId})).job;$('addr').value=job.address||'';$('acc').value=job.access||'';$('phTitle').textContent='Different on this job photos · '+(job.title||jobId);removed=[];render();status('')}
  catch(e){$('jobMsg').textContent=e.message;$('photosArea').classList.add('hide')}
}
const esc=t=>String(t||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
async function list(){
  if(!keyEl.value){$('list').innerHTML='<div class="msg">Enter your admin key above.</div>';return}
  try{const {jobs}=await api('list',{});
    $('list').innerHTML=jobs.length?jobs.map(j=>'<div class="jc'+(j.accepted?'':' off')+'"><div class="jt">'+esc(j.title)+'<span class="tag'+(j.accepted?'':' off')+'">'+(j.accepted?'Accepted':'Offer')+'</span></div>'+(j.acceptedBy?'<div class="jm" style="color:#2E7D32;font-weight:600">Signed by '+esc(j.acceptedBy)+' · '+esc(new Date(j.acceptedAt).toLocaleString())+' <a href="#" data-sig="'+esc(j.id)+'">View signature</a></div>':'')+(!j.hasAddress?'<div class="jm" style="color:#B3261E">No address yet. Add it under Photos.</div>':'')+'<div class="jm">'+esc([j.start&&j.end?j.start+' to '+j.end:j.start,j.pay,j.photos+' photo'+(j.photos===1?'':'s')].filter(Boolean).join(' · '))+'</div><div class="jb"><a href="'+esc(j.link)+'" target="_blank" rel="noopener">Open</a><button data-copy="'+esc(j.link)+'">Copy link</button><button data-photos="'+esc(j.id)+'">Photos</button><button class="del" data-del="'+esc(j.id)+'" data-t="'+esc(j.title)+'">Delete</button></div></div>').join(''):'<div class="msg">No work orders yet.</div>';
    status('')}catch(e){$('list').innerHTML='<div class="msg err">'+esc(e.message)+'</div>'}
}
keyEl.addEventListener('change',list);
$('list').addEventListener('click',async e=>{
  const g=e.target.closest('[data-sig]');if(g){e.preventDefault();try{const a=await api('signature',{job:g.dataset.sig});const w=document.createElement('div');w.innerHTML='<div style="background:#fff;border:1px solid #DDD7CB;padding:10px;margin-top:6px"><div class="jm">'+esc(a.agreed)+'</div><img src="'+a.signature+'" style="width:100%;max-width:400px;display:block"><div class="jm">'+esc(a.name)+' · '+esc(new Date(a.at).toLocaleString())+'</div></div>';g.closest('.jc').append(w)}catch(err){status(err.message,true)}return}
  const c=e.target.closest('[data-copy]'),p=e.target.closest('[data-photos]'),d=e.target.closest('[data-del]');
  if(c){navigator.clipboard&&navigator.clipboard.writeText(c.dataset.copy);c.textContent='Copied';setTimeout(()=>c.textContent='Copy link',1500)}
  if(p){$('job').value=p.dataset.photos;await load();$('photosArea').scrollIntoView({behavior:'smooth'})}
  if(d){if(d.dataset.sure){await api('delete',{job:d.dataset.del},{method:'POST'});if(jobId===d.dataset.del)$('photosArea').classList.add('hide');list()}else{d.dataset.sure=1;d.textContent='Tap again to delete';setTimeout(()=>{delete d.dataset.sure;d.textContent='Delete'},3000)}}
});
$('saveAddr').onclick=async()=>{try{job=(await api('details',{job:jobId},{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:$('addr').value,access:$('acc').value})})).job;status('Address saved.');list()}catch(e){status(e.message,true)}};
list();
async function shrink(file){
  try{const bmp=await createImageBitmap(file,{imageOrientation:'from-image'});const s=Math.min(1,1600/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    return await new Promise(r=>c.toBlob(r,'image/jpeg',0.82))}catch(e){return file}
}
function add(files,slot){
  files=[...files].filter(f=>f.type.startsWith('image/'));if(!files.length||!jobId)return;
  let done=0;status('Uploading 0 of '+files.length+'...');
  for(const f of files){queue=queue.then(async()=>{
    try{const blob=await shrink(f);const r=await api('photo',{job:jobId,slot},{method:'POST',headers:{'content-type':'image/jpeg'},body:blob});job=r.job;render()}
    catch(e){status(e.message,true);return}
    done++;status(done===files.length?'Done. '+done+' photo'+(done>1?'s':'')+' added.':'Uploading '+done+' of '+files.length+'...');
  })}
}
document.querySelectorAll('.drop').forEach(d=>{
  d.onclick=()=>{pickSlot=d.dataset.slot;$('picker').click()};
  d.ondragover=e=>{e.preventDefault();d.classList.add('on')};d.ondragleave=()=>d.classList.remove('on');
  d.ondrop=e=>{e.preventDefault();d.classList.remove('on');add(e.dataTransfer.files,d.dataset.slot)};
});
$('picker').onchange=e=>{add(e.target.files,pickSlot);e.target.value=''};
document.body.addEventListener('click',async e=>{
  const b=e.target.closest('button.x');if(!b)return;
  try{
    if(b.dataset.restore!==undefined){const r=removed.splice(+b.dataset.restore,1)[0];job=(await api('restore',{job:jobId,file:r.f,slot:r.slot,n:0},{method:'POST'})).job}
    else{job=(await api('remove',{job:jobId,file:b.dataset.f},{method:'POST'})).job;removed.unshift({f:b.dataset.f,slot:b.dataset.slot})}
    render()}catch(err){status(err.message,true)}
});
const q=new URLSearchParams(location.search).get('job');if(q){$('job').value=q;if(keyEl.value)load()}
})();
</script></body></html>`;
