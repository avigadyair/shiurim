import json,re,os,collections,sys
os.environ['DUMP']='dump3.json'
import classify as C
from build_rows import topic, lastrav, series
d=C.d
SRC=['ישיבת הר ברכה']
DATE='27.12'
rows=[]; skipped=[]
import re as _re
def pickrav(t):
    m=_re.match(r'^\s*(?:ה?רב|רבי)\s',t)
    if m:
        seg=_re.split(r'\s*\|\s*|\s+-\s+|\s*:\s*',t)[0]
        r=C.grav(seg)
        if r and 'קוק' not in r: return r
    return lastrav(t)
FIX={'הרב שלומי בדרך קצרה':'הרב שלומי בדש','הרב יאיר וויץ':'הרב יאיר וייץ','הרב ד"ר בועז הוטרר':'הרב בועז הוטרר','הרב ד"ר בועז':'הרב בועז הוטרר','הרב יצחק חיים':'הרב יצחק חיים סבתו','הרב אליהו בן':'הרב אליהו בן ארצי','הרב פנחס בר':'הרב פנחס בר-קשת','הרב נעם ורשנר':'הרב נועם ורשנר','הרב נעם לנדאו':'הרב נועם לנדאו','הרב ראובן פייירמן':'הרב ראובן פיירמן','הרב הראל צפלביץ':'הרב הראל ציפלביץ','הרב חיים גריינשפן':'הרב חיים גרינשפן','הרב בן ציון':'הרב בן ציון עמר'}
allnames=collections.Counter()
cand=[]
for ci in range(1):
    for r in C.classify(d[ci]):
        t=r['t']
        if r['why']=='MULTI' and 'בועז הוטרר' in t: r['why']=''
        if 'הפנינה היומית' in t or 'פניני הלכה אמונה ומצוותיה' in t: skipped.append((SRC[ci],t,'pnina')); continue
        if r['why']: skipped.append((SRC[ci],t,r['why'])); continue
        rav=pickrav(t) or r['rav']
        rav=FIX.get(rav,rav)
        if rav in ('הרב זוהר זוגיות','הרב מרדכי אליהו'): skipped.append((SRC[ci],t,'unclear')); continue
        if not rav or len(rav.split())<3 or 'קוק' in rav: skipped.append((SRC[ci],t,'rav? '+rav)); continue
        if r['others'] and not (lastrav(t) and any(o.startswith(' '.join(lastrav(t).split()[:3])) or ' '.join(lastrav(t).split()[:3]).startswith(o) for o in [rav])):
            # multiple rabbis in samples – keep only if title names the rav explicitly
            if not lastrav(t): skipped.append((SRC[ci],t,'multi')); continue
        cand.append((ci,r,rav)); allnames[rav]+=1
def canon(rav):
    w=rav.split()
    if len(w)>=4 or (len(w)==3 and allnames[rav]<=1):
        for k in range(len(w)-1,2,-1):
            p=' '.join(w[:k])
            if allnames.get(p,0)>=1 and p!=rav: return p
        p=' '.join(w[:3])
        if len(w)>3: return p
    return rav
for ci,r,rav in cand:
    rav=FIX.get(canon(rav),canon(rav))
    se=series(r['t'],rav)
    for x in ['ישיבת הר ברכה','כולל','[סדרה פעילה]','שליט"א','מאת','עם','רה"י','ישיבה גבוהה מצפה יריחו','ישיבת מצפה יריחו','מצפה יריחו','סבתו','ישיבת ההסדר שילה','ישיבת שילה','ישיבת עכו','מכינת עצם','עצם']:
        se=se.replace(x,'')
    se=series(se,'@@')
    se=_re.sub(r'^[:\s|\-–]+','',se).strip() or 'שיעורים'
    rows.append([rav,se,topic(se),'https://www.youtube.com/playlist?list='+r['id'],'לא','כן','רב אחד','יוטיוב – '+SRC[ci]+' ('+DATE+')'])
json.dump(rows,open('/home/claude/shiurim/server/youtube/batch-27-12b.json','w'),ensure_ascii=False,indent=0)
print(len(rows),'skipped',len(skipped))
c=collections.Counter(r[0] for r in rows)
for k,v in sorted(c.items(),key=lambda x:-x[1]): print(v,k)
