import json,re,collections
import os
d=json.load(open(os.environ.get('DUMP','dump.json')))
RAV=re.compile(r'(?:^|[\s|\-–(:])((?:ה?רב|הגאון|רבי|חכם)\s+[\u05D0-\u05EA"\'׳״]+(?:[ \-][\u05D0-\u05EA"\'׳״]+){0,2})')
STOP={'זצ"ל','זצוק"ל','שליט"א',"שליט''א",'זצ"ל.','|','תשפ"ה','תשפ"ד','תשפ"ו','סדרת','שיעור'}
def grav(t):
    m=RAV.search(t)
    if not m: return ''
    w=m.group(1).split()
    out=[w[0] if w[0]!='רב' else 'הרב']
    for x in w[1:]:
        if x in STOP or re.match(r'^(זצ|שליט|תשפ|תשע|שיעור|סדרת|והרב|ו?פרק)',x): break
        out.append(x)
    r=' '.join(out)
    return r if len(out)>=3 or (len(out)==2 and out[0]!='הרב') else (r if len(out)==2 else '')
WOMEN=re.compile(r'נשי|נשים|בנות|אולפנ|לאמהות')
MULTI=re.compile(r'רבנים שונים|פאנל|ערב עיון|יום עיון|כנס|פיוט|שירה|ניגון|Melod|קליפ|הספד|אזכרה|לזכרו|ראיון|ראיונות|תדמית|ברכות והמלצות|פניות|השקת|מרכזי|לע"נ|לעילוי|ד"ר|אנשים של השראה|מקאם')
def classify(c):
    res=[]
    for p in c['playlists']:
        t=p['t']; n=p['n']; s=p.get('s',[])
        if not n: continue
        why=''
        if not re.search('[\u05D0-\u05EA]',t): why='EN'
        elif WOMEN.search(t): why='WOMEN'
        elif MULTI.search(t): why='MULTI'
        rav=grav(t)
        cnt=collections.Counter(grav(x) for x in s if grav(x))
        common=cnt.most_common(1)[0] if cnt else ('',0)
        if not rav and common[1]>=max(2,(len([x for x in s if x!='Private video'])+1)//2): rav=common[0]
        others=[k for k in cnt if k and k!=rav and not rav.startswith(k) and not k.startswith(rav)]
        res.append(dict(id=p['id'],t=t,n=n,rav=rav,why=why,others=others,s=s[:2]))
    return res
if __name__=='__main__':
    import sys
    c=d[int(sys.argv[1])]
    for r in classify(c):
        print(('X '+r['why'] if r['why'] else ('? ' if not r['rav'] else ('M ' if r['others'] else '  '))), r['n'], '|', r['t'][:70], '=>', r['rav'], ('OTH:'+','.join(r['others'])) if r['others'] else '')
