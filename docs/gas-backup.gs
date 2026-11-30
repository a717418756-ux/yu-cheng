/* ══════════════════════════════════════════════════════════════
   Y.C. 多功能專用平台 — 雲端備份 Apps Script（v2）
   ──────────────────────────────────────────────────────────────
   安裝：script.google.com → 新增專案 → 把這整份貼上（取代原本內容）
        → 改下面的 PASSWORD → 部署 → 新增部署 → 網路應用程式
        → 執行身分「我」、存取權「任何人」→ 部署，複製網址貼到 App 設定頁
   已在用舊版：部署 → 管理部署 → ✏ 編輯 → 版本選「新版本」→ 部署（網址不變）

   比舊版多的功能（App 會自動偵測，舊版程式碼仍可使用）：
     · 每次備份前，把雲端上一份移到「YC_Platform_backup_history」資料夾，保留最近 KEEP 份
       → 就算某台裝置誤蓋，前幾份都還在，還原時可以選版本
     · info：只讀備份時間、裝置、筆數（存在檔案說明），不用下載整份
     · list：列出目前備份與歷史版本
   v3（v4.80）多了 Google 日曆同步（計畫表、里程碑 ↔ 你的 Google 日曆）：
     · 更新後重新部署時，Google 會再問一次權限，多了「日曆」→ 按允許
     · App 的事件寫進一個專用日曆「Y.C. 計畫」（自動建立，只動這個日曆）
     · 第一次：在編輯器上方函式選單選 ycAuthCalendar → 執行 → 審查權限 → 允許（網頁應用程式才有日曆權限）
     · 已經在用、裡面有 Azure 朗讀代理的舊腳本：可以只把下面「Google 日曆同步」那段和 doPost 的三個 cal 動作加進去
     · 你其他日曆的行程只讀，顯示在 App 的計畫表上，不會改到
   ══════════════════════════════════════════════════════════════ */

const PASSWORD = '請改成你的密碼';          // ← 必須與 App 設定頁的「自訂密碼」相同
const KEEP = 10;                             // 歷史版本保留份數
const HIST_FOLDER = 'YC_Platform_backup_history';
const FEATURES = ['info', 'list', 'history', 'calendar'];
const YC_CAL = 'Y.C. 計畫';                   // App 事件寫進這個日曆（只動這個）

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); }
  catch (err) { return out_({ ok: false, error: '請求格式錯誤' }); }
  // Azure 語音朗讀代理（tts.js；不需要密碼，要帶使用者自己的 Azure Key）。v4.80 補回：舊版雲端腳本有，新版漏掉會讓朗讀壞掉
  if (req.action === 'azure_tts') return out_(azureTTS_(req));
  if (String(req.password || '') !== PASSWORD) return out_({ ok: false, error: '密碼錯誤' });
  const name = String(req.filename || 'YC_Platform_backup.json');
  const lock = LockService.getScriptLock();   // 兩台裝置同時備份時排隊，不會互相打架
  try {
    lock.waitLock(30000);
    switch (req.action) {
      case 'backup':  return out_(backup_(name, req.data, req.info));
      case 'restore': return out_(restore_(name, req.fileId));
      case 'info':    return out_(info_(name));
      case 'list':    return out_(list_(name));
      case 'calList': return out_(calList_());
      case 'calPull': return out_(calPull_(req));
      case 'calPush': return out_(calPush_(req));
      default:        return out_({ ok: false, error: '不支援的動作：' + req.action });
    }
  } catch (err) {
    return out_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function doGet() { return out_({ ok: true, msg: 'Y.C. backup script v3' }); }

function out_(o) {
  o.features = FEATURES;
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function mainFile_(name) {
  const it = DriveApp.getFilesByName(name);
  let best = null;
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    if (inHistory_(f)) continue;
    if (!best || f.getLastUpdated() > best.getLastUpdated()) best = f;
  }
  return best;
}

function histFolder_() {
  const it = DriveApp.getFoldersByName(HIST_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(HIST_FOLDER);
}

function inHistory_(f) {
  const ps = f.getParents();
  while (ps.hasNext()) if (ps.next().getName() === HIST_FOLDER) return true;
  return false;
}

// 檔案說明裡存 { exportedAt, meta }；舊檔沒有就回傳 null
function descInfo_(f) {
  try { const o = JSON.parse(f.getDescription() || ''); return o && typeof o === 'object' ? o : null; }
  catch (e) { return null; }
}

function stamp_(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
}

function backup_(name, data, info) {
  if (typeof data !== 'string' || !data.length) return { ok: false, error: '沒有備份內容' };
  const old = mainFile_(name);
  if (old) {
    // 上一份移到歷史資料夾（改名帶時間），不是刪除
    const oi = descInfo_(old);
    const t = oi && oi.exportedAt ? new Date(oi.exportedAt) : old.getLastUpdated();
    old.setName(name.replace(/\.json$/i, '') + '_' + stamp_(t) + '.json');
    old.moveTo(histFolder_());
    prune_();
  }
  const f = DriveApp.createFile(Utilities.newBlob(data, 'application/json', name));
  if (info) { try { f.setDescription(JSON.stringify(info).slice(0, 4000)); } catch (e) {} }
  return { ok: true, id: f.getId() };
}

function prune_() {
  const files = [];
  const it = histFolder_().getFiles();
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) files.push(f); }
  files.sort((a, b) => b.getLastUpdated() - a.getLastUpdated());
  files.slice(KEEP).forEach(f => f.setTrashed(true));
}

function restore_(name, fileId) {
  let f;
  if (fileId) {
    f = DriveApp.getFileById(fileId);
    if (!inHistory_(f) && f.getName() !== name) return { ok: false, error: '不是備份檔' };
  } else {
    f = mainFile_(name);
  }
  if (!f) return { ok: false, error: '找不到備份檔' };
  return { ok: true, data: f.getBlob().getDataAsString('UTF-8'), info: descInfo_(f) };
}

function info_(name) {
  const f = mainFile_(name);
  if (!f) return { ok: true, info: null };
  const i = descInfo_(f) || {};
  if (!i.exportedAt) i.exportedAt = f.getLastUpdated().toISOString();   // 舊版備份：以檔案修改時間代替
  i.size = f.getSize();
  return { ok: true, info: i };
}

function list_(name) {
  const rows = [];
  const cur = mainFile_(name);
  if (cur) rows.push(row_(cur, true));
  const it = histFolder_().getFiles();
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) rows.push(row_(f, false)); }
  rows.sort((a, b) => (b.current - a.current) || (b.time < a.time ? -1 : 1));
  return { ok: true, files: rows };
}

function row_(f, current) {
  const i = descInfo_(f);
  return { id: f.getId(), name: f.getName(), current: current, size: f.getSize(),
           updated: f.getLastUpdated().toISOString(),
           time: (i && i.exportedAt) || f.getLastUpdated().toISOString(), info: i };
}

/* ── Google 日曆同步（v3）──────────────────────────────────────── */
function ycCal_() {
  const L = CalendarApp.getCalendarsByName(YC_CAL);
  if (L.length) return L[0];
  const c = CalendarApp.createCalendar(YC_CAL);
  try { c.setColor(CalendarApp.Color.BLUE); } catch (e) {}
  return c;
}
function ymd_(d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }
function day_(s) { const a = String(s).split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]); }

// 你的日曆清單（不含「Y.C. 計畫」）
function calList_() {
  const yc = CalendarApp.getCalendarsByName(YC_CAL).map(c => c.getId());
  const cals = CalendarApp.getAllCalendars().filter(c => yc.indexOf(c.getId()) < 0).map(c => ({
    id: c.getId(), name: c.getName(), color: c.getColor(), primary: c.isMyPrimaryCalendar ? c.isMyPrimaryCalendar() : false,
    hidden: c.isHidden ? c.isHidden() : false
  }));
  return { ok: true, calendars: cals };
}

// 讀你的日曆行程（只讀）：req.from / req.to = 'YYYY-MM-DD'（含），req.ids = 要讀的日曆
function calPull_(req) {
  const from = day_(req.from), to = day_(req.to); to.setDate(to.getDate() + 1);
  const yc = CalendarApp.getCalendarsByName(YC_CAL).map(c => c.getId());
  const ids = Array.isArray(req.ids) && req.ids.length ? req.ids : [CalendarApp.getDefaultCalendar().getId()];
  const out = [];
  ids.forEach(id => {
    if (yc.indexOf(id) >= 0) return;
    const c = CalendarApp.getCalendarById(id); if (!c) return;
    const cn = c.getName(), cc = c.getColor();
    c.getEvents(from, to).forEach(ev => {
      if (out.length >= 1500) return;
      const all = ev.isAllDayEvent();
      let e2 = all ? ev.getAllDayEndDate() : ev.getEndTime();
      out.push({
        gid: ev.getId() + '@' + (all ? ymd_(ev.getAllDayStartDate()) : ev.getStartTime().getTime()),
        cal: id, calName: cn, color: cc, title: ev.getTitle() || '（無標題）', allDay: all,
        start: all ? ymd_(ev.getAllDayStartDate()) : ev.getStartTime().getTime(),
        end: all ? ymd_(new Date(e2.getTime() - 86400000)) : e2.getTime(),   // 全天：含最後一天
        loc: ev.getLocation() || '', desc: String(ev.getDescription() || '').slice(0, 500)
      });
    });
  });
  return { ok: true, events: out };
}

// 把 App 的事件寫進「Y.C. 計畫」：同一範圍內以 App 為準（新增、修改、刪掉 App 已經沒有的）
//   req.events = [{ k, title, allDay, start, end, desc, remind }]
//   全天：start/end = 'YYYY-MM-DD'（end 含）；有時間：毫秒；remind = 提前幾分鐘提醒（-1 不提醒）
function calPush_(req) {
  const cal = ycCal_();
  const from = day_(req.from), to = day_(req.to); to.setDate(to.getDate() + 1);
  const want = {}; (req.events || []).forEach(e => { if (e && e.k) want[e.k] = e; });
  const sig = e => JSON.stringify([e.title, !!e.allDay, e.start, e.end, e.desc || '', e.remind == null ? -1 : e.remind]);
  let add = 0, upd = 0, del = 0, keep = 0;
  const met = {}, same = {};
  cal.getEvents(from, to).forEach(ev => {
    const k = ev.getTag('yck');
    if (!k || !want[k] || met[k]) { ev.deleteEvent(); del++; return; }   // App 已經沒有，或重複
    met[k] = true;
    if (ev.getTag('ycs') === sig(want[k])) { same[k] = true; keep++; return; }
    ev.deleteEvent(); upd++;                                              // 改過：刪掉重建
  });
  Object.keys(want).forEach(k => {
    if (same[k]) return;
    const e = want[k];
    const ev = e.allDay
      ? (e.end && e.end !== e.start
          ? cal.createAllDayEvent(e.title, day_(e.start), new Date(day_(e.end).getTime() + 86400000), { description: e.desc || '' })
          : cal.createAllDayEvent(e.title, day_(e.start), { description: e.desc || '' }))
      : cal.createEvent(e.title, new Date(e.start), new Date(e.end), { description: e.desc || '' });
    ev.setTag('yck', k); ev.setTag('ycs', sig(e));
    ev.removeAllReminders();
    if (e.remind != null && e.remind >= 0) ev.addPopupReminder(e.remind);
    add++;
  });
  return { ok: true, added: add - upd, updated: upd, deleted: del, kept: keep, calendar: YC_CAL };
}

// 第一次用日曆：在編輯器選這個函式按「執行」，Google 會問日曆權限 → 允許
function ycAuthCalendar() { return CalendarApp.getAllCalendars().length; }

/* ── Azure 語音朗讀代理（繞過 CORS）──────────────────────────────── */
function azureTTS_(body) {
  const azureKey = body.azureKey, text = body.text || '';
  const voiceName = body.voiceName || 'zh-TW-HsiaoChenNeural', rate = parseFloat(body.rate || 1.0);
  const region = String(body.region || 'eastasia').replace(/[^a-z0-9]/gi, '');
  if (!azureKey) return { ok: false, error: '未提供 Azure Key' };
  if (!text) return { ok: false, error: '未提供文字' };
  const rateStr = rate === 1.0 ? '+0%' : rate > 1.0 ? '+' + Math.round((rate - 1) * 100) + '%' : '-' + Math.round((1 - rate) * 100) + '%';
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-TW"><voice name="' + esc(voiceName)
    + '"><prosody rate="' + rateStr + '">' + esc(text) + '</prosody></voice></speak>';
  const res = UrlFetchApp.fetch('https://' + region + '.tts.speech.microsoft.com/cognitiveservices/v1', {
    method: 'post', payload: ssml, muteHttpExceptions: true,
    headers: { 'Ocp-Apim-Subscription-Key': azureKey, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-16khz-32kbitrate-mono-mp3' },
  });
  if (res.getResponseCode() !== 200) return { ok: false, error: 'Azure HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 100) };
  return { ok: true, audio: Utilities.base64Encode(res.getContent()) };
}
