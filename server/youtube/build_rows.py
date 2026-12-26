import json,re
from classify import d, classify, grav
TOP=[('פרשת השבוע',r'פרש(ת|ה|ות) השבוע|פרשת\s'),('גמרא',r'מסכת|גמרא|תלמוד|דף יומי|סוגיות בגמרא'),('הלכה',r'הלכ|שולחן ערוך|משנה ברורה|שו"ת|כשרות'),
 ('מועדים',r'חנוכה|פורים|פסח|סוכות|שבועות|ראש השנה|יום כיפור|כיפור|אלול|ספירת|בין המצרים|תשעה באב|ט אב|ט"ו בשבט|יום העצמאות|מועד|חגי|תמוז|ירושלים|ליל הסדר|סליחות|ימים הנוראים|הימים הנוראים'),('תפילה',r'תפיל|סידור|ברכות השחר'),
 ('תנ"ך',r'תנ"ך|תנך|בראשית|שמות|ויקרא|במדבר|דברים|יהושע|שופטים|שמואל|מלכים|ישעיה|ירמיה|יחזקאל|הושע|יואל|עמוס|עובדיה|יונה|מיכה|תהלים|משלי|איוב|מגיל|רות|קהלת|אסתר|דניאל|עזרא|נחמיה|הפטרה'),
 ('חסידות',r'חסידות|תניא|ליקוטי מוהר|תורה אור|פיאסצנה|עקבי הצאן'),('מוסר',r'מוסר|מסילת ישרים|חובות הלבבות|אורחות צדיקים|מידות|פלא יועץ|בין אדם לחברו|שמונה פרקים|אבות'),
 ('זוגיות ומשפחה',r'זוגיות|שידוכ|דייט|משפחה|הבית הישראלי|שלום הבית|גבר'),('אמונה',r'אמונה|אורות|הרב קוק|ראי"ה|מהר"ל|כוזרי|מחשבה|רמח"ל|דרך השם|דעת תבונות|נבוכים|אמונות ודעות|ציונות|גאולה|ארץ ישראל|תשובה|זרעונים|אידיאות|נפש החיים|העולם הבא|אגד')]
def topic(t):
    for k,r in TOP:
        if re.search(r'(?<![\u05D0-\u05EA])(?:'+r+')',t): return k
    return ''
def lastrav(t):
    segs=re.split(r'\s*\|\s*|\s+-\s+',t)
    for s in reversed(segs):
        r=grav(s)
        if r and not re.match(r'^הרב קוק',r): return r
    return grav(t)
NORM={'הרב שרקי':'הרב אורי שרקי','הרב אורי עמוס שרקי':'הרב אורי שרקי','הרב אבינר':'הרב שלמה אבינר','הרב מרדכי ענתבי הלכות':'הרב מרדכי ענתבי','הרב אברהם יצחק הכהן':'הרב אורי שרקי','הרב אברהם לבני':'הרב ליאור לביא'}
def series(t,rav):
    s=t
    for x in [rav, rav.replace('הרב ',''), 'הרב שרקי','הרב אורי עמוס שרקי','סדרת שיעורים','סדרת לימוד','ערוץ מאיר','מכון מאיר','שיעורים וקטעי וידאו']:
        s=s.replace(x,'')
    s=re.sub(r'(\s*[|\-–]\s*)+$','',re.sub(r'^(\s*[|\-–]\s*)+','',s))
    s=re.sub(r'\s*\|\s*\|\s*',' | ',s).strip(' |-–')
    s=s.replace('זצ"ל','')
    for _ in range(3):
        s=re.sub(r'\s*\|\s*(\|\s*)+',' | ',s); s=re.sub(r'\s*-\s*\|',' |',s); s=re.sub(r'\|\s*-\s*','| ',s)
        s=re.sub(r'(\s*[|\-–]\s*)+$','',re.sub(r'^(\s*[|\-–]\s*)+','',s)).strip()
    s=re.sub(r'\s{2,}',' ',s); s=re.sub(r'^שיעורי\s+(?=ל)','שיעורים ',s); s=re.sub(r'\s+ב$','',s)
    return s if s and s!=rav else 'שיעורים'
EXCL=re.compile(r'מבט אל התשובה|קטעים קצרים לחיזוק|ארץ ושמים|על כוס תה|סימני ליל הסדר|^תשובה$|יום ירושלים|אמונה והשקפה|סיפורי תשובה|פסיכותרפיה|^ב$')
DATE='26.12'
def main():
    rows=[]; skipped=[]
    # Meir
    for r in classify(d[3]):
        t=r['t']
        if r['why'] or EXCL.search(t.strip()): skipped.append(('מאיר',t,r['why'] or 'excl')); continue
        rav=lastrav(t) or r['rav']
        if not rav: skipped.append(('מאיר',t,'no rav')); continue
        rav=NORM.get(rav,rav)
        if r['others'] and not any(x in t for x in ['שרקי','לביא','לונדין','טמיר','יוני לביא']): skipped.append(('מאיר',t,'multi?')); continue
        se=series(t,rav); rows.append([rav,se,topic(se),'https://www.youtube.com/playlist?list='+r['id'],'לא','כן','רב אחד','יוטיוב – מכון מאיר ('+DATE+')'])
    # Tzurba
    TZ_SKIP=re.compile(r'כשרות$|ברכות והמלצות|זוגיות|פניות|^חנוכה$|מרכזי צורבא|כנסי המכון|כנס השקת|לעילוי|צורבא נשים|תדמית|רועה רוחני|צורבא לילדים')
    for p in d[0]['playlists']:
        t=p['t']
        if not p['n'] or TZ_SKIP.search(t): skipped.append(('צורבא',t,'')); continue
        rows.append(['הרב בן ציון אלגאזי',series(t,'הרב בן ציון אלגאזי').replace(' | צורבא',''),topic(t) or ('הלכה' if 'צורבא' in t else ''),'https://www.youtube.com/playlist?list='+p['id'],'לא','כן','רב אחד','יוטיוב – צורבא מרבנן ('+DATE+')'])
    # Haronian
    HR=['PLBm-NAH6E5Co','PLHw_ZK_gp8JvBTK_m2xqFBEr80orm2Zmu','PLHw_ZK_gp8JsbpuemL_DGRoizxtf0B4ct','PLHw_ZK_gp8Js32yzzRfEpHnPkbNyEs28N','PLHw_ZK_gp8JsCC1ZrjnKmCEuBG1WVdRV8','PLHw_ZK_gp8Ju8XxcI_fVdOHMFLWHn-FFh','PLHw_ZK_gp8JsLzEgmUVfZh3uk2S4cJzsc','PLHw_ZK_gp8JvGBozgz274EmidZaUOAE0v']
    pm={p['id']:p for p in d[2]['playlists']}
    for i in HR:
        t=pm[i]['t']; s=series(t,'הרב עמנואל הרוניאן')
        rows.append(['הרב עמנואל הרוניאן',s,topic(t) or 'תנ"ך','https://www.youtube.com/playlist?list='+i,'לא','כן','רב אחד','יוטיוב – עמנואל הרוניאן ('+DATE+')'])
    # Erel - uploads
    rows.append(['יהודה אראל','בתורת הרב חרל"פ','אמונה','https://www.youtube.com/playlist?list='+d[1]['uploads'],'לא','כן','רב אחד','יוטיוב – יהודה אראל ('+DATE+')'])
    json.dump(rows,open('/home/claude/shiurim/server/youtube/batch-26-12.json','w'),ensure_ascii=False,indent=0)
    for r in rows: print(r[0],'|',r[1],'|',r[2])
    print(len(rows)); print('SKIP',len(skipped))

if __name__=='__main__': main()
