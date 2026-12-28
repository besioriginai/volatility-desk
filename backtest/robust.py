# independent check of the calendar version, plus neighbours, costs, and same-time market control
# Run inside the data folder, after fourhour.js
import json,re,numpy as np
from numpy.lib.stride_tricks import sliding_window_view as sw
D=86400000;H=D//6;S=1733875200000;E=1798329600000;MID=1766016000000
rng=np.random.default_rng(1);data=[]
for c in json.load(open('list.json')):
    try:k=json.load(open('data/'+re.sub(r'[^A-Za-z0-9_]','_',c['coin'])+'.json'))
    except FileNotFoundError:continue
    if len(k)<540:continue
    a=np.array(k,float);t=a[:,0].astype(np.int64);n=len(a);cl=a[:,4];u=cl*a[:,5]
    w=np.full(n,np.nan);x=sw(cl,120);w[119:]=4*x.std(1)/x.mean(1)
    cu=np.r_[0,np.cumsum(u)];day=t//D
    ud,ix=np.unique(day,return_index=True)
    if len(ud)<90:continue
    en=np.r_[ix[1:],n];rg=np.array([a[i:j,2].max()-a[i:j,3].min() for i,j in zip(ix,en)])
    r5=np.full(len(ud),np.nan);r5[5:]=[rg[i-5:i].mean() for i in range(5,len(ud))]
    pos=np.searchsorted(ud,(t+H)//D);pos=np.minimum(pos,len(ud)-1);ok=ud[pos]==(t+H)//D
    adr=np.where(ok,r5[pos],np.nan)
    def rollmin(q,w=w,n=n):
        m=np.full(n,np.nan)
        if n>119+q:m[119+q:]=sw(w[119:],q)[:n-119-q].min(1)
        return m
    data.append(dict(c=c,a=a,t=t,n=n,cl=cl,w=w,cu=cu,adr=adr,rm=rollmin))
def trade(a,s,d,cost,dele,tg=3):
    e=a[s,1];z=min(s+120,len(a));L=a[s:z,3]<=e-d;G=a[s:z,2]>=e+tg*d
    i=L.argmax() if L.any() else 10**9;j=G.argmax() if G.any() else 10**9
    if i==j==10**9:
        if z<s+120 and not dele:return None
        q=z-1;x=a[q,4]
    elif i<=j:q=s+i;x=min(a[q,1],e-d)
    else:q=s+j;x=max(a[q,1],e+tg*d)
    return (x-e-(x+e)*cost-e*.0003*(q-s+1)/6)/d,a[q,0]
def run(sq=360,rv=1.5,hi=180,st=.5,cost=.00095,delay=1,keep=False):
    out=[]
    for o in data:
        a,t,n,cl,cu=o['a'],o['t'],o['n'],o['cl'],o['cu']
        tight=o['w']<o['rm'](sq);ct=np.r_[0,np.cumsum(tight)]
        i=np.arange(max(120+sq+30,130),n-delay)
        if not len(i):continue
        hh=np.full(n,np.nan);hh[hi:]=sw(a[:,2],hi)[:n-hi].max(1)
        av=(cu[i]-cu[i-120])/20;v6=cu[i+1]-cu[i-5];va=(cu[i-5]-cu[i-125])/20
        m=(t[i]+H>=S)&(t[i]+H<=E)&(t[i+1]==t[i]+H)&(av>=1e6)&(ct[i]-ct[i-30]>0)&(v6>=rv*va)&(cl[i]>hh[i])&~np.isnan(o['adr'][i])
        free=0
        for j in i[m]:
            if t[j]+H<=free:continue
            r=trade(a,j+delay,st*o['adr'][j],cost,o['c']['del'])
            if r is None:free=9e18;continue
            free=r[1];out.append((t[j]+H,r[0],o['c']['coin'],o['c']['dex']!=''))
    return out
def ci(x):
    wk={}
    for q in x:wk.setdefault(q[0]//D//7,[]).append(q[1])
    s=np.array([sum(v) for v in wk.values()]);c=np.array([len(v) for v in wk.values()]);b=rng.integers(0,len(s),(3000,len(s)));z=s[b].sum(1)/c[b].sum(1)
    return f"{len(x):4d} win {np.mean([q[1]>0 for q in x])*100:.0f}% avg {np.mean([q[1] for q in x]):+.2f} [{np.quantile(z,.025):+.2f},{np.quantile(z,.975):+.2f}]"
B=run();print('independent base',ci(B));print(' older',ci([q for q in B if q[0]<MID]),'newer',ci([q for q in B if q[0]>=MID]));print(' core',ci([q for q in B if not q[3]]),'builder',ci([q for q in B if q[3]]))
for nm,kw in dict(squeeze50=dict(sq=300),squeeze70=dict(sq=420),vol125=dict(rv=1.25),vol2=dict(rv=2),high20=dict(hi=120),high40=dict(hi=240),stop35=dict(st=.35),stop75=dict(st=.75),slip_x3=dict(cost=.00195),enter_4h_late=dict(delay=2),enter_12h_late=dict(delay=4)).items():print(nm.ljust(15),ci(run(**kw)))
# same-time control: every other liquid coin bought at the same moment, stop by its own ADR
diff=[];by={}
for ts,r,coin,_ in B:
    if ts not in by:
        v=[]
        for o in data:
            j=np.searchsorted(o['t'],ts)
            if j<130 or j>=o['n'] or o['t'][j]!=ts or (o['cu'][j]-o['cu'][j-120])/20<1e6 or np.isnan(o['adr'][j-1]):continue
            q=trade(o['a'],j,.5*o['adr'][j-1],.00095,o['c']['del'])
            if q:v.append((o['c']['coin'],q[0]))
        by[ts]=v
    m=[x for c,x in by[ts] if c!=coin]
    if m:diff.append((ts,r-np.mean(m)))
print('minus same-time market',ci(diff),'market itself',round(np.mean([q[1] for q in B])-np.mean([d[1] for d in diff]),2))
dl=json.load(open('fourhour-trades.json'))['daily'];ds={(x['coin'],x['t']//D+j) for x in dl for j in(-1,0,1)}
A=[q for q in B if (q[2],q[0]//D) in ds];N=[q for q in B if (q[2],q[0]//D) not in ds];print('also daily',ci(A),'| 4h only',ci(N))
cs={(q[2],q[0]//D+j) for q in B for j in(-1,0,1)};print('daily with 4h',ci([(x['t'],x['r']) for x in dl if (x['coin'],x['t']//D) in cs]),'| daily without',ci([(x['t'],x['r']) for x in dl if (x['coin'],x['t']//D) not in cs]))
s=sorted([sum(q[1] for q in B if q[0]//D//7==w) for w in {q[0]//D//7 for q in B}],reverse=True);print('total',round(sum(s),1),'top4',round(sum(s[:4]),1),'weeks',len(s))
