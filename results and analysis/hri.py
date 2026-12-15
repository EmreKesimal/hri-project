"""Run python hri.py from the folder with the three CSV exports or their parent.
Requires pandas, numpy, scipy and matplotlib. JSON duplicates the exports.
"""
import pandas as pd, numpy as np, matplotlib.pyplot as plt
from scipy import stats
from pathlib import Path
def read(name):
    return pd.read_csv(next(p for d in [Path('.'),Path('upload')] for p in d.glob(name+'*.csv')))
s,r,e=map(read,['sessions','responses','events'])
s=s.rename(columns={'participant_id':'id'})
for f in [e,r]: f['id']=f.session_id.map(s.set_index('session_id').id)
import json
for path in list(Path('.').glob('study-export*.json'))+list(Path('upload').glob('study-export*.json')):
    j=json.loads(path.read_text())
    print('JSON counts', [len(j[k]) for k in ['sessions','events','responses']])
    assert set(s.session_id)=={v['session_id'] for v in j['sessions']}
assert s.id.is_unique and s.status.eq('completed').all()
P=s.set_index('id').join(r.query("kind=='background'").set_index('id')[['age','gender','gaming','robotExperience']])
B=r.query("kind=='batch_rating'").copy()
R=r.query("kind=='robot_rating'").copy()
R['competence']=R.filter(regex='^rosas_').mean(axis=1)
K=['id','batch','packageId']
def ev(t):return e[e.type==t]
x=ev('package_presented')[K+['index','robot','targetIndex','policy']].merge(
 e[((e.type=='placement')&(e.attempt==1))|(e.type=='package_timeout')][K+['correct','rtMs','type']],on=K,validate='1:1')
assert len(x)==len(ev('package_presented'))
x['fail']=100*(x.correct!=True)
x['trigger']=x.set_index(K).index.isin(ev('robot_response_triggered').set_index(K).index)
P['practice']=x.query('batch==0').groupby('id').fail.sum()/100
x=x.query('batch>0').merge(ev('batch_start')[['id','batch','rule']],on=['id','batch'],validate='m:1').sort_values(['id','batch','index'])
x['pos']=x.targetIndex+1
assert x.groupby('id').size().eq(48).all()
assert set(map(tuple,x[x.trigger][K[:2]].values))==set(map(tuple,B[K[:2]].values))
print('Unrated',x.groupby(K[:2]).fail.sum().loc[lambda v:v==0].size)
metrics=['fail','rtMs']
P=P.join(x.groupby('id')[metrics].mean())
P['emb']=B.groupby('id').embarrassment.mean()
def wide(f,col):return f.pivot_table(index='id',columns='robot',values=col)
W=wide(B,'embarrassment')
P['gap']=W.A-W.B
print(P[['bystander','gender','practice','fail','rtMs','emb','gap']].round(2))
for g in ['gender','bystander','gaming','language','robotExperience']:
 print(P.groupby(g)[['fail','rtMs','emb','gap']].agg(['mean','count']).round(2))
print(pd.crosstab(P.gender,P.bystander),P.age.describe())
def test(label,a,b,paired=True):
 if paired:
    z=pd.concat([a,b],axis=1).dropna()
    a,b=z.iloc[:,0],z.iloc[:,1]
    d=a-b
    res=stats.ttest_1samp(d,0)
    dz=d.mean()/d.std()
 else:
    a,b=a.dropna(),b.dropna()
    res=stats.ttest_ind(a,b,equal_var=False)
    dz=np.nan
 print('%s n=%s/%s %.3f vs %.3f diff %.3f CI [%.3f, %.3f] t(%.2f)=%.3f p=%.6g dz=%.3f'%(label,len(a),len(b),a.mean(),b.mean(),a.mean()-b.mean(),*res.confidence_interval(),res.df,res.statistic,res.pvalue,dz))
 return res.pvalue
def group(col,g='bystander',level='present'):
 m=P[g]==level
 return test(g+' '+col,P.loc[m,col],P.loc[~m,col],False)
pvals=[]
for f,col,ab in [(B,'embarrassment','AB'),(B,'respect','BA'),(R,'helpful','BC'),(R,'competence','BC'),(B,'socialExposure','AC'),(B,'socialExposure','BC'),(R,'rosas_competent','BC'),(R,'respectful','BA')]:
 w=wide(f,col)
 print(col,w.mean().round(3).to_dict(),w.count().to_dict())
 p=test(col+ab,w[ab[0]],w[ab[1]])
 if len(pvals)<6:pvals.append(p)
pvals.append(group('gap'))
a=np.array(pvals); ii=a.argsort()
print('Holm in original order',np.minimum(1,np.maximum.accumulate(a[ii]*np.arange(len(a),0,-1)))[ii.argsort()])
for c in ['emb','fail','rtMs']:
 group(c)
for c in ['emb','gap','fail','rtMs']:group(c,'gender','woman')
print('preference',r.preferredRobot.value_counts(),r.filter(regex='^correct').sum())
print('emb by group',W.groupby(P.bystander).agg(['mean','count']))
for c in ['fail','rtMs','emb','gap','practice']:
 v=P[c]; l,h=v.quantile([.25,.75]); k=1.5*(h-l)
 print('fences',c,l-k,h+k,v[(v<l-k)|(v>h+k)].to_dict())
print('practice vs errors',stats.spearmanr(P.practice,P.fail))
print(x.groupby(['rule','pos'])[metrics].mean(),x.type.value_counts(),x.trigger.sum())
for c in metrics:
 for positions in [[3,4,5],[3,4,5,17]]:
    q=x.groupby(['id',x.pos.isin(positions)])[c].mean().unstack()
    test(str(positions)+c,q[True],q[False])
for f,cols in [(B,['embarrassment','respect','socialExposure']),(x,metrics)]:
 for c in cols:
    w=f.groupby(['id','robot',f.batch.gt(3).rename('second')])[c].mean().unstack().dropna()
    d=w[True]-w[False]
    print(c,len(d),d.index.get_level_values(0).nunique(),d.mean(),d.abs().mean(),d.abs().groupby(level=1).agg(['size','mean']),stats.spearmanr(w[False],w[True]).statistic)
    if c=='embarrassment': print(w, (d.abs()<=10).sum())
for robot in 'ABC':
 P[robot]=W[robot]
 group(robot)
 print('repeat rho',robot,B[B.robot==robot].pivot_table(index='id',columns=B.batch.gt(3),values='embarrassment').corr(method='spearman').iloc[0,1])
print('matched',W.dropna(subset=['A','B']).groupby(P.bystander).mean())
for skip in [['L09'],['L08'],['L03','L09','L10']]:
 z=P.drop(skip)
 for c in ['gap','fail']:test(str(skip)+c,z[z.bystander=='present'][c],z[z.bystander=='absent'][c],False)
for c in ['age','robotExperience']:
 for y in ['emb','fail','rtMs','gap']:
    print(c,y,stats.spearmanr(P[c],P[y],nan_policy='omit'))
# Compare next new package inside the same batch. Exclude predecessors that timed out.
x['prev']=x.trigger.where(x.type=='placement').groupby([x.id,x.batch]).shift()
for c in metrics:
 w=x.groupby(['id','batch','prev'])[c].mean().unstack().dropna()
 q=w.groupby(level=0).mean()
 print(len(w))
 test('post '+c,q[True],q[False])
# Fixed effects regression with participant-clustered sandwich SE, CR1, t(G-1)
def model(data,y,predictor,factors,controls):
 t=data.dropna(subset=[y,predictor]+controls)
 X=pd.get_dummies(t[factors].astype(str),drop_first=True,dtype=float)
 A=np.column_stack([t[predictor],np.ones(len(t)),t[controls],X]).astype(float)
 b=np.linalg.lstsq(A,t[y],rcond=None)[0]
 n,k=len(t),np.linalg.matrix_rank(A)
 assert np.linalg.matrix_rank(A[:,1:])==k-1
 scores=A*(t[y].values-A@b)[:,None]
 S=pd.DataFrame(scores).groupby(t.id.values).sum().values
 g=len(S)
 se=np.linalg.norm(S@np.linalg.pinv(A.T@A)[:,0])*np.sqrt(g/(g-1)*(n-1)/(n-k))
 print(predictor,y,'N,clusters',n,g,'coef CI p',b[0],b[0]+np.array([-1,1])*se*stats.t.ppf(.975,g-1),2*stats.t.sf(abs(b[0]/se),g-1))
u=x.groupby(['id','batch','rule','robot'],as_index=False)[metrics].mean().merge(B[['id','batch','embarrassment']],how='left')
u['ten']=u.embarrassment/10
for col in ['fail','rtMs','rule','robot']:
 u['next'+col]=u.groupby('id')[col].shift(-1)
x['block']=x.id+'_'+x.batch.astype(str)
for c in metrics:
 model(x,c,'prev',['block','index'],[])
 model(u,'next'+c,'ten',['id','nextrule','batch','robot'],['fail','rtMs'])
print('timeouts excluded',x[x.type=='placement'].groupby(['id',x.pos.isin([1,18])]).fail.mean().unstack().mean())
print('practice counts',P.practice.value_counts())
print('wrong only',x[x.type=='placement'].groupby('id').fail.mean().groupby(P.bystander).mean())
print('silent noticed',r.silentNoticed.describe())
from matplotlib.backends.backend_pdf import PdfPages
plt.rcParams.update({'font.size':12,'axes.spines.top':False,'axes.spines.right':False,'axes.spines.left':False,'text.color':'#172D43','axes.titleweight':'bold','axes.titlepad':16,'axes.labelcolor':'#33465b','axes.edgecolor':'#bbc4cb'})
colors=['#c73843','#007d77','#6256aa']
names=['Public','Private','Silent']
pdf=PdfPages('HRI_charts.pdf')
def page(title,sub,n):
 global fig
 fig,ax=plt.subplots(1,n,figsize=(13,6.6))
 fig.subplots_adjust(left=.065,right=.97,bottom=.21,top=.73,wspace=.32)
 fig.text(.04,.90,title,fontsize=23,weight='bold')
 fig.text(.04,.83,sub,fontsize=13)
 for a in ax:
    a.grid(axis='y',color='#e4e8ec')
    a.set_axisbelow(True)
    a.tick_params(length=0,pad=7)
 return ax
def save(name,note):
 fig.text(.04,.055,note,fontsize=11,color='#485d70')
 pdf.savefig(fig)
 fig.savefig(name+'.png',dpi=200)
 plt.close(fig)
def dots(a,series,labels,cs,title,limits):
 a.set_title(title)
 for i,(v,c) in enumerate(zip(series,cs)):
    v=v.dropna().sort_values()
    m=v.mean()
    h=stats.sem(v)*stats.t.ppf(.975,len(v)-1)
    a.scatter(i+np.linspace(-.15,.15,len(v)),v,color=c,alpha=.27,s=27)
    a.errorbar(i,m,yerr=h,fmt='o',ms=9,color=c,capsize=6,lw=2.5)
    a.text(i,limits[1]*.94,f'{m:.2f}',ha='center',color=c,weight='bold')
 a.set(xticks=range(len(labels)),xticklabels=labels,ylim=limits,xlim=(-.5,len(labels)-.5))
for idx,cols in enumerate([[(B,'embarrassment','Embarrassment  /  100'),(B,'respect','Respect  /  7'),(B,'socialExposure','Social exposure  /  7')],[(R,'helpful','Helpfulness  /  7'),(R,'competence','Competence  /  7'),(R,'respectful','Respectfulness  /  7')]]):
 axes=page(['How did participants feel after correction?','How did participants rate each robot?'][idx],['Ratings followed 87 of 120 batches. Each participant contributes one average per available policy.','15 chose private correction, 3 chose silent gaze and 2 chose public correction.'][idx],3)
 for ax,(f,col,title) in zip(axes,cols):
    w=wide(f,col)
    dots(ax,[w[i] for i in 'ABC'],names,colors,title,(0,115 if col=='embarrassment' else 8.3))
 save(['01_reactions','02_robots'][idx],'Dots show participant scores. Large markers show means with 95% t intervals.   '+['Public n = 19, private n = 20, silent n = 19.','All n = 20. Competence averages six RoSAS items.'][idx])
a,b=page('The public–private gap widened with a bystander','Matched ratings only. The gap increased by 23.03 points (95% CI 2.82 to 43.24).',2)
groups=[P.bystander==g for g in ['absent','present']]
labels=['No bystander','Bystander']
for i in range(2):
 a.plot(labels,[W.loc[g,['A','B']].dropna().mean().iloc[i] for g in groups],'-o',lw=3,ms=9,label=names[i],c=colors[i])
a.set(ylim=(0,100),xlim=(-.3,1.3),title='Mean embarrassment by policy')
a.legend(frameon=False)
dots(b,[P.gap[g] for g in groups],labels,['#47668a','#ad5325'],'Public minus private',(-15,115))
save('03_bystander','No bystander n = 10, bystander n = 9. Bars at right show 95% t intervals. Excluding L09 reduces the gap difference to 19.67 (p = .0503).')
axes=page('Interior positions took longer and produced more errors','Each rule had 160 packages. Positions count from the left in an 18-character code.',2)
for a,c,title in zip(axes,metrics,['First-attempt failures (%)','Time to first placement (seconds)']):
 v=x.groupby('pos')[c].mean()/(1000 if c=='rtMs' else 1)
 a.bar(range(6),v,color=[colors[1] if i in [1,18] else '#47668a' for i in v.index],width=.68)
 a.set(xticks=range(6),xticklabels=['1\nR3','3\nR1','4\nR6','5\nR4','17\nR5','18\nR2'],title=title,ylim=(0,v.max()*1.2))
 for i,m in enumerate(v):a.text(i,m+v.max()*.035,f'{m:.2f}',ha='center')
save('04_rules','Teal marks the two endpoints. Each position used a different character set. Three timeouts count as failures and have no placement time.')
axes=page('Participants slowed down after a correction','Within each eligible batch, compare the next new package after a correct placement or a robot correction.',2)
for a,c,title,lim in zip(axes,metrics[::-1],['Time to first placement (seconds)','First-attempt failures (%)'],[5,65]):
 w=x.groupby(['id','batch','prev'])[c].mean().unstack().dropna().groupby(level=0).mean()/(1000 if c=='rtMs' else 1)
 dots(a,[w[False],w[True]],['After correct','After correction'],['#47668a',colors[0]],title,(0,max(lim,w.max().max()*1.2)))
save('05_behavior','Means and 95% t intervals across 20 participants, 84 matched batches. Adjusting for package order, the error reduction was uncertain (p = .103).')
axes=page('Repeated embarrassment ratings varied by person','Each point pairs the same participant and robot across both rounds. The diagonal marks equal scores.',3)
for a,i,c,n in zip(axes,'ABC',colors,names):
 w=B[B.robot==i].pivot_table(index='id',columns=B.batch.gt(3),values='embarrassment').dropna()
 a.plot([0,100],[0,100],'--',c='#a5b4c3')
 a.scatter(w[False],w[True],c=c,s=60)
 a.set(title=f'{n}  ·  {len(w)} pairs',xlabel='First round',ylabel='Second round',xlim=(-4,104),ylim=(-4,104))
save('06_repeats','29 pairs from 16 participants. Mean absolute change was 11.76 points. Unrated batches were left missing.')
pdf.close()
