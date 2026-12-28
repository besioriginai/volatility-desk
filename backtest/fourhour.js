'use strict';
// The three breakout rules judged on 4h candles, two ways, against the daily version.
// Usage: node backtest/fourhour.js <dir with list.json and data/>
const fs=require('fs'),path=require('path'),dir=process.argv[2],DAY=864e5,H4=DAY/6,SIDE=.00095,FUND=.0003;
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const V={ // n = candles per unit: band, squeeze needed, freshness, volume window and its average, high
  daily:{bar:6,band:20,sq:60,fresh:5,vw:1,va:20,high:30},
  count:{bar:1,band:20,sq:60,fresh:5,vw:1,va:20,high:30},
  calendar:{bar:1,band:120,sq:360,fresh:30,vw:6,va:120,high:180}};
const RUNS=[['Daily candles','daily',{}],['4h, same number of candles','count',{}],['4h, same number of candles, 1.0 ADR stop','count',{mult:1}],['4h, same number of candles, small stop','count',{barStop:true}],['4h, same number of days','calendar',{}],['4h, same number of days, 1.0 ADR stop','calendar',{mult:1}]];
const START=Date.UTC(2024,11,11),END=Date.UTC(2026,11,27),MID=Date.UTC(2025,11,18);
function bars(k,n){if(n===1)return k.map((c,i)=>[...c,i,1]);const o=[];for(let i=0;i<k.length;i++){const c=k[i],t=Math.floor(c[0]/DAY)*DAY,b=o.at(-1);if(!b||b[0]!==t)o.push([t,c[1],c[2],c[3],c[4],c[5],i,1]);else{b[2]=Math.max(b[2],c[2]);b[3]=Math.min(b[3],c[3]);b[4]=c[4];b[5]+=c[5];b[7]++}}return o}
function walk(k,from,dist,maxBars,opt){const e=k[from][1],stop=e-dist,tp=e+3*dist,end=Math.min(k.length,from+maxBars);if(!(dist>0)||stop<=0)return null;let i=from,x=null,both=false,alt=null;
  for(;i<end;i++){const[,o,h,l]=k[i];if(l<=stop){x=Math.min(o,stop);both=h>=tp&&o>stop;if(both)alt=tp;break}if(h>=tp){x=Math.max(o,tp);break}}
  if(x==null){if(end<from+maxBars&&!k.gone)return{open:true,until:Infinity};i=end-1;x=k[i][4]}
  const R=x=>(x-e-(x+e)*SIDE-e*FUND*(i-from+1)/6)/dist;return{r:R(x),best:R(alt??x),gross:(x-e)/dist,both,until:k[i][0],held:(i-from+1)/6,size:dist/e}}
const out={},mk={},put=(o,k,x)=>(o[k]??=[]).push(x);
for(const c of JSON.parse(fs.readFileSync(path.join(dir,'list.json')))){
  const f=path.join(dir,'data',c.coin.replace(/[^\w]/g,'_')+'.json');if(!fs.existsSync(f))continue;const k=JSON.parse(fs.readFileSync(f));k.gone=c.del;const D=bars(k,6);if(D.length<90)continue;
  const dn=new Map(D.map((d,i)=>[d[0],i]));
  for(const vn of Object.keys(V)){const v=V[vn],b=bars(k,v.bar),n=b.length,cl=b.map(x=>x[4]),usd=b.map(x=>x[5]*x[4]);
    const w=new Array(n).fill(null);let s=0,q=0;for(let i=0;i<n;i++){s+=cl[i];q+=cl[i]**2;if(i>=v.band){s-=cl[i-v.band];q-=cl[i-v.band]**2}if(i>=v.band-1){const m=s/v.band;w[i]=4*Math.sqrt(Math.max(0,q/v.band-m*m))/m}}
    const tight=w.map((x,j)=>{if(x==null||j-v.sq<v.band-1)return false;for(let z=j-v.sq;z<j;z++)if(!(w[z]>x))return false;return true});
    const cum=[0];for(const u of usd)cum.push(cum.at(-1)+u);const sum=(a,z)=>cum[z]-cum[a],len=v.bar*H4,busy={};
    for(let i=v.band+v.sq+v.fresh;i<n-1;i++){const t=b[i][0]+len;if(b[i][7]!==v.bar||b[i+1][0]!==t||t<START||t>END)continue;
      const today=dn.get(Math.floor(t/DAY)*DAY);if(today==null||today<21)continue;
      const avgDay=sum(i-20*6/v.bar<0?0:i-20*6/v.bar,i)/20;if(avgDay<1e6)continue;
      let fresh=false;for(let j=i-v.fresh;j<i;j++)if(tight[j]){fresh=true;break}
      const va=v.vw===1?mean(usd.slice(i-v.va,i)):sum(i-v.vw+1-v.va,i-v.vw+1)/20,vol=sum(i-v.vw+1,i+1)>=1.5*va;
      let hi=0;for(let j=i-v.high;j<i;j++)hi=Math.max(hi,b[j][2]);const ready=fresh&&vol&&cl[i]>hi,none=!fresh&&!vol&&cl[i]<=hi;
      if(!ready&&!none)continue;
      const from=b[i+1][6],adr=mean(D.slice(today-5,today).map(x=>x[2]-x[3])),small=mean(b.slice(i-4,i+1).map(x=>x[2]-x[3]));
      for(const[name,rv,o]of RUNS){if(rv!==vn)continue;const key=name+(ready?'':'|none');if((busy[key]??0)>=t)continue;
        const x=walk(k,from,o.barStop?.5*small:(o.mult??.5)*adr,o.barStop?20:120);if(!x)continue;busy[key]=x.until;if(!x.open)put(out,key,{...x,t,coin:c.coin,grp:c.dex?'builder':'core'})}
    }}
}
let seed=3;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
function st(a,key='r'){if(!a?.length)return{n:0};const wk={};for(const x of a)(wk[Math.floor(x.t/DAY/7)]??=[]).push(x[key]);const g=Object.values(wk),z=[];for(let j=0;j<2000;j++){let s=0,n=0;for(let q=0;q<g.length;q++)for(const r of g[Math.floor(rnd()*g.length)]){s+=r;n++}z.push(s/n)}z.sort((x,y)=>x-y);const top=g.map(x=>x.reduce((p,q)=>p+q,0)).sort((x,y)=>y-x),f=x=>+x.toFixed(2);
  return{n:a.length,win:f(a.filter(x=>x.r>0).length/a.length),avg:f(mean(a.map(x=>x[key]))),lo:f(z[50]),hi:f(z[1950]),total:f(top.reduce((p,q)=>p+q,0)),top4:f(top.slice(0,4).reduce((p,q)=>p+q,0)),weeks:g.length}}
const res={};for(const[n]of RUNS){const a=out[n]||[];res[n]={all:st(a),older:st(a.filter(x=>x.t<MID)),newer:st(a.filter(x=>x.t>=MID)),gross:st(a,'gross').avg,stopPct:+(100*mean(a.map(x=>x.size))).toFixed(2),held:+mean(a.map(x=>x.held)).toFixed(2),both:a.filter(x=>x.both).length,ifTargetFirst:st(a,'best'),none:st(out[n+'|none'])}}
fs.writeFileSync(path.join(dir,'fourhour.json'),JSON.stringify(res,null,1));for(const[n,x]of Object.entries(res))console.log(n,'\n ',JSON.stringify(x));
const k2=new Set((out['Daily candles']||[]).map(x=>x.coin+Math.floor(x.t/DAY)));for(const n of['4h, same number of days','4h, same number of candles'])console.log(n,'within a day of a daily signal',out[n].filter(x=>[-1,0,1].some(j=>k2.has(x.coin+(Math.floor(x.t/DAY)+j)))).length);
fs.writeFileSync(path.join(dir,'fourhour-trades.json'),JSON.stringify({cal:out['4h, same number of days'],daily:out['Daily candles']}));
