// Noah's work order dashboard (/jobs and /admin). Talks only to /admin/api with the admin key.
// Plain string: no template placeholders, so the browser code below is sent as written.

export const ADMIN_HTML = String.raw`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<title>Work Orders · Integrity Painting Co, LLC</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600&family=Barlow:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--navy:#2A3B66;--navy2:#1F2D52;--gold:#C9A24E;--ink:#1A2233;--mut:#6B7180;--faint:#A0A5B0;--line:#E6E3DC;--line2:#D6D2C8;--bg:#F7F6F2;--red:#B3261E;--redbg:#FCEEEC;--green:#2E7D32;--greenbg:#EAF4EA;--amber:#8A6A22;--amberbg:#F6EEDB;color-scheme:light}
*{box-sizing:border-box}
html,body{margin:0;background:var(--bg);color:var(--ink);font:400 15px/1.5 'Barlow',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
button{font:inherit;color:inherit;cursor:pointer}
a{color:inherit}
input{font:inherit}
.hide{display:none!important}
/* top bar */
.top{position:sticky;top:0;z-index:20;background:rgba(247,246,242,.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.topin{max-width:1140px;margin:0 auto;padding:0 24px;height:60px;display:flex;align-items:center;gap:32px}
.mark{font-family:'Cinzel',Georgia,serif;font-weight:600;font-size:14px;letter-spacing:1.6px;color:var(--navy);white-space:nowrap;text-decoration:none}
nav{display:flex;gap:2px}
nav a{padding:6px 12px;border-radius:8px;color:var(--mut);text-decoration:none;font-weight:500}
nav a:hover{color:var(--ink)}
nav a.on{color:var(--ink);background:#ECEAE3}
main{max-width:1140px;margin:0 auto;padding:32px 24px 100px}
@media(max-width:640px){.topin{height:auto;padding:12px 16px 8px;flex-direction:column;align-items:flex-start;gap:6px}nav{margin-left:-12px}main{padding:22px 16px 90px}}
/* common */
.head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:22px;flex-wrap:wrap}
h1{font-size:26px;font-weight:600;margin:0;letter-spacing:-.2px;line-height:1.2}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;background:var(--navy);color:#fff;border:1px solid var(--navy);border-radius:8px;padding:9px 16px;font-weight:600;text-decoration:none;white-space:nowrap;transition:background .15s}
.btn:hover{background:var(--navy2)}
.btn.ghost{background:#fff;color:var(--ink);border-color:var(--line2)}
.btn.ghost:hover{background:#FBFAF8}
.btn.sm{padding:6px 12px;font-size:14px}
.btn:disabled{opacity:.45;cursor:default}
.link{background:none;border:0;padding:0;color:var(--navy);font-weight:500}
.link:hover{text-decoration:underline}
.link.red{color:var(--red)}
.empty{padding:48px 16px;text-align:center;color:var(--mut)}
.err{color:var(--red)}
.mut{color:var(--mut)}
.faint{color:var(--faint)}
/* tabs */
.tabs{display:flex;gap:24px;border-bottom:1px solid var(--line);margin-bottom:22px}
.tabs button{background:none;border:0;padding:10px 0;color:var(--mut);font-weight:500;border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs button:hover{color:var(--ink)}
.tabs button.on{color:var(--ink);border-bottom-color:var(--navy)}
.ct{color:var(--faint);margin-left:6px;font-weight:400;font-size:14px}
/* cards */
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:14px}
.card{position:relative;background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px;cursor:pointer;display:flex;flex-direction:column;gap:12px;transition:border-color .15s,box-shadow .15s}
.card:hover{border-color:var(--line2);box-shadow:0 2px 12px rgba(26,34,51,.06)}
.ctop{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.cname{font-size:17px;font-weight:600;line-height:1.25}
.ctype{color:var(--mut);font-size:14px;margin-top:2px}
.crow{display:flex;justify-content:space-between;gap:12px;font-size:14px;color:var(--mut)}
.crow b{color:var(--ink);font-weight:600}
.pill{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:500;padding:2px 9px;border-radius:999px;white-space:nowrap;line-height:1.6}
.pill::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.p-draft{background:#EFEEEA;color:#6B7180}.p-offer{background:var(--amberbg);color:var(--amber)}.p-accepted{background:var(--greenbg);color:var(--green)}.p-completed{background:#E8EBF2;color:var(--navy)}
.warn{font-size:13.5px;color:var(--red);display:flex;gap:7px;align-items:baseline;line-height:1.35}
.warn::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--red);flex:none;transform:translateY(-1px)}
.dots{width:30px;height:30px;border:0;border-radius:8px;background:none;color:var(--faint);font-size:18px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex:none}
.dots:hover{background:#F0EEE8;color:var(--ink)}
.menu{position:absolute;z-index:30;background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 30px rgba(26,34,51,.12);padding:4px;min-width:190px}
.menu button,.menu a{display:block;width:100%;text-align:left;background:none;border:0;padding:8px 10px;border-radius:7px;text-decoration:none;font-size:14.5px}
.menu button:hover,.menu a:hover{background:#F4F2ED}
.menu .red{color:var(--red)}
/* detail */
.back{display:inline-block;color:var(--mut);text-decoration:none;font-size:14px;margin-bottom:18px}
.back:hover{color:var(--ink)}
.dhead{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:18px}
.dtype{color:var(--mut);font-size:14px;margin-bottom:2px}
.dsub{display:flex;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap;font-size:14px;color:var(--mut)}
.dact{display:flex;gap:8px;align-items:center;position:relative}
.alerts{display:flex;flex-direction:column;gap:6px;background:var(--redbg);border:1px solid #F1D3CF;border-radius:10px;padding:12px 14px;margin-bottom:18px}
.cols{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:18px;align-items:start}
@media(max-width:860px){.cols{grid-template-columns:1fr}}
.col{display:flex;flex-direction:column;gap:18px}
.panel{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px 20px}
.panel h3{font-size:14px;font-weight:600;margin:0 0 12px;display:flex;justify-content:space-between;align-items:center;gap:10px}
.panel h4{font-size:13px;font-weight:500;color:var(--mut);margin:16px 0 8px}
.kv{display:grid;grid-template-columns:max-content 1fr;gap:7px 20px;font-size:15px}
.kv dt{color:var(--mut)}.kv dd{margin:0}
.list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:5px}
.list li{display:flex;gap:9px;align-items:baseline}
.list .m{width:14px;flex:none;font-weight:600}.ok{color:var(--green)}.no{color:var(--red)}
.paint{display:flex;gap:12px;align-items:center;padding:8px 0;border-top:1px solid #F0EEE8}
.paint:first-child{border-top:0}
.sw{width:34px;height:34px;border-radius:7px;border:1px solid rgba(0,0,0,.1);flex:none}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}
.th{position:relative;aspect-ratio:1;border-radius:8px;overflow:hidden;background:#EFEDE7}
.th img{width:100%;height:100%;object-fit:cover;display:block}
.th .x{position:absolute;top:5px;right:5px;width:24px;height:24px;border:0;border-radius:6px;background:rgba(26,34,51,.75);color:#fff;font-size:15px;line-height:24px;padding:0;opacity:0;transition:opacity .15s}
.th:hover .x{opacity:1}
@media(hover:none){.th .x{opacity:1}}
.drop{border:1.5px dashed var(--line2);border-radius:10px;padding:16px;text-align:center;color:var(--mut);font-size:14px;cursor:pointer;margin-top:10px}
.drop:hover,.drop.on{border-color:var(--navy);color:var(--navy);background:#F7F8FB}
.field{display:flex;flex-direction:column;gap:5px;margin-bottom:12px}
.field label{font-size:13px;color:var(--mut)}
.field input,.inp{width:100%;padding:9px 11px;border:1px solid var(--line2);border-radius:8px;background:#fff;color:var(--ink);font-size:15px}
.field input:focus,.inp:focus{outline:2px solid #C9D1E6;border-color:var(--navy)}
details.panel>summary{list-style:none;cursor:pointer;font-size:14px;font-weight:600;display:flex;justify-content:space-between}
details.panel>summary::-webkit-details-marker{display:none}
details.panel>summary::after{content:"+";color:var(--faint);font-weight:400}
details.panel[open]>summary::after{content:"\2212"}
details.panel[open]>summary{margin-bottom:12px}
.hrow{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:9px 0;border-top:1px solid #F0EEE8;font-size:14px}
.hrow:first-child{border-top:0}
.hrow .acts{display:flex;gap:12px;flex:none}
pre.json{white-space:pre-wrap;word-break:break-word;font:12px/1.45 ui-monospace,Menlo,monospace;background:#FAF9F6;border:1px solid var(--line);border-radius:8px;padding:10px;max-height:320px;overflow:auto;margin:8px 0 0}
.sig img{max-width:100%;border:1px solid var(--line);border-radius:8px;margin-top:10px;background:#fff}
.code{font:12.5px ui-monospace,Menlo,monospace;background:#F4F2ED;border-radius:6px;padding:7px 9px;word-break:break-all}
.qline{font-size:13.5px;color:var(--amber);background:var(--amberbg);border-radius:8px;padding:6px 10px;font-weight:500}
.qline.ok{color:var(--green);background:var(--greenbg)}
.draftnote{font-size:14px;color:var(--mut);background:#fff;border:1px dashed var(--line2);border-radius:10px;padding:10px 14px;margin-bottom:18px}
.chips{display:flex;gap:6px;flex-wrap:wrap}
.chip{font-size:12.5px;font-weight:500;padding:2px 9px;border-radius:999px;background:#EFEEEA;color:var(--mut)}
.chip.missing{background:var(--amberbg);color:var(--amber)}.chip.conflict{background:var(--redbg);color:var(--red)}.chip.known{background:var(--greenbg);color:var(--green)}.chip.uncertain{background:#EEF0F6;color:var(--navy)}
.qs{display:flex;flex-direction:column;gap:14px;margin-top:4px}
.q{border-top:1px solid #F0EEE8;padding-top:12px}
.q:first-child{border-top:0;padding-top:0}
.q .qt{font-weight:500;margin-bottom:8px}
.q .qi{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end}
.q .qi label{display:flex;flex-direction:column;gap:3px;font-size:12.5px;color:var(--mut);flex:1;min-width:120px}
.q textarea{width:100%;min-height:70px;padding:9px 11px;border:1px solid var(--line2);border-radius:8px;font:inherit;font-size:15px}
.ev{font-size:13px;color:var(--mut)}
.ev b{color:var(--ink);font-weight:500}
table.found{width:100%;border-collapse:collapse;font-size:13.5px}
table.found td{padding:7px 6px;border-top:1px solid #F0EEE8;vertical-align:top}
table.found td:first-child{color:var(--mut);width:34%}
/* activity */
.day{font-size:13px;font-weight:600;color:var(--mut);margin:26px 0 8px}
.day:first-child{margin-top:0}
.arow{display:flex;gap:16px;padding:11px 0;border-top:1px solid var(--line);font-size:15px}
.arow .t{color:var(--faint);width:72px;flex:none;font-size:14px;padding-top:1px}
.arow a{font-weight:600;text-decoration:none}.arow a:hover{text-decoration:underline}
.af{font-size:13.5px;color:var(--mut)}
.narrow{max-width:720px}
/* settings */
.krow{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-top:1px solid #F0EEE8}
.krow:first-child{border-top:0}
.newkey{border:1px solid #E7D9B5;background:#FCF9F1;border-radius:10px;padding:14px;margin-top:12px;display:flex;flex-direction:column;gap:8px;font-size:14px}
.row{display:flex;gap:8px}.row .inp{flex:1}
/* login */
.login{max-width:360px;margin:12vh auto 0;padding:0 20px;display:flex;flex-direction:column;gap:14px;text-align:center}
.login .mark{font-size:13px}
.login form{display:flex;flex-direction:column;gap:10px;margin-top:8px}
/* toast */
#toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);opacity:0;pointer-events:none;background:var(--ink);color:#fff;border-radius:10px;padding:10px 16px;font-size:14.5px;display:flex;gap:16px;align-items:center;transition:opacity .2s,transform .2s;z-index:50;max-width:calc(100% - 32px)}
#toast.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
#toast button{background:none;border:0;color:#E9D39C;font-weight:600;padding:0}
</style></head>
<body>
<header class="top" id="top"><div class="topin">
<a class="mark" href="#/">Integrity Painting</a>
<nav><a href="#/" data-nav="orders">Work Orders</a><a href="#/subs" data-nav="subs">Subs</a><a href="#/activity" data-nav="activity">Activity</a><a href="#/settings" data-nav="settings">Settings</a></nav>
</div></header>
<main id="app"></main>
<div id="toast"></div>
<input type="file" id="picker" accept="image/*" multiple class="hide">
<script>
(function(){
var $=function(s,r){return (r||document).querySelector(s)};
var app=$('#app');
var KEY='';try{KEY=localStorage.getItem('ipcAdminKey')||''}catch(e){}
var JOBS=null;
var esc=function(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};

function api(a,q,opt){opt=opt||{};var h=Object.assign({'x-admin-key':KEY},opt.headers||{});
  return fetch('/admin/api/'+a+'?'+new URLSearchParams(q||{}),Object.assign({},opt,{headers:h})).then(function(r){
    return r.json().catch(function(){return {}}).then(function(j){
      if(r.status===401){signOut('That admin key did not work.');throw new Error('Signed out.')}
      if(!r.ok)throw new Error(j.error||'Something went wrong.');return j})})}
var post=function(a,q,body){return api(a,q,{method:'POST',headers:body!==undefined?{'content-type':'application/json'}:{},body:body!==undefined?JSON.stringify(body):undefined})};

function toast(msg,action,fn){var t=$('#toast');t.innerHTML='<span>'+esc(msg)+'</span>'+(action?'<button>'+esc(action)+'</button>':'');t.classList.add('on');
  if(action)t.querySelector('button').onclick=function(){t.classList.remove('on');fn()};
  clearTimeout(toast.h);toast.h=setTimeout(function(){t.classList.remove('on')},action?7000:2600)}
function copy(text,msg){try{navigator.clipboard.writeText(text);toast(msg||'Copied')}catch(e){prompt('Copy this:',text)}}

/* ---------- helpers ---------- */
function names(j){var t=String(j.title||j.id||''),p=t.split(' · ');return p.length>1?{type:p[0],customer:p.slice(1).join(' · ')}:{type:'',customer:t}}
var STATUS={draft:'Draft',offer:'Waiting on sub',accepted:'Signed',completed:'Completed'};
function statusOf(j){return j.status||(j.accepted?'accepted':'offer')}
function pill(s){return '<span class="pill p-'+(STATUS[s]?s:'draft')+'">'+esc(STATUS[s]||(s.charAt(0).toUpperCase()+s.slice(1)))+'</span>'}
function tabOf(j){var s=statusOf(j);return s==='draft'?'drafts':s==='completed'?'completed':'active'}
function row(j,k){return ((j.schedule||[]).filter(function(r){return r[0]===k})[0]||[])[1]||''}
function dates(s,e){return s&&e&&s!==e?s+' to '+e:(s||e||'')}
var FIELD={Start:'start date',End:'end date',Days:'days',Arrive:'arrival time','Out by':'out-by time','Walkthrough (tentative)':'walkthrough','Your pay':'pay',Paid:'payment terms',summary:'summary',included:'scope',notIncluded:'exclusions',different:'job notes',paint:'paint',schedule:'schedule',beforeArrive:'arrival info',address:'address',access:'access',photos:'photos',notes:'notes',title:'title',status:'status',subName:'sub',notionPageId:'Notion link',checklist:'checklist',callNoah:'call-Noah list'};
function friendly(list){return (list||[]).map(function(f){return FIELD[f]||f}).filter(function(v,i,a){return a.indexOf(v)===i}).join(', ')}
function warnings(j,hasAddress){var w=[];
  if(j.changedSinceAccepted)w.push('Changed after the sub signed: '+friendly(j.changedFields)+'. Let the sub know.');
  if(!hasAddress&&statusOf(j)!=='completed')w.push('No address yet');
  if(j.paintscoutChanged&&statusOf(j)!=='draft')w.push('PaintScout quote #'+(j.paintscoutChanged.quoteNumber||'')+' changed after this went out: '+friendly(j.paintscoutChanged.fields)+'. The work order was not changed.');
  return w}
function when(t,opt){if(!t)return '';var d=new Date(t);if(isNaN(d))return t;return d.toLocaleString('en-US',opt||{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}
function who(by){by=String(by||'');if(by==='admin'||by==='admin (restore)')return 'You';if(by==='wizard')return 'You';if(by.indexOf('agent:')===0)return by.slice(6);if(by.indexOf('sub:')===0)return by.slice(4);return by||'Someone'}
function closeMenus(){document.querySelectorAll('.menu').forEach(function(m){m.remove()})}
document.addEventListener('click',function(e){if(!e.target.closest('.menu')&&!e.target.closest('[data-menu]'))closeMenus()});
function menu(anchor,items){closeMenus();var m=document.createElement('div');m.className='menu';m.onclick=function(e){e.stopPropagation()};
  items.forEach(function(it){var b=document.createElement(it.href?'a':'button');b.textContent=it.label;if(it.red)b.className='red';
    if(it.href){b.href=it.href;b.target='_blank';b.rel='noopener'}
    b.onclick=function(e){e.stopPropagation();if(it.confirm&&!b.dataset.sure){b.dataset.sure=1;b.textContent=it.confirm;return}if(!it.href)e.preventDefault();closeMenus();it.fn&&it.fn()};m.append(b)});
  var host=anchor.offsetParent||document.body;host.append(m);
  m.style.top=(anchor.offsetTop+anchor.offsetHeight+4)+'px';m.style.right=Math.max(0,host.clientWidth-anchor.offsetLeft-anchor.offsetWidth)+'px'}
function delJob(id,done){post('delete',{job:id}).then(function(){JOBS=null;toast('Work order deleted');done&&done()}).catch(function(e){toast(e.message)})}

/* ---------- router ---------- */
function setNav(k){document.querySelectorAll('[data-nav]').forEach(function(a){a.classList.toggle('on',a.dataset.nav===k)})}
function route(){closeMenus();window.scrollTo(0,0);
  if(!KEY)return login();
  $('#top').classList.remove('hide');
  var p=location.hash.replace(/^#\/?/,'').split('/');
  if(p[0]==='job'&&p[1]){setNav('orders');return jobView(decodeURIComponent(p[1]))}
  if(p[0]==='subs'){setNav('subs');return subsView()}
  if(p[0]==='activity'){setNav('activity');return activity()}
  if(p[0]==='settings'){setNav('settings');return settings()}
  setNav('orders');return orders(p[1]||'active')}
window.addEventListener('hashchange',route);

/* ---------- sign in ---------- */
function login(msg){$('#top').classList.add('hide');
  app.innerHTML='<div class="login"><div class="mark">Integrity Painting Co, LLC</div><h1>Work Orders</h1><form id="lf"><input class="inp" id="lk" type="password" placeholder="Admin key" autocomplete="current-password" autofocus><button class="btn">Sign in</button><div class="err" id="le">'+esc(msg||'')+'</div></form></div>';
  $('#lf').onsubmit=function(e){e.preventDefault();var k=$('#lk').value.trim();if(!k)return;
    fetch('/admin/api/list',{headers:{'x-admin-key':k}}).then(function(r){if(r.status===401){$('#le').textContent='That key did not work.';return}
      KEY=k;try{localStorage.setItem('ipcAdminKey',k)}catch(e){}JOBS=null;route()}).catch(function(){$('#le').textContent='No connection.'})}}
function signOut(msg){KEY='';JOBS=null;try{localStorage.removeItem('ipcAdminKey')}catch(e){}login(msg)}

/* ---------- work orders ---------- */
function loadJobs(){return api('list').then(function(r){JOBS=r.jobs;return JOBS})}
function orders(tab){
  app.innerHTML='<div class="head"><h1>Work orders</h1><a class="btn" href="/new">+ Create work order</a></div><div class="tabs" id="tabs"></div><div id="cards"><div class="empty">Loading...</div></div>';
  loadJobs().then(function(jobs){
    if(!$('#tabs'))return;
    var g={active:[],drafts:[],completed:[]};jobs.forEach(function(j){g[tabOf(j)].push(j)});
    $('#tabs').innerHTML=[['active','Active'],['drafts','Drafts'],['completed','Completed']].map(function(t){return '<button class="'+(t[0]===tab?'on':'')+'" data-tab="'+t[0]+'">'+t[1]+'<span class="ct">'+g[t[0]].length+'</span></button>'}).join('');
    $('#tabs').onclick=function(e){var b=e.target.closest('[data-tab]');if(b)location.hash='#/orders/'+b.dataset.tab};
    var list=g[tab]||[];
    var emptyText={active:'No active work orders.',drafts:'No drafts.',completed:'Nothing completed yet.'}[tab];
    $('#cards').innerHTML=list.length?'<div class="grid">'+list.map(card).join('')+'</div>':'<div class="empty">'+emptyText+'</div>';
    $('#cards').onclick=function(e){
      var d=e.target.closest('[data-menu]');
      if(d){e.stopPropagation();var j=jobs.filter(function(x){return x.id===d.dataset.menu})[0];
        menu(d,[{label:'Copy sub link',fn:function(){copy(j.link,'Sub link copied')}},{label:'View as sub',href:j.link},{label:'Delete',red:true,confirm:'Click again to delete',fn:function(){delJob(j.id,function(){orders(tab)})}}]);return}
      var c=e.target.closest('[data-open]');if(c)location.hash='#/job/'+encodeURIComponent(c.dataset.open)};
  }).catch(function(e){if(KEY)$('#cards').innerHTML='<div class="empty err">'+esc(e.message)+'</div>'})}
function card(j){var n=names(j),s=statusOf(j),w=warnings(j,j.hasAddress);
  return '<div class="card" data-open="'+esc(j.id)+'"><div class="ctop"><div><div class="cname">'+esc(n.customer)+'</div>'+(n.type?'<div class="ctype">'+esc(n.type)+'</div>':'')+'</div><button class="dots" data-menu="'+esc(j.id)+'" aria-label="More">⋯</button></div>'+
  '<div>'+pill(s)+'</div>'+
  '<div style="display:flex;flex-direction:column;gap:3px"><div class="crow"><span>'+esc(dates(j.start,j.end)||'No dates yet')+'</span><b>'+esc(j.pay||'')+'</b></div><div class="crow"><span>'+esc(j.subName||j.acceptedBy||'No sub assigned')+'</span></div></div>'+
  (w.length?'<div style="display:flex;flex-direction:column;gap:4px">'+w.map(function(x){return '<div class="warn">'+esc(x)+'</div>'}).join('')+'</div>':'')+
  (s==='draft'&&j.openQuestions?'<div class="qline">'+j.openQuestions+' question'+(j.openQuestions>1?'s':'')+' for you'+(j.quoteNumber?' · PaintScout #'+esc(j.quoteNumber):'')+'</div>':s==='draft'&&j.quoteNumber?'<div class="qline ok">Ready to review · PaintScout #'+esc(j.quoteNumber)+'</div>':'')+'</div>'}

/* ---------- one work order ---------- */
var CUR={id:'',job:null};
function jobView(id){
  app.innerHTML='<a class="back" href="#/">← Work orders</a><div class="empty">Loading...</div>';
  api('job',{job:id}).then(function(r){if(location.hash.indexOf('#/job/')!==0)return;CUR={id:id,job:r.job};renderJob()}).catch(function(e){app.innerHTML='<a class="back" href="#/">← Work orders</a><div class="empty err">'+esc(e.message)+'</div>'})}
function renderJob(){
  var id=CUR.id,j=CUR.job,n=names(j),s=statusOf(j),link=location.origin+'/job/'+id;
  var w=warnings(j,!!String(j.address||'').trim());
  var primary=s==='draft'?['sent','Mark as sent']:s==='completed'?['active','Reopen']:['completed','Mark complete'];
  var sched=[['Sub',j.subName||j.acceptedBy||'Not assigned']].concat(j.schedule||[],j.beforeArrive||[]);
  var h='<a class="back" href="#/orders/'+tabOf(j)+'">← Work orders</a>'+
  '<div class="dhead"><div>'+(n.type?'<div class="dtype">'+esc(n.type)+'</div>':'')+'<h1>'+esc(n.customer)+'</h1><div class="dsub">'+pill(s)+(j.updatedAt?'<span>Updated '+esc(when(j.updatedAt))+'</span>':'')+'</div></div>'+
  '<div class="dact">'+(s==='draft'?'':'<a class="btn ghost" href="'+esc(link)+'" target="_blank" rel="noopener">View as sub</a>')+'<button class="btn" id="primary">'+primary[1]+'</button><button class="dots" id="dmenu" data-menu="1" aria-label="More">⋯</button></div></div>'+
  (s==='draft'?'<div class="draftnote">Draft. Subs cannot open its link until you mark it sent.'+(j.enrichment&&j.enrichment.reason?' '+esc(j.enrichment.reason)+'.':'')+'</div>':'')+
  (w.length?'<div class="alerts">'+w.map(function(x){return '<div class="warn">'+esc(x)+'</div>'}).join('')+'</div>':'')+
  '<div class="cols"><div class="col">'+
  ((s==='draft'||j.facts)?'<div class="panel" id="gapPanel"><h3>Draft check</h3><div class="mut">Checking...</div></div>':'')+
  '<div class="panel"><h3>Schedule</h3><dl class="kv">'+sched.map(function(r){return '<dt>'+esc(r[0])+'</dt><dd>'+esc(r[1])+'</dd>'}).join('')+'</dl></div>'+
  scope(j)+photosPanel(j)+
  '</div><div class="col">'+
  '<div class="panel"><h3>Address and access</h3><div class="field"><label>Street address</label><input id="addr" value="'+esc(j.address||'')+'" placeholder="Add the address"></div><div class="field"><label>How they get in</label><input id="acc" value="'+esc(j.access||'')+'" placeholder="Lockbox, code, who lets them in"></div><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span class="faint" style="font-size:13px">Hidden from the sub until they sign.</span><button class="btn sm" id="saveAddr" disabled>Save</button></div></div>'+
  (j.accepted?'<div class="panel sig"><h3>Signature</h3><div>Signed by <b>'+esc(j.acceptedBy||'')+'</b></div><div class="mut" style="font-size:14px">'+esc(when(j.acceptedAt,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}))+'</div><div style="margin-top:8px"><button class="link" id="showSig">Show signature</button></div><div id="sigBox"></div></div>':'')+
  sourcesPanel(j)+
  '<details class="panel" id="hist"><summary>History</summary><div id="histBox" class="mut">Loading...</div></details>'+
  '<details class="panel"><summary>Technical details</summary><dl class="kv" style="font-size:14px"><dt>Job ID</dt><dd class="code">'+esc(id)+'</dd><dt>Sub link</dt><dd><button class="link" id="cpLink">Copy</button></dd><dt>Notion page</dt><dd>'+(j.notionPageId?'<span class="code">'+esc(j.notionPageId)+'</span>':'<span class="faint">Not linked</span>')+'</dd><dt>Last change</dt><dd>'+esc(j.updatedBy||'')+'</dd><dt>Status</dt><dd>'+esc(s)+'</dd></dl><div style="margin-top:10px"><button class="link" id="rawBtn">Show raw data</button></div><div id="rawBox"></div></details>'+
  '</div></div>';
  app.innerHTML=h;
  $('#primary').onclick=function(){
    if(primary[0]==='sent'&&CUR.open>0&&!$('#primary').dataset.sure){$('#primary').dataset.sure=1;$('#primary').textContent=CUR.open+' open, send anyway?';return}
    setStatus(primary[0])};
  if($('#gapPanel'))loadGaps();
  loadImgs(app);
  $('#dmenu').onclick=function(e){e.stopPropagation();var items=[{label:'Copy sub link',fn:function(){copy(link,'Sub link copied')}}];
    if(!j.accepted&&s!=='draft')items.push({label:'Move to drafts',fn:function(){setStatus('draft')}});
    if(s==='draft')items.push({label:'Mark complete',fn:function(){setStatus('completed')}});
    items.push({label:'Delete',red:true,confirm:'Click again to delete',fn:function(){delJob(id,function(){location.hash='#/'})}});menu($('#dmenu'),items)};
  var dirty=function(){$('#saveAddr').disabled=$('#addr').value===(j.address||'')&&$('#acc').value===(j.access||'')};
  $('#addr').oninput=dirty;$('#acc').oninput=dirty;
  $('#saveAddr').onclick=function(){$('#saveAddr').disabled=true;post('details',{job:id},{address:$('#addr').value,access:$('#acc').value}).then(function(r){CUR.job=r.job;JOBS=null;renderJob();toast('Saved')}).catch(function(e){toast(e.message);dirty()})};
  if($('#showSig'))$('#showSig').onclick=function(){var b=$('#sigBox');if(b.innerHTML){b.innerHTML='';$('#showSig').textContent='Show signature';return}
    api('signature',{job:id}).then(function(a){b.innerHTML='<img src="'+esc(a.signature)+'" alt="Signature"><div class="mut" style="font-size:13.5px;margin-top:6px">'+esc(a.agreed||'')+'</div>';$('#showSig').textContent='Hide signature'}).catch(function(e){b.innerHTML='<div class="err">'+esc(e.message)+'</div>'})};
  $('#cpLink').onclick=function(){copy(link,'Sub link copied')};
  $('#rawBtn').onclick=function(){var b=$('#rawBox');b.innerHTML=b.innerHTML?'':'<pre class="json">'+esc(JSON.stringify(j,null,2))+'</pre>'};
  $('#hist').ontoggle=function(){if(this.open)loadHistory()};
  wirePhotos()}
/* draft check */
var STATE_NAME={known:'Known',missing:'Missing',uncertain:'Not sure',conflict:'Sources disagree'};
function loadGaps(){api('gaps',{job:CUR.id}).then(function(g){CUR.gaps=g;CUR.open=g.questions.filter(function(q){return q.stage==='send'}).length;renderGaps()}).catch(function(e){var p=$('#gapPanel');if(p)p.innerHTML='<h3>Draft check</h3><div class="err">'+esc(e.message)+'</div>'})}
function renderGaps(){var g=CUR.gaps,p=$('#gapPanel');if(!p||!g)return;var c=g.counts;
  var byKey={};g.items.forEach(function(i){byKey[i.key]=i});
  var h='<h3>Draft check<span class="chips">'+['known','missing','uncertain','conflict'].filter(function(k){return c[k]}).map(function(k){return '<span class="chip '+k+'">'+c[k]+' '+({known:'known',missing:'missing',uncertain:'to confirm',conflict:c[k]>1?'disagreements':'disagreement'})[k]+'</span>'}).join('')+'</span></h3>';
  if(g.leaks&&g.leaks.length)h+='<div class="alerts" style="margin-bottom:12px">'+g.leaks.map(function(x){return '<div class="warn">Customer price would show to the sub: '+esc(x)+'</div>'}).join('')+'</div>';
  var qs=g.questions;
  if(!qs.length)h+='<div class="mut">Nothing missing. Review it, then mark it sent.</div>';
  else h+='<div class="qs">'+qs.map(function(q,i){return '<div class="q" data-qi="'+i+'"><div class="qt">'+esc(q.text)+(q.stage==='sign'?' <span class="faint" style="font-weight:400">(later is fine)</span>':'')+'</div>'+answerInputs(q,byKey)+'</div>'}).join('')+'</div>';
  h+='<details style="margin-top:14px"><summary class="link" style="cursor:pointer;font-size:14px">What I found, and where</summary>'+foundTable(g)+'</details>';
  p.innerHTML=h;
  p.onclick=function(e){var b=e.target.closest('[data-save]'),y=e.target.closest('[data-yes]');if(!b&&!y)return;var qd=e.target.closest('.q'),q=qs[+qd.dataset.qi];
    var body={answers:{}};
    if(y){body.questionId=q.id;body.answer=y.dataset.yes}
    else{qd.querySelectorAll('[data-k]').forEach(function(inp){if(inp.value.trim())body.answers[inp.dataset.k]=inp.value.trim()});
      var t=qd.querySelector('[data-free]');if(t&&t.value.trim()){body.questionId=q.id;body.answer=t.value.trim()}
      if(!Object.keys(body.answers).length&&!body.questionId){toast('Type an answer first');return}}
    post('answer',{job:CUR.id},body).then(function(r){CUR.job=r.job;CUR.gaps=r.gaps;JOBS=null;renderJob();toast('Saved')}).catch(function(err){toast(err.message)})}}
function answerInputs(q,byKey){
  if(q.id.indexOf('scope:')===0)return '<div class="qi"><button class="btn sm" data-yes="yes">Yes, add it</button><button class="btn ghost sm" data-yes="no">No, leave it out</button></div>';
  if(q.id.indexOf('q:')===0)return '<div class="qi"><label>Answer<input class="inp" data-free="1"></label><button class="btn sm" data-save="1">Save</button></div>';
  if(q.id==='photos')return '<div class="faint" style="font-size:13.5px">Use Photos below.</div>';
  var ins=[];
  q.keys.forEach(function(k){var it=byKey[k]||{};
    if(k==='paint')ins.push('<label style="flex-basis:100%">One line per surface: Surface: color, product, sheen, coats<textarea data-k="paint" placeholder="Walls: SW 7036 Accessible Beige, Duration, matte, 2"></textarea></label>');
    else if(k.indexOf('paint|')===0){var surf=k.slice(6);[].concat(it.missingParts||[],it.conflictParts||[],it.unsureParts||[]).forEach(function(part){ins.push('<label>'+esc((it.label||'').replace('Paint for ',''))+' '+part+'<input class="inp" data-k="'+esc(k+'|'+part)+'"></label>')})}
    else{var opts=(it.options||[]).map(function(o){return o.value});ins.push('<label>'+esc(it.label||k)+'<input class="inp" data-k="'+esc(k)+'" value="'+esc(opts.length?'':(it.value&&typeof it.value==='string'?it.value:''))+'" placeholder="'+esc(opts.join(' or '))+'"></label>')}});
  return '<div class="qi">'+ins.join('')+'<button class="btn sm" data-save="1">Save</button></div>'}
function foundTable(g){
  return '<table class="found">'+g.items.map(function(i){var v=Array.isArray(i.value)?(i.value.length?i.value.length+' lines':''):String(i.value||'');
    var src=(i.sources||[]).slice(-3).map(function(s){return '<div class="ev"><b>'+esc(s.name)+'</b>'+(s.ref?' · '+esc(s.ref):'')+(s.value&&typeof s.value!=='object'&&String(s.value)!==v?': '+esc(String(s.value).slice(0,80)):'')+(s.note?' · '+esc(s.note):'')+(s.confidence==='low'?' · low confidence':'')+'</div>'}).join('');
    return '<tr><td>'+esc(i.label)+'</td><td><span class="chip '+i.state+'">'+STATE_NAME[i.state]+'</span> '+esc(v.slice(0,90))+src+'</td></tr>'}).join('')+'</table>'}
function sourcesPanel(j){var L=j.links||{},rows=[];
  if(L.paintscoutQuoteNumber!=null||L.paintscoutQuoteId)rows.push(['PaintScout','Quote #'+(L.paintscoutQuoteNumber!=null?L.paintscoutQuoteNumber:'')+(j.customerStatus?' · '+j.customerStatus:'')]);
  if(j.notionPageId)rows.push(['Notion','<a href="https://www.notion.so/'+esc(j.notionPageId)+'" target="_blank" rel="noopener">Job page</a>']);
  if((L.plaudIds||[]).length)rows.push(['Recordings',L.plaudIds.length+'']);
  if((L.gmailThreadIds||[]).length)rows.push(['Email threads',L.gmailThreadIds.length+'']);
  if((L.calendarEventIds||[]).length)rows.push(['Calendar',L.calendarEventIds.length+' events']);
  if(j.enrichment&&j.enrichment.at)rows.push(['Checked',esc(when(j.enrichment.at))+(j.enrichment.by?' by '+esc(String(j.enrichment.by).replace('agent:','')):'')]);
  if(!rows.length)return '';
  return '<div class="panel"><h3>Sources</h3><dl class="kv" style="font-size:14px">'+rows.map(function(r){return '<dt>'+r[0]+'</dt><dd>'+(r[0]==='Notion'?r[1]:esc(r[1]))+'</dd>'}).join('')+'</dl></div>'}
/* photos load with the admin key, so draft photos stay private */
var IMGS={};
function loadImgs(root){root.querySelectorAll('img[data-auth]').forEach(function(img){var u=img.dataset.auth;
  if(IMGS[u]){img.src=IMGS[u];return}
  fetch(u,{headers:{'x-admin-key':KEY}}).then(function(r){return r.ok?r.blob():null}).then(function(b){if(b){IMGS[u]=URL.createObjectURL(b);img.src=IMGS[u]}})})}
document.addEventListener('click',function(e){var a=e.target.closest('a[data-open-img]');if(!a)return;e.preventDefault();var u=IMGS[a.dataset.openImg];if(u)window.open(u,'_blank')});
function setStatus(st){post('setStatus',{job:CUR.id,status:st}).then(function(r){CUR.job=r.job;JOBS=null;renderJob();toast({completed:'Marked complete',draft:'Moved to drafts',sent:'Marked as sent',active:'Reopened'}[st])}).catch(function(e){toast(e.message)})}
function scope(j){var h='';
  if(j.summary)h+='<div>'+esc(j.summary)+'</div>';
  if((j.included||[]).length)h+='<h4>Included</h4><ul class="list">'+j.included.map(function(x){return '<li><span class="m ok">✓</span><span>'+esc(x)+'</span></li>'}).join('')+'</ul>';
  if((j.notIncluded||[]).length)h+='<h4>Not included</h4><ul class="list">'+j.notIncluded.map(function(x){return '<li><span class="m no">✕</span><span>'+esc(x)+'</span></li>'}).join('')+'</ul>';
  var diff=(j.different||[]).filter(function(d){return d.text});
  if(diff.length)h+='<h4>Different on this job</h4><ul class="list">'+diff.map(function(d){return '<li><span class="m" style="color:var(--gold)">!</span><span>'+esc(d.text)+'</span></li>'}).join('')+'</ul>';
  if((j.paint||[]).length)h+='<h4>Paint</h4><div>'+j.paint.map(function(p){return '<div class="paint"><span class="sw" style="background:'+(/^#[0-9a-fA-F]{3,8}$/.test(p.swatch||'')?p.swatch:'#E6E3DC')+'"></span><div><div style="font-weight:500">'+esc(p.surface)+'</div><div class="mut" style="font-size:14px">'+esc([p.color,p.detail].filter(Boolean).join(' · '))+'</div></div></div>'}).join('')+'</div>';
  if((j.prep||[]).length)h+='<h4>Prep and application</h4><ul class="list">'+j.prep.map(function(x){return '<li><span class="m faint">·</span><span>'+esc(x)+'</span></li>'}).join('')+'</ul>';
  if(j.notes)h+='<h4>Notes</h4><div>'+esc(j.notes)+'</div>';
  if((j.checklist||[]).length)h+='<h4>Before they leave</h4><ul class="list">'+j.checklist.map(function(x){return '<li><span class="m faint">·</span><span>'+esc(x)+'</span></li>'}).join('')+'</ul>';
  if((j.callNoah||[]).length)h+='<h4>Call Noah if</h4><ul class="list">'+j.callNoah.map(function(x){return '<li><span class="m faint">·</span><span>'+esc(x)+'</span></li>'}).join('')+'</ul>';
  return h?'<div class="panel"><h3>Scope</h3>'+h.replace(/^<h4>/,'<h4 style="margin-top:0">')+'</div>':''}

/* photos */
var PICK='photos',QUEUE=Promise.resolve();
function photosPanel(j){var id=CUR.id,ph=j.photos||[],df=((j.different||[])[0]||{}).photos||[];
  var tile=function(f,slot){var u='/photos/'+esc(id)+'/'+encodeURIComponent(f);return '<div class="th"><a href="#" data-open-img="'+u+'"><img data-auth="'+u+'" alt=""></a><button class="x" data-rm="'+esc(f)+'" data-slot="'+slot+'" aria-label="Remove">×</button></div>'};
  return '<div class="panel" id="phPanel"><h3>Photos<span class="faint" style="font-weight:400;font-size:13px">'+(ph.length+df.length||'')+'</span></h3>'+
  (ph.length?'<div class="photos">'+ph.map(function(f){return tile(f,'photos')}).join('')+'</div>':'')+
  '<div class="drop" data-drop="photos">Drop photos here or click to add</div>'+
  (df.length?'<h4>Marked-up photos</h4><div class="photos">'+df.map(function(f){return tile(f,'diff')}).join('')+'</div>':'')+
  '<div style="margin-top:10px"><button class="link" data-add="diff" style="font-size:14px">+ Add marked-up photo</button></div><div id="upMsg" class="mut" style="font-size:13.5px;margin-top:6px"></div></div>'}
function wirePhotos(){var p=$('#phPanel');if(!p)return;
  p.onclick=function(e){var rm=e.target.closest('[data-rm]');
    if(rm){e.preventDefault();var f=rm.dataset.rm,slot=rm.dataset.slot;
      post('remove',{job:CUR.id,file:f}).then(function(r){CUR.job=r.job;JOBS=null;renderJob();
        toast('Photo removed','Undo',function(){post('restore',{job:CUR.id,file:f,slot:slot,n:0}).then(function(r){CUR.job=r.job;renderJob()})})}).catch(function(e){toast(e.message)});return}
    var d=e.target.closest('[data-drop],[data-add]');if(d){PICK=d.dataset.drop||d.dataset.add;$('#picker').click()}};
  var z=$('[data-drop]',p);
  z.ondragover=function(e){e.preventDefault();z.classList.add('on')};z.ondragleave=function(){z.classList.remove('on')};
  z.ondrop=function(e){e.preventDefault();z.classList.remove('on');upload(e.dataTransfer.files,'photos')}}
$('#picker').onchange=function(e){upload(e.target.files,PICK);e.target.value=''};
function shrink(file){return createImageBitmap(file,{imageOrientation:'from-image'}).then(function(bmp){var s=Math.min(1,1600/Math.max(bmp.width,bmp.height));var c=document.createElement('canvas');c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);return new Promise(function(r){c.toBlob(r,'image/jpeg',0.82)})}).catch(function(){return file})}
function upload(files,slot){files=[].slice.call(files).filter(function(f){return f.type.indexOf('image/')===0});if(!files.length)return;
  var done=0,id=CUR.id,msg=function(t){var m=$('#upMsg');if(m)m.textContent=t};msg('Uploading 0 of '+files.length+'...');
  files.forEach(function(f){QUEUE=QUEUE.then(function(){return shrink(f).then(function(b){return api('photo',{job:id,slot:slot},{method:'POST',headers:{'content-type':'image/jpeg'},body:b})}).then(function(r){done++;if(CUR.id===id){CUR.job=r.job;JOBS=null;renderJob()}
    msg(done===files.length?'':'Uploading '+done+' of '+files.length+'...');if(done===files.length)toast(done+' photo'+(done>1?'s':'')+' added')}).catch(function(e){toast(e.message)})})})}

/* history */
function loadHistory(){var b=$('#histBox');
  api('history',{job:CUR.id}).then(function(r){
    if(!r.versions.length){b.innerHTML='<div class="faint">No earlier versions yet.</div>';return}
    b.className='';b.innerHTML='<div class="faint" style="font-size:13px;margin-bottom:4px">Each row is a saved earlier version. Restore puts it back; the current version stays in history.</div>'+r.versions.map(function(v){
      return '<div class="hrow"><div><div>'+esc(v.was?when(v.was):'Before tracking')+(v.wasBy?' · '+esc(who(v.wasBy)):'')+'</div><div class="faint" style="font-size:13px">Then '+esc(who(v.by))+' changed '+esc(friendly((v.fields||'').split(',').filter(Boolean))||'it')+'</div><div class="vbox"></div></div><div class="acts"><button class="link" data-view="'+v.v+'">View</button><button class="link" data-rv="'+v.v+'">Restore</button></div></div>'}).join('');
    b.onclick=function(e){var vw=e.target.closest('[data-view]'),rv=e.target.closest('[data-rv]');
      if(vw){var box=$('.vbox',vw.closest('.hrow'));if(box.innerHTML){box.innerHTML='';return}api('version',{job:CUR.id,v:vw.dataset.view}).then(function(x){box.innerHTML='<pre class="json">'+esc(JSON.stringify(x.job,null,2))+'</pre>'})}
      if(rv){if(!rv.dataset.sure){rv.dataset.sure=1;rv.textContent='Click again';setTimeout(function(){delete rv.dataset.sure;rv.textContent='Restore'},3000);return}
        post('restoreVersion',{job:CUR.id,v:rv.dataset.rv}).then(function(x){CUR.job=x.job;JOBS=null;renderJob();toast('Earlier version restored')}).catch(function(e){toast(e.message)})}}
  }).catch(function(e){b.innerHTML='<div class="err">'+esc(e.message)+'</div>'})}

/* ---------- activity ---------- */
var VERB={create:'created',edit:'edited',replace:'replaced',accept:'signed','add-photo':'added a photo to','remove-photo':'removed a photo from','restore-photo':'put back a photo on','link-notion':'linked Notion to','restore-version':'restored an earlier version of',delete:'deleted',status:'changed the status of'};
function activity(){
  app.innerHTML='<div class="narrow"><div class="head"><h1>Activity</h1></div><div id="acts"><div class="empty">Loading...</div></div><div id="more" style="margin-top:16px"></div></div>';
  var lastDay='',byId={};
  (JOBS?Promise.resolve(JOBS):loadJobs()).catch(function(){return []}).then(function(jobs){if(!$('#acts'))return;jobs.forEach(function(j){byId[j.id]=j});$('#acts').innerHTML='';page('')});
  function page(cursor){api('log',cursor?{cursor:cursor}:{}).then(function(r){if(!$('#acts'))return;
    var h='';if(!r.items.length&&!cursor){$('#acts').innerHTML='<div class="empty">Nothing yet.</div>';return}
    r.items.forEach(function(i){var d=new Date(i.at),day=d.toDateString();
      if(day!==lastDay){lastDay=day;var t=new Date(),y=new Date(Date.now()-864e5);h+='<div class="day">'+(day===t.toDateString()?'Today':day===y.toDateString()?'Yesterday':esc(when(i.at,{weekday:'short',month:'short',day:'numeric'})))+'</div>'}
      var j=byId[i.job],nm=j?names(j).customer:i.job;
      var target=j?'<a href="#/job/'+encodeURIComponent(i.job)+'">'+esc(nm)+'</a>':'<b>'+esc(nm)+'</b>';
      h+='<div class="arow"><div class="t">'+esc(when(i.at,{hour:'numeric',minute:'2-digit'}))+'</div><div><b>'+esc(who(i.by))+'</b> '+esc(VERB[i.action]||i.action)+' '+target+(i.action==='edit'&&i.fields&&i.fields.length?'<div class="af">'+esc(friendly(i.fields))+'</div>':'')+'</div></div>'});
    $('#acts').insertAdjacentHTML('beforeend',h);
    $('#more').innerHTML=r.cursor?'<button class="btn ghost sm">Load more</button>':'';
    if(r.cursor)$('#more button').onclick=function(){page(r.cursor)};
  }).catch(function(e){$('#acts').innerHTML='<div class="empty err">'+esc(e.message)+'</div>'})}}

/* ---------- subs ---------- */
var SUBSTATE={signed:'Signed',review:'Waiting on sub',soon:'No work order sent'};
function subsView(){
  app.innerHTML='<div class="narrow"><div class="head"><h1>Subs</h1></div><div class="mut" style="margin:-12px 0 18px">Each sub gets one permanent link showing only their own upcoming jobs. No pay and no prices.</div><div id="crmNote"></div><div class="col" id="subs"><div class="empty">Loading...</div></div>'+
  '<details class="panel" style="margin-top:18px"><summary>Add a sub</summary><div class="field"><label>Name</label><input id="sn" placeholder="Same as in your CRM"></div><div class="field"><label>Other spellings or full name, separated by commas (optional)</label><input id="sa"></div><button class="btn sm" id="sc">Create link</button></details></div>';
  var gone={};var day=function(d){return d?new Date(d+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}):''};
  var fresh=[];var load=function(){api('subs').then(function(r){if(!$('#subs'))return;
    fresh.forEach(function(n){if(!r.subs.some(function(s){return s.token===n.token}))r.subs.push(n)});r.subs=r.subs.filter(function(s){return !gone[s.token]});
    $('#crmNote').innerHTML=!r.crm.on?'<div class="draftnote">Your CRM is not connected yet, so these pages only show work orders sent from this site.</div>':r.crm.error?'<div class="alerts"><div class="warn">'+esc(r.crm.error)+(r.crm.at?' Showing what was there '+esc(when(r.crm.at))+'.':'')+'</div></div>':'';
    $('#subs').innerHTML=r.subs.length?r.subs.map(function(s){return '<div class="panel"><h3 style="font-size:17px">'+esc(s.name)+'<span style="display:flex;gap:8px"><a class="btn ghost sm" href="'+esc(s.link)+'" target="_blank" rel="noopener">View</a><button class="btn sm" data-cp="'+esc(s.link)+'">Copy link</button></span></h3>'+
      (s.jobs.length?s.jobs.map(function(j){return '<div class="hrow"><div><b style="font-weight:500">'+esc(j.name||'Job')+'</b>'+(j.type?' <span class="mut">'+esc(j.type)+'</span>':'')+'<div class="mut">'+esc(dates(day(j.start),day(j.end))||'No dates yet')+'</div></div><span class="mut">'+SUBSTATE[j.state]+'</span></div>'}).join(''):'<div class="faint">No upcoming jobs.</div>')+
      '<div style="margin-top:10px;font-size:13.5px"><button class="link red" data-del="'+esc(s.token)+'">Turn off link</button></div></div>'}).join(''):'<div class="empty">No subs yet. Add one below.</div>'}).catch(function(e){if($('#subs'))$('#subs').innerHTML='<div class="empty err">'+esc(e.message)+'</div>'})};
  load();
  $('#subs').onclick=function(e){var c=e.target.closest('[data-cp]'),d=e.target.closest('[data-del]');if(c)copy(c.dataset.cp,'Sub link copied');
    if(d){if(!d.dataset.sure){d.dataset.sure=1;d.textContent='Click again. The link stops working.';return}post('subDelete',{token:d.dataset.del}).then(function(){gone[d.dataset.del]=1;toast('Link turned off');load()}).catch(function(x){toast(x.message)})}};
  $('#sc').onclick=function(){post('subCreate',{},{name:$('#sn').value,also:$('#sa').value}).then(function(n){n.jobs=[];fresh.push(n);$('#sn').value='';$('#sa').value='';toast('Link created');load()}).catch(function(e){toast(e.message)})}}

/* ---------- settings ---------- */
function settings(){
  app.innerHTML='<div class="narrow"><div class="head"><h1>Settings</h1></div><div class="col">'+
  '<div class="panel"><h3>Admin access</h3><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><span class="mut">Signed in on this device.</span><button class="btn ghost sm" id="so">Sign out</button></div></div>'+
  '<div class="panel"><h3>Agent keys</h3><div class="mut" style="font-size:14px;margin-bottom:12px">Let Claude or another AI read and edit work orders. A key is shown once. Revoking it stops it right away.</div>'+
  '<div class="row"><input class="inp" id="kn" placeholder="Name, e.g. Claude"><button class="btn" id="kc">Create key</button></div><div id="knew"></div><div id="kl" style="margin-top:14px"></div></div>'+
  '<div class="panel"><h3>PaintScout webhook</h3><div class="mut" style="font-size:14px;margin-bottom:12px">When a quote is sent, PaintScout tells this site and a draft work order is made from it automatically. No AI is used for that step.</div><div id="hookBox" class="mut">Loading...</div></div>'+
  '<div class="panel"><h3>Claude feed link</h3><div class="mut" style="font-size:14px;margin-bottom:12px">A private page listing every job for Claude to read. The original link is in the public code on GitHub, so make a new one.</div><div id="feedBox" class="mut">Loading...</div></div>'+
  '<details class="panel"><summary>Connect to Claude</summary><div class="mut" style="font-size:14px;line-height:1.6">Create a key above and copy its connector URL. In claude.ai, open Customize, then Connectors, then Add custom connector. Paste the URL and click Add. Agents that use the REST API send the key as <span class="code">Authorization: Bearer &lt;key&gt;</span> to <span class="code">/api/v1</span>.</div></details>'+
  '</div></div>';
  $('#so').onclick=function(){signOut()};
  var hook=function(){api('hook').then(function(r){if(!$('#hookBox'))return;var h='';
    h+=r.hook?'<div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span>On since '+esc(when(r.hook.created,{month:'short',day:'numeric',year:'numeric'}))+'</span><span style="display:flex;gap:12px"><button class="link" id="hkNew">Make a new URL</button><button class="link red" id="hkOff">Turn off</button></span></div>':'<button class="btn sm" id="hkNew">Create webhook URL</button>';
    h+='<div id="hkUrl"></div>';
    if(r.pending.length)h+='<h4>Waiting to be fetched</h4>'+r.pending.map(function(p){return '<div class="ev">Quote '+esc(p.quoteId)+' · '+esc(p.event||'')+' · '+esc(when(p.at))+'</div>'}).join('');
    if(r.events.length)h+='<h4>Recent events</h4>'+r.events.map(function(e){return '<div class="ev"><b>'+esc(e.event||'event')+'</b> · '+esc(when(e.at))+(e.quoteId?' · quote '+esc(String(e.quoteId).slice(0,8)):'')+'</div>'}).join('');
    $('#hookBox').innerHTML=h;$('#hookBox').className='';
    var mk=$('#hkNew');if(mk)mk.onclick=function(){if(r.hook&&!mk.dataset.sure){mk.dataset.sure=1;mk.textContent='The old URL stops working. Click again';return}
      post('hookCreate',{}).then(function(x){$('#hkUrl').innerHTML='<div class="newkey"><b>Copy this now. It will not be shown again.</b><div class="code">'+esc(x.url)+'</div><div><button class="btn sm" data-cp="'+esc(x.url)+'">Copy URL</button></div><div class="mut">In PaintScout, add a webhook with this URL for quote sent, accepted and updated events.</div></div>'})}
    var off=$('#hkOff');if(off)off.onclick=function(){if(!off.dataset.sure){off.dataset.sure=1;off.textContent='Click again to turn off';return}post('hookDelete',{}).then(hook)}}).catch(function(e){$('#hookBox').innerHTML='<div class="err">'+esc(e.message)+'</div>'})};
  hook();
  $('#hookBox').addEventListener('click',function(e){var b=e.target.closest('[data-cp]');if(b)copy(b.dataset.cp)});
  var feed=function(){api('feed').then(function(r){if(!$('#feedBox'))return;$('#feedBox').className='';$('#feedBox').innerHTML=(r.rotated?'<div class="mut">Private link made '+esc(when(r.created,{month:'short',day:'numeric',year:'numeric'}))+'. The old public one no longer works.</div>':'<div class="warn">Still using the link that is visible on GitHub.</div>')+'<div style="margin-top:10px"><button class="btn sm" id="fdNew">Make a new feed link</button></div><div id="fdUrl"></div>';
    $('#fdNew').onclick=function(){var b=$('#fdNew');if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Old link stops working. Click again';return}
      post('feedRotate',{}).then(function(x){$('#fdUrl').innerHTML='<div class="newkey"><b>Copy this now.</b><div class="code">'+esc(x.url)+'</div><div><button class="btn sm" data-cp="'+esc(x.url)+'">Copy link</button></div><div class="mut">Update the job-lookup skill with this link.</div></div>';feed2()})}}).catch(function(){})};
  var feed2=function(){};feed();
  $('#feedBox').addEventListener('click',function(e){var b=e.target.closest('[data-cp]');if(b)copy(b.dataset.cp)});
  var list=function(){api('keys').then(function(r){if(!$('#kl'))return;$('#kl').innerHTML=r.keys.length?r.keys.map(function(k){return '<div class="krow"><div><div style="font-weight:500">'+esc(k.name)+'</div><div class="faint" style="font-size:13px">Created '+esc(when(k.created,{month:'short',day:'numeric',year:'numeric'}))+'</div></div><button class="link red" data-rev="'+k.hash+'">Revoke</button></div>'}).join(''):'<div class="faint" style="font-size:14px">No keys yet.</div>'})};
  list();
  $('#kc').onclick=function(){post('keyCreate',{},{name:$('#kn').value}).then(function(r){$('#kn').value='';
    $('#knew').innerHTML='<div class="newkey"><b>'+esc(r.name)+': copy these now. They will not be shown again.</b><div class="mut">Claude connector URL</div><div class="code">'+esc(r.mcpUrl)+'</div><div><button class="btn sm" data-cp="'+esc(r.mcpUrl)+'">Copy connector URL</button></div><div class="mut" style="margin-top:4px">API key</div><div class="code">'+esc(r.key)+'</div><div><button class="btn ghost sm" data-cp="'+esc(r.key)+'">Copy API key</button></div></div>';list()}).catch(function(e){toast(e.message)})};
  $('#knew').onclick=function(e){var b=e.target.closest('[data-cp]');if(b)copy(b.dataset.cp)};
  $('#kl').onclick=function(e){var b=e.target.closest('[data-rev]');if(!b)return;
    if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Click again to revoke';setTimeout(function(){delete b.dataset.sure;b.textContent='Revoke'},3000);return}
    post('keyRevoke',{hash:b.dataset.rev}).then(function(){toast('Key revoked');list()}).catch(function(e){toast(e.message)})}}

/* old links: /jobs?job=<id> */
var q=new URLSearchParams(location.search).get('job');if(q&&!location.hash)location.hash='#/job/'+encodeURIComponent(q);
route();
})();
</script></body></html>`;
