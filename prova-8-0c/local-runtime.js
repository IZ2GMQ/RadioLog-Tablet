/* RadioLog Tablet 8.0c-protetta-spot: independent storage on this origin. */
'use strict';
const rlStorage = Object.freeze({
  getItem(key) { return localStorage.getItem('radiolog_tablet8:' + key); },
  setItem(key, value) { localStorage.setItem('radiolog_tablet8:' + key, value); },
  removeItem(key) { localStorage.removeItem('radiolog_tablet8:' + key); }
});
const RL_REMOTE_UNAVAILABLE = 'Non disponibile nella Beta 8.0c-protetta-spot: servizio remoto da configurare';
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      document.querySelectorAll('[data-offline-status]').forEach(x=>x.textContent='File offline pronti · puoi riaprire RadioLog senza Internet');
    } catch (e) {
      document.querySelectorAll('[data-offline-status]').forEach(x=>x.textContent='Offline non pronto: ricarica tramite HTTPS');
    }
  });
}
async function rlPersistStorage() {
  try {
    const ok = await navigator.storage?.persist?.();
    alert(ok ? 'Memoria persistente concessa.' : 'Memoria persistente non concessa dal browser: esporta spesso i backup JSON.');
  } catch(e) { alert('Memoria persistente non disponibile: conserva i backup JSON.'); }
}
const rlLocalApi = (() => {
  const db='contest_award_rows', swl='swl_rows';
  function load(k) { const result=JSON.parse(rlStorage.getItem(k)||'[]');if(!Array.isArray(result))throw Error('Archivio locale non valido');return result; }
  function save(k,rows) { rlStorage.setItem(k,JSON.stringify(rows)); }
  const ranges=[[1.8,2,'160'],[3.5,4,'80'],[5,5.5,'60'],[7,7.3,'40'],[10.1,10.15,'30'],[14,14.35,'20'],[18.068,18.168,'17'],[21,21.45,'15'],[24.89,24.99,'12'],[28,29.7,'10'],[50,54,'6'],[144,148,'2'],[430,440,'70cm']];
  const band=n=>ranges.find(([a,b])=>Number(n)>=a&&Number(n)<=b)?.[2]||'';
  const family=m=>['USB','LSB','SSB'].includes(String(m).toUpperCase())?'SSB':String(m).toUpperCase()==='CW-R'?'CW':String(m).toUpperCase();
  const same=(a,b,keys)=>keys.every(k=>a[k]===b[k]);
  function validate(q,rows) {
    if(!band(q.freq)||!q.call||!q.event||!q.station||!Number.isFinite(Date.parse(q.utc)))throw Error('QSO non valido');
    for(const r of rows) {
      if(r.id===q.id||!same(q,r,['event','station','role','call']))continue;
      if(q.role==='Contest'){
        const scope=q.contestRule?.ruleDupe||'bandmode';
        if((r.contestCategory||'Single Operator')===(q.contestCategory||'Single Operator')&&(scope==='call'||band(r.freq)===band(q.freq))&&(scope!=='bandmode'||r.mode===q.mode))throw Error('QSO doppio');
      }else if(String(r.utc).slice(0,10)===String(q.utc).slice(0,10)&&band(q.freq)===band(r.freq)&&family(q.mode)===family(r.mode))throw Error('QSO Award doppio nella giornata UTC');
    }
    if(q.role==='Contest'&&!/^[A-Z0-9/]*[0-9][A-Z]+(?:\/[A-Z0-9]+)?$/.test(q.call))throw Error('Nominativo incompleto');
  }
  function run(path,q={}) {
    if(path==='log')return load(db);
    if(path==='swl/log')return load(swl);
    if(path==='hamqth/status')return {enabled:false,error:RL_REMOTE_UNAVAILABLE};
    if(path==='hamqth/lookup'||path==='send')throw Error(RL_REMOTE_UNAVAILABLE);
    if(path==='swl/save'){const rows=load(swl),r={...q,id:crypto.randomUUID()};rows.push(r);save(swl,rows);return r;}
    if(path==='swl/delete'){const rows=load(swl).filter(r=>r.id!==q.id);save(swl,rows);return rows;}
    let rows=load(db);
    if(path==='save'){const r={...q,id:crypto.randomUUID(),udp:'Non inviato'};validate(r,rows);rows.push(r);save(db,rows);return r;}
    if(path==='edit'){const old=rows.find(r=>r.id===q.id);if(!old)throw Error('QSO non trovato');const r={...old};for(const k of ['call','utc','freq','mode','sent','recv','exchange','serial','ownProvince','contestRule'])if(Object.hasOwn(q,k))r[k]=q[k];validate(r,rows);save(db,rows.map(x=>x.id===r.id?r:x));return r;}
    if(path==='delete'){if(!rows.some(r=>r.id===q.id))throw Error('QSO non trovato');save(db,rows.filter(r=>r.id!==q.id));return {message:'QSO eliminato'};}
    if(path==='contest/cloudapply'){
      if(!/^[A-Z0-9/]{3,24}$/.test(q.station||'')||!q.event?.trim()||q.event.length>180||!Array.isArray(q.expected)||!Array.isArray(q.rows))throw Error('Registro cloud non valido');
      const match=r=>r.role==='Contest'&&r.station===q.station&&r.event===q.event;
      const canonical=x=>x===undefined?'undefined':x===null?'null':Array.isArray(x)?'['+x.map(canonical).join(',')+']':typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
      const sorted=a=>[...a].sort((a,b)=>a.id.localeCompare(b.id));
      const prior=rows.filter(match);
      if(canonical(sorted(prior))!==canonical(sorted(q.expected)))throw Error('Registro locale cambiato: riprova');
      const outside=rows.filter(r=>!match(r)),ids=new Set(outside.map(r=>r.id));
      for(const r of q.rows){
        if(!match(r)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(r.id||'')||ids.has(r.id))throw Error('ID o registro non valido');
        ids.add(r.id);validate(r,q.rows);
      }
      if(canonical(sorted(prior))!==canonical(sorted(q.rows))){
        rlStorage.setItem('cloud_premerge:'+JSON.stringify([q.station,q.event]),JSON.stringify(prior));
        rows=[...outside,...q.rows];save(db,rows);
      }
      return {rows};
    }
    if(path==='contest/register'||path==='award/register') {
      const isContest=path==='contest/register', role=isContest?'Contest':q.role;
      if(!['Contest','Hunter','Attivatore'].includes(role)||(!isContest&&role==='Contest')||!['backup','rename','delete'].includes(q.action)||!q.event?.trim()||!q.station?.trim())throw Error('Registro non valido');
      if(q.action==='delete'&&q.confirmation!=='ELIMINA')throw Error('Conferma mancante');
      if(q.action==='rename'&&(!q.target?.trim()||q.target===q.event||(isContest&&q.event.startsWith('SIMULAZIONE · ')!==q.target.startsWith('SIMULAZIONE · '))))throw Error('Nome non valido');
      const match=r=>r.role===role&&r.station===q.station&&r.event===q.event;
      const selected=rows.filter(match);
      const ids=new Set(q.ids||[]);
      if(ids.size!==selected.length||selected.some(r=>!ids.has(r.id)))throw Error('Registro cambiato: aggiornare la pagina');
      if(q.action==='rename'&&rows.some(r=>r.role===role&&r.station===q.station&&r.event===q.target))throw Error('Registro già esistente');
      const backup={event:q.event,station:q.station,role,qso:selected,...(isContest?{profiles:q.profiles||{}}:{hamState:Object.fromEntries(selected.map(r=>[r.id,q.hamState?.[r.id]||'pending']))})};
      const filename=(isContest?'Contest':'Award')+'_'+q.event.replace(/[^A-Za-z0-9_-]+/g,'_').slice(0,80)+'_'+new Date().toISOString().replace(/[:.]/g,'-')+'_'+crypto.randomUUID().slice(0,8)+'.json';
      // Commit the recovery backup and new rows as a single atomic record replacement:
      // write a separate backup before applying destructive modifications.
      rlStorage.setItem('recovery:'+filename,JSON.stringify(backup));
      if(q.action==='rename')rows=rows.map(r=>match(r)?{...r,event:q.target}:r);
      if(q.action==='delete')rows=rows.filter(r=>!match(r));
      if(q.action!=='backup')save(db,rows);
      return {rows,filename,backup};
    }
    throw Error('Funzione non disponibile');
  }
  return async(path,data)=> path==='calendar/refresh' ? rlRemoteCalendar() : path.startsWith('cluster') ? rlRemoteCluster(path,data) : navigator.locks?.request ? navigator.locks.request('rl-tablet8-local-api',()=>run(path,data)):run(path,data);
})();

// Public calendar, independent of the cluster key and all QSO/cloud credentials.
async function rlRemoteCalendar(){
 const r=await fetch('https://radiolog-cluster.onrender.com/calendar',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(110000)});
 const j=await r.json();if(!r.ok||!Array.isArray(j.events)||!j.events.length)throw Error(j.error||'Calendario non disponibile');return j;
}
