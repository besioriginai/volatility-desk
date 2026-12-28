'use strict';
// Backtest of the breakout rules, using the same functions as index.html.
// Usage: node backtest/run.js <dir with list.json and data/*.json from fetch.js>
const fs=require('fs'),path=require('path'),dir=process.argv[2];
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const src=html.slice(html.indexOf('// backtest:start'),html.indexOf('// backtest:end'));
const{setupScore,RULE,quant,mean}=new Function(`
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
function quant(a,q){if(!a.length)return null;const s=[...a].sort((x,y)=>x-y),i=(s.length-1)*q,f=Math.floor(i);return s[f]+(s[Math.min(f+1,s.length-1)]-s[f])*(i-f)}
const dayStart=t=>Math.floor(t/864e5)*864e5,DAY=864e5,HALF=18e5,median=a=>quant(a,.5);${src};return{setupScore,RULE,quant,mean}`)();
const DAY=864e5,COST={taker:.00045,slip:.0005,fundingDay:.0003},MINVOL=1e6;
const list=JSON.parse(fs.readFileSync(path.join(dir,'list.json')));
function days(k){const m=new Map();for(const c of k){const t=Math.floor(c[0]/DAY)*DAY,d=m.get(t);if(!d)m.set(t,[t,c[1],c[2],c[3],c[4],c[5],1]);else{d[2]=Math.max(d[2],c[2]);d[3]=Math.min(d[3],c[3]);d[4]=c[4];d[5]+=c[5];d[6]++}}return[...m.values()]}
// Enter at the next day's open, then walk the 4h candles. If one candle touches both, the stop counts.
function trade(k,from,adr,stopF,target){
  const entry=k[from][1],dist=stopF*adr,stop=entry-dist,tp=entry+target*dist,end=k[from][0]+RULE.days*DAY;let i=from,exit=null,why='open',both=false;
  if(dist<=0||stop<=0)return null;
  for(;i<k.length&&k[i][0]<end;i++){const[,o,h,l]=k[i];
    if(l<=stop){exit=Math.min(o,stop);why='stop';both=h>=tp;break}
    if(h>=tp){exit=Math.max(o,tp);why='target';break}}
  if(exit==null){if(i>=k.length&&k.at(-1)[0]+DAY/6<end&&!k.gone)return{unfinished:true,until:Infinity};i=Math.min(i,k.length)-1;exit=k[i][4];why='time'}
  const held=(k[i][0]+DAY/6-k[from][0])/DAY,cost=(entry+exit)*(COST.taker+COST.slip)+entry*COST.fundingDay*held;
  return{r:(exit-entry-cost)/dist,gross:(exit-entry)/dist,why,both,held,until:k[i][0]};
}
const out={};const add=(key,x)=>(out[key]??=[]).push(x);let coins=0,del=0,first=Infinity,last=0,coinDays=0;
const STOPS=[.25,.5,1];
for(const c of list){
  const f=path.join(dir,'data',c.coin.replace(/[^\w]/g,'_')+'.json');if(!fs.existsSync(f))continue;
  const k=JSON.parse(fs.readFileSync(f));k.gone=c.del;const d=days(k);if(d.length<90)continue;
  const at=new Map(k.map((x,i)=>[x[0],i]));coins++;if(c.del)del++;
  const busy={},grp=c.dex?'builder':'core';
  for(let i=86;i<d.length-1;i++){
    if(d[i][6]!==6||d[i+1][0]!==d[i][0]+DAY)continue;
    const done=d.slice(Math.max(0,i-120),i),s=setupScore(done,d[i][4],d[i][5]*d[i][4]);
    if(!s.complete||s.avgVol<MINVOL)continue;
    const from=at.get(d[i+1][0]);if(from==null)continue;
    coinDays++;first=Math.min(first,d[i][0]);last=Math.max(last,d[i][0]);
    const adr=mean(d.slice(i-4,i+1).map(x=>x[2]-x[3]));
    for(const st of STOPS){const key=`${st}|${s.score}`;if((busy[key]??0)>=d[i+1][0])continue;
      const t=trade(k,from,adr,st,RULE.target);if(!t)continue;busy[key]=t.until;if(t.unfinished){add('unfinished|'+key,1);continue}
      add(key,{...t,t:d[i][0],coin:c.coin,grp,ok:s.ok.map(Number).join('')})}
  }
}
let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
function stats(a){ // range: resample whole weeks, because breakouts bunch on the same days
  if(!a?.length)return{n:0};const wk=new Map();for(const x of a){const w=Math.floor(x.t/DAY/7);wk.has(w)?wk.get(w).push(x.r):wk.set(w,[x.r])}
  const g=[...wk.values()],b=[];for(let j=0;j<2000;j++){let s=0,n=0;for(let q=0;q<g.length;q++){const w=g[Math.floor(rnd()*g.length)];for(const r of w){s+=r;n++}}b.push(s/n)}
  const f=x=>+x.toFixed(3);return{n:a.length,weeks:g.length,win:f(a.filter(x=>x.r>0).length/a.length),avg:f(mean(a.map(x=>x.r))),gross:f(mean(a.map(x=>x.gross))),lo:f(quant(b,.025)),hi:f(quant(b,.975)),total:f(a.reduce((s,x)=>s+x.r,0)),held:f(mean(a.map(x=>x.held))),target:a.filter(x=>x.why==='target').length,stop:a.filter(x=>x.why==='stop').length,time:a.filter(x=>x.why==='time').length,both:a.filter(x=>x.both).length};
}
const main=out['0.5|3']||[],mid=(first+last)/2;
const res={made:new Date().toISOString().slice(0,10),from:new Date(first).toISOString().slice(0,10),to:new Date(last).toISOString().slice(0,10),coins,delisted:del,coinDays,rule:RULE,cost:COST,minVol:MINVOL,
  score:[3,2,1,0].map(s=>({score:s,...stats(out['0.5|'+s])})),stops:STOPS.map(s=>({stop:s,ready:stats(out[s+'|3']),none:stats(out[s+'|0'])})),
  halves:[stats(main.filter(x=>x.t<mid)),stats(main.filter(x=>x.t>=mid))],split:new Date(mid).toISOString().slice(0,10),groups:{core:stats(main.filter(x=>x.grp==='core')),builder:stats(main.filter(x=>x.grp==='builder'))},unfinished:out['unfinished|0.5|3']?.length||0};
fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(res));fs.writeFileSync(path.join(dir,'trades.json'),JSON.stringify(main));
console.log(JSON.stringify(res,null,1));
