/**
 * מאגר שיעורים – שרת (Google Apps Script), רץ בחשבון avigadyair.
 * קריאה בלבד מהתיקיות של אחרים: הסקריפט רק מבקש רשימות קבצים (GET) ולא משנה בהן דבר.
 * בונה שני אינדקסים: ציבורי, ו"פנימי" שנשלח רק עם המפתח האישי.
 */

const SHEET_ID = '1aUXnNVOO0Jt5Tb5mOxUBzs2Ik2VmedQQ1L6SYqYKlT8'; // הגיליון הפרטי עם רשימת המקורות
const EXCL_SHEET = 'החרגות';
const ALIAS_SHEET = 'שמות רבנים'; // שם כפי שמופיע בתיקייה -> שם מלא / רק אצלי / הסתר
const FOLDER_SHEET = 'שמות תיקיות'; // שם תיקייה בדרייב -> שם שיוצג באתר
const MSG_SHEET = 'הודעות';
const STEP_MS = 270 * 1000;          // זמן עבודה מקסימלי לכל הרצה
const RECRAWL_HOURS = 24;            // סריקה מלאה מחדש פעם ביום (מכסת גוגל: 20,000 בקשות ביום)
const BATCH = 30;                    // בקשות במקביל
const KEEP = /^(audio|video)\/|^application\/pdf$|^application\/vnd\.google-apps\.document$|^application\/(msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/;
const RAV_RE = /^(?:[\d\s.\-_]*(?:שיעורי|שיעור|סדרת|מאת|דברי)?\s*|.*\s[-–]\s)(?:ה?רב|הגאון|הרה"ג|הרה״ג|מו"ר|מו״ר|רבי|הרבנית|חכם)\s+([^–_(),.0-9|]{2,40}?)(?=\s*\||\s+[-–]\s|[–_(),.0-9]|$)/;
const DEFAULT_EXCL = ['התוועדות', 'התועדות', 'התוועדויות', 'התועדויות', 'פאנל', 'שולחן עגול', 'כנס '];

function props_() { return PropertiesService.getScriptProperties(); }

/* ---------- קבצי מצב ואינדקס בדרייב ---------- */
function fileFor_(key, name) {
  const id = props_().getProperty(key);
  if (id) { try { return DriveApp.getFileById(id); } catch (e) {} }
  const folder = dataFolder_();
  const f = folder.createFile(name, '{}', 'application/json');
  props_().setProperty(key, f.getId());
  return f;
}
function dataFolder_() {
  const id = props_().getProperty('DATA_FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder('מאגר שיעורים – נתוני האפליקציה');
  props_().setProperty('DATA_FOLDER', f.getId());
  return f;
}
function read_(key, name) { try { return JSON.parse(fileFor_(key, name).getBlob().getDataAsString()); } catch (e) { return {}; } }
function write_(key, name, obj) { fileFor_(key, name).setContent(JSON.stringify(obj)); }

/* ---------- מקורות מהגיליון ---------- */
function sources_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const rows = ss.getSheets()[0].getDataRange().getValues().slice(1);
  const out = [];
  rows.forEach(function (r, i) {
    const url = String(r[3] || '');
    const yt = (url.match(/[?&]list=([A-Za-z0-9_-]{10,})/) || [])[1];
    const m = yt ? [0, yt] : url.match(/(?:folders\/|id=|file\/d\/)([A-Za-z0-9_-]{10,})/);
    if (!m) return;
    if (String(r[5]).trim() === 'לא') return;               // עמודת "פעיל"
    const rk = (url.match(/resourcekey=([A-Za-z0-9_-]+)/) || [])[1] || '';
    out.push({
      row: i + 2, rav: String(r[0]).trim(), series: String(r[1]).trim(), topic: String(r[2]).trim(),
      id: m[1], rk: rk, isFile: /file\/d\//.test(url), yt: yt ? 1 : 0,
      priv: /^(כן|v|✓|true|פנימי|אישי)$/i.test(String(r[4]).trim()),
      own: /^אישי$/.test(String(r[4]).trim()),
      multi: String(r[6]).trim() === 'כמה רבנים',
      conf: /כנס/.test(String(r[6])),
      titled: /רק עם כותרת/.test(String(r[7])),
      src: (String(r[7]).match(/יוטיוב\s*[–-]\s*([^(]+?)\s*(\(|$)/) || [])[1] || ''
    });
  });
  return out;
}
function aliases_() {
  // { "שם בתיקייה": { to: "שם מלא", mode: "" | "רק אצלי" | "הסתר" } }
  const out = {};
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ALIAS_SHEET);
    sh.getDataRange().getValues().slice(1).forEach(function (r) {
      const a = String(r[0]).trim(); if (!a) return;
      out[a] = { to: String(r[1] || '').trim(), mode: String(r[2] || '').trim() };
    });
  } catch (e) {}
  return out;
}
function folderNames_() {
  const out = {};
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(FOLDER_SHEET);
    sh.getDataRange().getValues().slice(1).forEach(function (r) { const a = String(r[0]).trim(), b = String(r[1]).trim(); if (a && b) out[a] = b; });
  } catch (e) {}
  return out;
}
function exclusions_() {
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(EXCL_SHEET);
    const v = sh.getDataRange().getValues().slice(1).map(function (r) { return String(r[0]).trim(); }).filter(String);
    return v.length ? v : DEFAULT_EXCL;
  } catch (e) { return DEFAULT_EXCL; }
}

/* ---------- סריקה ---------- */
function crawlStep() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return 'busy';
  try { return crawlStepLocked_(); } finally { lock.releaseLock(); }
}

function startCrawl_() {
  const st = { started: new Date().toISOString(), series: [], folders: [], files: [], queue: [], seen: {}, errors: [] };
  refreshSettings_(st);
  sources_().forEach(function (src) { addSource_(st, src); });
  return st;
}

function refreshSettings_(st) { st.excl = exclusions_(); st.alias = aliases_(); st.fnames = folderNames_(); st.canon = 0; }

function addSource_(st, s) {
  const si = st.series.push({ rav: s.rav, rav0: s.rav, title: s.series, topic: s.topic, priv: s.priv ? 1 : 0, own: s.own ? 1 : 0, row: s.row, id: s.id, base: s.id, conf: s.conf ? 1 : 0, titled: s.titled ? 1 : 0, src: s.src || '' }) - 1;
  if (s.isFile) { st.queue.push({ single: 1, id: s.id, rk: s.rk, si: si, fi: -1 }); return; }
  if (s.yt) { const yfi = st.folders.push([-1, s.series || s.rav, si]) - 1; st.queue.push({ yt: 1, id: s.id, si: si, fi: yfi }); return; }
  const fi = st.folders.push([-1, s.series || s.rav, si]) - 1;
  st.queue.push({ id: s.id, rk: s.rk, si: si, fi: fi, depth: 0, multi: s.multi ? 1 : 0, conf: s.conf ? 1 : 0, titled: s.titled ? 1 : 0 });
}

/* עדכון בלי סריקה: שינויים בגיליון (פרטי/פעיל/שמות/נושא) נכנסים מיד מהסריקה האחרונה,
   ומקורות חדשים נסרקים לבד – בלי לסרוק מחדש את כל השאר */
function applySheet_() {
  const st = read_('LAST_FILE', 'crawl-last.json');
  if (!st.series || !st.series.length) return null;
  const src = sources_(), byId = {}, have = {};
  src.forEach(function (x) { byId[x.id] = x; });
  st.series.forEach(function (x) {
    have[x.base] = 1;
    const s = byId[x.base];
    x.hide = s ? 0 : 1; // מקור שנמחק או סומן "פעיל: לא"
    if (!s) return;
    x.priv = s.priv ? 1 : 0; x.own = s.own ? 1 : 0; x.conf = s.conf ? 1 : 0;
    if (x.via) x.rav = x.rav0; else { x.rav = s.rav; x.title = s.series; x.topic = s.topic; x.src = s.src || ''; }
  });
  refreshSettings_(st);
  st.queue = []; st.errors = st.errors || [];
  st.seen = {}; st.files.forEach(function (f) { st.seen[(f[3] === 'y' ? 'y' : '') + f[0]] = 1; });
  src.forEach(function (x) { if (!have[x.id]) addSource_(st, x); });
  st.partial = st.queue.length ? 1 : 0;
  return st;
}

function crawlStepLocked_() {
  const t0 = Date.now();
  let st = read_('STATE_FILE', 'crawl-state.json');
  if (!st.queue || !st.queue.length) {
    const last = Number(props_().getProperty('LAST_DONE') || 0);
    if (!st.started || Date.now() - last >= RECRAWL_HOURS * 3600e3) st = startCrawl_();
    else {
      const built = Number(props_().getProperty('LAST_BUILD') || 0);
      if (DriveApp.getFileById(SHEET_ID).getLastUpdated().getTime() <= built) return 'idle';
      st = applySheet_();
      if (!st) st = startCrawl_();
      else if (!st.queue.length) { finish_(st, true); return 'rebuilt'; }
    }
  }
  const token = ScriptApp.getOAuthToken();
  while (st.queue.length && Date.now() - t0 < STEP_MS) {
    if (st.queue[0].yt) {
      const q = st.queue.shift();
      try { youtubePage_(st, q); }
      catch (e) { st.errors.push({ id: q.id, si: q.si, code: 'yt', msg: String(e.message).slice(0, 200) }); }
      continue;
    }
    const batch = [];
    while (batch.length < BATCH && st.queue.length && !st.queue[0].yt) batch.push(st.queue.shift());
    const reqs = batch.map(function (q) { return request_(q, token); });
    let res;
    try { res = UrlFetchApp.fetchAll(reqs); }
    catch (e) { // למשל מכסת הבקשות היומית: שומרים את המצב וממשיכים בפעם הבאה
      st.queue = batch.concat(st.queue);
      write_('STATE_FILE', 'crawl-state.json', st);
      return 'paused: ' + e.message;
    }
    res.forEach(function (r, i) { handle_(st, batch[i], r); });
  }
  if (st.queue.length) { write_('STATE_FILE', 'crawl-state.json', st); return 'continue ' + st.queue.length; }
  finish_(st);
  return 'done';
}

function request_(q, token) {
  const h = { Authorization: 'Bearer ' + token };
  if (q.rk) h['X-Goog-Drive-Resource-Keys'] = q.id + '/' + q.rk;
  let url;
  if (q.single) {
    url = 'https://www.googleapis.com/drive/v3/files/' + q.id + '?supportsAllDrives=true&fields=id,name,mimeType,size,resourceKey,videoMediaMetadata(durationMillis),createdTime';
  } else {
    const p = {
      q: "'" + q.id + "' in parents and trashed=false",
      fields: 'nextPageToken,files(id,name,mimeType,size,resourceKey,videoMediaMetadata(durationMillis),createdTime,shortcutDetails)',
      pageSize: 1000, supportsAllDrives: true, includeItemsFromAllDrives: true, orderBy: 'name'
    };
    if (/^0A[A-Za-z0-9_-]{17}$/.test(q.id)) { p.corpora = 'drive'; p.driveId = q.id; }
    if (q.page) p.pageToken = q.page;
    url = 'https://www.googleapis.com/drive/v3/files?' + Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&');
  }
  return { url: url, headers: h, muteHttpExceptions: true };
}

/* פלייליסט ביוטיוב: רשימת הסרטונים (שם, אורך, תאריך) דרך שירות YouTube – בלי להוריד דבר; באתר הם מוטמעים בנגן של יוטיוב */
function youtubePage_(st, q) {
  const r = YouTube.PlaylistItems.list('snippet,contentDetails', { playlistId: q.id, maxResults: 50, pageToken: q.page || '' });
  if (r.nextPageToken) st.queue.unshift({ yt: 1, id: q.id, si: q.si, fi: q.fi, page: r.nextPageToken });
  const items = (r.items || []).filter(function (it) {
    const t = it.snippet && it.snippet.title;
    return t && t !== 'Private video' && t !== 'Deleted video';
  });
  if (!items.length) return;
  const ids = items.map(function (it) { return it.contentDetails.videoId; });
  const dur = {};
  const v = YouTube.Videos.list('contentDetails,status', { id: ids.join(','), maxResults: 50 });
  (v.items || []).forEach(function (x) {
    if (x.status && x.status.embeddable === false) return; // בעלי הערוץ חסמו הטמעה
    const m = String(x.contentDetails.duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
    dur[x.id] = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  });
  items.forEach(function (it) {
    const id = it.contentDetails.videoId;
    if (dur[id] === undefined || st.seen['y' + id]) return;
    if (dur[id] && dur[id] < 120) return; // קטעים קצרים (פחות משתי דקות) לא נכנסים
    const name = it.snippet.title.trim();
    if (excluded_(st, name, q)) return;
    st.seen['y' + id] = 1;
    st.files.push([id, name, q.fi, 'y', 0, dur[id], String(it.contentDetails.videoPublishedAt || it.snippet.publishedAt || '').slice(0, 10)]);
  });
}

function excluded_(st, name, q) {
  if (q && q.conf) return false; // מקור של כנסים: לא מסננים לפי המילים
  return st.excl.some(function (w) { return w && name.indexOf(w) !== -1; });
}

function addFile_(st, q, f) {
  if (st.seen[f.id]) return;
  if (!KEEP.test(f.mimeType)) return;
  if (excluded_(st, f.name, q)) return;
  // מקור שסומן "רק עם כותרת": רק קבצים שבשמם יש לפחות שתי מילים בעברית
  if (q.titled && (f.name.match(/[א-ת]{2,}/g) || []).length < 2) return;
  st.seen[f.id] = 1;
  const type = /^audio/.test(f.mimeType) ? 'a' : /^video/.test(f.mimeType) ? 'v' : f.mimeType === 'application/pdf' ? 'p' : 'd';
  const dur = f.videoMediaMetadata && f.videoMediaMetadata.durationMillis ? Math.round(f.videoMediaMetadata.durationMillis / 1000) : 0;
  const row = [f.id, f.name.replace(/\.(mp3|m4a|wav|ogg|opus|aac|wma|mp4|pdf|docx?|amr|3gp|mpeg)$/i, ''), q.fi, type, Math.round((Number(f.size) || 0) / 1024), dur, (f.createdTime || '').slice(0, 10)];
  if (f.resourceKey) row.push(f.resourceKey);
  if (q.fi === -1) { // קובץ בודד שהוגדר כמקור
    row[2] = st.folders.push([-1, st.series[q.si].title || f.name, q.si]) - 1;
  }
  st.files.push(row);
}

function handle_(st, q, r) {
  const code = r.getResponseCode();
  if (code !== 200) {
    st.errors.push({ id: q.id, si: q.si, code: code, msg: r.getContentText().slice(0, 200) });
    return;
  }
  const d = JSON.parse(r.getContentText());
  if (q.single) { addFile_(st, q, d); return; }
  if (d.nextPageToken) st.queue.push(Object.assign({}, q, { page: d.nextPageToken }));
  (d.files || []).forEach(function (f) {
    if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails) {
      f = { id: f.shortcutDetails.targetId, name: f.name, mimeType: f.shortcutDetails.targetMimeType, resourceKey: f.shortcutDetails.targetResourceKey };
    }
    if (f.mimeType === 'application/vnd.google-apps.folder') {
      if (excluded_(st, f.name, q) || st.seen['d' + f.id]) return;
      st.seen['d' + f.id] = 1;
      if (q.depth > 12) return;
      if (q.multi) {
        // מקור של כמה רבנים: נכנסים רק לתיקיות שבשמן רב מזוהה
        const m = f.name.match(RAV_RE);
        if (m) {
          const base = st.series[q.si];
          const name = cleanRav_(f.name, m);
          const si = st.series.push({ rav: name, rav0: name, title: '', topic: base.topic, priv: base.priv, own: base.own || 0, row: base.row, id: f.id, base: base.base, via: base.rav }) - 1;
          const fi = st.folders.push([-1, f.name.trim(), si]) - 1;
          st.queue.push({ id: f.id, rk: f.resourceKey || '', si: si, fi: fi, depth: q.depth + 1, multi: 0 });
        } else if (q.depth < 2) {
          st.queue.push({ id: f.id, rk: f.resourceKey || '', si: q.si, fi: q.fi, depth: q.depth + 1, multi: 1 });
        }
        return;
      }
      const fi = st.folders.push([q.fi, f.name.trim(), q.si]) - 1;
      st.queue.push({ id: f.id, rk: f.resourceKey || '', si: q.si, fi: fi, depth: q.depth + 1, multi: 0, conf: q.conf || 0, titled: q.titled || 0 });
    } else if (!q.multi) {
      addFile_(st, q, f);
    }
  });
}

function cleanRav_(folderName, m) {
  let n = m[0].replace(/^.*\s[-–]\s/, '').replace(/^[\d\s\-_.(]+/, '').replace(/^(שיעורי|שיעור|סדרת|מאת|דברי)\s+/, '').trim();
  n = n.replace(/\s+(שליט"א|שליט״א|זצ"ל|זצ״ל|זצוק"ל|הי"ד)$/, '').replace(/^רב\s/, 'הרב ').replace(/^ה?רב\s/, 'הרב ');
  return n.split(/\s+/).slice(0, 4).join(' ');
}

function finish_(st, rebuildOnly) {
  // מסירים תיקיות ריקות וסדרות ריקות, ומפצלים לציבורי/פנימי
  const out = { pub: build_(st, 0), priv: build_(st, 1) };
  write_('PUBLIC_FILE', 'index-public.json', out.pub);
  write_('PRIVATE_FILE', 'index-private.json', out.priv);
  write_('REPORT_FILE', 'crawl-report.json', { done: new Date().toISOString(), started: st.started, files: st.files.length, folders: st.folders.length, errors: st.errors.map(function (e) { return Object.assign({ rav: st.series[e.si].rav, title: st.series[e.si].title }, e); }) });
  write_('STATE_FILE', 'crawl-state.json', { started: st.started, queue: [] });
  // שומרים את הסריקה (בלי השמות המעובדים) כדי שאפשר יהיה לעדכן מהגיליון בלי לסרוק שוב
  write_('LAST_FILE', 'crawl-last.json', { started: st.started, series: st.series, folders: st.folders, files: st.files, errors: st.errors });
  props_().setProperty('LAST_BUILD', String(Date.now()));
  if (!rebuildOnly && !st.partial) props_().setProperty('LAST_DONE', String(Date.now()));
  CacheService.getScriptCache().removeAll(['pubv']);
}

// "הרב קשתיאל" / "הגאון ר' יוסף קלנר" -> השם המלא של רב שכבר מופיע במקורות
function canonRavs_(st) {
  const clean = function (n) { return n.replace(/[|]/g, ' ').replace(/\s+(זצ"?ל|זצוק"?ל|שליט"?א)$/, '').replace(/\s+/g, ' ').trim(); };
  const known = {}, byLast = {}, pref = {};
  st.series.forEach(function (x) {
    if (x.via && x.rav0) x.rav = x.rav0;
    x.rav = clean(x.rav);
    if (st.alias && st.alias[x.rav] && st.alias[x.rav].to) x.rav = st.alias[x.rav].to;
    if (x.via) return;
    known[x.rav] = 1;
    const w = x.rav.replace(/["״']/g, '').split(' '); const last = w[w.length - 1];
    (byLast[last] = byLast[last] || {})[x.rav] = x.priv;
  });
  // שמות שזוהו בתוך מקורות של כמה רבנים: כמה פעמים כל "קידומת" מופיעה
  st.series.forEach(function (x) {
    if (!x.via) return;
    const w = x.rav.split(' ');
    for (let k = 3; k <= w.length; k++) { const p = w.slice(0, k).join(' '); pref[p] = (pref[p] || 0) + 1; }
  });
  const resolve = function (name, priv) {
    let w = name.split(' ');
    // 1. רב מוכר שהשם שלו הוא תחילת השם שזוהה ("הרב דב סגל אוצרות" -> "הרב דב סגל")
    for (let k = w.length; k >= 2; k--) { const p = w.slice(0, k).join(' '); if (known[p]) return p; }
    // 2. קידומת שחוזרת בכמה תיקיות ("הרב שאול יורוביץ הקדמות" -> "הרב שאול יורוביץ")
    if (!/^ר'?$/.test(w[1])) for (let k = 3; k < w.length; k++) { const p = w.slice(0, k).join(' '); if (pref[p] > 1) { w = p.split(' '); break; } }
    // 3. שם משפחה בלבד ("הרב קשתיאל" -> "הרב אליעזר קשתיאל"), או רב מוכר שרשום רק בשם משפחה, באותו סוג מקור (ציבורי/פנימי)
    const last = w[w.length - 1].replace(/["״']/g, '');
    const c = byLast[last] ? Object.keys(byLast[last]).filter(function (n) { return byLast[last][n] === priv && /^הרב /.test(n); }) : [];
    if (c.length === 1 && (w.length === 2 || c[0].split(' ').length === 2) && !/^ר'?$/.test(w[1])) return c[0];
    return w.join(' ');
  };
  st.series.forEach(function (x) { if (x.via) x.rav = resolve(x.rav, x.priv); });
  const al = st.alias || {};
  st.series.forEach(function (x) {
    let a = al[x.rav];
    if (a && a.to) { x.rav = a.to; a = al[x.rav] || a; }
    if (!a) return;
    if (a.mode === 'רק אצלי' && x.via) x.priv = 1; // רק שם שמופיע בתוך תיקיות של אחרים
    if (a.mode === 'הסתר') x.hide = 1;
  });
}

function build_(st, priv) {
  if (!st.canon) { canonRavs_(st); st.canon = 1; }
  const keepSeries = st.series.map(function (s) { return !s.hide && (s.priv ? 1 : 0) === priv; });
  const used = {};
  st.files.forEach(function (f) { if (keepSeries[st.folders[f[2]][2]]) { let i = f[2]; while (i !== -1 && !used[i]) { used[i] = 1; i = st.folders[i][0]; } } });
  const fmap = {}, folders = [], smap = {}, series = [];
  const chain = {};
  st.folders.forEach(function (d, i) {
    if (!used[i]) return;
    const s = d[2], x = st.series[s];
    if (smap[s] === undefined) { smap[s] = series.length; series.push([x.rav, x.title, x.topic, x.via || '', x.conf ? 1 : 0, x.src || '', x.own ? 1 : 0]); }
    let parent = d[0] === -1 ? -1 : fmap[d[0]];
    let name = (st.fnames && st.fnames[d[1]]) || d[1];
    if (d[0] === -1 && !x.via) {
      // שם הסדרה בגיליון קובע את שם התיקייה הראשית; "א / ב" = תיקייה ב בתוך תיקייה א
      const segs = String(x.title || x.rav).split(/\s*\/\s*/).filter(String);
      name = segs.pop() || name;
      segs.forEach(function (sg, k) {
        const key = x.rav + '|' + segs.slice(0, k + 1).join('/');
        if (chain[key] === undefined) { chain[key] = folders.length; folders.push([parent, sg, smap[s]]); }
        parent = chain[key];
      });
    }
    fmap[i] = folders.length;
    folders.push([parent, name, smap[s]]);
  });
  // כפילויות: אותו שיעור (שם + גודל) אצל אותו רב נשאר פעם אחת בלבד
  const dup = {};
  const files = st.files.filter(function (f) {
    if (!used[f[2]]) return false;
    const k = st.series[st.folders[f[2]][2]].rav + '|' + f[1].replace(/[\s"'״׳_\-.]+/g, '') + '|' + (f[3] === 'a' || f[3] === 'v' ? Math.round(f[4] / 50) : f[4]);
    if (dup[k]) return false;
    dup[k] = 1; return true;
  }).map(function (f) { const c = f.slice(); c[2] = fmap[f[2]]; return c; });
  return { v: 1, updated: new Date().toISOString(), series: series, folders: folders, files: files };
}

/* ---------- API ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  const action = p.action || 'index';
  if (action === 'index') return raw_(fileFor_('PUBLIC_FILE', 'index-public.json').getBlob().getDataAsString());
  if (action === 'private') {
    const level = checkKey_(p.key);
    if (!level) return json_({ ok: false, error: 'מפתח שגוי' });
    const txt = fileFor_('PRIVATE_FILE', 'index-private.json').getBlob().getDataAsString();
    if (level === 'owner') return raw_(txt);
    return json_(guestIndex_(JSON.parse(txt)));
  }
  if (action === 'status') return raw_(fileFor_('REPORT_FILE', 'crawl-report.json').getBlob().getDataAsString());
  if (action === 'ping') return json_({ ok: true });
  return json_({ ok: false, error: 'unknown action' });
}

function checkKey_(key) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('key-fails') || 0);
  if (fails >= 20) return false;
  const level = !key ? '' : key === props_().getProperty('PRIVATE_KEY') ? 'owner' : key === (props_().getProperty('GUEST_KEY') || '207') ? 'guest' : '';
  if (!level) cache.put('key-fails', String(fails + 1), 600);
  return level;
}
// קוד אורח (207): כל השיעורים הפנימיים חוץ מהרבנים שברשימה
const GUEST_HIDE_RAVS = ['הרב ראובן ששון', 'הרב נתניאל חייט'];
function guestIndex_(idx) {
  const hide = idx.series.map(function (x) { return x[6] === 1 || GUEST_HIDE_RAVS.indexOf(String(x[0]).trim()) >= 0; });
  idx.series = idx.series.map(function (x, i) { return hide[i] ? ['', '', '', '', 0, ''] : x; });
  idx.folders = idx.folders.map(function (d) { return hide[d[2]] ? [d[0], '', d[2]] : d; });
  idx.files = idx.files.filter(function (f) { return !hide[idx.folders[f[2]][2]]; });
  idx.level = 'guest';
  return idx;
}

function raw_(s) { return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.JSON); }
function json_(o) { return raw_(JSON.stringify(o)); }

/* ---------- הודעות מהגולשים ---------- */
// גוף הבקשה: text/plain עם JSON { action:'message', name, contact, text, page }
function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.action !== 'message') return json_({ ok: false, error: 'unknown action' });
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get('msg-count') || 0);
    if (n > 30) return json_({ ok: false, error: 'נשלחו יותר מדי הודעות, נסו שוב מאוחר יותר' });
    cache.put('msg-count', String(n + 1), 3600);
    const clip = function (v, k) { return String(v || '').slice(0, k).trim(); };
    const name = clip(req.name, 80), contact = clip(req.contact, 120), text = clip(req.text, 3000), page = clip(req.page, 300);
    if (!text) return json_({ ok: false, error: 'ההודעה ריקה' });
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sh = ss.getSheetByName(MSG_SHEET) || ss.insertSheet(MSG_SHEET).setRightToLeft(true);
    if (sh.getLastRow() === 0) sh.appendRow(['תאריך', 'שם', 'דרך לחזור', 'הודעה', 'מאיזה עמוד']);
    sh.appendRow([new Date(), name, contact, text, page]);
    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: 'הודעה חדשה מאתר מאגר שיעורים' + (name ? ' – ' + name : ''),
      body: 'שם: ' + (name || '-') + '\nדרך לחזור: ' + (contact || '-') + '\n\n' + text + '\n\n(נשלח מעמוד: ' + (page || '-') + ')',
      name: 'מאגר שיעורים'
    });
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: 'השליחה נכשלה' });
  }
}

/* ---------- הגדרה ---------- */
/** להריץ פעם אחת: יוצר את הגיליון, מגדיר טריגר כל 10 דקות ומתחיל סריקה */
function setup() {
  DriveApp.getFileById(SHEET_ID).moveTo(dataFolder_());
  if (!props_().getProperty('PRIVATE_KEY')) props_().setProperty('PRIVATE_KEY', 'yair-' + Utilities.getUuid().slice(0, 8));
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('crawlStep').timeBased().everyMinutes(10).create();
  playlistTriggers_();
  write_('STATE_FILE', 'crawl-state.json', {});
  return crawlStep();
}

/** סריקה מלאה מחדש בהקדם (בלי לחכות 6 שעות) */
function recrawlNow() { props_().setProperty('LAST_DONE', '0'); write_('STATE_FILE', 'crawl-state.json', {}); return 'הסריקה תתחיל בהפעלה הבאה של הטריגר (עד 10 דקות)'; }

