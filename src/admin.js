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
    accepted: !!j.accepted && j.accepted !== "no",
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
  if (path === "/admin" || path === "/admin/") {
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
<title>Job Photos · Integrity Painting Co, LLC</title>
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
</style></head><body><div class="page">
<div><div class="brand">Integrity Painting Co, LLC</div><h1>Job Photos</h1></div>

<div class="card"><h2>1 · Admin key</h2><div class="in">
<input id="key" type="password" placeholder="Admin key" autocomplete="current-password">
<div class="msg">Saved on this device after the first time.</div>
</div></div>

<div class="card"><h2>2 · Job</h2><div class="in">
<input id="job" placeholder="Job link or ID, e.g. holden-ext-r3ta1s">
<div class="row"><button id="load">Open job</button><button class="alt" id="newBtn">New job</button></div>
<div id="jobMsg" class="msg"></div>
<div id="newBox" class="hide" style="display:flex;flex-direction:column;gap:10px">
<input id="newName" placeholder="Short name, e.g. smith-int">
<textarea id="newJson" placeholder="Paste the job JSON Claude gave you"></textarea>
<button id="saveNew">Create job</button>
</div>
</div></div>

<div id="photosArea" class="hide">
<div class="card"><h2>3 · Different on this job photos</h2><div class="in">
<div class="drop" data-slot="diff">Drop marked-up photos here, or tap to choose</div>
<div class="grid" id="gDiff"></div>
</div></div>
<div class="card" style="margin-top:16px"><h2>4 · Job photos</h2><div class="in">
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
  try{job=(await api('job',{job:jobId})).job;$('jobMsg').textContent=job.title||jobId;removed=[];render();status('')}
  catch(e){$('jobMsg').textContent=e.message;$('photosArea').classList.add('hide')}
}
$('load').onclick=load;$('job').onkeydown=e=>{if(e.key==='Enter')load()};
$('newBtn').onclick=()=>$('newBox').classList.toggle('hide');
$('saveNew').onclick=async()=>{
  let body;try{body=JSON.parse($('newJson').value)}catch(e){status('That JSON is not valid. Copy the whole block.',true);return}
  try{const r=await api('save',{name:$('newName').value||'job'},{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    $('job').value=r.id;$('newBox').classList.add('hide');await load();status('Job created. Add photos below.')}catch(e){status(e.message,true)}
};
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
