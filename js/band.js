// Bandlauf und Spulen. Läuft in der Seite und im Ton-Teil (AudioWorklet) des Browsers.
class Bandlauf{
  constructor(daten,rate,ausRate){this.d=daten;this.f=daten instanceof Int16Array?1/32768:1;this.r=rate;this.k=rate/ausRate;this.aus=ausRate;this.p=0;this.v=0;this.art='halt';this.ziel=0;this.pegel=0}
  get ende(){return Math.max(0,this.d.length-1)}
  get zeit(){return this.p/this.r}
  grenze(p){return Math.min(this.ende,Math.max(0,p))}
  modus(a){this.art=a}
  springe(t){if(Number.isFinite(t)){this.p=this.grenze(t*this.r);this.v=0}}
  ziehe(t){if(!Number.isFinite(t))return;this.ziel=this.grenze(t*this.r);this.art='hand'}
  wert(p){ // weiche Kurve durch vier Messpunkte
    const i=Math.floor(p),f=p-i,d=this.d,n=d.length,b=d[i]||0,a=i>0?d[i-1]:b,c=i+1<n?d[i+1]:b,e=i+2<n?d[i+2]:c;
    return b+.5*f*(c-a+f*(2*a-5*b+4*c-e+f*(3*(b-c)+e-a)));
  }
  fuelle(aus){
    if(!this.d.length){aus.fill(0);this.art='halt';return}
    const traeg=1/(this.aus*.09),traegSpul=1/(this.aus*.35),folge=1/(this.aus*.07*this.k);let sum=0;
    for(let i=0;i<aus.length;i++){
      let z=0,t=traeg;
      if(this.art==='wiedergabe')z=1;
      else if(this.art==='vor'){z=30;t=traegSpul}
      else if(this.art==='zurueck'){z=-30;t=traegSpul}
      if(this.art==='hand'){z=Math.max(-40,Math.min(40,(this.ziel-this.p)*folge));t=1/(this.aus*.012)}
      this.v+=(z-this.v)*t;
      if(this.art==='halt'&&Math.abs(this.v)<.002)this.v=0;
      const alt=this.p,neu=alt+this.v*this.k;this.p=this.grenze(neu);
      if(neu!==this.p){this.v=0;if((neu>0&&this.art!=='zurueck'||neu<=0&&this.art==='zurueck')&&this.art!=='hand')this.art='halt'}
      const s=Math.abs(this.v),n=Math.min(8,Math.max(1,Math.round(s)));let x=0;
      for(let j=0;j<n;j++)x+=this.wert(this.grenze(alt+(this.p-alt)*j/n));
      x*=this.f*Math.min(1,s*4)/n*(s>3?Math.max(.3,3/s):1); // beim Spulen leiser
      aus[i]=x;sum+=x*x;
    }
    this.pegel=Math.sqrt(sum/aus.length);
  }
}
// Bandwickel: gleiche Bandmenge, nur anders verteilt. Der Winkel folgt genau aus der Bandstelle.
class Spulen{
  constructor(dauer){this.D=Math.max(dauer,.001);this.min=128;this.max=292;this.tempo=2*Math.PI*this.max/4.5;this.b=(this.max**2-this.min**2)/(this.tempo*this.D)}
  weg(t){return Math.min(this.D,Math.max(0,t))*this.tempo}
  radiusLinks(t){return Math.sqrt(this.max**2-this.b*this.weg(t))}
  radiusRechts(t){return Math.sqrt(this.min**2+this.b*this.weg(t))}
  winkel(s,t){return s==='links'?2*(this.max-this.radiusLinks(t))/this.b:2*(this.radiusRechts(t)-this.min)/this.b}
  zeit(s,w){
    const voll=this.winkel(s,this.D);w=Math.min(voll,Math.max(0,w));
    const r=s==='links'?this.max-w*this.b/2:this.min+w*this.b/2;
    const weg=s==='links'?(this.max**2-r*r)/this.b:(r*r-this.min**2)/this.b;
    return Math.min(this.D,Math.max(0,weg/this.tempo));
  }
  drehe(s,t,w){return this.zeit(s,this.winkel(s,t)+w)}
}
// Liest das eigene Bandformat (IMA-ADPCM, siehe werkzeug/tonband.py) ohne Hilfe des Browsers. In Häppchen, damit nichts ruckelt.
const SCHRITTE=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
const STUFEN=Int32Array.from(SCHRITTE);
function liesBlock(b,o,block,aus,z){
  let p=(b[o]|b[o+1]<<8)<<16>>16,ix=Math.min(88,b[o+2]);const n=aus.length;aus[z++]=p;
  for(let i=8;i<block*2&&z<n;i++){
    const c=b[o+(i>>1)]>>(i&1?4:0)&15,d=(2*(c&7)+1)*STUFEN[ix]>>3;
    p+=c&8?-d:d;p=p>32767?32767:p<-32768?-32768:p;ix+=c&4?((c&3)+1)*2:-1;ix=ix<0?0:ix>88?88:ix;aus[z++]=p;
  }
}
// Kurz Luft holen. Nicht mit setTimeout: Das bremst Safari auf bis zu eine Sekunde je Pause.
const luft=()=>new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=()=>{c.port1.close();r()};c.port2.postMessage(0)});
async function entpacke(b){
  const v=new DataView(b.buffer,b.byteOffset,b.length);
  if(b.length<12||v.getUint32(0)!==0x54423100)throw Error('format');
  const n=v.getUint32(4,true),block=v.getUint32(8,true),je=(block-4)*2+1,m=Math.ceil(n/je);
  if(block<8||b.length!==12+m*block)throw Error('format');
  const aus=new Int16Array(n);
  for(let k=0;k<m;k++){liesBlock(b,12+k*block,block,aus,k*je);if(k%300===299)await luft()}
  return aus;
}
function zaehler(n){n=Number.isFinite(n)?Math.floor(n):0;return String(((n%10000)+10000)%10000).padStart(4,'0')}
function zeitText(t){t=Number.isFinite(t)&&t>0?Math.floor(t):0;return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')}

if(typeof registerProcessor==='function')registerProcessor('bandlauf',class extends AudioWorkletProcessor{
  constructor(){super();this.n=0;this.port.onmessage=e=>{const m=e.data;if(m.daten)this.b=new Bandlauf(m.daten,m.rate,sampleRate);else if(this.b)this.b[m.tu](m.wert)}}
  process(_,aus){const b=this.b;if(b){b.fuelle(aus[0][0]);if(++this.n%8===0)this.port.postMessage({zeit:b.zeit,v:b.v,art:b.art,pegel:b.pegel})}return true}
});
