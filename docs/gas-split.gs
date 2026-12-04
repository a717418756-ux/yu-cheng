/* ══════════════════════════════════════════════════════════════
   Y.C. 分帳共享 — Apps Script（v1，v4.84）
   讓朋友用一個連結一起記分帳：不用裝 App、不用登入，你的 App 會自動收回大家記的帳。
   ──────────────────────────────────────────────────────────────
   安裝（約 3 分鐘，只要做一次）：
     1. script.google.com → 新增專案 → 把這整份貼上（取代原本內容）→ 存檔
     2. 部署 → 新增部署 → 類型選「網頁應用程式」
        → 執行身分「我」、存取權「任何人」→ 部署 → 授權（Google 雲端硬碟）
     3. 複製「網頁應用程式」網址，貼到 App：記帳 → ✈️ 分帳 → 群組 → 設定 → 🔗 一起記
   不用改任何東西、也不用設密碼：
     · App 第一次連上時會自動登記成「擁有者」，之後只有這支 App 能開分享、改設定、刪資料
     · 換手機：雲端備份還原後就能繼續用；真的要重設，在上方函式選單選 ycResetOwner → 執行
   這支程式跟「雲端備份」那支分開：就算朋友拿到網址，也只碰得到你分享出去的分帳，
   碰不到你的備份、日曆。資料存在你自己的 Google 雲端硬碟「YC_分帳共享」資料夾。
   朋友打開時，頁面上方會有一行 Google 加的「此應用程式由其他使用者建立」，這是正常的。
   更新程式：部署 → 管理部署 → ✏ 編輯 → 版本選「新版本」→ 部署（網址不變）
   ══════════════════════════════════════════════════════════════ */

const SP_VER = 2;   // 2：分帳可以「按比例」（mode pct）
const SP_FOLDER = 'YC_分帳共享';
const SP_MAX = { exps: 1000, mem: 40, log: 300, writesPerHour: 400, pinTries: 10 };

// ── 入口 ─────────────────────────────────────────────────────
function doGet(e) {
  const t = String((e && e.parameter && e.parameter.t) || '');
  if (!t) return json_({ ok: true, msg: 'Y.C. split share v' + SP_VER });
  const ok = /^[A-Za-z0-9]{20,64}$/.test(t);
  return HtmlService.createHtmlOutput(GUEST_HTML.replace('"__TOKEN__"', JSON.stringify(ok ? t : '')))
    .setTitle('一起記分帳')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: '請求格式錯誤' }); }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const P = PropertiesService.getScriptProperties();
    const key = String(req.key || '');
    if (key.length < 24) return json_({ ok: false, error: '缺少擁有者金鑰' });
    const own = P.getProperty('OWNER');
    if (req.action === 'hello') {
      if (!own) { P.setProperty('OWNER', hash_(key)); return json_({ ok: true, ver: SP_VER, first: true }); }
      if (own !== hash_(key)) return json_({ ok: false, error: '這支分帳程式已經被別的裝置登記了（要重設：在 Apps Script 執行 ycResetOwner）', owner: true });
      return json_({ ok: true, ver: SP_VER });
    }
    if (!own || own !== hash_(key)) return json_({ ok: false, error: '擁有者金鑰不對', owner: true });
    switch (req.action) {
      case 'create': return json_(oCreate_(req));
      case 'sync':   return json_(oSync_(req));
      case 'drop':   return json_(oDrop_(req));
      default:       return json_({ ok: false, error: '不支援的動作：' + req.action });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// 換手機又沒有備份時：在編輯器執行這個，App 下次連線會重新登記成擁有者（已分享的連結都還在）
function ycResetOwner() { PropertiesService.getScriptProperties().deleteProperty('OWNER'); return 'ok'; }

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function rid_(n) { return Utilities.getUuid().replace(/-/g, '').slice(0, n); }
function now_() { return Date.now(); }

// ── 存取（每個分享一個檔案）────────────────────────────────────
function folder_() {
  const it = DriveApp.getFoldersByName(SP_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(SP_FOLDER);
}
function load_(tok) {
  if (!/^[A-Za-z0-9]{20,64}$/.test(String(tok || ''))) return null;
  const fid = PropertiesService.getScriptProperties().getProperty('f_' + tok);
  if (!fid) return null;
  try {
    const f = DriveApp.getFileById(fid);
    if (f.isTrashed()) return null;
    return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
  } catch (e) { return null; }
}
function save_(st) {
  const P = PropertiesService.getScriptProperties(), k = 'f_' + st.tok, fid = P.getProperty(k), body = JSON.stringify(st);
  if (fid) { try { DriveApp.getFileById(fid).setContent(body); return; } catch (e) {} }
  const f = folder_().createFile('share_' + st.tok.slice(0, 8) + '.json', body, 'application/json');
  f.setDescription('Y.C. 分帳共享：' + st.trip.name);
  P.setProperty(k, f.getId());
}

// 狀態：on＝可以記；ro＝只能看；off＝打不開
function status_(st) {
  if (st.closed) return 'off';
  return now_() > st.exp ? (st.after === 'ro' ? 'ro' : 'off') : 'on';
}

// ── 資料檢查（朋友送來的帳一律重新整理過才存）─────────────────────
function num_(v) { const x = typeof v === 'number' ? v : parseFloat(String(v)); return isFinite(x) ? x : NaN; }
function cents_(v) { return Math.round(num_(v) * 100); }
function str_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }
function cleanExp_(x, st) {
  if (!x || typeof x !== 'object') throw new Error('帳目格式錯誤');
  const mem = {}; st.trip.members.forEach(function (m) { mem[m.id] = 1; });
  const base = st.trip.base, o = {};
  o.kind = x.kind === 'pay' ? 'pay' : 'exp';
  o.date = String(x.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(o.date)) throw new Error('日期格式錯誤');
  o.title = str_(x.title, 40);
  const a = num_(x.amount);
  if (!(a > 0 && a < 1e10)) throw new Error('金額不對');
  o.amount = Math.round(a * 100) / 100;
  o.at = num_(x.at) > 0 ? Math.floor(num_(x.at)) : now_();
  if (o.kind === 'pay') {
    o.cur = base; o.rate = 1; o.title = o.title || '還款';
    o.from = String(x.from || ''); o.to = String(x.to || '');
    if (!mem[o.from] || !mem[o.to] || o.from === o.to) throw new Error('還款的人不對');
    return o;
  }
  o.cur = String(x.cur || '');
  if (!/^[A-Z]{3}$/.test(o.cur)) throw new Error('幣別不對');
  o.rate = o.cur === base ? 1 : num_(x.rate);
  if (!(o.rate > 0 && o.rate < 1e6)) throw new Error('匯率不對');
  o.cat = str_(x.cat, 24) || 'other';
  o.mode = ['eq', 'share', 'pct', 'amt'].indexOf(x.mode) >= 0 ? x.mode : 'eq';
  o.parts = {};
  let any = 0, ps = 0;
  Object.keys(x.parts || {}).forEach(function (k) {
    if (!mem[k]) return;
    const v = num_(x.parts[k]);
    if (!(v > 0)) return;
    o.parts[k] = o.mode === 'eq' ? 1 : Math.round(v * 100) / 100; any++; ps += o.parts[k];
  });
  if (!any) throw new Error('至少要分給一個人');
  if (o.mode === 'amt' && cents_(ps) !== cents_(o.amount)) throw new Error('指定金額加起來和總額不一樣');
  if (o.mode === 'pct' && cents_(ps) !== 10000) throw new Error('比例加起來要 100%');
  if (x.payers && typeof x.payers === 'object') {
    const p = {}; let n = 0, s = 0;
    Object.keys(x.payers).forEach(function (k) { const v = num_(x.payers[k]); if (mem[k] && v > 0) { p[k] = Math.round(v * 100) / 100; n++; s += p[k]; } });
    if (!n) throw new Error('沒有人付錢');
    if (cents_(s) !== cents_(o.amount)) throw new Error('付款加起來和總額不一樣');
    if (n === 1) o.payer = Object.keys(p)[0]; else o.payers = p;
  } else {
    o.payer = String(x.payer || '');
    if (!mem[o.payer]) throw new Error('付錢的人不對');
  }
  return o;
}
function cleanTrip_(tr, old) {
  const t = old ? JSON.parse(JSON.stringify(old)) : { members: [], rates: {}, cats: [] };
  t.name = str_(tr.name, 30) || t.name || '分帳';
  if (/^[A-Z]{3}$/.test(String(tr.base || ''))) t.base = tr.base;
  if (Array.isArray(tr.cats)) t.cats = tr.cats.slice(0, 60).map(function (c) { return { id: str_(c.id, 24), icon: str_(c.icon, 8), name: str_(c.name, 12) }; });
  if (tr.rates && typeof tr.rates === 'object') Object.keys(tr.rates).forEach(function (k) { const v = num_(tr.rates[k]); if (/^[A-Z]{3}$/.test(k) && v > 0) t.rates[k] = v; });
  t.me = str_(tr.me, 16) || t.me || '';
  return t;
}
function cleanMembers_(list) {
  const seen = {};
  return (Array.isArray(list) ? list : []).map(function (m) { return { id: str_(m && m.id, 16), name: str_(m && m.name, 12) }; })
    .filter(function (m) { if (!m.id || !m.name || seen[m.id]) return false; seen[m.id] = 1; return true; }).slice(0, SP_MAX.mem);
}
function log_(st, who, act, e, g) {
  const x = { at: now_(), who: who, act: act, t: e ? str_(e.title, 40) : '', a: e ? e.amount : 0, c: e ? (e.cur || st.trip.base) : '' };
  if (g) x.g = 1;                                  // 朋友做的（App 收到時會提醒）
  st.log.push(x);
  if (st.log.length > SP_MAX.log) st.log = st.log.slice(-SP_MAX.log);
}
function mName_(st, id) { const m = st.trip.members.filter(function (x) { return x.id === id; })[0]; return m ? m.name : '?'; }
function list_(st) { return Object.keys(st.exps).map(function (k) { return st.exps[k]; }); }

// ── 擁有者（App）──────────────────────────────────────────────
function oView_(st) {
  return { ok: true, sv: SP_VER, tok: st.tok, status: status_(st), exp: st.exp, after: st.after, perm: st.perm, join: st.join, pin: !!st.pin,
    closed: !!st.closed, rev: st.rev, members: st.trip.members, rates: st.trip.rates, exps: list_(st), log: st.log.slice(-80), now: now_() };
}
function applyCfg_(st, c) {
  if (!c) return;
  if (num_(c.exp) > 0) st.exp = Math.floor(num_(c.exp));
  if (c.after === 'ro' || c.after === 'off') st.after = c.after;
  if (['ro', 'own', 'all'].indexOf(c.perm) >= 0) st.perm = c.perm;
  if (typeof c.join === 'boolean') st.join = c.join;
  if (typeof c.closed === 'boolean') st.closed = c.closed;
  if (c.pin === '') st.pin = '';
  else if (c.pin != null) { const p = str_(c.pin, 12); if (p.length < 4) throw new Error('通行碼至少 4 個字'); st.pin = hash_(st.tok + ':' + p); }
}
function oCreate_(req) {
  const tr = req.trip || {};
  const st = { v: SP_VER, tok: rid_(32) + rid_(8), created: now_(), exp: now_() + 7 * 86400000, after: 'ro', perm: 'own', join: true, pin: '', closed: false,
    trip: cleanTrip_(tr, null), exps: {}, rev: 1, log: [] };
  st.trip.members = cleanMembers_(tr.members);
  if (st.trip.members.length < 2) throw new Error('至少要兩位成員');
  if (!st.trip.base) throw new Error('缺少結算幣別');
  applyCfg_(st, req.cfg);
  (Array.isArray(tr.exps) ? tr.exps : []).slice(0, SP_MAX.exps).forEach(function (x) {
    try { const o = cleanExp_(x, st); o.id = str_(x.id, 40) || 'e' + rid_(10); o.by = x.by && x.by.g ? x.by : { o: 1 }; o.upd = now_(); o.rev = 1; st.exps[o.id] = o; } catch (e) {}
  });
  log_(st, mName_(st, st.trip.me) || '開帳的人', 'open', null);
  save_(st);
  return oView_(st);
}
function oSync_(req) {
  const st = load_(req.tok);
  if (!st) return { ok: false, gone: true, error: '雲端上找不到這個分享（可能已刪除）' };
  const before = JSON.stringify(st);
  if (req.trip) {
    const tr = req.trip, rm = {};
    (Array.isArray(req.rmMem) ? req.rmMem : []).forEach(function (id) { rm[id] = 1; });
    st.trip = cleanTrip_(tr, st.trip);
    if (Array.isArray(tr.members)) {
      const mine = cleanMembers_(tr.members), ids = {};
      mine.forEach(function (m) { ids[m.id] = 1; });
      // 朋友自己加入的成員：App 還沒收到前不要被蓋掉
      st.trip.members = mine.concat(st.trip.members.filter(function (m) { return !ids[m.id] && !rm[m.id]; })).slice(0, SP_MAX.mem);
    }
  }
  applyCfg_(st, req.cfg);
  const who = mName_(st, st.trip.me) || '開帳的人';
  (Array.isArray(req.put) ? req.put : []).forEach(function (x) {
    const o = cleanExp_(x, st), id = str_(x.id, 40);
    if (!id) return;
    const old = st.exps[id];
    if (!old && Object.keys(st.exps).length >= SP_MAX.exps) throw new Error('帳目太多了（上限 ' + SP_MAX.exps + ' 筆）');
    o.id = id; o.by = old ? old.by : { o: 1 }; o.upd = now_(); o.rev = ++st.rev; st.exps[id] = o;
    log_(st, who, old ? 'edit' : (o.kind === 'pay' ? 'pay' : 'add'), o);
  });
  (Array.isArray(req.del) ? req.del : []).forEach(function (id) {
    const old = st.exps[id]; if (!old) return;
    delete st.exps[id]; st.rev++; log_(st, who, 'del', old);
  });
  if (JSON.stringify(st) !== before) save_(st);   // 沒變就不寫雲端硬碟（快很多）
  return oView_(st);
}
function oDrop_(req) {
  const P = PropertiesService.getScriptProperties(), fid = P.getProperty('f_' + req.tok);
  if (fid) { try { DriveApp.getFileById(fid).setTrashed(true); } catch (e) {} P.deleteProperty('f_' + req.tok); }
  return { ok: true };
}

// ── 朋友（網頁，用 google.script.run 呼叫）─────────────────────
function gView_(st, me) {
  const t = st.trip;
  return { ok: true, status: status_(st), exp: st.exp, after: st.after, perm: st.perm, join: st.join, rev: st.rev, now: now_(),
    name: t.name, base: t.base, members: t.members, cats: t.cats, rates: t.rates, owner: t.me,
    exps: list_(st).map(function (e) { const o = JSON.parse(JSON.stringify(e)); delete o.upd; return o; }), log: st.log.slice(-80), me: me || '' };
}
function gOpen_(tok, pin, write) {
  const st = load_(tok);
  if (!st) throw new Error('GONE:這個連結無效或已經刪除');
  const s = status_(st);
  if (s === 'off') throw new Error('OFF:' + (st.closed ? '開帳的人已經關閉這個連結' : '這個連結已經過期'));
  if (st.pin) {
    const C = CacheService.getScriptCache(), ck = 'pf_' + tok, n = +(C.get(ck) || 0);
    if (n >= SP_MAX.pinTries) throw new Error('PIN:通行碼錯太多次，10 分鐘後再試');
    if (hash_(tok + ':' + str_(pin, 12)) !== st.pin) { C.put(ck, String(n + 1), 600); throw new Error('PIN:' + (pin ? '通行碼不對' : '請輸入通行碼')); }
  }
  if (write) {
    if (s !== 'on') throw new Error('RO:連結已經到期，現在只能看');
    if (st.perm === 'ro') throw new Error('RO:開帳的人設定成只能看');
    const C = CacheService.getScriptCache(), wk = 'w_' + tok, n = +(C.get(wk) || 0);
    if (n >= SP_MAX.writesPerHour) throw new Error('改太多次了，請稍後再試');
    C.put(wk, String(n + 1), 3600);
  }
  return st;
}
function gLock_(fn) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); return fn(); }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  finally { try { lock.releaseLock(); } catch (x) {} }
}
function gMember_(st, who) {
  if (!st.trip.members.some(function (m) { return m.id === who; })) throw new Error('請先選你是誰');
}
function gCan_(st, who, e) { return st.perm === 'all' || (e && e.by && e.by.g && e.by.m === who); }

function gGet(tok, pin) {
  try { return gView_(gOpen_(tok, pin, false)); }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
}
function gPut(tok, pin, who, x) {
  return gLock_(function () {
    const st = gOpen_(tok, pin, true);
    gMember_(st, who);
    const id = str_(x && x.id, 40), old = id ? st.exps[id] : null;
    if (id && !old) throw new Error('這筆已經被刪掉了');
    if (old && !gCan_(st, who, old)) throw new Error('這筆不是你記的，不能改');
    if (!old && Object.keys(st.exps).length >= SP_MAX.exps) throw new Error('帳目太多了');
    const o = cleanExp_(x, st);
    o.id = old ? id : 'x' + rid_(12);
    o.at = old ? old.at : now_();
    o.by = old ? old.by : { g: 1, m: who };
    o.upd = now_(); o.rev = ++st.rev;
    if (o.kind === 'exp' && o.cur !== st.trip.base) st.trip.rates[o.cur] = o.rate;
    st.exps[o.id] = o;
    log_(st, mName_(st, who), old ? 'edit' : (o.kind === 'pay' ? 'pay' : 'add'), o, true);
    save_(st);
    const v = gView_(st, who); v.saved = o.id; return v;
  });
}
function gDel(tok, pin, who, id) {
  return gLock_(function () {
    const st = gOpen_(tok, pin, true);
    gMember_(st, who);
    const old = st.exps[id];
    if (!old) return gView_(st, who);
    if (!gCan_(st, who, old)) throw new Error('這筆不是你記的，不能刪');
    delete st.exps[id]; st.rev++;
    log_(st, mName_(st, who), 'del', old, true);
    save_(st);
    return gView_(st, who);
  });
}
function gJoin(tok, pin, name) {
  return gLock_(function () {
    const st = gOpen_(tok, pin, true);
    if (!st.join) throw new Error('開帳的人沒有開放加入新成員');
    const n = str_(name, 12);
    if (!n) throw new Error('請輸入名字');
    const same = st.trip.members.filter(function (m) { return m.name === n; })[0];
    if (same) { const v = gView_(st, same.id); v.joined = same.id; return v; }
    if (st.trip.members.length >= SP_MAX.mem) throw new Error('成員太多了');
    const m = { id: 'j' + rid_(6), name: n };
    st.trip.members.push(m); st.rev++;
    log_(st, n, 'join', null, true);
    save_(st);
    const v = gView_(st, m.id); v.joined = m.id; return v;
  });
}

// ── 朋友看到的網頁（由 tools/build_gas_split.py 從 docs/split-guest.html 產生，不要手改這一行）──
const GUEST_HTML = "<!DOCTYPE html>\n<html lang=\"zh-Hant\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<title>一起記分帳</title>\n<style>\n:root{ --bg:#f5f6f8; --card:#fff; --t0:#1b1f24; --t1:#4a525c; --t2:#8a929c; --bd:#e3e6ea; --ac:#3b7ddd; --in:#2e9e66; --out:#d9466f; --warn:#c98a00; --chip:#eef1f5; }\n@media (prefers-color-scheme: dark){ :root{ --bg:#14171b; --card:#1e2228; --t0:#eef1f4; --t1:#c2c8cf; --t2:#8a929c; --bd:#2e343c; --ac:#6ea8fe; --in:#4caf7d; --out:#ef7a9e; --warn:#e0a020; --chip:#2a3038; } }\n*{ box-sizing:border-box; -webkit-tap-highlight-color:transparent; }\nhtml,body{ margin:0; background:var(--bg); color:var(--t0); font:15px/1.5 -apple-system,BlinkMacSystemFont,\"Noto Sans TC\",\"PingFang TC\",\"Microsoft JhengHei\",sans-serif; }\nbody{ padding:0 0 96px; }\nbutton,input,select,textarea{ font:inherit; color:inherit; }\n.wrap{ max-width:560px; margin:0 auto; padding:12px 16px; }\n.hd{ display:flex; align-items:center; gap:10px; padding:6px 0 10px; }\n.hd h1{ flex:1; min-width:0; margin:0; font-size:19px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n.hd button{ border:none; background:var(--chip); border-radius:10px; padding:7px 11px; cursor:pointer; }\n.st{ font-size:12.5px; color:var(--t2); margin:-6px 0 10px; }\n.st b{ color:var(--warn); }\n.card{ background:var(--card); border:1px solid var(--bd); border-radius:14px; padding:12px 14px; margin-bottom:12px; }\n.sum{ display:flex; gap:8px; }\n.sum div{ flex:1; background:var(--card); border:1px solid var(--bd); border-radius:12px; padding:8px 10px; min-width:0; }\n.sum small{ display:block; font-size:11.5px; color:var(--t2); }\n.sum b{ font-size:16px; font-variant-numeric:tabular-nums; white-space:nowrap; }\n.in{ color:var(--in); } .out{ color:var(--out); }\n.seg{ display:flex; background:var(--chip); border-radius:11px; padding:3px; margin:12px 0 8px; }\n.seg button{ flex:1; border:none; background:none; border-radius:9px; padding:7px 0; cursor:pointer; color:var(--t1); }\n.seg button.on{ background:var(--card); color:var(--t0); font-weight:700; box-shadow:0 1px 3px rgba(0,0,0,.12); }\n.dayh{ display:flex; justify-content:space-between; font-size:12.5px; color:var(--t2); margin:12px 2px 4px; }\n.row{ display:flex; align-items:center; gap:10px; background:var(--card); border:1px solid var(--bd); border-radius:12px; padding:9px 12px; margin-bottom:6px; }\n.row.tap{ cursor:pointer; }\n.row .ic{ font-size:20px; flex:none; width:26px; text-align:center; }\n.row .tx{ flex:1; min-width:0; }\n.row .tx b{ display:block; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n.row .tx small{ display:block; font-size:12px; color:var(--t2); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n.row .am{ flex:none; text-align:right; font-variant-numeric:tabular-nums; }\n.row .am b{ display:block; }\n.row .am small{ display:block; font-size:11.5px; color:var(--t2); }\n.mine{ display:inline-block; font-size:10.5px; padding:0 6px; border-radius:6px; background:var(--chip); color:var(--ac); margin-left:4px; vertical-align:1px; }\n.none{ text-align:center; color:var(--t2); padding:24px 0; }\n.dim{ font-size:12.5px; color:var(--t2); margin:6px 2px; }\n.h{ font-size:13px; font-weight:700; color:var(--t1); margin:14px 2px 6px; }\n.fab{ position:fixed; left:50%; transform:translateX(-50%); bottom:calc(18px + env(safe-area-inset-bottom)); border:none; border-radius:999px; background:var(--ac); color:#fff; font-weight:700; font-size:16px; padding:13px 28px; box-shadow:0 4px 14px rgba(0,0,0,.25); cursor:pointer; }\n.btn{ border:none; border-radius:11px; background:var(--ac); color:#fff; font-weight:700; padding:11px 16px; cursor:pointer; }\n.btn.sec{ background:var(--chip); color:var(--t0); font-weight:600; }\n.btn.del{ background:none; color:var(--out); }\n.btn:disabled{ opacity:.5; }\n.chips{ display:flex; flex-wrap:wrap; gap:6px; }\n.chips button{ border:1px solid var(--bd); background:var(--card); border-radius:999px; padding:7px 13px; cursor:pointer; }\n.chips button.on{ border-color:var(--ac); color:var(--ac); font-weight:700; background:var(--chip); }\n.inp{ width:100%; padding:10px 12px; border-radius:11px; border:1px solid var(--bd); background:var(--card); }\n.amt{ display:flex; gap:8px; }\n.amt input{ flex:1; min-width:0; font-size:24px; font-weight:700; padding:8px 12px; border-radius:11px; border:1px solid var(--bd); background:var(--card); }\n.amt select{ flex:none; border-radius:11px; border:1px solid var(--bd); background:var(--card); padding:0 8px; font-weight:700; }\n.lbl{ display:block; font-size:12.5px; color:var(--t2); margin:10px 2px 4px; }\n.r2{ display:flex; gap:8px; } .r2 > *{ flex:1; min-width:0; }\n.mr{ display:flex; align-items:center; gap:8px; padding:6px 2px; }\n.mr span{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n.mr input[type=checkbox]{ width:20px; height:20px; margin:0; flex:none; }\n.mr input.v{ width:84px; flex:none; text-align:right; padding:6px 8px; border-radius:9px; border:1px solid var(--bd); background:var(--card); }\n.mr small{ flex:none; font-size:12px; color:var(--t2); }\n.mr em{ flex:none; min-width:70px; text-align:right; font-style:normal; font-size:12.5px; color:var(--ac); font-variant-numeric:tabular-nums; }\n.prev{ font-size:13px; margin:8px 2px; min-height:20px; }\n.warnt{ color:var(--warn); font-weight:700; }\n.acts{ display:flex; gap:8px; justify-content:flex-end; margin-top:14px; }\n.mask{ position:fixed; inset:0; background:rgba(0,0,0,.45); display:flex; align-items:flex-end; justify-content:center; z-index:10; }\n.sheet{ background:var(--bg); width:100%; max-width:560px; max-height:92vh; overflow:auto; border-radius:18px 18px 0 0; padding:14px 16px calc(18px + env(safe-area-inset-bottom)); }\n.sheet h2{ font-size:17px; margin:0 0 6px; display:flex; justify-content:space-between; align-items:center; }\n.sheet h2 button{ border:none; background:none; font-size:22px; color:var(--t2); cursor:pointer; }\n.bal{ display:flex; align-items:center; gap:8px; padding:7px 2px; }\n.bal span{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }\n.bal b{ flex:none; font-variant-numeric:tabular-nums; }\n.toast{ position:fixed; left:50%; bottom:90px; transform:translateX(-50%); background:rgba(20,20,20,.9); color:#fff; padding:9px 16px; border-radius:10px; font-size:14px; z-index:20; max-width:90%; text-align:center; }\n.log{ font-size:13px; padding:6px 2px; border-bottom:1px solid var(--bd); display:flex; gap:8px; }\n.log time{ flex:none; color:var(--t2); font-size:12px; width:78px; }\n.big{ text-align:center; padding:40px 10px; }\n.big div{ font-size:44px; }\n.spin{ text-align:center; color:var(--t2); padding:40px 0; }\n.hint{ font-size:12px; color:var(--t2); margin:3px 2px 0; min-height:16px; }\n</style>\n</head>\n<body>\n<div class=\"wrap\" id=\"app\"><div class=\"spin\">讀取中…</div></div>\n<div id=\"ov\"></div>\n<script>\nvar TOK = \"__TOKEN__\";\nvar CURS = [['TWD','台幣','',0],['JPY','日圓','¥',0],['KRW','韓元','₩',0],['USD','美元','US$',2],['EUR','歐元','€',2],['HKD','港幣','HK$',2],\n  ['CNY','人民幣','CN¥',2],['MOP','澳門幣','MOP$',2],['THB','泰銖','฿',2],['VND','越南盾','₫',0],['SGD','新加坡幣','S$',2],['MYR','馬幣','RM',2],\n  ['PHP','菲律賓披索','₱',2],['IDR','印尼盾','Rp',0],['GBP','英鎊','£',2],['AUD','澳幣','A$',2],['NZD','紐幣','NZ$',2],['CAD','加幣','C$',2],['CHF','瑞士法郎','CHF ',2]];\nvar WD = ['日','一','二','三','四','五','六'];\nvar S = { d:null, me:'', pin:'', tab:'list', busy:false, err:'' };\n\n// ── 小工具 ──\nfunction esc(s){ return String(s == null ? '' : s).replace(/[&<>\"']/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '\"':'&quot;', \"'\":'&#39;' }[c]; }); }\nfunction $(id){ return document.getElementById(id); }\nfunction cur(c){ for(var i = 0; i < CURS.length; i++) if(CURS[i][0] === c) return CURS[i]; return [c, c, c + ' ', 2]; }\nfunction dec(c){ return cur(c)[3]; }\nfunction fmtU(u, c){ var d = dec(c); return cur(c)[2] + (u / Math.pow(10, d)).toLocaleString('zh-TW', { maximumFractionDigits:d }); }\nfunction fmtA(a, c){ return cur(c)[2] + (+a || 0).toLocaleString('zh-TW', { maximumFractionDigits:dec(c) }); }\nfunction cents(a){ return Math.round((+a || 0) * 100); }\nfunction today(){ var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }\nfunction evalAmt(s){\n  s = String(s || '').replace(/[，,\\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');\n  if(!s) return NaN;\n  if(!/^[0-9.+\\-*/()]+$/.test(s)) return NaN;\n  // 小算式：+ − × ÷ 和括號（不用 eval）\n  var i = 0;\n  function num(){\n    if(s[i] === '('){ i++; var v = add(); if(s[i] !== ')') throw 0; i++; return v; }\n    if(s[i] === '-'){ i++; return -num(); }\n    var m = /^(\\d+\\.?\\d*|\\.\\d+)/.exec(s.slice(i)); if(!m) throw 0; i += m[0].length; return +m[0];\n  }\n  function mul(){ var v = num(); while(s[i] === '*' || s[i] === '/'){ var o = s[i++], w = num(); v = o === '*' ? v * w : v / w; } return v; }\n  function add(){ var v = mul(); while(s[i] === '+' || s[i] === '-'){ var o = s[i++], w = mul(); v = o === '+' ? v + w : v - w; } return v; }\n  try{ var v = add(); if(i !== s.length) return NaN; return isFinite(v) ? Math.round(v * 100) / 100 : NaN; }catch(e){ return NaN; }\n}\nfunction rateNum(s){ s = String(s == null ? '' : s).replace(/[，,\\s]/g, ''); return /^(\\d+\\.?\\d*|\\.\\d+)$/.test(s) && +s > 0 ? +s : NaN; }\nvar _tt;\nfunction toast(m, ms){ var t = $('toast'); if(!t){ t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); } t.textContent = m; t.style.display = ''; clearTimeout(_tt); _tt = setTimeout(function(){ t.style.display = 'none'; }, ms || 2400); }\nfunction store(){ try{ return JSON.parse(localStorage.getItem('ycsp:' + TOK) || '{}'); }catch(e){ return {}; } }\nfunction keep(){ try{ localStorage.setItem('ycsp:' + TOK, JSON.stringify({ me:S.me, pin:S.pin })); }catch(e){} }\nfunction run(fn){\n  var args = [].slice.call(arguments, 1);\n  return new Promise(function(res, rej){\n    var r = google.script.run.withSuccessHandler(res).withFailureHandler(function(e){ rej(new Error((e && e.message) || '連線失敗')); });\n    r[fn].apply(r, args);\n  });\n}\nfunction mName(id){ var m = (S.d.members || []).filter(function(x){ return x.id === id; })[0]; return m ? m.name : '（已移除）'; }\nfunction catOf(id){ var c = (S.d.cats || []).filter(function(x){ return x.id === id; })[0]; return c || { icon:'🧾', name:'其他' }; }\nfunction dShort(ms){ var d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }\n\n// ── 算錢（和 App 一樣：換成最小單位整數，零頭用最大餘數法分）──\nfunction alloc(total, ws){\n  ws = ws.filter(function(x){ return x[1] > 0; });\n  var W = ws.reduce(function(s, x){ return s + x[1]; }, 0), r = {};\n  if(!(W > 0)) return r;\n  var used = 0, fr = [];\n  ws.forEach(function(x, i){ var v = total * x[1] / W, f = Math.floor(v + 1e-9); r[x[0]] = (r[x[0]] || 0) + f; used += f; fr.push([v - f, i, x[0]]); });\n  fr.sort(function(a, b){ return b[0] - a[0] || a[1] - b[1]; });\n  for(var k = 0; used < total && k < fr.length; k++){ r[fr[k][2]]++; used++; }\n  return r;\n}\nfunction expU(e){\n  var B = S.d.base, d = dec(B), p = Math.pow(10, d);\n  if(e.kind === 'pay'){ var u = Math.round(e.amount * p), o1 = {}, o2 = {}; o1[e.from] = u; o2[e.to] = u; return { tot:u, paid:o1, owed:o2 }; }\n  var tot = Math.round(e.amount * (e.cur === B ? 1 : +e.rate) * p);\n  var paid = e.payers ? alloc(tot, Object.keys(e.payers).map(function(k){ return [k, +e.payers[k]]; })) : (function(){ var o = {}; o[e.payer] = tot; return o; })();\n  var owed = alloc(tot, Object.keys(e.parts || {}).map(function(k){ var v = e.parts[k]; return [k, e.mode === 'eq' ? (+v > 0 ? 1 : 0) : +v]; }));\n  return { tot:tot, paid:paid, owed:owed };\n}\nfunction calc(){\n  var bal = {}, paid = {}, owed = {}, spend = 0, n = 0;\n  S.d.members.forEach(function(m){ bal[m.id] = 0; paid[m.id] = 0; owed[m.id] = 0; });\n  S.d.exps.forEach(function(e){\n    var x = expU(e), k;\n    for(k in x.paid) bal[k] = (bal[k] || 0) + x.paid[k];\n    for(k in x.owed) bal[k] = (bal[k] || 0) - x.owed[k];\n    if(e.kind === 'exp'){ spend += x.tot; n++; for(k in x.paid) paid[k] = (paid[k] || 0) + x.paid[k]; for(k in x.owed) owed[k] = (owed[k] || 0) + x.owed[k]; }\n  });\n  return { bal:bal, paid:paid, owed:owed, spend:spend, n:n };\n}\nfunction settle(bal){\n  var order = function(id){ for(var i = 0; i < S.d.members.length; i++) if(S.d.members[i].id === id) return i; return 99; };\n  var cr = [], db = [];\n  Object.keys(bal).forEach(function(id){ var v = bal[id]; if(v > 0) cr.push([id, v]); else if(v < 0) db.push([id, -v]); });\n  var by = function(a, b){ return b[1] - a[1] || order(a[0]) - order(b[0]); };\n  cr.sort(by); db.sort(by);\n  var out = [], i = 0, j = 0;\n  while(i < db.length && j < cr.length){\n    var x = Math.min(db[i][1], cr[j][1]);\n    out.push({ from:db[i][0], to:cr[j][0], u:x });\n    db[i][1] -= x; cr[j][1] -= x;\n    if(!db[i][1]) i++;\n    if(!cr[j][1]) j++;\n  }\n  return out;\n}\n\n// ── 讀資料 ──\nfunction canWrite(){ return S.d && S.d.status === 'on' && S.d.perm !== 'ro'; }\nfunction canEdit(e){ return canWrite() && S.me && (S.d.perm === 'all' || (e.by && e.by.g && e.by.m === S.me)); }\nfunction handle(r, quiet){\n  if(r && r.ok){\n    S.d = r; S.err = '';\n    if(S.me && !r.members.some(function(m){ return m.id === S.me; })){ S.me = ''; keep(); }\n    return true;\n  }\n  var msg = (r && r.error) || '連線失敗', code = (msg.match(/^([A-Z]+):/) || [])[1];\n  msg = msg.replace(/^[A-Z]+:/, '');\n  if(code === 'PIN'){ S.pin = ''; keep(); S.d = null; S.err = 'PIN'; render(msg); return false; }\n  if(code === 'OFF' || code === 'GONE'){ S.d = null; S.err = 'OFF'; render(msg); return false; }\n  if(code === 'RO'){ load(true); toast(msg, 3500); return false; }\n  if(!quiet) toast(msg, 3500);\n  return false;\n}\nfunction load(quiet){\n  if(!TOK){ S.err = 'OFF'; render('連結不完整，請跟開帳的人再要一次'); return Promise.resolve(); }\n  if(S.busy) return Promise.resolve();\n  S.busy = true;\n  return run('gGet', TOK, S.pin).then(function(r){ if(handle(r, quiet)) render(); }, function(e){ if(!quiet) toast('連不上：' + e.message, 3500); if(!S.d) render('連不上，請檢查網路後重新整理'); })\n    .then(function(){ S.busy = false; });\n}\n\n// ── 畫面 ──\nfunction render(msg){\n  var A = $('app');\n  if(S.err === 'PIN'){\n    A.innerHTML = '<div class=\"big\"><div>🔒</div><h3>請輸入通行碼</h3><div class=\"dim\">' + esc(msg || '') + '</div>'\n      + '<input class=\"inp\" id=\"pin\" inputmode=\"text\" maxlength=\"12\" style=\"max-width:220px;text-align:center;margin:10px auto;display:block\">'\n      + '<button class=\"btn\" onclick=\"pinGo()\">進入</button></div>';\n    setTimeout(function(){ $('pin') && $('pin').focus(); }, 50);\n    return;\n  }\n  if(S.err === 'OFF' || !S.d){ A.innerHTML = '<div class=\"big\"><div>⌛</div><h3>' + esc(msg || '讀取中…') + '</h3></div>'; return; }\n  var d = S.d;\n  if(!S.me){ A.innerHTML = head() + whoBox(); return; }\n  var c = calc(), mb = c.bal[S.me] || 0, B = d.base, body = '';\n  if(S.tab === 'list') body = listView(c);\n  else if(S.tab === 'settle') body = settleView(c);\n  else body = logView();\n  A.innerHTML = head()\n    + '<div class=\"sum\"><div><small>總花費</small><b>' + fmtU(c.spend, B) + '</b></div><div><small>你分攤</small><b>' + fmtU(c.owed[S.me] || 0, B) + '</b></div>'\n    + '<div><small>' + (mb > 0 ? '你應收' : mb < 0 ? '你要付' : '你的結餘') + '</small><b class=\"' + (mb > 0 ? 'in' : mb < 0 ? 'out' : '') + '\">' + fmtU(Math.abs(mb), B) + '</b></div></div>'\n    + '<div class=\"seg\">' + [['list','帳目'],['settle','結算'],['log','動態']].map(function(x){ return '<button class=\"' + (S.tab === x[0] ? 'on' : '') + '\" onclick=\"tab(\\'' + x[0] + '\\')\">' + x[1] + '</button>'; }).join('') + '</div>'\n    + body;\n  var f = $('fab');\n  if(canWrite() && !f){ f = document.createElement('button'); f.id = 'fab'; f.className = 'fab'; f.textContent = '＋ 記一筆'; f.onclick = function(){ edit(); }; document.body.appendChild(f); }\n  if(!canWrite() && f) f.remove();\n}\nfunction head(){\n  var d = S.d, st;\n  if(d.status === 'on') st = '可以一起記 · 到 ' + dShort(d.exp) + (d.perm === 'ro' ? ' · <b>只能看</b>' : '');\n  else st = '<b>連結已到期，現在只能看</b>';\n  return '<div class=\"hd\"><h1>✈️ ' + esc(d.name) + '</h1><button onclick=\"load()\" aria-label=\"重新整理\">⟳</button>'\n    + (S.me ? '<button onclick=\"S.me=\\'\\';keep();render()\">' + esc(mName(S.me)) + ' ▾</button>' : '') + '</div>'\n    + '<div class=\"st\">' + st + '</div>';\n}\nfunction whoBox(){\n  var d = S.d;\n  return '<div class=\"card\"><div class=\"h\" style=\"margin-top:0\">你是誰？</div>'\n    + '<div class=\"chips\">' + d.members.map(function(m){ return '<button onclick=\"pickMe(\\'' + m.id + '\\')\">' + esc(m.name) + '</button>'; }).join('') + '</div>'\n    + (d.join && canWrite() ? '<div class=\"h\">名單上沒有你？</div><div class=\"r2\"><input class=\"inp\" id=\"jn\" maxlength=\"12\" placeholder=\"你的名字\"><button class=\"btn\" style=\"flex:none\" onclick=\"joinGo()\">加入</button></div>' : '')\n    + '<div class=\"dim\">選好後這支手機會記住，之後打開就不用再選。看帳不用登入，也不用裝 App。</div></div>';\n}\nfunction listView(c){\n  var d = S.d, B = d.base, L = d.exps.slice().sort(function(a, b){ return b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0); });\n  if(!L.length) return '<div class=\"none\">還沒有帳目' + (canWrite() ? '，按下面「＋ 記一筆」開始' : '') + '</div>';\n  var days = {}, keys = [];\n  L.forEach(function(e){ if(!days[e.date]){ days[e.date] = []; keys.push(e.date); } days[e.date].push(e); });\n  return keys.map(function(k){\n    var p = k.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);\n    var sum = days[k].filter(function(e){ return e.kind === 'exp'; }).reduce(function(s, e){ return s + expU(e).tot; }, 0);\n    return '<div class=\"dayh\"><span>' + (dt.getMonth() + 1) + '/' + dt.getDate() + '（' + WD[dt.getDay()] + '）</span><span>' + (sum ? fmtU(sum, B) : '') + '</span></div>'\n      + days[k].map(row).join('');\n  }).join('') + (d.perm === 'own' && canWrite() ? '<div class=\"dim\">你只能改、刪自己記的帳；別人記錯了請跟他說。</div>' : '');\n}\nfunction row(e){\n  var B = S.d.base, ed = canEdit(e), mineTag = e.by && e.by.g && e.by.m === S.me ? '<span class=\"mine\">你記的</span>' : '';\n  if(e.kind === 'pay'){\n    return '<div class=\"row' + (ed ? ' tap' : '') + '\"' + (ed ? ' onclick=\"payEd(\\'' + e.id + '\\')\"' : '') + '><span class=\"ic\">🤝</span><span class=\"tx\"><b>' + esc(mName(e.from)) + ' 還給 ' + esc(mName(e.to)) + mineTag + '</b><small>還款</small></span><span class=\"am\"><b class=\"in\">' + fmtA(e.amount, B) + '</b></span></div>';\n  }\n  var k = catOf(e.cat), x = expU(e);\n  var who = e.payers ? Object.keys(e.payers).filter(function(id){ return +e.payers[id] > 0; }).map(mName).join('、') : mName(e.payer);\n  var np = Object.keys(x.owed).length;\n  var how = e.mode === 'eq' ? (np === S.d.members.length ? '全部人平分' : np + ' 人平分') : np + ' 人' + ({ share:'按份數', pct:'按比例', amt:'各付各的' }[e.mode] || '');\n  var mine = x.owed[S.me] || 0;\n  return '<div class=\"row' + (ed ? ' tap' : '') + '\"' + (ed ? ' onclick=\"edit(\\'' + e.id + '\\')\"' : '') + '><span class=\"ic\">' + esc(k.icon) + '</span>'\n    + '<span class=\"tx\"><b>' + esc(e.title || k.name) + mineTag + '</b><small>' + esc(who) + ' 付 · ' + how + (e.by && e.by.g && e.by.m !== S.me ? ' · ' + esc(mName(e.by.m)) + '記' : '') + '</small></span>'\n    + '<span class=\"am\"><b>' + fmtA(e.amount, e.cur) + '</b>' + (e.cur !== B ? '<small>≈ ' + fmtU(x.tot, B) + '</small>' : '') + '<small>' + (mine ? '你 ' + fmtU(mine, B) : '你不用分') + '</small></span></div>';\n}\nfunction settleView(c){\n  var d = S.d, B = d.base, tr = settle(c.bal);\n  return '<div class=\"card\"><div class=\"h\" style=\"margin-top:0\">每個人的結餘</div>'\n    + d.members.map(function(m){ var v = c.bal[m.id] || 0; return '<div class=\"bal\"><span>' + esc(m.name) + (m.id === S.me ? '（你）' : '') + '</span><b class=\"' + (v > 0 ? 'in' : v < 0 ? 'out' : '') + '\">' + (v > 0 ? '應收 ' + fmtU(v, B) : v < 0 ? '要付 ' + fmtU(-v, B) : '0') + '</b></div>'; }).join('')\n    + '</div><div class=\"card\"><div class=\"h\" style=\"margin-top:0\">怎麼還（最少 ' + tr.length + ' 次）</div>'\n    + (tr.length ? tr.map(function(x){\n        var mine = x.from === S.me;\n        return '<div class=\"bal\"><span>' + esc(mName(x.from)) + ' → ' + esc(mName(x.to)) + '</span><b>' + fmtU(x.u, B) + '</b>'\n          + (mine && canWrite() ? ' <button class=\"btn sec\" style=\"padding:5px 10px\" onclick=\"payEd(null,\\'' + x.to + '\\',' + x.u + ')\">我還了</button>' : '') + '</div>';\n      }).join('') : '<div class=\"none\" style=\"padding:10px\">' + (c.n ? '✓ 已經結清' : '還沒有帳目') + '</div>')\n    + '</div><div class=\"card\"><div class=\"h\" style=\"margin-top:0\">每個人：付了／花了</div>'\n    + d.members.map(function(m){ return '<div class=\"bal\"><span>' + esc(m.name) + '</span><b style=\"font-weight:400;font-size:13px\">付 ' + fmtU(c.paid[m.id] || 0, B) + '　花 ' + fmtU(c.owed[m.id] || 0, B) + '</b></div>'; }).join('')\n    + '</div>';\n}\nfunction logView(){\n  var L = (S.d.log || []).slice().reverse();\n  var act = { add:'記了', edit:'改了', del:'刪了', pay:'記還款', join:'加入了', open:'開了這個分帳' };\n  return '<div class=\"card\">' + (L.length ? L.map(function(x){\n    return '<div class=\"log\"><time>' + dShort(x.at) + '</time><span><b>' + esc(x.who) + '</b> ' + (act[x.act] || x.act) + (x.t ? '「' + esc(x.t) + '」' : '') + (x.a ? ' ' + fmtA(x.a, x.c || S.d.base) : '') + '</span></div>';\n  }).join('') : '<div class=\"none\">還沒有動態</div>') + '</div>';\n}\nfunction tab(v){ S.tab = v; render(); window.scrollTo(0, 0); }\nfunction pickMe(id){ S.me = id; keep(); render(); }\nfunction pinGo(){ S.pin = ($('pin').value || '').trim(); keep(); S.err = ''; S.d = null; render(); load(); }\nfunction joinGo(){\n  var n = ($('jn').value || '').trim(); if(!n){ toast('請輸入名字'); return; }\n  run('gJoin', TOK, S.pin, n).then(function(r){ if(handle(r)){ S.me = r.joined; keep(); render(); toast('歡迎 ' + n); } }, function(e){ toast(e.message); });\n}\n\n// ── 記一筆／編輯 ──\nvar E = null;\nfunction sheet(title, html){\n  $('ov').innerHTML = '<div class=\"mask\" onclick=\"if(event.target===this)closeSh()\"><div class=\"sheet\"><h2>' + title + '<button onclick=\"closeSh()\">✕</button></h2>' + html + '</div></div>';\n}\nfunction closeSh(){ $('ov').innerHTML = ''; E = null; }\nfunction edit(id){\n  var d = S.d, old = id ? d.exps.filter(function(x){ return x.id === id; })[0] : null;\n  if(id && !old) return;\n  if(!canWrite()){ toast('現在只能看'); return; }\n  var last = ''; try{ last = localStorage.getItem('ycsp:cur:' + TOK) || ''; }catch(e){}\n  var c0 = old ? old.cur : (last || d.base);\n  E = old ? JSON.parse(JSON.stringify(old)) : { kind:'exp', date:today(), title:'', amount:'', cur:c0, rate:c0 === d.base ? 1 : (d.rates[c0] || ''), cat:'', payer:S.me, mode:'eq', parts:{} };\n  if(!old) d.members.forEach(function(m){ E.parts[m.id] = 1; });\n  if(!E.cat) E.cat = (d.cats.filter(function(c){ return c.id === 'food'; })[0] || d.cats[0] || { id:'' }).id;\n  E.id = old ? old.id : '';\n  var curs = [d.base].concat(Object.keys(d.rates || {}).filter(function(k){ return k !== d.base; }), CURS.map(function(x){ return x[0]; }).filter(function(k){ return k !== d.base && !(k in (d.rates || {})); }));\n  if(curs.indexOf(E.cur) < 0) curs.push(E.cur);\n  sheet(old ? '編輯' : '記一筆',\n    '<label class=\"lbl\">項目</label><input class=\"inp\" id=\"e-ti\" maxlength=\"40\" placeholder=\"例如：晚餐、計程車、住宿、門票\" value=\"' + esc(E.title) + '\">'\n    + '<label class=\"lbl\">金額（可以打算式，例如 1200+350）</label><div class=\"amt\"><input id=\"e-am\" inputmode=\"decimal\" placeholder=\"0\" autocomplete=\"off\" value=\"' + (E.amount || '') + '\" oninput=\"prev()\">'\n    + '<select id=\"e-cu\" onchange=\"curCh()\">' + curs.map(function(k){ return '<option value=\"' + k + '\"' + (k === E.cur ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div>'\n    + '<div class=\"hint\" id=\"e-amh\"></div><div id=\"e-rb\"></div>'\n    + '<label class=\"lbl\">日期</label><input class=\"inp\" type=\"date\" id=\"e-dt\" value=\"' + E.date + '\">'\n    + '<label class=\"lbl\">分類</label><div class=\"chips\" id=\"e-cat\"></div>'\n    + '<div class=\"h\">誰付的</div><div class=\"chips\" id=\"e-pay\"></div><div id=\"e-pays\"></div>'\n    + '<div class=\"h\">分給誰</div><div class=\"seg\" id=\"e-mode\" style=\"margin-top:0\">' + [['eq','平分'],['share','份數'],['pct','比例'],['amt','金額']].map(function(x){ return '<button class=\"' + (E.mode === x[0] ? 'on' : '') + '\" data-v=\"' + x[0] + '\" onclick=\"modeCh(\\'' + x[0] + '\\')\">' + x[1] + '</button>'; }).join('') + '</div>'\n    + '<div id=\"e-sp\"></div><div class=\"prev\" id=\"e-pv\"></div>'\n    + '<div class=\"acts\">' + (old ? '<button class=\"btn del\" onclick=\"delGo(\\'' + old.id + '\\')\">刪除</button>' : '') + '<button class=\"btn\" id=\"e-go\" onclick=\"saveGo()\">儲存</button></div>');\n  rRate(); rCats(); rPay(); rSplit(); prev();\n  if(!old) setTimeout(function(){ $('e-ti') && $('e-ti').focus(); }, 60);\n}\nfunction readE(){\n  if(!E) return null;\n  E.title = $('e-ti').value.trim();\n  E.amount = evalAmt($('e-am').value);\n  E.cur = $('e-cu').value;\n  E.date = $('e-dt').value || today();\n  E.rate = E.cur === S.d.base ? 1 : ($('e-rt') ? rateNum($('e-rt').value) : NaN);\n  if(E.payers){ E.payers = {}; [].forEach.call(document.querySelectorAll('[data-p]'), function(i){ var v = evalAmt(i.value); E.payers[i.getAttribute('data-p')] = v > 0 ? v : 0; }); }\n  E.parts = {};\n  [].forEach.call(document.querySelectorAll('[data-q]'), function(i){\n    var k = i.getAttribute('data-q');\n    if(E.mode === 'eq') E.parts[k] = i.checked ? 1 : 0;\n    else { var v = evalAmt(i.value); E.parts[k] = v > 0 ? v : 0; }\n  });\n  return E;\n}\nfunction curCh(){ readE(); E.rate = E.cur === S.d.base ? 1 : (S.d.rates[E.cur] || ''); rRate(); prev(); }\nfunction rRate(){\n  var B = S.d.base;\n  $('e-rb').innerHTML = E.cur === B ? '' : '<div class=\"r2\" style=\"align-items:center;margin-top:8px\"><span style=\"flex:none\">1 ' + E.cur + ' =</span><input class=\"inp\" id=\"e-rt\" inputmode=\"decimal\" placeholder=\"匯率\" value=\"' + (isNaN(E.rate) ? '' : E.rate) + '\" oninput=\"prev()\"><span style=\"flex:none\">' + B + '</span></div>';\n}\nfunction rCats(){\n  $('e-cat').innerHTML = S.d.cats.map(function(c){ return '<button class=\"' + (c.id === E.cat ? 'on' : '') + '\" onclick=\"readE();E.cat=\\'' + c.id + '\\';rCats()\">' + esc(c.icon) + ' ' + esc(c.name) + '</button>'; }).join('');\n}\nfunction rPay(){\n  var M = S.d.members;\n  $('e-pay').innerHTML = M.map(function(m){ return '<button class=\"' + (!E.payers && E.payer === m.id ? 'on' : '') + '\" onclick=\"payer(\\'' + m.id + '\\')\">' + esc(m.name) + '</button>'; }).join('')\n    + '<button class=\"' + (E.payers ? 'on' : '') + '\" onclick=\"payer(\\'*\\')\">好幾個人付</button>';\n  $('e-pays').innerHTML = E.payers ? M.map(function(m){ return '<div class=\"mr\"><span>' + esc(m.name) + '</span><input class=\"v\" data-p=\"' + m.id + '\" inputmode=\"decimal\" placeholder=\"0\" value=\"' + (E.payers[m.id] || '') + '\" oninput=\"prev()\"></div>'; }).join('') + '<div class=\"hint\" id=\"e-ph\"></div>' : '';\n}\nfunction payer(id){ readE(); if(id === '*'){ if(!E.payers){ E.payers = {}; E.payers[E.payer] = E.amount > 0 ? E.amount : ''; } } else { E.payers = null; E.payer = id; } rPay(); prev(); }\nfunction modeCh(v){\n  readE(); if(E.mode === v) return;\n  var M = S.d.members, inc = Object.keys(E.parts).filter(function(k){ return E.parts[k] > 0; });\n  if(!inc.length) inc = M.map(function(m){ return m.id; });\n  var pc = v === 'pct' ? alloc(10000, inc.map(function(id){ return [id, 1]; })) : {};\n  E.parts = {}; M.forEach(function(m){ E.parts[m.id] = v === 'amt' ? 0 : v === 'pct' ? (pc[m.id] || 0) / 100 : (inc.indexOf(m.id) >= 0 ? 1 : 0); });\n  E.mode = v;\n  [].forEach.call(document.querySelectorAll('#e-mode button'), function(b){ b.className = b.getAttribute('data-v') === v ? 'on' : ''; });\n  rSplit(); prev();\n}\nfunction rSplit(){\n  var M = S.d.members;\n  $('e-sp').innerHTML = E.mode === 'eq'\n    ? M.map(function(m){ return '<label class=\"mr\"><input type=\"checkbox\" data-q=\"' + m.id + '\"' + (+E.parts[m.id] > 0 ? ' checked' : '') + ' onchange=\"prev()\"><span>' + esc(m.name) + '</span><em data-s=\"' + m.id + '\"></em></label>'; }).join('')\n    : M.map(function(m){ return '<div class=\"mr\"><span>' + esc(m.name) + '</span><input class=\"v\" data-q=\"' + m.id + '\" inputmode=\"decimal\" placeholder=\"0\" value=\"' + (+E.parts[m.id] > 0 ? E.parts[m.id] : '') + '\" oninput=\"prev()\">' + (E.mode === 'pct' ? '<small>%</small>' : '') + '<em data-s=\"' + m.id + '\"></em></div>'; }).join('')\n      + '<div class=\"dim\">' + ({ share:'例如大人 2 份、小孩 1 份', pct:'例如 60% / 40%，加起來要 100%', amt:'每個人各自花多少' }[E.mode]) + '；不分的人留空。</div>';\n}\nfunction check(e){\n  var B = S.d.base;\n  if(!(e.amount > 0)) return '請輸入金額';\n  if(e.cur !== B && !(e.rate > 0)) return '請填匯率：1 ' + e.cur + ' 是多少 ' + B;\n  if(e.payers){\n    var s = 0; for(var k in e.payers) s += +e.payers[k] || 0;\n    if(!(s > 0)) return '請填每個人付了多少';\n    if(cents(s) !== cents(e.amount)) return '付款加起來 ' + fmtA(s, e.cur) + '，和金額 ' + fmtA(e.amount, e.cur) + ' 不一樣';\n  }\n  var ps = Object.keys(e.parts).map(function(k){ return e.parts[k]; }).filter(function(v){ return v > 0; });\n  if(!ps.length) return '至少要分給一個人';\n  var t = ps.reduce(function(a, v){ return a + v; }, 0);\n  if(e.mode === 'amt' && cents(t) !== cents(e.amount)) return t < e.amount ? '還有 ' + fmtA(e.amount - t, e.cur) + ' 沒分到' : '分出去的多了 ' + fmtA(t - e.amount, e.cur);\n  if(e.mode === 'pct' && cents(t) !== 10000) return '比例加起來要 100%（現在 ' + (+t.toFixed(2)) + '%）';\n  return '';\n}\nfunction prev(){\n  var e = readE(); if(!e) return;\n  var raw = $('e-am').value;\n  $('e-amh').textContent = /[+\\-*/×÷]/.test(raw.replace(/^-/, '')) ? (isNaN(e.amount) ? '算式看不懂' : '＝ ' + fmtA(e.amount, e.cur)) : '';\n  if(e.payers && $('e-ph')){ var s = 0; for(var k in e.payers) s += +e.payers[k] || 0; var left = (e.amount > 0 ? e.amount : 0) - s; $('e-ph').textContent = cents(left) === 0 ? '✓ 加起來剛好' : left > 0 ? '還差 ' + fmtA(left, e.cur) : '多了 ' + fmtA(-left, e.cur); }\n  [].forEach.call(document.querySelectorAll('[data-s]'), function(x){ x.textContent = ''; });\n  var err = check(e);\n  if(!err){\n    var x = expU(e);\n    for(var id in x.owed){ var el = document.querySelector('[data-s=\"' + id + '\"]'); if(el) el.textContent = fmtU(x.owed[id], S.d.base); }\n    $('e-pv').innerHTML = (e.cur !== S.d.base ? '≈ ' + fmtU(x.tot, S.d.base) + '　' : '') + '<span class=\"in\">✓ 每人分到的金額如上</span>';\n  } else $('e-pv').innerHTML = '<span class=\"warnt\">' + esc(err) + '</span>';\n}\nfunction out(e){\n  var c = catOf(e.cat), o = { id:e.id || '', kind:'exp', date:e.date, title:e.title || c.name, cat:e.cat, amount:e.amount, cur:e.cur, rate:e.cur === S.d.base ? 1 : e.rate, mode:e.mode, parts:{} };\n  for(var k in e.parts) if(e.parts[k] > 0) o.parts[k] = e.mode === 'eq' ? 1 : e.parts[k];\n  if(e.payers){ var p = Object.keys(e.payers).filter(function(k){ return e.payers[k] > 0; }); if(p.length === 1) o.payer = p[0]; else { o.payers = {}; p.forEach(function(k){ o.payers[k] = e.payers[k]; }); } }\n  else o.payer = e.payer;\n  return o;\n}\nfunction busy(b){ var g = $('e-go'); if(g){ g.disabled = b; g.textContent = b ? '儲存中…' : '儲存'; } }\nfunction saveGo(){\n  var e = readE(); var err = check(e); if(err){ toast(err); return; }\n  var o = out(e); busy(true);\n  try{ localStorage.setItem('ycsp:cur:' + TOK, o.cur); }catch(x){}\n  run('gPut', TOK, S.pin, S.me, o).then(function(r){ busy(false); if(handle(r)){ closeSh(); render(); toast((e.id ? '已更新 ' : '已記下 ') + fmtA(o.amount, o.cur)); } }, function(x){ busy(false); toast('沒存到：' + x.message, 3500); });\n}\nfunction delGo(id){\n  if(!confirm('刪除這筆？')) return;\n  run('gDel', TOK, S.pin, S.me, id).then(function(r){ if(handle(r)){ closeSh(); render(); toast('已刪除'); } }, function(x){ toast('沒刪到：' + x.message, 3500); });\n}\n// 還款\nfunction payEd(id, to, u){\n  var d = S.d, old = id ? d.exps.filter(function(x){ return x.id === id; })[0] : null;\n  if(!canWrite()){ toast('現在只能看'); return; }\n  var from = old ? old.from : S.me, tt = old ? old.to : (to || (d.members.filter(function(m){ return m.id !== S.me; })[0] || {}).id);\n  var amt = old ? old.amount : (u ? u / Math.pow(10, dec(d.base)) : '');\n  var sel = function(sid, v){ return '<select class=\"inp\" id=\"' + sid + '\">' + d.members.map(function(m){ return '<option value=\"' + m.id + '\"' + (m.id === v ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select>'; };\n  E = { id:old ? old.id : '' };\n  sheet(old ? '編輯還款' : '記一筆還款',\n    '<div class=\"r2\"><div><label class=\"lbl\">誰還錢</label>' + sel('p-f', from) + '</div><div><label class=\"lbl\">還給誰</label>' + sel('p-t', tt) + '</div></div>'\n    + '<label class=\"lbl\">金額（' + d.base + '）</label><div class=\"amt\"><input id=\"p-a\" inputmode=\"decimal\" value=\"' + amt + '\"></div>'\n    + '<label class=\"lbl\">日期</label><input class=\"inp\" type=\"date\" id=\"p-d\" value=\"' + (old ? old.date : today()) + '\">'\n    + '<div class=\"acts\">' + (old ? '<button class=\"btn del\" onclick=\"delGo(\\'' + old.id + '\\')\">刪除</button>' : '') + '<button class=\"btn\" id=\"e-go\" onclick=\"paySave()\">儲存</button></div>');\n}\nfunction paySave(){\n  var f = $('p-f').value, t = $('p-t').value, a = evalAmt($('p-a').value), p = Math.pow(10, dec(S.d.base));\n  if(f === t){ toast('還錢的和收錢的是同一個人'); return; }\n  if(!(a > 0)){ toast('請輸入金額'); return; }\n  var o = { id:E.id || '', kind:'pay', date:$('p-d').value || today(), title:'還款', amount:Math.round(a * p) / p, cur:S.d.base, from:f, to:t };\n  busy(true);\n  run('gPut', TOK, S.pin, S.me, o).then(function(r){ busy(false); if(handle(r)){ closeSh(); render(); toast('已記下還款'); } }, function(x){ busy(false); toast('沒存到：' + x.message, 3500); });\n}\n\n// ── 開始 ──\n(function(){\n  var s = store(); S.me = s.me || ''; S.pin = s.pin || '';\n  load();\n  // 回到這個分頁、每 30 秒：拿最新的（別人剛記的）\n  document.addEventListener('visibilitychange', function(){ if(!document.hidden && S.d && !E) load(true); });\n  setInterval(function(){ if(!document.hidden && S.d && !E) load(true); }, 30000);\n})();\n</script>\n</body>\n</html>\n";
