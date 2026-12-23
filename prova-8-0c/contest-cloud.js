const RL_CC_BASE="https://vdyxhzqqymfqlapxbkhr.supabase.co", RL_CC_KEY="sb_publishable_PJEo2Moe-oOyhQzZfuXTxw_5dzps1_W";
/* RadioLog Contest Cloud 8.0b. Dedicated cloud table; explicit per-register activation. */
'use strict';
const RLContestCloudCore=(()=>{
 const canon=x=>x===undefined?'undefined':x===null?'null':Array.isArray(x)?'['+x.map(canon).join(',')+']':typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}':JSON.stringify(x);
 const eq=(a,b)=>canon(a)===canon(b), empty=()=>({rows:[],profiles:{}});
 function normalize(payload,scope){
  if(!payload||!Array.isArray(payload.rows)||!payload.profiles||typeof payload.profiles!=='object'||Array.isArray(payload.profiles))throw Error('Registro cloud non valido');
  const ids=new Set();
  for(const r of payload.rows){
   if(!r||r.role!=='Contest'||r.station!==scope.station||r.event!==scope.event||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(r.id||'')||ids.has(r.id)||!r.call||!Number.isFinite(Date.parse(r.utc))||!Number.isFinite(Number(r.freq)))throw Error('QSO non valido o ID duplicato nel registro Contest');
   ids.add(r.id);
  }
  for(const [k,v] of Object.entries(payload.profiles)){let parts;try{parts=JSON.parse(k)}catch{}if(!Array.isArray(parts)||parts.length!==2||parts[0]!==scope.event||typeof parts[1]!=='string'||!v||typeof v!=='object'||Array.isArray(v))throw Error('Profilo Contest non valido');}
  return {rows:[...payload.rows].sort((a,b)=>a.id.localeCompare(b.id)),profiles:Object.fromEntries(Object.entries(payload.profiles).sort(([a],[b])=>a.localeCompare(b)))};
 }
 function merge(base,local,remote,scope){
  base=normalize(base,scope);local=normalize(local,scope);remote=normalize(remote,scope);
  const conflicts=[];
  function three(b,l,r,key){
   if(eq(l,r))return l;if(eq(l,b))return r;if(eq(r,b))return l;
   conflicts.push(key);return undefined;
  }
  const map=x=>new Map(x.rows.map(r=>[r.id,r]));
  const bm=map(base),lm=map(local),rm=map(remote),rows=[];
  for(const id of new Set([...bm.keys(),...lm.keys(),...rm.keys()])){
   const r=three(bm.get(id),lm.get(id),rm.get(id),'QSO '+(lm.get(id)?.call||rm.get(id)?.call||bm.get(id)?.call||id));if(r!==undefined)rows.push(r);
  }
  const prof={};
  for(const k of new Set([...Object.keys(base.profiles),...Object.keys(local.profiles),...Object.keys(remote.profiles)])){
   const v=three(base.profiles[k],local.profiles[k],remote.profiles[k],'Profilo '+k);if(v!==undefined)prof[k]=v;
  }
  return {payload:normalize({rows,profiles:prof},scope),conflicts};
 }
 // Cross-device duplicates: do not automatically discard one of two independently saved QSOs.
 const ranges=[[1.8,2],[3.5,4],[5,5.5],[7,7.3],[10.1,10.15],[14,14.35],[18.068,18.168],[21,21.45],[24.89,24.99],[28,29.7],[50,54],[144,148],[430,440]];
 const band=f=>ranges.findIndex(([a,b])=>+f>=a&&+f<=b);
 function duplicates(payload,scope){
  const found=[];const groups=new Map();
  for(const r of payload.rows){
   const cat=r.contestCategory||'Single Operator',profile=payload.profiles[JSON.stringify([scope.event,cat])];
   const mode=({USB:'SSB',LSB:'SSB','CW-R':'CW'})[String(r.mode).toUpperCase()]||String(r.mode).toUpperCase();
   const rule=profile?.ruleDupe||r.contestRule?.ruleDupe||'bandmode';
   const key=JSON.stringify([cat,String(r.call).toUpperCase(),rule==='call'?'*':band(r.freq),rule==='bandmode'?mode:'*']);
   if(groups.has(key))found.push(String(r.call).toUpperCase());else groups.set(key,r.id);
  }
  return [...new Set(found)];
 }
 function plan(base,local,remote,scope){
  local=normalize(local,scope);
  if(!remote){if(base)throw Error('Registro cloud non trovato: sincronizzazione sospesa per proteggere i dati');return {payload:local,conflicts:duplicates(local,scope)};}
  remote=normalize(remote,scope);
  let result;
  if(!base){
   // A first connection accepts identical snapshots or an empty register. No blind upload
   // of a pre-existing divergent copy: it may contain contacts deleted elsewhere.
   if(eq(local,remote))result={payload:remote,conflicts:[]};
   else if(!local.rows.length&&Object.entries(local.profiles).every(([k,v])=>eq(v,remote.profiles[k])))result={payload:remote,conflicts:[]};
   else result={payload:local,conflicts:['Prima connessione: esistono due copie differenti. Nessun dato modificato.']};
  }else result=merge(base,local,remote,scope);
  if(!result.conflicts.length)result.conflicts=duplicates(result.payload,scope).map(c=>'Doppio '+c);
  return result;
 }
 return {canon,eq,normalize,empty,merge,duplicates,plan};
})();
/* The app adapter is injected at the end of the existing Contest page. */
function installRadioLogContestCloud(adapter){
 const C=RLContestCloudCore, storage=adapter.storage;
 const base=RL_CC_BASE, key=RL_CC_KEY, table='/rest/v1/radiolog_contest_cloud_v1';
 const sessionKey='rlContestCloudSession_v1', linksKey='rlContestCloudLinks_v1';
 const read=(k,f)=>{try{return JSON.parse(storage.getItem(k)||'null')??f}catch{return f}};
 let session=read(sessionKey,null),links=read(linksKey,{}),busy=false,conflict=null,list=[];
 const escKey=s=>JSON.stringify([s.station,s.event]);
 const panel=document.createElement('section');
 panel.id='rlContestCloud';panel.style.border='1px solid #6de4d0';
 panel.innerHTML='<h2>Contest · Cloud 8.0b</h2><p id="ccStatus" role="status" aria-live="polite">Accesso cloud Contest separato da Stazione.</p><div id="ccLogin" class="grid"><label>E-mail cloud<input id="ccEmail" type="email" autocomplete="username"></label><label>Password cloud<input id="ccPassword" type="password" autocomplete="current-password"></label><button id="ccAccess" type="button">Accedi al cloud Contest</button></div><div id="ccActions" hidden><p id="ccAccount"></p><div style="display:flex;flex-wrap:wrap;gap:8px"><button id="ccLink" type="button">Collega registro selezionato</button><button id="ccSync" type="button">Sincronizza ora</button><button id="ccDetach" type="button">Sospendi sincronizzazione</button><button id="ccLogout" type="button">Esci dal cloud Contest</button></div><div class="grid"><label>Registri Contest nel cloud<select id="ccRegisters"><option value="">Seleziona registro</option></select></label><button id="ccList" type="button">Aggiorna elenco</button><button id="ccOpen" type="button">Apri registro cloud</button></div></div><button id="ccConflict" type="button" hidden>Scarica confronto JSON</button>';
 const main=document.querySelector('main');if(!main)return;
 main.prepend(panel);
 const $=id=>document.getElementById(id);
 const status=s=>$('ccStatus').textContent=s;
 const persistLinks=()=>storage.setItem(linksKey,JSON.stringify(links));
 const setSession=s=>{session={...s,expires_at:s.expires_at||Math.floor(Date.now()/1000)+(s.expires_in||3600)};storage.setItem(sessionKey,JSON.stringify(session));};
 const scopeNow=()=>adapter.scope();
 const scopeValid=s=>s&&/^[A-Z0-9/]{3,24}$/.test(s.station)&&s.event.length>0&&s.event.length<=180;
 function ui(){
  panel.hidden=!scopeNow();$('ccLogin').hidden=!!session;$('ccActions').hidden=!session;
  $('ccAccount').textContent=session?'Account Contest: '+(session.user?.email||'collegato'):'';
 }
 function showConflict(local,remote,prior,scope,reasons){
  conflict={scope,local,cloud:remote,lastSynchronized:prior,reasons,created_at:new Date().toISOString()};
  $('ccConflict').hidden=false;status('Sincronizzazione sospesa · '+reasons.slice(0,4).join('; ')+' · Nessun QSO cancellato automaticamente.');
 }
 function saveConflict(){
  if(!conflict)return;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(conflict,null,2)],{type:'application/json'}));a.download='RadioLog_Contest_conflitto.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }
 async function req(path,method='GET',body,token){
  const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),20000);
  try{
   const r=await fetch(base+path,{method,signal:ac.signal,cache:'no-store',headers:{apikey:key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(path.startsWith('/rest/')&&method!=='GET'?{Prefer:'return=representation'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
   const t=await r.text();let data=null;try{data=t?JSON.parse(t):null}catch{}
   if(!r.ok){const code=String(data?.error_code||data?.code||'').replace(/[^a-zA-Z0-9_]/g,'').slice(0,40);const e=Error('HTTP '+r.status+(code?' · '+code:'')+(code==='invalid_credentials'?' · E-mail o password non riconosciute':code==='PGRST205'||code==='42P01'?' · Tabella Contest non ancora configurata':''));e.http=r.status;throw e;}return data;
  }catch(e){if(e.name==='AbortError')throw Error('Cloud non raggiungibile: timeout');if(e instanceof TypeError)throw Error('Cloud non raggiungibile: controlla Internet');throw e;}finally{clearTimeout(timer)}
 }
 async function token(){
  if(!session)throw Error('Accedi al cloud Contest');
  if(!navigator.onLine)throw Error('Offline · QSO salvati localmente');
  if(session.expires_at<Date.now()/1000+90){const s=await req('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh_token});if(!s?.user?.id||s.user.id!==session.user.id)throw Error('Sessione non valida');setSession(s);}
  return session.access_token;
 }
 const filter=(s,uid)=>'?user_id=eq.'+encodeURIComponent(uid)+'&station=eq.'+encodeURIComponent(s.station)+'&event=eq.'+encodeURIComponent(s.event);
 async function remoteOne(s,t){
  const data=await req(table+filter(s,session.user.id)+'&select=revision,payload','GET',undefined,t);
  if(!Array.isArray(data)||data.length>1)throw Error('Risposta cloud inattesa');return data[0]||null;
 }
 async function refreshList(t){
  const data=await req(table+'?user_id=eq.'+encodeURIComponent(session.user.id)+'&select=station,event,changed_at&order=changed_at.desc&limit=200','GET',undefined,t);
  if(!Array.isArray(data))throw Error('Risposta elenco non valida');
  list=data;const old=$('ccRegisters').value;$('ccRegisters').replaceChildren(new Option('Seleziona registro',''),...list.map((r,i)=>new Option(r.station+' · '+r.event,String(i))));$('ccRegisters').value=old;
 }
 async function runSync(s,manual=false){
  if(!scopeValid(s))throw Error('Seleziona prima un registro e un nominativo validi');
  const id=escKey(s),link=links[id];
  if(!link||!link.enabled){if(manual)throw Error('Premi Collega registro selezionato');return;}
  if(link.owner!==session?.user?.id)throw Error('Registro già associato a un altro account');
  if(!navigator.onLine){status('Offline · registro collegato, modifiche locali conservate');return;}
  const t=await token();
  let local=C.normalize(await adapter.read(s),s),remote=await remoteOne(s,t),prior=link.base||null;
  if(!C.eq(scopeNow(),s))return;
  const result=C.plan(prior,local,remote?.payload||null,s);
  if(result.conflicts.length){showConflict(local,remote?.payload||null,prior,s,result.conflicts);return;}
  const payload=result.payload;
  if(new TextEncoder().encode(JSON.stringify(payload)).length>1500000)throw Error('Registro troppo grande per la Beta: conserva il backup e contattaci');
  // Validate local has not changed during network reads; retry rather than overwrite.
  if(!C.eq(C.normalize(await adapter.read(s),s),local))throw Error('QSO modificati durante la sincronizzazione: riprovo al prossimo ciclo');
  if(!remote){
   const ans=await req(table,'POST',{user_id:session.user.id,station:s.station,event:s.event,revision:1,payload,changed_at:new Date().toISOString()},t);
   if(!Array.isArray(ans)||ans.length!==1)throw Error('Creazione registro non confermata');
   remote=ans[0];
  }else if(!C.eq(C.normalize(remote.payload,s),payload)){
   const ans=await req(table+filter(s,session.user.id)+'&revision=eq.'+Number(remote.revision),'PATCH',{revision:Number(remote.revision)+1,payload,changed_at:new Date().toISOString()},t);
   if(!Array.isArray(ans)||ans.length!==1)throw Error('Registro cambiato da altro dispositivo: riprovo senza sovrascrivere');
   remote=ans[0];
  }
  if(!C.eq(C.normalize(remote.payload,s),payload))throw Error('Conferma cloud non coerente');
  if(!C.eq(scopeNow(),s))return;
  if(!C.eq(local,payload))await adapter.apply(s,local,payload);
  // Only checkpoint after both cloud confirmation and successful local apply.
  link.base=payload;link.revision=remote.revision;persistLinks();conflict=null;$('ccConflict').hidden=true;
  status('Sincronizzato · '+s.event+' · '+payload.rows.length+' QSO · '+new Date().toLocaleTimeString());
 }
 async function job(fn){
  if(busy)return;busy=true;
  try{await fn()}catch(e){status(e.message||'Errore cloud Contest')}finally{busy=false;ui()}
 }
 $('ccAccess').onclick=()=>job(async()=>{
  const email=$('ccEmail').value.trim(),password=$('ccPassword').value;if(!email||!password)throw Error('Inserisci e-mail e password del cloud');
  status('Accesso cloud Contest in corso…');
  const s=await req('/auth/v1/token?grant_type=password','POST',{email,password});
  if(!s?.user?.id||!s.access_token)throw Error('Accesso non confermato');setSession(s);$('ccPassword').value='';status('Accesso riuscito · scegli il registro Contest');ui();await refreshList(await token());
 });
 $('ccLogout').onclick=()=>{if(busy)return;session=null;storage.removeItem(sessionKey);ui();status('Disconnesso · log locali conservati');};
 $('ccLink').onclick=()=>job(async()=>{
  const s=scopeNow();if(!scopeValid(s))throw Error('Seleziona registro e nominativo Contest');
  if(!session)throw Error('Accedi al cloud Contest');
  const id=escKey(s),previous=links[id];if(previous&&previous.owner!==session.user.id)throw Error('Registro già associato a un altro utente');
  if(!previous&&!confirm('Collegare solo il registro '+s.event+' ('+s.station+') al cloud? Verranno confrontati i QSO e il profilo Contest.'))return;
  links[id]=previous||{owner:session.user.id,base:null};links[id].enabled=true;persistLinks();await runSync(s,true);
 });
 $('ccSync').onclick=()=>job(()=>runSync(scopeNow(),true));
 $('ccDetach').onclick=()=>{if(busy)return;const s=scopeNow(),l=s&&links[escKey(s)];if(l){l.enabled=false;persistLinks();}status('Sincronizzazione sospesa · nessun QSO rimosso');};
 $('ccList').onclick=()=>job(async()=>{await refreshList(await token());status('Elenco registri cloud aggiornato');});
 $('ccOpen').onclick=()=>job(async()=>{
  const value=$('ccRegisters').value;if(value==='')throw Error('Seleziona un registro cloud');
  const r=list[Number(value)],s={station:r.station,event:r.event};if(!scopeValid(s))throw Error('Registro non valido');
  if(!confirm('Aprire e collegare '+s.event+'? Le copie esistenti verranno confrontate.'))return;
  await adapter.open(s);
  const id=escKey(s),l=links[id];if(l&&l.owner!==session.user.id)throw Error('Registro già associato a un altro account');
  links[id]=l||{owner:session.user.id,base:null};links[id].enabled=true;persistLinks();await runSync(s,true);
 });
 $('ccConflict').onclick=saveConflict;
 // Linked register-level rename/delete is disabled in this beta; per-QSO edits/deletions sync.
 window.rlContestCloudGuard=q=>{
  const l=links[escKey({station:q.station,event:q.event})];
  if(l&&q.action!=='backup')throw Error('Registro collegato al cloud: rinomina/eliminazione intero registro non disponibili in questa Beta. Puoi fare backup e gestire singoli QSO.');
 };
 let last=scopeNow()?escKey(scopeNow()):'';
 setInterval(()=>{
  const s=scopeNow(),id=s?escKey(s):'';if(id!==last){last=id;ui();if(s)status(links[id]?.enabled?'Registro Contest collegato · '+s.event:'Registro locale · '+s.event+' · non collegato');}
 },800);
 setInterval(()=>{const s=scopeNow();if(session&&s&&links[escKey(s)]?.enabled&&!busy&&navigator.onLine)job(()=>runSync(s));},15000);
 window.addEventListener('online',()=>{const s=scopeNow();if(session&&s&&links[escKey(s)]?.enabled)job(()=>runSync(s));});
 ui();
 if(session&&navigator.onLine)job(async()=>{await refreshList(await token());status('Sessione Contest conservata · seleziona un registro');});
}
