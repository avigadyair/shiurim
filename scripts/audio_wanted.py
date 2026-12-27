# רשימת שיעורי יוטיוב שצריכים קובץ שמע (ערוצים שיש אישור להמרה)
import json
CHANNELS = ['מלאה הארץ דעה', 'ישיבת ברכת יוסף אלון מורה', 'ישיבת אבינועם אביתר', 'עמנואל הרוניאן', 'יהודה אראל', 'צורבא מרבנן', 'הרב יעקב פישר']
d = json.load(open('data/index.json'))
want = []
seen = set()
for f in d['files']:
    if f[3] != 'y' or f[0] in seen: continue
    s = d['series'][d['folders'][f[2]][2]]
    if len(s) > 5 and s[5] in CHANNELS:
        seen.add(f[0]); want.append((CHANNELS.index(s[5]), f[6] or '', f[0]))
# קודם מלאה הארץ, אחר כך אלון מורה ואבינועם; בכל ערוץ – מהחדש לישן
want.sort(key=lambda x: (x[0], x[1]), reverse=False)
out = []
for ch in range(len(CHANNELS)):
    out += [w[2] for w in sorted([w for w in want if w[0] == ch], key=lambda w: w[1], reverse=True)]
json.dump(out, open('data/audio-wanted.json', 'w'))
print(len(out))
