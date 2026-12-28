// Downloads up to 5000 4h candles for every perp, delisted ones included. Resumable.
const fs=require('fs');fs.mkdirSync('data',{recursive:true});const {execFile}=require('child_process');
const post=b=>new Promise((ok,no)=>execFile('curl',['-sS','-m','60','-w','\n%{http_code}','-XPOST','https://api.hyperliquid.xyz/info','-H','content-type: application/json','-d',JSON.stringify(b)],{maxBuffer:1e8},(e,o)=>{if(e)return no(e);const i=o.lastIndexOf('\n');if(o.slice(i+1)!=='200')return no(new Error(o.slice(i+1)));ok(JSON.parse(o.slice(0,i)))}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const retry=async b=>{for(let k=0;;k++)try{return await post(b)}catch(e){if(k>12)throw e;await sleep(12000)}};
(async()=>{const dexs=(await retry({type:'perpDexs'})).map(d=>d?d.name:'');const list=[];
for(const d of dexs){const[m,c]=await retry(d?{type:'metaAndAssetCtxs',dex:d}:{type:'metaAndAssetCtxs'});m.universe.forEach((u,i)=>list.push({coin:u.name,dex:d,del:!!u.isDelisted,vol:c[i]?+c[i].dayNtlVlm:0}))}
fs.writeFileSync('list.json',JSON.stringify(list));
// core first, then builder markets
list.sort((a,b)=>(a.dex!=='')-(b.dex!=='')||b.vol-a.vol);let n=0;
const end=Math.floor(Date.now()/864e5)*864e5-1;
for(const x of list){n++;const f='data/'+x.coin.replace(/[^\w]/g,'_')+'.json';if(fs.existsSync(f))continue;
 if(x.dex&&x.vol<2e5)continue;
 const t=Date.now();const k=await retry({type:'candleSnapshot',req:{coin:x.coin,interval:'4h',startTime:end+1-833*864e5,endTime:end}});
 fs.writeFileSync(f,JSON.stringify((k||[]).map(c=>[c.t,+c.o,+c.h,+c.l,+c.c,+c.v])));
 console.log(n,list.length,x.coin,x.del,(k||[]).length);
 const w=20+Math.ceil((k||[]).length/60);await sleep(Math.max(0,w/1000*6e4-(Date.now()-t)));}
console.log('DONE')})().catch(e=>{console.log('FAIL',e.message)});
