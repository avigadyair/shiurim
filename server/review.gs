/* ---------- לשונית "סקירת מקורות": כל המקורות לפי רמת גישה (כללי / פנימיות / אישי) ---------- */
function buildReview() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const rows = ss.getSheets()[0].getDataRange().getValues();
  const OWNER_RAVS = ['הרב ראובן ששון', 'הרב נתניאל חייט'];
  const out = [];
  rows.slice(1).forEach(function (r, i) {
    const url = String(r[3] || '');
    if (!/list=|folders\/|id=|file\/d\//.test(url)) return;
    const e = String(r[4]).trim(), rav = String(r[0]).trim(), t = String(r[1]).trim();
    let lvl;
    if (e === 'אישי') lvl = 'אישי';
    else if (/^(כן|פנימי)$/.test(e)) lvl = OWNER_RAVS.indexOf(rav) >= 0 ? 'אישי' : 'פנימיות';
    else {
      lvl = 'כללי';
      if (rav === 'הרב נתניאל חייט' || (rav === 'הרב ראובן ששון' && !/מלאה הארץ/.test(String(r[7])))) lvl = 'אישי';
      else if (rav === 'הרב איתמר שוורץ' || (rav === 'הרב חיים בן שושן' && t === 'בית אל')) lvl = 'פנימיות';
    }
    const yt = /list=/.test(url);
    const src = yt ? ((String(r[7]).match(/יוטיוב\s*[–-]\s*([^(]+?)\s*(\(|$)/) || [])[1] || 'יוטיוב') : 'דרייב';
    out.push([lvl, rav, t, String(r[2]).trim(), src, yt ? 'יוטיוב' : 'דרייב', String(r[6]).trim(), String(r[5]).trim() === 'לא' ? 'לא פעיל' : '', i + 2, url]);
  });
  const ord = { 'כללי': 0, 'פנימיות': 1, 'אישי': 2 };
  out.sort(function (a, b) { return ord[a[0]] - ord[b[0]] || (a[5] < b[5] ? -1 : a[5] > b[5] ? 1 : 0) || a[4].localeCompare(b[4], 'he') || a[1].localeCompare(b[1], 'he') || a[2].localeCompare(b[2], 'he'); });
  let sh = ss.getSheetByName('סקירת מקורות');
  if (sh) { const f = sh.getFilter(); if (f) f.remove(); sh.clear(); } else sh = ss.insertSheet('סקירת מקורות').setRightToLeft(true);
  const head = ['רמה', 'רב / מקור', 'סדרה / פלייליסט', 'נושא', 'ערוץ / מקור', 'סוג', 'רב אחד / כמה', 'פעיל', 'שורה בגיליון', 'קישור'];
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#24413f').setFontColor('#ffffff');
  sh.getRange(2, 1, out.length, head.length).setValues(out);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, out.length + 1, head.length).createFilter();
  const col = { 'כללי': '#e8f3ea', 'פנימיות': '#fdf1dc', 'אישי': '#f9e1e1' };
  sh.getRange(2, 1, out.length, 1).setBackgrounds(out.map(function (r) { return [col[r[0]]]; }));
  sh.setColumnWidth(2, 170); sh.setColumnWidth(3, 300); sh.setColumnWidth(5, 190); sh.setColumnWidth(10, 120);
  const cnt = {}; out.forEach(function (r) { cnt[r[0]] = (cnt[r[0]] || 0) + 1; });
  return JSON.stringify(cnt) + ' gid=' + sh.getSheetId();
}
