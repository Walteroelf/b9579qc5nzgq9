'use strict';
const $=s=>document.querySelector(s),RATE=24000;
let rAlt=-1,zAlt='',tAlt='',ctx=null,knoten=null,laut=null,klang=null,daten=null;
const dauer=+($('meta[name=dauer]')||{}).content||1,spulen=new Spulen(dauer);
let stand={zeit:0,v:0,art:'halt',pegel:0,um:0},hand=null,nullpunkt=0,eigen=null,start=null,wahl='halt',auge=0;
const regler={laut:4,klang:3};
const meldung=t=>{const m=$('#meldung');if(m.textContent!==t)m.textContent=t};
const status=s=>{document.body.dataset.status=s};

const STAND=($('meta[name=stand]')||{}).content||'',BAND=($('meta[name=band]')||{}).content||'';
async function pruefeStand(){
  if(window.TESTBAND||band!=='schachtel')return;
  try{const a=await fetch('stand.txt?'+Date.now(),{cache:'no-store'});if(!a.ok)return;
    const neu=frischeAdresse(STAND,(await a.text()).trim(),location.pathname,location.search,location.hash);if(neu&&band==='schachtel')location.replace(neu)}catch(e){}
}
// Band holen. Kommt 20 Sekunden lang nichts mehr an, wird neu angefangen.
async function hole(versuch){
  const ab=new AbortController();let uhr;const wach=()=>{clearTimeout(uhr);uhr=setTimeout(()=>ab.abort(),20000)};wach();
  try{
    const a=await fetch('aufnahme.bin?v='+BAND,{signal:ab.signal,cache:versuch>1?'reload':'default'});if(!a.ok)throw Error('netz');
    const ganz=+a.headers.get('content-length')||0;if(!a.body||!a.body.getReader||!ganz)return new Uint8Array(await a.arrayBuffer());
    const l=a.body.getReader(),teile=[];let da=0;
    for(;;){const{done,value}=await l.read();if(done)break;wach();teile.push(value);da+=value.length}
    if(da<ganz&&!a.headers.get('content-encoding'))throw Error('netz');
    const z=new Uint8Array(da);let o=0;for(const t of teile){z.set(t,o);o+=t.length}return z;
  }finally{clearTimeout(uhr)}
}
// Holt die Aufnahme still im Hintergrund. Bedienen lässt sich alles schon vorher, nur ein Fehler wird gemeldet.
let datenDa,wunsch='';const datenBereit=new Promise(r=>datenDa=r);
const gesperrt=()=>['fehlt','falsch'].includes(document.body.dataset.status);
async function lade(){
  if(daten)return;status('laedt');bandZustand();
  try{
    let roh;
    if(window.TESTBAND)roh=await window.TESTBAND();
    else{const k=schluesselAusLink(location.hash);if(!k)throw new SchlossFehler('fehlt');roh=await oeffne(await mitFrist(hole,0,3),k)}
    daten=await entpacke(roh);datenDa();status('bereit');
    if(wunsch){const w=wunsch;wunsch='';druecke(w,true)}
  }catch(e){
    wunsch='';tasten();status(e.art||'fehler');
    meldung(e.art==='fehlt'?'Dieser Link ist nicht vollständig. Bitte öffne genau den Link, den du bekommen hast.':
      e.art==='falsch'?'Dieser Link passt nicht zu dieser Aufnahme. Bitte frag nach dem aktuellen Link.':
      'Das hat nicht geklappt. Tipp hier für einen neuen Versuch.');
  }
}

// Erst die Schachtel öffnen, dann liegt die volle Spule lose da und ein Tippen legt sie auf den Teller.
let band='schachtel';
function bandZustand(b=band){
  band=b;document.body.dataset.band=b;const el=$('#spule-links');
  if(el){
    if(b==='draussen'){el.removeAttribute('aria-hidden');el.setAttribute('role','button');el.setAttribute('tabindex','0');el.setAttribute('aria-label','Band einlegen')}
    else{el.setAttribute('aria-hidden','true');for(const n of['role','tabindex','aria-label'])el.removeAttribute(n)}
  }
  if(['laedt','bereit'].includes(document.body.dataset.status))meldung({schachtel:'Tipp auf die Schachtel.',draussen:'Tipp auf die Spule.',drin:'Drück WIED. oder dreh eine Spule.'}[b]||'');
}
const warte=ms=>new Promise(r=>setTimeout(r,matchMedia('(prefers-reduced-motion:reduce)').matches?0:ms));
async function oeffneSchachtel(){
  if(band!=='schachtel'||gesperrt())return;
  tonAn();bandZustand('oeffnet');rascheln();await warte(1500);bandZustand('draussen');
}
async function legeEin(){
  if(band!=='draussen'||gesperrt())return;
  tonAn(); // das Tippen schaltet zugleich den Ton frei
  bandZustand('legt');await warte(1350);einrasten();bandZustand('faedelt');await warte(950);bandZustand('drin');
}

// Gerätegeräusche, alle hier erzeugt. Sie folgen dem Regler LAUTSTÄRKE.
let geraeusche=null,rausch=null,brumm=null;
function baueGeraeusche(){
  geraeusche=ctx.createGain();geraeusche.connect(ctx.destination);
  rausch=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);const d=rausch.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
  // Motor: Netzbrummen mit Obertönen und ein wenig Laufgeräusch
  const g=ctx.createGain(),f=ctx.createBiquadFilter(),n=ctx.createBufferSource(),nf=ctx.createBiquadFilter(),ng=ctx.createGain();
  g.gain.value=0;f.type='lowpass';f.frequency.value=420;n.buffer=rausch;n.loop=true;nf.type='bandpass';nf.frequency.value=650;nf.Q.value=.8;ng.gain.value=.5;
  const t=[100,200,300].map((h,i)=>{const o=ctx.createOscillator(),x=ctx.createGain();o.type='triangle';o.frequency.value=h;x.gain.value=[1,.5,.25][i];o.connect(x).connect(f);o.start();return o});
  n.connect(nf).connect(ng).connect(g);f.connect(g).connect(geraeusche);n.start();brumm={g,t,n};
}
function stoss(wann,dauerS,freq,q,staerke){
  if(!geraeusche)return;
  const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain(),t=ctx.currentTime+wann;
  s.buffer=rausch;f.type='bandpass';f.frequency.value=freq;f.Q.value=q;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(staerke,t+.002);g.gain.exponentialRampToValueAtTime(.0001,t+dauerS);
  s.connect(f).connect(g).connect(geraeusche);s.start(t,Math.random()*.5,dauerS+.02);
}
const klacken=()=>{stoss(0,.03,2100,1.2,.55);stoss(.004,.07,240,1.5,.9);stoss(.05,.02,3200,2,.18)};
const einrasten=()=>{stoss(0,.05,900,1.4,.5);stoss(.09,.09,190,1.3,.9)};
const rascheln=()=>{for(let i=0;i<7;i++)stoss(i*.11+Math.random()*.05,.12,700+Math.random()*900,.7,.12+Math.random()*.1)};
const flattern=()=>{stoss(0,.035,1500,.9,.4);stoss(.03,.03,2600,1,.16)};
function motor(){
  if(!brumm)return;
  const schnell=wahl==='vor'||wahl==='zurueck',an=schnell||wahl==='wiedergabe'||auslauf,t=ctx.currentTime;
  brumm.g.gain.setTargetAtTime(an?(schnell?.03:.013):0,t,an?.12:.18);
  brumm.t.forEach((o,i)=>o.frequency.setTargetAtTime(100*(i+1)*(schnell?1.5:1),t,.25));brumm.n.playbackRate.setTargetAtTime(schnell?1.8:1,t,.25);
}

// Bandende: Das Band ist durchgelaufen, die rechte Spule dreht leer weiter und das Bandende flattert.
let auslauf=false,extra=0,letzter=0,auslaufSeit=0;
function auslaufen(an){auslauf=an;if(an){auslaufSeit=letzter=performance.now()}motor();tasten()}

// Ton einschalten: darf der Browser erst nach einem Tippen
async function tonAn(){
  if(!ctx){
    if(navigator.audioSession)try{navigator.audioSession.type='playback'}catch(e){}
    ctx=new(window.AudioContext||window.webkitAudioContext)();
    laut=ctx.createGain();klang=ctx.createBiquadFilter();klang.type='highshelf';klang.frequency.value=2200;
    const schutz=ctx.createDynamicsCompressor();schutz.threshold.value=-3;schutz.ratio.value=20;schutz.knee.value=0;schutz.attack.value=.002;
    klang.connect(laut).connect(schutz).connect(ctx.destination);baueGeraeusche();setzeRegler();
    start=(async()=>{
      let modul=false;try{        await mitFrist(()=>ctx.audioWorklet.addModule(window.TESTBAND?window.TESTMODUL:'js/band.js?v='+STAND),8000,1);modul=true}catch(e){}
      await datenBereit;
      try{
        if(!modul)throw Error('alt');
        knoten=new AudioWorkletNode(ctx,'bandlauf',{numberOfInputs:0,outputChannelCount:[1]});
        knoten.port.onmessage=e=>neuerStand(e.data);
        knoten.port.postMessage({daten,rate:RATE},[daten.buffer]); // abgeben statt kopieren, spart Speicher
        eigen=(tu,wert)=>knoten.port.postMessage({tu,wert});
      }catch(e){ // ältere Browser
        const b=new Bandlauf(daten,RATE,ctx.sampleRate);knoten=ctx.createScriptProcessor(1024,1,1);
        knoten.onaudioprocess=a=>{b.fuelle(a.outputBuffer.getChannelData(0));neuerStand({zeit:b.zeit,v:b.v,art:b.art,pegel:b.pegel})};
        eigen=(tu,wert)=>b[tu](wert);
      }
      knoten.connect(klang);
    })();
  }
  if(ctx.state!=='running')ctx.resume();
  await start;return true;
}
function neuerStand(s){
  s.um=performance.now();stand=s;
  if(!hand&&s.art==='halt'&&(wahl==='wiedergabe'||wahl==='vor'||wahl==='zurueck')&&Date.now()-seit>400){
    meldung(s.zeit>dauer-.1?'Band zu Ende. Drück ◀◀.':'Das Band ist am Anfang.');wahl='halt';
    if(s.zeit>dauer-.1)auslaufen(true);else{motor();tasten()}
  }
}
let seit=0;
async function druecke(was,schonGeklackt){
  if(gesperrt())return;
  if(band!=='drin'){if(band==='schachtel')meldung('Erst auf die Schachtel tippen.');else if(band==='draussen')meldung('Erst auf die Spule tippen.');return}
  if(!daten){ // Aufnahme noch unterwegs: Die Taste bleibt unten, es geht von selbst los
    tonAn();klacken();wunsch=was==='halt'||was==='pause'||was==='zurueck'?'':was;tasten();if(document.body.dataset.status==='fehler')lade();return}
  if(hand)loslassen(); // eine Taste gewinnt immer gegen eine festgehaltene Spule
  if(!await tonAn())return;
  if(!schonGeklackt)klacken();const lief=auslauf;if(lief)auslaufen(false);
  if(was==='pause')was=wahl==='pause'?'wiedergabe':wahl==='halt'?'halt':'pause';
  if(was==='halt'&&wahl==='halt'){if(lief)meldung('Mit ◀◀ spulst du zurück.');return}
  wahl=was;seit=Date.now();eigen('modus',was==='pause'?'halt':was);
  meldung({wiedergabe:'Wiedergabe',pause:'Pause',halt:'Angehalten',vor:'Vorspulen',zurueck:'Zurückspulen'}[was]);motor();tasten();
}
function tasten(){
  for(const t of document.querySelectorAll('[data-tu]')){
    const an=t.dataset.tu===wahl&&wahl!=='halt'||t.dataset.tu===wunsch||t.dataset.tu==='wiedergabe'&&(wahl==='pause'||auslauf);
    t.classList.toggle('unten',an);t.classList.toggle('wink',t.dataset.tu==='zurueck'&&wahl==='halt'&&dauer>0&&stand.zeit>dauer-.1);if(t.dataset.tu!=='halt')t.setAttribute('aria-pressed',an);
  }
}
const jetzt=()=>hand?hand.zeit:Math.min(dauer,Math.max(0,stand.zeit+(ctx&&ctx.state==='running'?stand.v*Math.min(.1,(performance.now()-stand.um)/1000):0)));

// Spulen von Hand drehen. Das Band läuft gegen den Uhrzeigersinn, wie am echten Gerät.
function winkelZu(el,e){const r=el.getBoundingClientRect();return Math.atan2(e.clientY-r.top-r.height/2,e.clientX-r.left-r.width/2)}
function kurz(w){return Math.atan2(Math.sin(w),Math.cos(w))}
function loslassen(){
  if(!hand)return;
  const t=hand.zeit;hand.el.classList.remove('gefasst');hand=null;stand={...stand,zeit:t,v:0,um:performance.now()};
  if(wahl==='vor'||wahl==='zurueck')wahl='halt';
  seit=Date.now();if(eigen){eigen('springe',t);eigen('modus',wahl==='wiedergabe'?'wiedergabe':'halt')}
  meldung(wahl==='wiedergabe'?'Wiedergabe':wahl==='pause'?'Pause':'Angehalten');motor();tasten();
}
function bindeSpulen(){for(const s of['links','rechts']){
  const el=$('#spule-'+s);
  el.addEventListener('pointerdown',e=>{
    if(!daten||band!=='drin'||e.button!==0||e.ctrlKey)return;
    if(auslauf)auslaufen(false);
    if(hand){if(e.isPrimary===false)return;loslassen()} // zweiter Finger zählt nicht, ein vergessener Griff wird gelöst
    e.preventDefault();try{el.setPointerCapture(e.pointerId)}catch(x){}
    const h=hand={id:e.pointerId,s,el,w:winkelZu(el,e),zeit:jetzt()};el.classList.add('gefasst');
    tonAn().then(()=>{if(hand===h)eigen('ziehe',h.zeit)});
  });
  el.addEventListener('pointermove',e=>{
    if(!hand||hand.id!==e.pointerId||hand.s!==s)return;
    if(!(e.buttons&1))return loslassen(); // Loslassen wurde verpasst
    const w=winkelZu(el,e);hand.zeit=spulen.drehe(s,hand.zeit,-kurz(w-hand.w));hand.w=w;
    if(eigen)eigen('ziehe',hand.zeit);meldung('Du drehst das Band: '+zeitText(hand.zeit));
  });
}}
// Loslassen überall bemerken, auch neben der Spule oder außerhalb des Fensters
for(const a of['pointerup','pointercancel','lostpointercapture'])addEventListener(a,e=>{if(hand&&hand.id===e.pointerId)loslassen()},true);
addEventListener('blur',loslassen);addEventListener('contextmenu',loslassen);
document.addEventListener('visibilitychange',()=>{if(document.hidden)loslassen()});

// Drehregler
function setzeRegler(){
  if(!ctx)return;
  geraeusche.gain.setTargetAtTime(Math.min(1,regler.laut/3),ctx.currentTime,.03);
  laut.gain.setTargetAtTime(1.25*(regler.laut/5)**2,ctx.currentTime,.03);
  klang.gain.setTargetAtTime((regler.klang-3)*(regler.klang<3?7:4),ctx.currentTime,.03);
}
function stelle(n,x){
  regler[n]=Math.min(5,Math.max(0,x));const el=$('#regler-'+n);
  el.querySelector('.dreh').setAttribute('transform',`rotate(${-134+regler[n]*53.6})`);
  el.setAttribute('aria-valuenow',regler[n].toFixed(1));setzeRegler();
}
function bindeRegler(){for(const n of['laut','klang']){
  const el=$('#regler-'+n);let w=null;
  el.addEventListener('pointerdown',e=>{e.preventDefault();el.setPointerCapture(e.pointerId);w=winkelZu(el.querySelector('.kappe'),e)});
  el.addEventListener('pointermove',e=>{if(w===null)return;const x=winkelZu(el.querySelector('.kappe'),e);stelle(n,regler[n]+kurz(x-w)*180/Math.PI/53.6);w=x});
  for(const a of['pointerup','pointercancel'])el.addEventListener(a,()=>{w=null});
  el.addEventListener('keydown',e=>{const d={ArrowUp:.25,ArrowRight:.25,ArrowDown:-.25,ArrowLeft:-.25}[e.key];if(d){e.preventDefault();e.stopPropagation();stelle(n,regler[n]+d)}});
  stelle(n,regler[n]);
}}
// Drei Bauformen: wie das Foto, hochkant und quer fürs Handy. Der Ton läuft beim Wechsel weiter.
function passendeForm(){const b=innerWidth,h=innerHeight;return b/h<.85?'hoch':h<500&&b/h>1.5?'quer':'normal'}
function baueGeraet(){
  const f=passendeForm();if(document.body.dataset.form===f)return;
  loslassen();const v=$('#form-'+f),g=$('#geraet');document.body.dataset.form=f;
  g.style.setProperty('--b',v.dataset.b);g.style.setProperty('--h',v.dataset.h);g.replaceChildren(v.content.cloneNode(true));
  rAlt=-1;zAlt='';bindeSpulen();bindeRegler();tasten();bandZustand();
  $('#schachtel').addEventListener('click',oeffneSchachtel);
  $('#spule-links').addEventListener('click',legeEin);
  for(const t of document.querySelectorAll('[data-tu]'))t.addEventListener('click',()=>druecke(t.dataset.tu));
  $('#nullen').addEventListener('click',()=>{nullpunkt=umdrehungen(jetzt())});
}
document.addEventListener('keydown',e=>{
  const t=e.target;
  if((e.key===' '||e.key==='Enter')&&t.closest&&t.closest('[role=button],button')){if(!t.closest('button')){e.preventDefault();t.closest('[role=button]').dispatchEvent(new Event('click'))}return}
  if(e.key===' '){e.preventDefault();if(band==='schachtel')oeffneSchachtel();else if(band==='draussen')legeEin();else druecke(wahl==='wiedergabe'?'pause':'wiedergabe')}
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();if(!e.repeat)druecke(e.key==='ArrowLeft'?'zurueck':'vor')}
});
document.addEventListener('keyup',e=>{if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&(wahl==='vor'||wahl==='zurueck'))druecke('halt')});

// Anzeige
// Klappzahlen: Die alte Zahl klappt nach unten weg. Beim schnellen Spulen ohne Bewegung, sonst flimmert es.
function klappe(el,neu){
  const alt=el.textContent;if(alt===neu)return;
  const j=performance.now(),ruhig=j-(el.zuletzt||0)>350;el.zuletzt=j;el.textContent=neu;el.classList.remove('kippt');
  if(ruhig){el.dataset.alt=alt;el.dataset.neu=neu;void el.offsetWidth;el.classList.add('kippt')}
}
const umdrehungen=t=>spulen.winkel('rechts',t)/(2*Math.PI);
function male(){
  requestAnimationFrame(male);
  const t=jetzt(),rl=spulen.radiusLinks(t);
  if(auslauf){ // gut anderthalb Umdrehungen je Sekunde, bei jeder schlägt das Bandende an
    const j=performance.now(),alt=Math.floor(extra/360);extra+=Math.min(100,j-letzter)*.57;letzter=j;
    if(Math.floor(extra/360)!==alt)flattern();if(j-auslaufSeit>20000)auslaufen(false);
  }
  for(const s of['links','rechts'])$('#spule-'+s).style.transform=`rotate(${((-spulen.winkel(s,t)*180/Math.PI-(s==='rechts'?extra:0))%360).toFixed(2)}deg)`;
  if(Math.abs(rl-rAlt)>.15){rAlt=rl;$('#band-links').setAttribute('r',rl.toFixed(2));$('#band-rechts').setAttribute('r',spulen.radiusRechts(t).toFixed(2))}
  const z=zaehler(umdrehungen(t)-nullpunkt+1e-6);if(z!==zAlt){zAlt=z;for(let i=0;i<4;i++)$('#z'+i).textContent=z[i]}
  const x=zeitText(t);if(x!==tAlt){tAlt=x;const[m,s]=x.split(':');klappe($('#uhr-min'),m);klappe($('#uhr-sek'),s);$('#uhr-ganz').textContent=' von '+zeitText(dauer)}
  const p=stand.v?Math.min(1,stand.pegel*3.2):0;auge+=(p-auge)*(p>auge?.5:.12);
  const b=(12+32*auge).toFixed(1);$('#auge-l').setAttribute('width',b);$('#auge-r').setAttribute('width',b);$('#auge-r').setAttribute('x',897-b);
}
addEventListener('hashchange',()=>location.reload());
addEventListener('resize',baueGeraet);
$('#meldung').addEventListener('click',()=>{if(document.body.dataset.status==='fehler')lade()});
addEventListener('pageshow',e=>{if(e.persisted)pruefeStand()});
baueGeraet();male();pruefeStand();lade();
