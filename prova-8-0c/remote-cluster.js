/* Read-only remote feed. No QSO or cloud credentials are transmitted. */
const RL_TOKEN_SESSION='radiolog_tablet8:remote_cluster_token';
const RL_SELECTION_SESSION='radiolog_tablet8:remote_cluster_selection';
function rlRemoteURL(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/feed')throw Error('Serve URL HTTPS del servizio con /feed');return u;}
function rlRemoteToken(url){try{const saved=JSON.parse(sessionStorage.getItem(RL_TOKEN_SESSION)||'null');return saved?.url===url.href?saved.token:''}catch{return ''}}
function rlTokenDialog(refresh){
 let u;try{u=rlRemoteURL(rlStorage.getItem('remote_cluster_url'))}catch{alert('Configura prima URL cluster remoto');return}
 const dlg=document.createElement('dialog'), f=document.createElement('form'), label=document.createElement('label'), input=document.createElement('input'), save=document.createElement('button'), clear=document.createElement('button'), cancel=document.createElement('button');
 dlg.style.cssText='max-width:90vw;padding:20px;border:1px solid #789;background:#182233;color:white;border-radius:8px';
 f.style.cssText='display:flex;flex-direction:column;gap:12px';label.textContent='Chiave privata del cluster remoto';input.type='password';input.autocomplete='off';input.required=true;input.minLength=32;input.maxLength=256;input.placeholder='Incolla la chiave di Render';label.append(document.createElement('br'),input);
 save.textContent='Salva per questa sessione';save.type='submit';clear.textContent='Dimentica chiave';clear.type='button';cancel.textContent='Annulla';cancel.type='button';
 f.append(label,save,clear,cancel);dlg.append(f);document.body.append(dlg);dlg.addEventListener('close',()=>{input.value='';dlg.remove()});
 f.onsubmit=e=>{e.preventDefault();if(!/^[!-~]{32,256}$/.test(input.value)){alert('Chiave non valida: almeno 32 caratteri senza spazi');return}try{sessionStorage.setItem(RL_TOKEN_SESSION,JSON.stringify({url:u.href,token:input.value}));rlGeneration++;dlg.close();refresh()}catch{alert('Impossibile salvare la chiave per questa sessione')}};
 clear.onclick=()=>{sessionStorage.removeItem(RL_TOKEN_SESSION);rlSetSelection({source:'off',dx_node:rlSelection.dx_node});dlg.close();refresh()};cancel.onclick=()=>dlg.close();dlg.showModal();
}
let rlSelection={source:'off',dx_node:'hrdlog'},rlGeneration=0;
function rlSetSelection(selection){
 rlSelection={source:selection.source,dx_node:selection.dx_node==='dxfun'?'dxfun':'hrdlog'};rlGeneration++;
 try{let url='';try{url=rlRemoteURL(rlStorage.getItem('remote_cluster_url')).href}catch{}sessionStorage.setItem(RL_SELECTION_SESSION,JSON.stringify({...rlSelection,url}));}catch{}
}
function rlRestoreSelection(){
 let selection={source:'off',dx_node:'hrdlog'};
 try{const saved=JSON.parse(sessionStorage.getItem(RL_SELECTION_SESSION)||'null');if(saved&&['off','rbn','dx','both'].includes(saved.source)){
  selection.dx_node=saved.dx_node==='dxfun'?'dxfun':'hrdlog';
  if(saved.source!=='off'){const u=rlRemoteURL(rlStorage.getItem('remote_cluster_url'));if(saved.url===u.href&&rlRemoteToken(u))selection.source=saved.source;}
 }}catch{}
 if(selection.source!==rlSelection.source||selection.dx_node!==rlSelection.dx_node){rlSelection=selection;rlGeneration++;}
}
rlRestoreSelection();

function rlItalian(c){return /^(I[A-Z]{0,2}[0-9]|I\/)/i.test(c)}
function rlOrder(a){const dir=rlStorage.getItem('qso_order')==='old'?1:-1;return [...a].sort((x,y)=>dir*String(x.utc||`${x.date}T${x.time}`).localeCompare(String(y.utc||`${y.date}T${y.time}`)));}
function rlOrderButton(body,render){const b=document.createElement('button');b.type='button';const paint=()=>b.textContent=rlStorage.getItem('qso_order')==='old'?'↑ Più vecchi':'↓ Più recenti';paint();body.closest('table').parentElement.before(b);b.onclick=()=>{rlStorage.setItem('qso_order',rlStorage.getItem('qso_order')==='old'?'new':'old');paint();render()};}
/* Local CTY.DAT lookup for Contest/Award; no calls sent to external lookups. */
let rlCtyExact=new Map(),rlCtyPrefixes=[],rlCtyPending=null,rlCtyRetryAt=0;
function rlParseCty(raw){const exact=new Map(), prefixes=[];for(const block of raw.split(';')){const lines=block.trim().split(/\r?\n/);const h=lines.shift().split(':').map(x=>x.trim());if(h.length<8)continue;const entity={name:h[0],cont:h[3],key:h[7].replace(/^\*/, '')};for(let token of (h[7]+','+lines.join(' ')).split(',')){token=token.trim().replace(/\([^)]*\)|\[[^\]]*\]|<[^>]*>|\{[^}]*\}|~[^~]*~/g,'').trim().toUpperCase();if(!token)continue;if(token.startsWith('='))exact.set(token.slice(1),entity);else prefixes.push([token.replace(/^\*/,''),entity]);}}if(!prefixes.length)throw Error('CTY.DAT non valido');rlCtyExact=exact;rlCtyPrefixes=prefixes.sort((a,b)=>b[0].length-a[0].length);}
function rlCtyLookup(call){call=String(call||'').trim().toUpperCase();return rlCtyExact.get(call)||rlCtyPrefixes.find(([p])=>call.startsWith(p))?.[1];}
function rlCtyCountry(call){return rlCtyLookup(call)?.name||'';}
function rlLoadCty(){
 if(rlCtyPrefixes.length)return Promise.resolve();
 if(rlCtyPending)return rlCtyPending;
 if(Date.now()<rlCtyRetryAt)return Promise.resolve();
 rlCtyPending=fetch('./cty.dat',{signal:AbortSignal.timeout(4000)})
 .then(r=>{if(!r.ok)throw Error('CTY.DAT non disponibile');return r.arrayBuffer()})
 .then(b=>rlParseCty(new TextDecoder('windows-1252').decode(b)))
 .catch(()=>{rlCtyRetryAt=Date.now()+30000})
 .finally(()=>{rlCtyPending=null});
 return rlCtyPending;
}
async function rlRemoteCluster(path,data){
 if(path==='cluster/connect'||path==='cluster/disconnect'){const d=path==='cluster/disconnect'?{source:'off'}:data;if(!['off','rbn','dx','both'].includes(d.source))throw Error('Sorgente non valida');if(d.source!=='off'){const u=rlRemoteURL(rlStorage.getItem('remote_cluster_url'));if(!rlRemoteToken(u))throw Error('Inserisci prima la chiave privata del cluster');}rlSetSelection({source:d.source,dx_node:d.dx_node});}
 const selection={...rlSelection},generation=rlGeneration;
 const empty={ok:true,...selection,generation,instance:'local',cursor:0,received:0,received_by_source:{RBN:0,DX:0},spots:[],status:'Disconnesso'};
 if(selection.source==='off')return empty;
 const url=rlRemoteURL(rlStorage.getItem('remote_cluster_url'));const token=rlRemoteToken(url);if(!token)throw Error('Inserisci la chiave privata del cluster');
 const r=await fetch(url.href,{cache:'no-store',credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});if(r.status===401)throw Error('Chiave cluster non valida: reinseriscila');if(!r.ok)throw Error('Cluster HTTP '+r.status);const j=await r.json();if(!Array.isArray(j.spots)||!j.states)throw Error('Risposta cluster non valida');
 const dx=selection.dx_node==='dxfun'?'DXFUN':'HRDLog';const names=selection.source==='both'?['RBN',dx]:selection.source==='rbn'?['RBN']:[dx];
 const station=location.pathname.endsWith('station.html');if(!station)await rlLoadCty();const spots=j.spots.filter(x=>names.includes(x.source)&&Number.isFinite(x.freq)&&Number.isFinite(x.ts)&&Date.now()/1000-x.ts<300).map(x=>({...x,source:x.source==='RBN'?'RBN':'DX',dx_node:selection.dx_node,time:x.ts,freq:station?x.freq:x.freq/1000}));
 return {...empty,instance:String(j.instance),cursor:Number(j.cursor),spots,received:spots.length,received_by_source:{RBN:spots.filter(x=>x.source==='RBN').length,DX:spots.filter(x=>x.source==='DX').length},status:names.map(n=>n+': '+(j.states[n]||'Non disponibile')).join(' · ')};
}
function rlClusterControls(sel,node,btn,refresh){sel.value=rlSelection.source;node.value=rlSelection.dx_node;btn.textContent='Connetti / Applica';const stop=document.createElement('button');stop.type='button';stop.textContent='Disconnetti';stop.onclick=()=>{sel.value='off';btn.click()};const cfg=document.createElement('button');cfg.type='button';cfg.textContent='URL cluster remoto';cfg.onclick=()=>{const v=prompt('URL HTTPS del servizio, incluso /feed',rlStorage.getItem('remote_cluster_url')||'');if(v===null)return;try{const u=rlRemoteURL(v);if(rlStorage.getItem('remote_cluster_url')!==u.href){sessionStorage.removeItem(RL_TOKEN_SESSION);rlSetSelection({source:'off',dx_node:node.value});sel.value='off'}rlStorage.setItem('remote_cluster_url',u.href);refresh()}catch{alert('URL HTTPS non valido')}};const key=document.createElement('button');key.type='button';key.textContent='Chiave cluster';key.onclick=()=>rlTokenDialog(refresh);btn.after(stop,cfg,key);window.addEventListener('online',refresh);window.addEventListener('pageshow',e=>{if(e.persisted){rlRestoreSelection();delete sel.dataset.dirty;delete node.dataset.dirty;sel.value=rlSelection.source;node.value=rlSelection.dx_node;refresh()}});}
function rlContestAlert(list,refresh){const b=document.createElement('button');b.type='button';b.textContent='CALL ALERT';b.onclick=()=>{const v=prompt('Nominativi separati da spazio',rlStorage.getItem('contest_alert_calls')||'');if(v!==null){rlStorage.setItem('contest_alert_calls',v.toUpperCase());mark();refresh()}};list.before(b);function mark(){const calls=(rlStorage.getItem('contest_alert_calls')||'').split(/[\s,;]+/);for(const el of list.querySelectorAll('button[data-spot-key]'))el.classList.toggle('rlAlert',calls.includes(el.dataset.spotKey.split('|')[0]));}new MutationObserver(mark).observe(list,{childList:true});mark();}

/* Explicit, authenticated DXFUN posting. No automatic retries. */
let rlSendBusy=false;
const RL_SEND_ENABLED=false;
function rlSendDialog(prefill={}){
 if(!RL_SEND_ENABLED){alert('Invio spot temporaneamente sospeso. La ricezione RBN e DXFUN resta attiva.');return;}
 if(rlSendBusy)return;
 let url;try{url=rlRemoteURL(rlStorage.getItem('remote_cluster_url'));if(!rlRemoteToken(url))throw Error()}catch{alert('Configura URL cluster remoto e Chiave cluster prima di inviare');return}
 const dlg=document.createElement('dialog'), f=document.createElement('form');
 dlg.style.cssText='max-width:92vw;width:390px;padding:20px;border:1px solid #789;background:#182233;color:white;border-radius:8px';
 f.style.cssText='display:flex;flex-direction:column;gap:12px';
 const title=document.createElement('h2');title.textContent='Invia spot • DXFUN';
 const hint=document.createElement('p');hint.textContent='Pubblicazione sul cluster mondiale con il nominativo configurato sul server. Controlla frequenza e modo.';
 function field(label,el){const l=document.createElement('label');l.textContent=label;l.style.cssText='display:flex;flex-direction:column;gap:4px';l.append(el);return l}
 const dx=document.createElement('input');dx.required=true;dx.maxLength=20;dx.value=String(prefill.dx||'').toUpperCase();dx.autocapitalize='characters';
 const freq=document.createElement('input');freq.required=true;freq.inputMode='decimal';freq.value=Number(prefill.khz)>0?Number(prefill.khz).toFixed(2):'';
 const mode=document.createElement('select');for(const m of ['CW','SSB','FT8','FT4','RTTY','FM','AM','DIGITAL'])mode.add(new Option(m,m));const current=String(prefill.mode||'CW').toUpperCase();mode.value=['USB','LSB'].includes(current)?'SSB':Array.from(mode.options).some(o=>o.value===current)?current:'CW';
 const comment=document.createElement('input');comment.maxLength=70;comment.placeholder='Commento facoltativo';
 const status=document.createElement('p');status.setAttribute('role','status');
 const send=document.createElement('button');send.type='submit';send.textContent='Conferma invio spot';
 const close=document.createElement('button');close.type='button';close.textContent='Chiudi';
 f.append(title,hint,field('Nominativo DX',dx),field('Frequenza (kHz)',freq),field('Modo',mode),field('Commento',comment),send,close,status);dlg.append(f);document.body.append(dlg);dlg.addEventListener('close',()=>dlg.remove());dlg.addEventListener('cancel',e=>{if(rlSendBusy)e.preventDefault()});close.onclick=()=>dlg.close();
 f.onsubmit=async e=>{
  e.preventDefault();if(rlSendBusy)return;
  const d={dx:dx.value.trim().toUpperCase(),freq:Number(freq.value.replace(',','.')),mode:mode.value,comment:comment.value.trim()};
  if(!/^[A-Z0-9/]{3,20}$/.test(d.dx)||!/[0-9]/.test(d.dx)||!Number.isFinite(d.freq)||d.freq<100||d.freq>1300000||!/^[ -~]{0,70}$/.test(d.comment)){status.textContent='Controlla nominativo, frequenza kHz e commento (caratteri senza accenti).';return}
  if(!confirm('Pubblicare realmente '+d.dx+' a '+d.freq+' kHz, '+d.mode+', su DXFUN?'))return;
  const token=rlRemoteToken(url);if(!token){status.textContent='Chiave cluster mancante';return}
  rlSendBusy=true;send.disabled=true;close.disabled=true;status.textContent='Attesa risposta DXFUN…';
  let confirmed=false;
  try{
   const r=await fetch(new URL('/spot',url).href,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(d),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(95000)});
   const j=await r.json();confirmed=r.ok&&j.confirmed===true;status.textContent=j.error||j.message||'Risposta non confermata';status.style.color=confirmed?'#8ff5a9':'#ffd482';
   if(!confirmed)status.textContent+=' · Nessun reinvio automatico.';
  }catch{status.textContent='Risposta assente: lo spot potrebbe essere stato pubblicato. Controlla DXFUN prima di riprovare.'}
  finally{rlSendBusy=false;close.disabled=false;send.disabled=true;}
 };
 dlg.showModal();
}
