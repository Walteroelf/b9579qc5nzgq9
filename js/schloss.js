// Verschlüsselung: AES-GCM 256. Datei = 12 Byte Startwert + verschlüsselter Inhalt.
class SchlossFehler extends Error{constructor(art){super('Schloss: '+art);this.art=art}}
const MUSTER=/^[A-Za-z0-9_-]{43}$/;
function neuerSchluessel(){return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'')}
function schluesselAusLink(h){const m=/^#k=([A-Za-z0-9_-]{43})$/.exec(h||'');return m?m[1]:''}
async function lies(k,wozu){
  if(typeof k!=='string'||!MUSTER.test(k))throw new SchlossFehler('fehlt');
  const b=Uint8Array.from(atob(k.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
  return crypto.subtle.importKey('raw',b,'AES-GCM',false,[wozu]);
}
async function verschliesse(d,k){
  const s=await lies(k,'encrypt'),iv=crypto.getRandomValues(new Uint8Array(12)),c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},s,d)),z=new Uint8Array(12+c.length);
  z.set(iv);z.set(c,12);return z;
}
async function oeffne(z,k){
  const s=await lies(k,'decrypt');
  try{return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:z.subarray(0,12)},s,z.subarray(12)))}
  catch(e){throw new SchlossFehler('falsch')}
}

// Einen Schritt mit Zeitlimit ausführen und bei Bedarf neu versuchen. Falsche oder fehlende Schlüssel brechen sofort ab.
async function mitFrist(tu,ms,versuche){
  let fehler;
  for(let i=1;i<=versuche;i++){
    let uhr;
    try{return await Promise.race([tu(i),...(ms?[new Promise((_,nein)=>{uhr=setTimeout(()=>nein(Error('zeit')),ms)})]:[])])}
    catch(e){if(e instanceof SchlossFehler)throw e;fehler=e}
    finally{clearTimeout(uhr)}
  }
  throw fehler;
}
// Adresse der neuen Fassung, wenn der Browser noch eine alte aufgehoben hat. Leer = nichts zu tun, nie zweimal für denselben Stand.
function frischeAdresse(hier,netz,pfad,suche,anker){
  return typeof netz==='string'&&/^[0-9a-f]{10}$/.test(netz)&&/^[0-9a-z]{10}$/.test(hier)&&netz!==hier&&suche!=='?'+netz?pfad+'?'+netz+anker:'';
}
