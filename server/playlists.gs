/* ---------- פלייליסטים חדשים בערוצי היוטיוב (בדיקה שבועית + אישור בגיליון) ----------
 * checkNewPlaylists – פעם בשבוע: עובר על כל הערוצים שיש מהם פלייליסטים בגיליון, ומוסיף ללשונית
 *   "פלייליסטים חדשים" כל פלייליסט שעוד לא נבדק. שולח מייל + הודעה ללוח הניהול.
 * applyApprovedPlaylists – כל יום: שורה שכתוב בה "כן" בעמודה "להכניס?" נכנסת לגיליון המקורות.
 * installPlaylistTriggers – להריץ פעם אחת.
 */
const NEWPL_SHEET = 'פלייליסטים חדשים';
const NEWPL_HEAD = ['תאריך', 'ערוץ', 'שם הפלייליסט', 'שיעורים', 'קישור', 'רב', 'נושא', 'להכניס? (כן / לא)', 'מצב'];
const HUB_MSG = 'https://kymvnwxvooouwtfsvrue.supabase.co/functions/v1/hub/message';

function newPlSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(NEWPL_SHEET);
  if (!sh) {
    sh = ss.insertSheet(NEWPL_SHEET).setRightToLeft(true);
    sh.appendRow(NEWPL_HEAD); sh.setFrozenRows(1); sh.getRange(1, 1, 1, NEWPL_HEAD.length).setFontWeight('bold');
    sh.setColumnWidth(3, 320); sh.setColumnWidth(5, 260); sh.setColumnWidth(6, 180);
    sh.getRange('H2:H').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['כן', 'לא'], true).setAllowInvalid(true).build());
  }
  return sh;
}

// הערוצים: לפי הפלייליסטים שכבר בגיליון (מזהה ערוץ ← שם המקור מעמודת ההערה)
function ytChannels_() {
  const rows = SpreadsheetApp.openById(SHEET_ID).getSheets()[0].getDataRange().getValues().slice(1);
  const known = new Set(), srcOf = {};
  rows.forEach(function (r) {
    const id = (String(r[3]).match(/[?&]list=([A-Za-z0-9_-]{10,})/) || [])[1];
    if (!id) return;
    known.add(id);
    srcOf[id] = (String(r[7]).match(/יוטיוב\s*[–-]\s*([^(]+?)\s*(\(|$)/) || [])[1] || '';
  });
  const cache = read_('PL_CHAN_FILE', 'playlist-channels.json'); // playlistId -> channelId
  const missing = [...known].filter(function (id) { return !cache[id]; });
  for (let i = 0; i < missing.length; i += 50) {
    const part = missing.slice(i, i + 50);
    try {
      const r = YouTube.Playlists.list('snippet', { id: part.join(','), maxResults: 50 });
      (r.items || []).forEach(function (p) { cache[p.id] = p.snippet.channelId + '|' + p.snippet.channelTitle; });
      part.forEach(function (id) { if (!cache[id]) cache[id] = '-'; });
    } catch (e) {}
  }
  write_('PL_CHAN_FILE', 'playlist-channels.json', cache);
  const ch = {};
  known.forEach(function (id) {
    const c = cache[id]; if (!c || c === '-') return;
    const cid = c.split('|')[0];
    ch[cid] = ch[cid] || { id: cid, title: c.split('|').slice(1).join('|'), src: '' };
    if (srcOf[id] && !ch[cid].src) ch[cid].src = srcOf[id];
  });
  return { known: known, channels: Object.values(ch) };
}

function guessRav_(title) {
  const m = String(title).match(/(?:^|[\s|\-–(])((?:ה?רב|הגאון|הגר"א|מו"ר|רבי|חכם)\s+[\u05D0-\u05EA"'׳״]+(?:\s+[\u05D0-\u05EA"'׳״]+){0,2})/);
  if (!m) return '';
  let r = m[1].replace(/^רב\s/, 'הרב ').replace(/^(הגאון|מו"ר)\s/, 'הרב ').replace(/\s+(זצ"ל|שליט"א|זצוק"ל)$/, '').trim();
  return r;
}

function checkNewPlaylists() {
  const lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return 'busy';
  try {
    const sh = newPlSheet_();
    const seen = read_('PL_SEEN_FILE', 'playlists-seen.json');
    const first = !seen._init;
    const info = ytChannels_();
    const excl = exclusions_();
    const out = [];
    const today = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
    info.channels.forEach(function (c) {
      let page = '';
      for (let n = 0; n < 20; n++) {
        let r;
        try { r = YouTube.Playlists.list('snippet,contentDetails', { channelId: c.id, maxResults: 50, pageToken: page }); } catch (e) { break; }
        (r.items || []).forEach(function (p) {
          if (info.known.has(p.id) || seen[p.id]) return;
          seen[p.id] = today;
          if (first) return; // בהרצה הראשונה רק מסמנים את מה שכבר קיים
          const t = p.snippet.title, cnt = (p.contentDetails && p.contentDetails.itemCount) || 0;
          if (!cnt) return;
          let auto = '';
          if (!/[\u05D0-\u05EA]/.test(t)) auto = 'לא (באנגלית)';
          else if (excl.some(function (w) { return w && t.indexOf(w) >= 0; })) auto = 'לא (מילה מוחרגת)';
          out.push([today, c.src || c.title, t, cnt, 'https://www.youtube.com/playlist?list=' + p.id, guessRav_(t), '', auto ? 'לא' : '', auto ? auto.replace(/^לא /, '') : '']);
        });
        page = r.nextPageToken; if (!page) break;
      }
    });
    seen._init = 1;
    write_('PL_SEEN_FILE', 'playlists-seen.json', seen);
    if (out.length) sh.getRange(sh.getLastRow() + 1, 1, out.length, out[0].length).setValues(out);
    const fresh = out.filter(function (r) { return !r[7]; });
    if (fresh.length) notifyNewPlaylists_(fresh);
    return first ? 'הרצה ראשונה: סומנו הפלייליסטים הקיימים' : ('נמצאו ' + out.length + ' פלייליסטים חדשים');
  } finally { lock.releaseLock(); }
}

function notifyNewPlaylists_(rows) {
  const url = 'https://docs.google.com/spreadsheets/d/' + SHEET_ID + '/edit#gid=' + newPlSheet_().getSheetId();
  const list = rows.slice(0, 40).map(function (r) { return '• ' + r[1] + ': ' + r[2] + ' (' + r[3] + ' שיעורים)' + (r[5] ? ' – ' + r[5] : ''); }).join('\n');
  const text = 'נמצאו ' + rows.length + ' פלייליסטים חדשים בערוצי היוטיוב:\n\n' + list + (rows.length > 40 ? '\n…' : '') +
    '\n\nלאישור: בלשונית "פלייליסטים חדשים" בגיליון המקורות לכתוב "כן" בעמודה "להכניס?" (ולתקן את שם הרב אם צריך). מה שאושר ייכנס לאתר תוך יום.\n' + url;
  try { MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'מאגר שיעורים – ' + rows.length + ' פלייליסטים חדשים לאישור', body: text, name: 'מאגר שיעורים' }); } catch (e) {}
  try { UrlFetchApp.fetch(HUB_MSG, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ app: 'shiurim', name: 'בדיקה שבועית – פלייליסטים חדשים', text: text, page: url }) }); } catch (e) {}
}

function applyApprovedPlaylists() {
  const sh = newPlSheet_();
  const n = sh.getLastRow() - 1; if (n < 1) return 'אין';
  const vals = sh.getRange(2, 1, n, NEWPL_HEAD.length).getValues();
  const main = SpreadsheetApp.openById(SHEET_ID).getSheets()[0];
  const have = new Set(main.getRange(2, 4, Math.max(1, main.getLastRow() - 1), 1).getValues().map(function (r) { return String(r[0]); }));
  let added = 0;
  vals.forEach(function (r, i) {
    const ans = String(r[7]).trim(), status = String(r[8]).trim();
    if (status === 'נוסף' || status === 'נדחה') return;
    if (ans === 'לא') { sh.getRange(i + 2, 9).setValue(status ? status : 'נדחה'); return; }
    if (ans !== 'כן') return;
    if (!String(r[5]).trim()) { sh.getRange(i + 2, 9).setValue('חסר שם רב'); return; }
    if (!have.has(r[4])) {
      const d = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
      main.appendRow([String(r[5]).trim(), String(r[2]).trim(), String(r[6]).trim(), r[4], '', '', '', 'יוטיוב – ' + r[1] + ' (' + d + ')']);
      have.add(r[4]); added++;
    }
    sh.getRange(i + 2, 9).setValue('נוסף');
  });
  return 'נוספו ' + added;
}

function installPlaylistTriggers() { playlistTriggers_(); return checkNewPlaylists(); }
function playlistTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['checkNewPlaylists', 'applyApprovedPlaylists'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkNewPlaylists').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(8).inTimezone('Asia/Jerusalem').create();
  ScriptApp.newTrigger('applyApprovedPlaylists').timeBased().everyDays(1).atHour(5).inTimezone('Asia/Jerusalem').create();
}

/* ---------- עזר: רשימת הפלייליסטים של ערוצים (לקובץ בדרייב, לצורך מיון) ---------- */
function dumpChannels() {
  const list = props_().getProperty('DUMP_CHANNELS') || '';
  const out = [];
  list.split(/\s+/).filter(String).forEach(function (h) {
    let cid = h;
    try {
      if (!/^UC[\w-]{20,}$/.test(h)) { const c = YouTube.Channels.list('id,snippet', { forHandle: h.replace(/^@/, '') }); cid = c.items[0].id; }
      const ch = YouTube.Channels.list('snippet,statistics,contentDetails', { id: cid }).items[0];
      const pls = []; let page = '';
      for (let n = 0; n < 20; n++) {
        const r = YouTube.Playlists.list('snippet,contentDetails', { channelId: cid, maxResults: 50, pageToken: page });
        (r.items || []).forEach(function (p) { pls.push({ id: p.id, t: p.snippet.title, n: p.contentDetails.itemCount }); });
        page = r.nextPageToken; if (!page) break;
      }
      // דוגמאות שמות שיעורים (לזיהוי הרב)
      pls.forEach(function (p, i) {
        if (i > 400 || !p.n) return;
        try { const it = YouTube.PlaylistItems.list('snippet', { playlistId: p.id, maxResults: 4 }); p.s = (it.items || []).map(function (x) { return x.snippet.title; }); } catch (e) {}
      });
      out.push({ handle: h, id: cid, title: ch.snippet.title, videos: ch.statistics.videoCount, uploads: ch.contentDetails.relatedPlaylists.uploads, playlists: pls });
    } catch (e) { out.push({ handle: h, error: String(e) }); }
  });
  write_('DUMP_FILE', 'channels-dump.json', out);
  return out.map(function (c) { return c.title + ': ' + (c.playlists ? c.playlists.length : c.error); }).join(' | ');
}
