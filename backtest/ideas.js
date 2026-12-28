'use strict';
// Twelve follow-up ideas, listed before any was run. Early half = where an idea is judged first, late half = the check.
// Usage: node backtest/ideas.js <dir with list.json and data/*.json from fetch.js>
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

const H4=DAY/6,MAXBARS=RULE.days*6;
// One trade from candle index `from`. s: 1 long, -1 short. Any candle touching both levels counts as a stop.
function walk(k,from,adr,{s=1,stopF=.5,target=3,trail=0,entry=k[from][1],starter=false,fillBar=false}={}){
  const dist=stopF*adr;if(!(dist>0)||entry<=dist)return null;
  let stop=entry-s*dist,best=entry,added=false,i=from,exit=null,add=entry+s*dist;const tp=target?entry+s*target*dist:null,end=Math.min(k.length,from+MAXBARS);
  for(;i<end;i++){const[,o,h,l]=k[i],bad=s>0?l:h,good=s>0?h:l,first=fillBar&&i===from;
    if(s*(bad-stop)<=0){exit=first?stop:s>0?Math.min(o,stop):Math.max(o,stop);break}
    if(first)continue; // a limit fill: the good side of that candle may have come before the fill
    if(starter&&!added&&s*(good-add)>=0){added=true;add=s>0?Math.max(o,add):Math.min(o,add);stop=entry;
      if(s*(k[i][4]-stop)<=0){exit=stop;break}}
    if(tp!=null&&s*(good-tp)>=0){exit=s>0?Math.max(o,tp):Math.min(o,tp);break}
    if(trail){best=s>0?Math.max(best,h):Math.min(best,l);const t=best-s*trail*adr;if(s*(t-stop)>0)stop=t}
  }
  if(exit==null){if(end<from+MAXBARS&&!k.gone)return{open:true,until:Infinity};i=end-1;exit=k[i][4]}
  const days=(i-from+1)/6,leg=(p,w)=>w*(s*(exit-p)-(p+exit)*(COST.taker+COST.slip)-(s>0?p*COST.fundingDay*days:0))/dist;
  return{r:starter?leg(entry,1/3)+(added?leg(add,2/3):0):leg(entry,1),until:k[i][0],i,exit};
}
const T={},put=(n,x)=>(T[n]??=[]).push(x);const coins=[];
for(const c of list){const f=path.join(dir,'data',c.coin.replace(/[^\w]/g,'_')+'.json');if(!fs.existsSync(f))continue;const k=JSON.parse(fs.readFileSync(f));k.gone=c.del;const d=days(k);if(d.length>=90)coins.push({c,k,d,at:new Map(k.map((x,i)=>[x[0],i]))})}
const btc=coins.find(x=>x.c.coin==='BTC').d,up=new Map();btc.forEach((x,i)=>{if(i>=49)up.set(x[0],x[4]>mean(btc.slice(i-49,i+1).map(y=>y[4])))});
const market=new Map();let first=Infinity,last=0;
for(const{c,k,d,at}of coins){const busy={};
  const take=(name,t,day,x,extra)=>{if(!x)return;busy[name]=x.until;if(!x.open)put(name,{r:x.r,t:day,coin:c.coin,...extra})};
  const free=(name,start)=>!((busy[name]??0)>start);
  for(let i=86;i<d.length-1;i++){
    if(d[i][6]!==6||d[i+1][0]!==d[i][0]+DAY)continue;
    const done=d.slice(Math.max(0,i-120),i),q=setupScore(done,d[i][4],d[i][5]*d[i][4]);if(!q.complete||q.avgVol<MINVOL)continue;
    const from=at.get(d[i+1][0]);if(from==null)continue;const day=d[i][0],start=d[i+1][0];first=Math.min(first,day);last=Math.max(last,day);
    const adr=mean(d.slice(i-4,i+1).map(x=>x[2]-x[3])),[sq,vol,brk]=q.ok,low=d[i][4]<Math.min(...done.slice(-30).map(x=>x[3])),bull=up.get(day);
    const go=(name,opt,extra)=>{if(free(name,start))take(name,start,day,walk(k,from,adr,opt),extra)};
    const plain=walk(k,from,adr);if(plain&&!plain.open&&q.score<3){(market.get(day)??market.set(day,[]).get(day)).push(plain.r)}
    if(q.score===0){go('0 no-rule long',{});go('0 no-rule short',{s:-1});go(bull?'0 no-rule long, BTC up':'0 no-rule long, BTC down',{})}
    if(q.score===3){
      go('base',{});go(bull?'1 BTC above 50d':'1x BTC below 50d',{});
      go('4 trail, 0.5 stop',{target:0,trail:1.5});go('5 trail, 1.0 stop',{target:0,trail:1.5,stopF:1});go('5b fixed 3R, 1.0 stop',{stopF:1});go('6 target 5R',{target:5});go('9 starter third',{starter:true});
      if(free('8 pullback',start))for(let j=from;j<Math.min(k.length,from+18);j++)if(k[j][3]<=q.high){const e=Math.min(k[j][1],q.high);take('8 pullback',start,day,walk(k,j,adr,{entry:e,fillBar:true}));break}
      if(free('7 second try',start)){const a=walk(k,from,adr);if(a&&!a.open&&a.r<0)for(let j=i+1;j<Math.min(d.length-1,i+6);j++)if(d[j][0]+DAY>k[a.i][0]&&d[j][4]>q.high){const m=at.get(d[j+1][0]);if(m!=null&&d[j+1][0]===d[j][0]+DAY)take('7 second try',start,day,walk(k,m,mean(d.slice(j-4,j+1).map(x=>x[2]-x[3]))));break}}
    }
    if(sq&&vol&&low){go('2 short mirror',{s:-1});if(!bull)go('3 short mirror, BTC below 50d',{s:-1})}
    if(sq&&brk)go('10 squeeze + break, any volume',{});
    if(vol&&brk)go('11 volume + break, no squeeze needed',{});
    if(brk)go('12 break only',{});
  }
}
const mid=(first+last)/2;let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
function st(a){if(!a.length)return{n:0};const wk=new Map();for(const x of a){const w=Math.floor(x.t/DAY/7);wk.has(w)?wk.get(w).push(x.r):wk.set(w,[x.r])}const g=[...wk.values()],b=[];
  for(let j=0;j<3000;j++){let s=0,n=0;for(let z=0;z<g.length;z++)for(const r of g[Math.floor(rnd()*g.length)]){s+=r;n++}b.push(s/n)}
  const f=x=>+x.toFixed(2);return{n:a.length,win:f(a.filter(x=>x.r>0).length/a.length),avg:f(mean(a.map(x=>x.r))),lo:f(quant(b,.025)),hi:f(quant(b,.975))}}
const res={split:new Date(mid).toISOString().slice(0,10),ideas:{},paired:{}};
for(const n of Object.keys(T).sort((a,b)=>(parseFloat(a)||0)-(parseFloat(b)||0)))res.ideas[n]={all:st(T[n]),early:st(T[n].filter(x=>x.t<mid)),late:st(T[n].filter(x=>x.t>=mid))};
const key=x=>x.coin+x.t,base=new Map(T.base.map(x=>[key(x),x.r]));
const pair=(n,m=base)=>{const a=T[n].filter(x=>m.has(key(x))).map(x=>({t:x.t,r:x.r-m.get(key(x))}));res.paired[n]={all:st(a),early:st(a.filter(x=>x.t<mid)),late:st(a.filter(x=>x.t>=mid))}};
for(const n of['4 trail, 0.5 stop','6 target 5R','9 starter third','8 pullback'])pair(n);
pair('5 trail, 1.0 stop',new Map(T['5b fixed 3R, 1.0 stop'].map(x=>[key(x),x.r])));
const ex=T.base.filter(x=>market.has(x.t)).map(x=>({t:x.t,r:x.r-mean(market.get(x.t))}));res.paired['base minus same-day market']={all:st(ex),early:st(ex.filter(x=>x.t<mid)),late:st(ex.filter(x=>x.t>=mid))};
const skipped=T.base.filter(x=>!T['8 pullback'].some(y=>key(y)===key(x)));res.missedByPullback=st(skipped);
const tot={};for(const x of T.base)tot[x.coin]=(tot[x.coin]||0)+x.r;const srt=[...T.base].sort((a,b)=>b.r-a.r);
const wkT={};for(const x of T.base){const w=new Date(Math.floor(x.t/DAY/7)*7*DAY).toISOString().slice(0,10);wkT[w]=(wkT[w]||0)+x.r}res.topWeeks=Object.entries(wkT).sort((a,b)=>b[1]-a[1]).slice(0,4);res.total=+T.base.reduce((a,x)=>a+x.r,0).toFixed(1);
fs.writeFileSync(path.join(dir,'ideas.json'),JSON.stringify(res,null,1));
const p=x=>x.n?`${String(x.n).padStart(6)} ${(x.win*100).toFixed(0)}% ${x.avg.toFixed(2)} [${x.lo.toFixed(2)},${x.hi.toFixed(2)}]`:'     0';
for(const g of['ideas','paired']){console.log('\n'+g);for(const[n,v]of Object.entries(res[g]))console.log(n.padEnd(38),p(v.all),'| early',p(v.early),'| late',p(v.late))}
console.log(res.split,res.topWeeks,res.total,'missed by pullback',p(res.missedByPullback));
