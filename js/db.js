// ══ db.js — Dexie 資料層 ═══════════════════════════════════════
//
// 外部 API（dg/da/dp/dd/dc/bulkPut/getSetting/setSetting/
//           getCountdowns/saveCountdowns）呼叫端 6 個 JS 零修改。
// ═══════════════════════════════════════════════════════════════

const DB_NAME = 'Y.C. All-in-one';

const _db = new Dexie(DB_NAME);

// version(1)：原始 schema（不動）
_db.version(1).stores({
  questions: '++id, subject, createdAt, nextReview, reviewLevel, difficultyScore, type, starred',
  laws:      '++id, lawName, category, articleNumber',
  attempts:  '++id, qid, date, responseTime',
  settings:  'key',
  countdowns:'++id'
});

// version(2)：新增學習區/休閒區 store
_db.version(2).stores({
  questions:  '++id, subject, createdAt, nextReview, reviewLevel, difficultyScore, type, starred',
  laws:       '++id, lawName, category, articleNumber',
  attempts:   '++id, qid, date, responseTime',
  settings:   'key',
  countdowns: '++id',
  // ── 學習區 ──────────────────────────────────────────────
  // 參考書/教材（PDF/epub，Blob 儲存）
  refbooks:   '++id, title, category, fileType, lastRead, createdAt',
  // 學習媒體（影片 or 音檔，二選一，Blob 儲存）
  learnmedia: '++id, title, mediaType, subject, lastPlay, createdAt',
  // ── 休閒區 ──────────────────────────────────────────────
  // 電子書（PDF/epub，Blob 儲存）
  ebooks:     '++id, title, category, fileType, lastRead, createdAt',
  // 休閒媒體（影片/音樂，Blob 儲存）
  leisuremedia:'++id, title, mediaType, lastPlay, createdAt',
  // ── 共用：使用時間記錄 ───────────────────────────────────
  // key = 'YYYY-MM-DD:zone'，value 累積秒數
  usageLogs:  '++id, [date+zone], date, zone'
});

// version(3)：ebooks/leisuremedia 補充索引，新增 favorites store
_db.version(3).stores({
  questions:   '++id, subject, createdAt, nextReview, reviewLevel, difficultyScore, type, starred',
  laws:        '++id, lawName, category, articleNumber',
  attempts:    '++id, qid, date, responseTime',
  settings:    'key',
  countdowns:  '++id',
  refbooks:    '++id, title, category, fileType, lastRead, createdAt',
  learnmedia:  '++id, title, mediaType, subject, lastPlay, createdAt',
  // ebooks：補充 author、tags 索引（搜尋用）
  ebooks:      '++id, title, author, category, fileType, lastRead, createdAt, favorite',
  // leisuremedia：補充 type、tags 索引（影片/音頻篩選用）
  leisuremedia:'++id, title, type, category, lastPlay, createdAt, favorite',
  usageLogs:   '++id, [date+zone], date, zone'
});

// version(4)：英語學習庫
_db.version(4).stores({
  questions:   '++id, subject, createdAt, nextReview, reviewLevel, difficultyScore, type, starred',
  laws:        '++id, lawName, category, articleNumber',
  attempts:    '++id, qid, date, responseTime',
  settings:    'key',
  countdowns:  '++id',
  refbooks:    '++id, title, category, fileType, lastRead, createdAt',
  learnmedia:  '++id, title, mediaType, subject, lastPlay, createdAt',
  ebooks:      '++id, title, author, category, fileType, lastRead, createdAt, favorite',
  leisuremedia:'++id, title, type, category, lastPlay, createdAt, favorite',
  usageLogs:   '++id, [date+zone], date, zone',
  // 英語材料：標題、來源類型(text/pdf/ocr)、句子陣列(JSON)、建立時間
  englishMaterials: '++id, title, sourceType, createdAt, lastRead, favorite',
  // 單字本：單字、所屬材料、遺忘曲線欄位（第二階段用，先建表）
  englishVocab:     '++id, word, materialId, reviewLevel, nextReview, createdAt'
});

// version(5)：運動健康庫（healthLogs 以日期字串為主鍵，每日一筆）
_db.version(5).stores({
  questions:   '++id, subject, createdAt, nextReview, reviewLevel, difficultyScore, type, starred',
  laws:        '++id, lawName, category, articleNumber',
  attempts:    '++id, qid, date, responseTime',
  settings:    'key',
  countdowns:  '++id',
  refbooks:    '++id, title, category, fileType, lastRead, createdAt',
  learnmedia:  '++id, title, mediaType, subject, lastPlay, createdAt',
  ebooks:      '++id, title, author, category, fileType, lastRead, createdAt, favorite',
  leisuremedia:'++id, title, type, category, lastPlay, createdAt, favorite',
  usageLogs:   '++id, [date+zone], date, zone',
  englishMaterials: '++id, title, sourceType, createdAt, lastRead, favorite',
  englishVocab:     '++id, word, materialId, reviewLevel, nextReview, createdAt',
  // 健康數據：以日期 YYYY-MM-DD 為主鍵，每日一筆（運動時長/消耗/攝取/步數）
  healthLogs:  'id, updatedAt'
});

// version(6)：還原前自動快照（還原錯了可以一鍵復原；只存在這台裝置，不進備份）
_db.version(6).stores({
  questions:   '++id, subject, createdAt, nextReview, reviewLevel, difficultyScore, type, starred',
  laws:        '++id, lawName, category, articleNumber',
  attempts:    '++id, qid, date, responseTime',
  settings:    'key',
  countdowns:  '++id',
  refbooks:    '++id, title, category, fileType, lastRead, createdAt',
  learnmedia:  '++id, title, mediaType, subject, lastPlay, createdAt',
  ebooks:      '++id, title, author, category, fileType, lastRead, createdAt, favorite',
  leisuremedia:'++id, title, type, category, lastPlay, createdAt, favorite',
  usageLogs:   '++id, [date+zone], date, zone',
  englishMaterials: '++id, title, sourceType, createdAt, lastRead, favorite',
  englishVocab:     '++id, word, materialId, reviewLevel, nextReview, createdAt',
  healthLogs:  'id, updatedAt',
  snapshots:   '++id, createdAt'
});

// ── 遺忘曲線間隔 ─────────────────────────────────────────────
const REVIEW_INTERVALS = [1, 3, 7, 14, 30, 60, 180];

async function initDB() {
  await _db.open();
  _dirtyHook();
  return _db;
}

// ── 還沒備份的變動（v4.69）────────────────────────────────────────
//   雲端備份涵蓋的使用者資料（作答、題目、法規與筆記、倒數、英語、健康）有新增／修改／刪除就記下來；
//   備份成功或還原到最新那份時歸零（settings.js _setAnchor）。首頁提醒、離開前提醒用它判斷。
//   只記次數（localStorage 一個小物件），不存內容。
const _DIRTY_KEY = 'yc_unsaved';
const _DIRTY_TABLES = ['questions','laws','attempts','countdowns','englishMaterials','englishVocab','healthLogs'];
const _Q_REVIEW = new Set(['nextReview','fsrs','lastReview','reviewLevel','wrongCount','correctStreak','difficultyScore','guessed','wrongWhy','esSelf']);
let _dirtyT = 0, _dirtyBuf = { a:0, o:0 };
const _dirtyRead = () => { try{ return JSON.parse(localStorage.getItem(_DIRTY_KEY) || '{}') || {}; }catch(_){ return {}; } };
function _dirtyFlush(){
  clearTimeout(_dirtyT);
  if(!_dirtyBuf.a && !_dirtyBuf.o) return;
  const d = _dirtyRead();
  d.a = (d.a || 0) + _dirtyBuf.a; d.o = (d.o || 0) + _dirtyBuf.o;
  if(!d.since) d.since = new Date().toISOString();
  _dirtyBuf = { a:0, o:0 };
  try{ localStorage.setItem(_DIRTY_KEY, JSON.stringify(d)); }catch(_){}
}
function _dirtyMark(t){
  if(t === 'attempts') _dirtyBuf.a++; else _dirtyBuf.o++;
  clearTimeout(_dirtyT); _dirtyT = setTimeout(_dirtyFlush, 400);
}
function _dirtyHook(){
  if(_dirtyHook.done) return; _dirtyHook.done = true;
  for(const t of _DIRTY_TABLES){
    const tb = _db[t]; if(!tb || !tb.hook) continue;
    tb.hook('creating', function(){ _dirtyMark(t); });
    // 修改：只算真的有變的欄位（Dexie 對陣列欄位會誤報）；題目的複習排程欄位跟著作答變動，已算在作答筆數裡
    tb.hook('updating', function(mods, pk, obj){
      const ks = Object.keys(mods || {}).filter(k => !(t === 'questions' && _Q_REVIEW.has(k))
        && JSON.stringify(mods[k]) !== JSON.stringify(obj ? obj[k] : undefined));
      if(ks.length) _dirtyMark(t);
    });
    tb.hook('deleting', function(){ _dirtyMark(t); });
  }
  // 第一次用這個版本：還沒有紀錄 → 用「上次備份之後的作答筆數」當起點（沒備份過就是全部作答）
  if(localStorage.getItem(_DIRTY_KEY) === null) setTimeout(async () => {
    try{
      let an = {}; try{ an = JSON.parse(localStorage.getItem('yc_sync_anchor') || '{}') || {}; }catch(_){}
      const last = Math.max(0, ...['cloud', 'local'].map(k => an[k] && an[k].when ? Date.parse(an[k].when) || 0 : 0));
      const n = await _db.attempts.filter(a => !last || (Date.parse(a.date || '') || 0) > last).count();
      if(localStorage.getItem(_DIRTY_KEY) === null) localStorage.setItem(_DIRTY_KEY, JSON.stringify({ a:n, o:0, since: last ? new Date(last).toISOString() : '' , seeded:1 }));
    }catch(_){}
  }, 2000);
}
// { a:作答筆數, o:其他修改次數, since } — 含還在緩衝、還沒寫進 localStorage 的
window.ycDirty = () => { const d = _dirtyRead(); return { a:(d.a || 0) + _dirtyBuf.a, o:(d.o || 0) + _dirtyBuf.o, since:d.since || '' }; };
window.ycDirtyReset = () => { clearTimeout(_dirtyT); _dirtyBuf = { a:0, o:0 }; try{ localStorage.setItem(_DIRTY_KEY, '{}'); }catch(_){} };
// 程式自己重新整理（更新版本、還原完成）時不跳「確定要離開？」
window.ycReload = () => { window._ycQuietUnload = true; location.reload(); };
// 電腦瀏覽器關分頁、重新整理：有還沒備份的變動才由瀏覽器問一次（文字是瀏覽器固定的，App 裡不會出現）
window.addEventListener('beforeunload', e => {
  if(window._ycQuietUnload || window.Capacitor?.isNativePlatform?.()) return;
  const d = window.ycDirty(); if(!(d.a || d.o)) return;
  e.preventDefault(); e.returnValue = '';
});

// ════════════════════════════════════════════════════════════════
// 輕量快取（邏輯與舊版完全相同）
// ════════════════════════════════════════════════════════════════
const _cache = {};
const _CACHE_TTL = 30000;

function _cacheGet(key) {
  const c = _cache[key];
  if (!c) return null;
  if (Date.now() - c.ts > _CACHE_TTL) { delete _cache[key]; return null; }
  return c.data;
}
function _cacheSet(key, data) { _cache[key] = { data, ts: Date.now() }; }
function _cacheInvalidate(st) {
  if (st === undefined) {
    Object.keys(_cache).forEach(k => delete _cache[k]);
  } else {
    // 清除 store 本身 + 所有以 'store:' 開頭的條件快取
    Object.keys(_cache).forEach(k => {
      if (k === st || k.startsWith(st + ':')) delete _cache[k];
    });
  }
}

// ── 錯誤記錄 ─────────────────────────────────────────────────
// v4.68：錯誤存在 localStorage（重開 App 還看得到，最多 50 筆），設定頁「診斷」可看、可複製給 Claude、可清除。
//   網址只留到路徑（去掉 ?… 參數，避免金鑰、密碼進紀錄），訊息最長 300 字。
const _ERR_LS = 'yc_err_log';
const _errLog = (() => { try{ const a = JSON.parse(localStorage.getItem(_ERR_LS) || '[]'); return Array.isArray(a) ? a.slice(-50) : []; }catch(_){ return []; } })();
const _errClean = s => String(s == null ? '' : s).replace(/(https?:\/\/[^\s?#'"]*)[?#][^\s'"]*/g, '$1').slice(0, 300);
function logError(context, err) {
  const entry = { t: new Date().toISOString(), ctx: _errClean(context), msg: _errClean(err?.message || err),
    v: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '' };
  _errLog.push(entry);
  if (_errLog.length > 50) _errLog.shift();
  try{ localStorage.setItem(_ERR_LS, JSON.stringify(_errLog)); }catch(_){}
  console.error('[PoliceExam]', context, err);
}
// 沒被 try/catch 接住的錯誤也記下來（實機上才發生的問題才找得到原因）
(() => {
  const noise = m => /ResizeObserver loop|^Script error\.?$|AbortError|The play\(\) request was interrupted|NotAllowedError: play\(\)/i.test(m || '');
  let last = '', lastT = 0;
  const rec = (ctx, msg) => {
    if(noise(msg)) return;
    const k = ctx + msg, now = Date.now();
    if(k === last && now - lastT < 5000) return;   // 同一個錯誤連續觸發只記一次
    last = k; lastT = now;
    logError(ctx, msg);
  };
  window.addEventListener('error', e => {
    if(e.target && e.target !== window && (e.target.src || e.target.href)) return;   // 圖片、影片載入失敗不算程式錯誤
    const f = (e.filename || '').split('/').pop();
    rec('未攔截錯誤' + (f ? '（' + f + ':' + (e.lineno || 0) + '）' : ''), e.message || e.error);
  }, true);
  window.addEventListener('unhandledrejection', e => {
    const r = e.reason;
    rec('未處理的 Promise', (r && (r.stack || r.message)) ? (r.message || String(r)) + (r.stack ? ' @' + String(r.stack).split('\n').slice(1, 2).join('').trim() : '') : String(r));
  });
})();
window.ycErrClear = () => { _errLog.length = 0; try{ localStorage.removeItem(_ERR_LS); }catch(_){} };
window.ycErrText = () => _errLog.map(e => e.t.replace('T', ' ').slice(0, 19) + ' v' + (e.v || '?') + ' ' + e.ctx + '：' + e.msg).join('\n');

// v4.68：網頁版向瀏覽器申請「永久保存」——空間不足時瀏覽器不會自動清掉題庫（App 版 WebView 本來就不會清）
window.ycPersist = { state: 'unknown' };
(async () => {
  try{
    if(!navigator.storage || !navigator.storage.persisted) { ycPersist.state = 'unsupported'; return; }
    let ok = await navigator.storage.persisted();
    if(!ok && navigator.storage.persist) ok = await navigator.storage.persist();
    ycPersist.state = ok ? 'persisted' : 'best-effort';
  }catch(e){ ycPersist.state = 'unsupported'; }
})();

// ════════════════════════════════════════════════════════════════
// CRUD API — 介面與 v2 100% 相同
// ════════════════════════════════════════════════════════════════

const dg = (st, k) => _db[st].get(k);

const da = (st, idx, qry) => {
  // 分條件快取 key：無條件用 store 名，有條件帶入參數
  const cacheKey = (idx && qry !== undefined) ? `${st}:${idx}=${qry}` : st;
  if (!idx && !qry) {
    const cached = _cacheGet(cacheKey);
    if (cached) return Promise.resolve(cached);
    return _db[st].toArray().then(rows => { _cacheSet(cacheKey, rows); return rows; });
  }
  if (idx && qry !== undefined) {
    const cached = _cacheGet(cacheKey);
    if (cached) return Promise.resolve(cached);
    return _db[st].where(idx).equals(qry).toArray()
      .then(rows => { _cacheSet(cacheKey, rows); return rows; });
  }
  return _db[st].toArray();
};

// 記憶庫數字抽考、猜題庫預覽等「臨時題」（id 以 virt: 開頭）只借用測驗畫面，
//   不存進題庫、不留作答紀錄，避免污染複習排程與統計。
const isVirtualQ = q => String(q?.id || '').startsWith('virt:');
const _isVirtual = (st, data) => !!data && (
  (st === 'questions' && isVirtualQ(data)) ||
  (st === 'attempts'  && String(data.qid || '').startsWith('virt:')));
const dp = (st, data) => _isVirtual(st, data) ? Promise.resolve(data.id) :
  _db[st].put(data).then(key => { _cacheInvalidate(st); return key; });

const dd = (st, k) =>
  _db[st].delete(k).then(() => { _cacheInvalidate(st); });

const dc = (st) =>
  _db[st].clear().then(() => { _cacheInvalidate(st); });

function bulkPut(st, items) {
  return _db[st].bulkPut(items).then(() => {
    _cacheInvalidate(st);
    return items.length;
  });
}

// ════════════════════════════════════════════════════════════════
// 遺忘曲線核心（邏輯完全不變）
// ════════════════════════════════════════════════════════════════

function calcNextReview(level, correct) {
  if (!correct) {
    // 答錯時大幅降級而非只降一級。
    //   原本 level 6（180天）答錯只退到 5，隔天再答對就立刻跳回 180 天，
    //   等於「僥倖答對一次就視為完全熟練」，真正不熟的題目會太早離開複習池。
    //   改為退回一半（無條件捨去），高等級題目答錯後需要重新累積才會拉長間隔，
    //   低等級（0/1）行為與原本一致，仍是隔天重考。
    return { level: Math.max(0, Math.floor(level / 2)), next: Date.now() + 86400000 };
  }
  const newLevel = Math.min(level + 1, REVIEW_INTERVALS.length - 1);
  const days = REVIEW_INTERVALS[newLevel];
  return { level: newLevel, next: Date.now() + days * 86400000 };
}

// ════════════════════════════════════════════════════════════════
// v4.56 FSRS 排程（ts-fsrs，js/ts-fsrs.umd.js）
//   依每題的記憶穩定度與難度算下次複習日，取代固定的 1／3／7／14／30／60／180 天。
//   ・答錯：仍是隔天再考（和原本一樣），穩定度、難度照 FSRS 更新
//   ・答對：花太久（>40 秒）或標「猜對的」算「勉強」，其他算「記得」
//   ・題目第一次用 FSRS 時，用這題以前的作答紀錄依序重算，不會從零開始
//   ・reviewLevel（熟練等級 0～6）照舊更新，統計、危險題等都不受影響
//   ・設定可切回原本的固定間隔（localStorage review_algo = 'fixed'）；記憶保留率 review_ret（預設 0.9）
// ════════════════════════════════════════════════════════════════
const _reviewAlgo = () => { try{ return localStorage.getItem('review_algo') === 'fixed' ? 'fixed' : 'fsrs'; }catch(_){ return 'fsrs'; } };
const _reviewRet = () => { try{ const v = +localStorage.getItem('review_ret'); return v >= 0.8 && v <= 0.97 ? v : 0.9; }catch(_){ return 0.9; } };
let _fsrsInst = null, _fsrsRet = 0;
function _fsrs(){
  if(!window.FSRS || !FSRS.fsrs) return null;
  const ret = _reviewRet();
  if(!_fsrsInst || _fsrsRet !== ret){
    _fsrsInst = FSRS.fsrs(FSRS.generatorParameters({ request_retention:ret, maximum_interval:180, enable_fuzz:true, enable_short_term:false }));
    _fsrsRet = ret;
  }
  return _fsrsInst;
}
function _fsrsLoad(o){
  return { ...o, due:new Date(o.due), last_review:o.last_review ? new Date(o.last_review) : undefined };
}
function _fsrsStore(c){
  return { due:+c.due, stability:c.stability, difficulty:c.difficulty, elapsed_days:c.elapsed_days, scheduled_days:c.scheduled_days,
    reps:c.reps, lapses:c.lapses, learning_steps:c.learning_steps || 0, state:c.state, last_review:c.last_review ? +c.last_review : null };
}
const _fsrsRating = (correct, unsure) => !correct ? FSRS.Rating.Again : unsure ? FSRS.Rating.Hard : FSRS.Rating.Good;
// 用以前的作答紀錄重算（attempts.date 只有日期，當作那天中午作答）
async function _fsrsReplay(qid){
  const f = _fsrs();
  let card = FSRS.createEmptyCard(new Date(Date.now() - 400 * 86400000));
  try{
    const ats = _atsOf(await da('attempts'), qid).filter(a => a.date).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    let t = 0;
    for(const a of ats){
      let when = new Date(a.date + 'T12:00:00').getTime();
      if(!(when > 0)) continue;
      if(when <= t) when = t + 60000;   // 同一天多次：往後排一分鐘，維持順序
      if(t === 0) card = FSRS.createEmptyCard(new Date(when));
      card = f.next(card, new Date(when), a.correct && a.confidence === 'easy' ? FSRS.Rating.Easy : _fsrsRating(!!a.correct, a.confidence === 'guess' || !!a.hesitationFlag)).card;
      t = when;
    }
  }catch(e){ logError('fsrsReplay', e); }
  return card;
}
// v4.89 卡片（單字本、記憶庫閃卡）共用 FSRS：st＝存的狀態（沒有＝新卡），r＝1 忘了／2 模糊／3 記得／4 很簡單
const _cardIn = (st, now) => st ? _fsrsLoad(st) : FSRS.createEmptyCard(now);
window.ycCardNext = (st, r) => { const now = new Date(); return _fsrsStore(_fsrs().next(_cardIn(st, now), now, r).card); };
// 四個按鈕各會排到幾天後（給按鈕標示）
window.ycCardPreview = st => { const now = new Date(), p = _fsrs().repeat(_cardIn(st, now), now);
  return [1, 2, 3, 4].map(r => Math.max(0, Math.round((+p[r].card.due - +now) / 86400000))); };
window.ycCardDue = st => !st || st.due <= Date.now();

// 答題後更新排程：回傳 {prev, rating}（給「猜對的」改評等用）
async function reviewSchedule(qu, correct, unsure){
  const old = calcNextReview(qu.reviewLevel || 0, correct);
  qu.reviewLevel = old.level;
  qu.lastReview = Date.now();
  let next = old.next, info = null;
  const f = _reviewAlgo() === 'fsrs' ? _fsrs() : null;
  if(f){
    try{
      const prev = qu.fsrs ? _fsrsLoad(qu.fsrs) : await _fsrsReplay(qu.id);
      const rating = _fsrsRating(correct, unsure);
      const c = f.next(prev, new Date(), rating).card;
      qu.fsrs = _fsrsStore(c);
      next = correct ? +c.due : Math.min(+c.due, Date.now() + 86400000);   // 答錯照舊隔天再考
      info = { qid:qu.id, prev:_fsrsStore(prev), correct, at:Date.now() };
    }catch(e){ logError('fsrs', e); }
  }
  qu.nextReview = next;
  return info;
}
// 答對後再標「猜對的」（或取消）：從答題前的狀態用新的評等重算一次
function reviewRescore(qu, info, unsure, easy){   // v4.89 easy：答對且「很簡單」→ 間隔拉長
  const f = _fsrs();
  if(!f || !info || info.qid !== qu.id || !info.correct) return false;
  try{
    const c = f.next(_fsrsLoad(info.prev), new Date(info.at), easy ? FSRS.Rating.Easy : _fsrsRating(true, unsure)).card;
    qu.fsrs = _fsrsStore(c);
    qu.nextReview = +c.due;
    return true;
  }catch(e){ logError('fsrsRescore', e); return false; }
}
// 預估記得的機率（0～1；沒有 FSRS 資料時回傳 null）
function reviewRecall(qu, now = Date.now()){
  if(!qu.fsrs || !_fsrs()) return null;
  try{ return _fsrs().get_retrievability(_fsrsLoad(qu.fsrs), new Date(now), false); }catch(_){ return null; }
}

// 作答紀錄依題目分組（同一份紀錄陣列只分一次，順序與原陣列相同）。
//   ★ 原本每題都把全部作答紀錄從頭篩一遍，排序時一題又被比對很多次；
//   2400 題 × 1.5 萬筆紀錄，按「今日複習」光排序就要 1.6 秒（手機更久），而且紀錄越多越慢。
//   作答紀錄陣列來自 da() 的快取，有新紀錄時快取會換成新陣列，這裡也就自動重新分組。
const _atsGroups = new WeakMap();
function _atsOf(ats, qid) {
  let g = _atsGroups.get(ats);
  if (!g) {
    g = new Map();
    for (const a of ats) { const l = g.get(a.qid); l ? l.push(a) : g.set(a.qid, [a]); }
    _atsGroups.set(ats, g);
  }
  return g.get(qid) || [];
}

function getDangerLevel(q, recentAts) {
  // ★ 取「最近」3 次：date 是 'YYYY-MM-DD' 字串，原本 b.date - a.date 得到 NaN，
  //   排序無效 → 實際取到的是最舊的 3 次，近期已連對的題目仍被判成危險。
  //   同日多筆以 id（自增＝寫入先後）排序。
  //   correct 為 null（申論題、無標準答案）不算對錯，排除。
  const qa = _atsOf(recentAts, q.id)
    .filter(a => a.correct !== null && a.correct !== undefined)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || 0) - (a.id || 0));
  const last3 = qa.slice(0, 3);
  const wrongStreak = last3.length >= 2 && last3.every(a => !a.correct);
  const lastWrong   = last3.length > 0 && !last3[0].correct;
  const hesitant    = last3.some(a => a.responseTime > 40000);
  if (wrongStreak) return '🔴';
  if (lastWrong)   return '🟠';
  if (hesitant)    return '🟡';
  return '🟢';
}

// 出題順序：以「單位」洗牌——題組整組是一個單位（組內依 groupOrder），其餘一題一單位。
//   rankOf(單位) 有給時再依它排序（小的先）；排序是穩定的，同等級內仍保持隨機。
//   ★ 題組代號是匯入時給的，不同年度可能重複，所以連同科目、年度、考試別一起比對，不會誤併。
//   回傳單位陣列：要固定題數的（模擬考）才能整組取捨，不把題組切斷。
function shuffleUnits(pool, rankOf) {
  const groups = new Map(), units = [];
  for (const q of pool) {
    if (!q.groupId) { units.push([q]); continue; }
    const k = [q.groupId, q.subject, q.year, q.exam].join('|');
    let u = groups.get(k);
    if (!u) { u = []; groups.set(k, u); units.push(u); }
    u.push(q);
  }
  for (const u of groups.values()) u.sort((a, b) => (a.groupOrder || 0) - (b.groupOrder || 0));
  for (let i = units.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [units[i], units[j]] = [units[j], units[i]];
  }
  if (rankOf) { const r = new Map(units.map(u => [u, rankOf(u)])); units.sort((a, b) => r.get(a) - r.get(b)); }
  return units;
}

// ══ 首頁數字與出題共用的篩選（v4.40）══════════════════════════════
//   原本首頁「待複習」算全部題型（申論題建立時 reviewLevel=0、之後從不排程 → 永遠算到期），
//   今日複習卻只出選擇題、又多算沒有 reviewLevel 的舊題 → 兩邊數字對不起來。
//   「危險」標籤點下去出的是整個選擇題庫（只是危險題排前面）。改成兩邊都用下面這兩個判斷。
//   ・待複習：選擇題、有正確答案（沒答案的題目不排程，算進來會永遠到期）、到期
//   ・危險：選擇題、最近 3 次作答（至少 2 次）全錯（getDangerLevel 🔴）
const hasAnswerKey = q => !!String(q.answer || '').replace(/[\s,]/g, '');
const isReviewDue  = (q, now = Date.now()) => q.type === 'mc' && hasAnswerKey(q) && (q.nextReview || 0) <= now;
// v4.89 每日複習上限（localStorage review_cap，0＝不限）：今天在「今日複習」做過的（attempts.rv）先扣掉
const reviewCap  = () => { try{ return Math.max(0, +localStorage.getItem('review_cap') || 0); }catch(_){ return 0; } };
const reviewLeft = (ats, due) => { const c = reviewCap(); if(!c) return due; const t = today();
  return Math.max(0, Math.min(due, c - ats.filter(a => a.rv && a.date === t).length)); };
const isDangerQ    = (q, ats) => q.type === 'mc' && getDangerLevel(q, ats) === '🔴';

// exams：考試別陣列（v4.33；null/空 = 全部考試別）。準備好幾種國考時，只練某一種考試的題目
async function getPriorityPool(mode = 'all', subjects = null, exams = null) { try {
  const [qs, ats] = await Promise.all([da('questions'), da('attempts')]);
  if (!qs.length) return [];
  const now = Date.now();
  // 科目篩選（subjects 為陣列且非空時才套用；null/空 = 全部科目）
  const subjSet = (Array.isArray(subjects) && subjects.length) ? new Set(subjects) : null;
  // 空科目一律正規化為「未分類」，與 getSubjectList 顯示的名稱一致，
  // 否則使用者勾選「未分類」會比對不到（傳入'未分類'但題目是''）而查無題目
  const exSet = (Array.isArray(exams) && exams.length) ? new Set(exams) : null;
  const bySubj  = q => (!subjSet || subjSet.has(q.subject || '未分類')) && (!exSet || exSet.has(q.exam || '未分類'));
  const mcQs = qs.filter(q => q.type === 'mc' && bySubj(q));
  let pool = mcQs;
  if      (mode === 'wrong')  { const ws = getWrong(qs, ats); pool = mcQs.filter(q => ws.has(q.id)); }
  else if (mode === 'star')   { pool = mcQs.filter(q => q.starred); }
  else if (mode === 'review') { pool = mcQs.filter(q => isReviewDue(q, now)); }
  else if (mode === 'danger') { pool = mcQs.filter(q => isDangerQ(q, ats)); }   // 首頁「危險」標籤：只出危險題
  else if (mode === 'new')    { pool = mcQs.filter(q => !q.reviewLevel && q.reviewLevel !== 0); }
  // 加強複習：錯誤率高（危險題）∪ 收藏題，去重
  else if (mode === 'focus')  {
    const ws = getWrong(qs, ats);
    pool = mcQs.filter(q => ws.has(q.id) || q.starred);
  }
  // 申論練習：只取申論題（不受 mc 篩選限制，需另行取用）
  else if (mode === 'essay')  {
    pool = qs.filter(q => q.type === 'es' && bySubj(q));
    return pool;   // 申論不套用危險度排序
  }
  // 危險題先出；同一等級內隨機（原本照題庫順序，每次都同一年度先出）。題組以組內最危險的一題排序。
  //   危險等級每題只算一次（原本每次比較都重算）
  const levelOrder = { '🔴': 0, '🟠': 1, '🟡': 2, '🟢': 3 };
  const rank = new Map(pool.map(q => [q, levelOrder[getDangerLevel(q, ats)] ?? 3]));
  let units = shuffleUnits(pool, u => Math.min(...u.map(q => rank.get(q))));
  if(mode === 'review' && reviewCap()){ const left = reviewLeft(ats, Infinity); let n = 0; units = units.filter(u => n < left && (n += u.length)); }
  return units.flat();
} catch(e) { logError('getPriorityPool', e); return []; } }

// 取得題庫中所有科目（依題數多寡排序，供科目多選用）；exams 有值時只算那些考試別的題目
async function getSubjectList(type, exams = null) { try {
  const qs = await da('questions');
  const exSet = (Array.isArray(exams) && exams.length) ? new Set(exams) : null;
  const cnt = {};
  qs.forEach(q => {
    if (type && q.type !== type) return;
    if (exSet && !exSet.has(q.exam || '未分類')) return;
    const s = q.subject || '未分類';
    cnt[s] = (cnt[s] || 0) + 1;
  });
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
} catch(e) { logError('getSubjectList', e); return []; } }

// 取得題庫中所有考試別（依題數多寡排序）
async function getExamList(type) { try {
  const cnt = {};
  (await da('questions')).forEach(q => {
    if (type && q.type !== type) return;
    const s = q.exam || '未分類';
    cnt[s] = (cnt[s] || 0) + 1;
  });
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
} catch(e) { logError('getExamList', e); return []; } }

// ════════════════════════════════════════════════════════════════
// settings / countdowns helpers（介面完全不變）
// ════════════════════════════════════════════════════════════════

async function getSetting(key, fallback = '') {
  try {
    const r = await dg('settings', key);
    return (r && r.value !== undefined) ? r.value : fallback;
  } catch(e) { return fallback; }
}

async function setSetting(key, value) {
  try { await dp('settings', { key, value }); }
  catch(e) { logError('setSetting', e); }
}

// 條號索引一次性修復（版本 2）：
//   ①v4.17.2 以前的「批次匯入」只存主號（第12條→12），其餘各處都用 art2n 的「主號×1000＋子號」
//   ②v4.22 起 art2n 認得「第X點」（行政規則）與官網寫法「第 7-1 條」，先前這兩種存成 0
async function healLawNums() {
  if ((+await getSetting('lawNumHealed', 0)) >= 2) return;
  const bad = (await da('laws')).filter(l => { const n = art2n(l.article); return n && l.articleNumber !== n; });
  bad.forEach(l => { l.articleNumber = art2n(l.article); });
  if (bad.length) await bulkPut('laws', bad);
  await setSetting('lawNumHealed', 2);
}

async function getCountdowns() {
  try { return await da('countdowns'); } catch(e) { return []; }
}

async function saveCountdowns(list) {
  try {
    await dc('countdowns');
    if (list.length) await bulkPut('countdowns', list);
  } catch(e) { logError('saveCountdowns', e); }
}



// ════════════════════════════════════════════════════════════════
// usageLogs helpers（三區使用時間記錄）
// ════════════════════════════════════════════════════════════════

// 記錄使用秒數（累加）
async function logZoneUsage(zone, seconds) {
  if (!zone || seconds < 1) return;
  const date = today();
  try {
    // Dexie 複合索引查詢：where('[date+zone]').equals([date, zone])
    const rows = await _db.usageLogs.where('[date+zone]').equals([date, zone]).toArray();
    if (rows.length > 0) {
      const existing = rows[0];
      await _db.usageLogs.update(existing.id, { seconds: (existing.seconds || 0) + seconds });
    } else {
      await _db.usageLogs.add({ date, zone, seconds });
    }
    _cacheInvalidate('usageLogs');
  } catch(e) { logError('logZoneUsage', e); }
}

// 取得過去 N 天的所有記錄
async function getUsageLogs(days = 35) {
  try {
    const from = (()=>{ const d=new Date(); d.setDate(d.getDate()-days); return ymd(d); })();
    return await _db.usageLogs.where('date').aboveOrEqual(from).toArray();
  } catch(e) { logError('getUsageLogs', e); return []; }
}

// 取得指定日期的各區時間
async function getDayUsage(date) {
  try {
    return await _db.usageLogs.where('date').equals(date).toArray();
  } catch(e) { return []; }
}

// ════════════════════════════════════════════════════════════════
// ebooks helpers（學習區電子書）
// ════════════════════════════════════════════════════════════════

// 取得電子書列表（不含 blob，避免一次載入所有大檔）
async function getEbookList() {
  try {
    const books = await _db.ebooks.toArray();
    // 回傳時排除 blob 欄位，只給清單用的 metadata
    return books.map(({ blob: _b, ...meta }) => meta);
  } catch(e) { logError('getEbookList', e); return []; }
}

// 取得單本電子書（含 blob）
async function getEbook(id) {
  try { return await dg('ebooks', id); }
  catch(e) { logError('getEbook', e); return null; }
}

// 儲存電子書（新增或更新）
async function saveEbook(book) {
  try {
    const key = await dp('ebooks', book);
    return key;
  } catch(e) { logError('saveEbook', e); return null; }
}

// 更新閱讀進度（不重寫整個 blob）
async function updateEbookProgress(id, lastPage) {
  try {
    await _db.ebooks.where('id').equals(id).modify({ lastPage, lastRead: Date.now() });
    _cacheInvalidate('ebooks');
  } catch(e) { logError('updateEbookProgress', e); }
}

// 刪除電子書
async function deleteEbook(id) {
  try { await dd('ebooks', id); }
  catch(e) { logError('deleteEbook', e); }
}

// ════════════════════════════════════════════════════════════════
// 版本常數
// ════════════════════════════════════════════════════════════════
const APP_VERSION  = '5.1.36';    // ⓪首頁三區改回 v5.1.32 的橫向展縮（返回鍵先收合、返回保留展開的區照舊）；指紋鎖補漏：只鎖記帳和健康時，成長軌跡當天的熱量與餐飲花費、回來時還開著的搜尋結果也一起遮住。v5.1.35：App 指紋鎖（設定 → 指紋鎖：只鎖記帳和健康，或整個 App）；分帳邀請、結算改用系統分享選單；掃條碼改成開相機即時掃；改用正式版打包。v5.1.34：App 系統功能（js/sys-native.js）：計畫提醒、每日複習提醒改由手機系統通知（App 關著也會響）；桌面小工具；長按圖示捷徑；圖片／PDF／EPUB 可從別的 App 分享進來；做題、閱讀時螢幕常亮；震動。⓪首頁三區切換重做：三張卡片位置、大小固定，只換下方內容（主要操作移到三區下方；顯示由 #pg-home[data-zone] 控制）；右上角箭頭提示展開／收合；返回鍵先收合、從頁面返回保留展開的區。⓪平板版面：首頁兩欄（左成長軌跡、右計畫表＋每日任務，寬 760、高 600 以上才啟用；手機直放、橫放不變）；平板彈窗改成畫面中央的圓角對話框。⓪App 內一鍵更新（YcUpdate 外掛：查 GitHub Releases 最新版、下載 APK、交給系統安裝；開 App 自動查，12 小時一次）；設定頁改成分組選單＋子頁（同手機設定 App），每列顯示目前狀態。⓪App 資料夾備份：記住上次的資料夾（不用每次選）、每天自動備份到資料夾（同 Mihon 自動備份；條件同雲端自動：資料夾裡那份是這台上次同步的、資料不比它少；書籍影音只寫新的、舊的 exam_data 進 history 留 10 份）。⓪記帳連動（ledgerlink.js）：餐飲→健康熱量＋蛋白質（拍收據、一句話記帳 AI 順便估；🤖 文字估、📷 拍餐點、🏷 掃條碼查 Open Food Facts；同名稱同明細記住；顯示當天已記和每日目標）；運動、YouBike 交通→健康記一筆運動；學習→加進書櫃；統計頁餐飲排行與每 100 kcal 花費；每日報告加餐飲；App 寫 Health Connect（刪記帳可一起刪），不然寫本機；①申論擬答判決字號核對：司法院裁判書系統逐件查 33 件最高法院判決、4 件舊判例、最高行政法院、憲判字，2 處與判決原文不合更正（4311 最高法院110台上1530 兒少條例§36Ⅲ詐術從嚴解釋、4496 最高行政法院111上675 得提起訴願及撤銷訴訟）；①申論題卷別第二批：110–115 年三等「刑法與刑事訴訟法」另一份考卷查出是警察人員考試三等「刑事警察人員」的「偵查法學」（考選部原卷類科 503），22 題標「三等考試·刑事警察（偵查法學）」；科目、題目、答案、擬答、作答紀錄都不動。首頁「📥 題庫更新」套用⓪（5.1.26）申論擬答重點化（警察法規 12、行政法 20、警察勤務 22、刑法與刑事訴訟法 79，共 133 題）：一行點出爭點，法條→要件→涵攝→小結一點一行，實務／學說／本文分行；只刪重抄題目、重複的爭點與「綜上」重述，條號、釋字、判決字號、期限金額等數字逐題比對沒有漏，合計約少 19%；答案不動，擬答你自己改過的不換。首頁「📥 題庫更新」套用⓪（5.1.25）申論題對照參考書與現行條文（刑法刑訴、警察勤務、警察法規、行政法 133 題）：21 題擬答更正 33 處，例如警械條例§11 現行為「第三人得請求補償」、毒品條例§32-1 偵查指揮書由最高檢察署檢察總長核可、行政程序法§158Ⅱ是一部無效、指認犯罪嫌疑人注意事項第5點；61 題筆記的「⚠需確認」查到出處後改為「已對照…」；答案不動，只換仍是原句的部分。首頁「📥 題庫更新」套用⓪（5.1.24）申論題卷別：110–114 年三等「刑法與刑事訴訟法」每年有兩份考卷、題號都從 1 起，已對照考選部原卷，一般警察人員考試那份 19 題標「三等考試·一般警察」（題目、答案、解析不動）；更正檔可用題目開頭分辨同題號的兩題；批次匯入判重複改看題型與題目開頭，不同題目不再誤報重複。首頁「📥 題庫更新」套用⓪（5.1.23）考點記憶庫 3,091 項逐項比對所引條文：刑法§26 不能犯「舊法為得減輕或免除」更正為舊法必減免（減輕或免除其刑），樹狀節點與閃卡共 2 處⓪（5.1.22）法規庫全面比對全國法規資料庫：80 部法律命令逐條比對，除刑法§185-3（5.1.21 已更新）外皆為現行版；兒少法§9 開頭多出的「主管機關職掌）」、選罷法§78、§86-1 條文後誤併的節名刪除。首頁「📥 題庫更新」套用⓪（5.1.21）官方答案逐題核對（警佐班、特考三等、升官等、二技約 6,200 題，與官方答案 0 題不符）後的解析更正：2687 解析改為(A)(B)(D)並補(C)錯的理由、性侵法登記報到更正為現行§41；4294 §41Ⅳ；19 題「⚠疑答案有誤」改為【答案爭議】（作答以官方答案為準）；3 題註明已對照官方原檔。考點記憶庫：期限時效一個節點的條文連結指錯法律（行訴§268 等）已更正，依最新題庫重算考過的條文補回 7 項，加性侵法條號易錯 1 項。刑法§185-3 115.11.20 修正（毒駕獨立為第 2 項：6 月以上 5 年以下、得併科 50 萬；增訂毒駕致死傷、毒駕再犯致死傷）：法規庫條文換成現行版、9 題解析補【修法註記】（含 3 題申論）、考點記憶庫酒駕毒駕內容依新法改寫；法規庫 80 部法律命令逐條比對全國法規資料庫，其餘皆為現行版，兒少法§9、選罷法§78、§86-1 刪除多出的文字。首頁「📥 題庫更新」套用。覆核修正：【講義補充】標籤補回（636 筆，內容不變、不重複加）；1453 警銬題補上警械條例 111 年修法說明（現行法種類由內政部定之）；2444 用語修正；4719 修正重按「題庫更新」會重複疊加文字。首頁「📥 題庫更新」套用⓪（5.1.20）講義整合：8 本講義（警察法規、刑事訴訟法、憲法、警察情境實務上下冊、特別刑法、犯罪偵查）逐題對照題庫，補【講義補充】約 640 題、更正原解析約 120 處（皆註明書名與頁碼，答案不動）；考點記憶庫加講義對照表、易錯爭點、閃卡。首頁「📥 題庫更新」套用⓪（5.1.19）判分題型標記：多選題剛好只有一個正確答案的（警佐班、警大二技第 21–40 題五選項區，共 22 題）之前被當單選，作答顯示「單選題」等於提示答案只有一個、模擬考照單選計分；官方一律給分的單選題（答案存成 ABCD，8 題）之前被當複選。首頁「📥 題庫更新」或設定「考古題答案更正」套用後照考卷題型作答與計分（題目、答案不動）；複選題沒選就按確認改成提示，不再算答錯⓪（5.1.18）體組成紀錄只增不減：每次同步只更新 Health Connect 讀得到的那段，更早的保留（重裝、換手機、重新授權後 Health Connect 只給授權前 30 天起的資料，之前會被蓋掉），最多留 2 年；手機支援時多要求「讀取過去的資料」權限，可讀到體重計 30 天以前量的；設定頁備份範圍註明含體組成⓪（5.1.17）運動健康庫加「⚖️ 體組成」（App 版）：讀 Health Connect 的體重、體脂肪率、身高（TANITA Record 開啟健康連動後量完就寫入），顯示最近一次、BMI（體重÷身高²，Health Connect 沒身高就用自己設定的）、近 30 天體重變化、近 90 天走勢；舊的授權要按「重新授權」⓪（5.1.16）備份補三類：localStorage 偏好（複習排程、背誦遮蓋、手寫筆、法條閱讀字級、YouTube 播放、衝刺模式）進雲端與資料夾備份，還原只補這台還沒設定的；收據照片、閱讀器自訂字型進資料夾備份⓪（5.1.15）修法提醒標示已核對：其他 13 部法規 53 題逐條核對不影響答案，考古題的「📜 修法提醒」改標「已逐條核對：修法不影響本題答案」（data/law_history.json 已核對 84 → 137 題）⓪（5.1.14）其他法規修法核對：912 社維§87 刪拘留、1192 國賠求償權§3Ⅱ→Ⅴ、1369／3538 地制§55 副市長 3 人，4 題解析最後補【修法註記】；255 解析條號§64 更正為§78②／§76②並補關聯法條，1369、4842 §55Ⅲ 更正為§55Ⅱ（只換仍是原句的部分，題目、選項、答案不動）⓪（5.1.13）刑法修法核對補 1 題【修法註記】：3628（警大二技 105 第 25 題）題幹引用§122Ⅰ修正前「得併科七千元以下罰金」，107 年已提高為二百萬元，只在解析最後附加，題目、選項、答案不動⓪（5.1.12）逐條修法提醒：考古題的「📜 修法提醒」改成比到條——有逐條沿革的 54 部法規（刑法、刑訴、警察法規等，資料來自全國法規資料庫沿革），只在題目引用的那一條出題後修過才提醒，並列出哪一條、哪一年修（之前整部法規一修全部提醒，刑法題幾乎每題都跳）；已逐條核對過的 84 題標「修法不影響本題答案」，已補修法註記的提示看解析最後；資料庫的修法提醒清單同樣比到條⓪（5.1.11）題庫 8 題刑事訴訟法考古題補【修法註記】（解析最後加一段，題目、選項、答案不動）：§245 偵查不公開義務 113 年由第 3 項移到第 5 項 5 題、§321 自訴但書 1 題、§206／§208 鑑定報告證據能力 1 題、§205-2 強制採尿 1 題；首頁「📥 題庫更新」按了先列細項確認⓪（5.1.10）考點排名「🎯 考試範圍」只看該考試歷屆題時，每部法律多一行逐年題數（最近 8 個年度），近 3 年明顯變多標「↑ 近年加重」、少一半標「↓ 近年減少」⓪（5.1.9）已記的帳可以補收據：點進那筆，明細下「📷 補拍收據／🖼 從相簿選收據」，補上名稱（空的才補，連分類）、明細（空的才填）、照片；金額、幣別、日期照原本的（刷卡、通知記的才是實際扣款），收據金額不一樣會提醒；台幣記的帳配外幣收據，每行台幣照「這筆台幣 ÷ 收據總額」換算，加起來剛好等於刷卡金額⓪（5.1.8）外幣明細打開那筆帳就標好「¥9,960（NT$2,038）」，按儲存才存；品名已是中文時按「🌐 外文翻成中文」也會標金額（之前顯示「沒有要翻譯的外文」就停了）；查不到匯率會提示連網再按⓪（5.1.7）外幣明細用台幣記的帳（例如刷卡通知的金額）也會標「¥437（NT$89）」：照明細第一行「（金額為 JPY）」的幣別，用參考匯率換台幣（之前沒有匯率就不處理）⓪（5.1.6）外文明細翻譯修正：日文品名夾漢字（本体、14包）的之前被當成中文跳過，現在會翻；舊的「原文 (拼音)」改成「中文（原文）」⓪外幣明細每行標幣別和台幣，例：¥437（NT$88），照這筆的匯率換算（拍收據、按儲存、翻成中文時自動標；改匯率再存會重算）⓪已記的帳也能分帳：點進那筆按「✈️ 這筆要跟朋友分」，金額、幣別、匯率一起帶過去；分帳群組有連動記帳的話，原本那筆改成你分攤的部分（明細、照片、活動都留著，不會重複）；還沒有分帳群組的，會帶你先建一個⓪（5.1.5）已記的外文明細不用重拍：編輯那筆帳，明細下按「🌐 外文翻成中文」；或更多 → AI 輔助 →「🌐 外文明細翻成中文」一次列出全部，勾選的才改（只改品名，金額、日期、名稱不動；已是中文的不動）⓪（5.1.4）題庫稽核：129 題的解析已寫到、但「相關法條」沒列的條文補進相關法條（共 174 條，中央法規標準法、政府採購法、公職人員選舉罷免法、毒品危害防制條例最多），考點記憶庫的法條排名、篇章練習會算進去；題目、答案、解析都不動，首頁「📥 題庫更新」按了先列細項確認⓪拍收據的品項翻譯更準：外文收據寫成「中文翻譯（原文）」，用台灣慣用說法、縮寫先還原完整品名、看不懂的標（?）不亂翻⓪（5.1.3）記帳拍收據可直接開相機：📷 直接拍照，旁邊 🖼 從相簿選（記一筆、通知待確認卡片、分帳收據照片都一樣）；申論題「拍手寫答案」、拍筆記出題先選「📷 拍照／🖼 從相簿選」；英文教材上傳分成「📷 拍照」和「🖼 相簿圖片」⓪（5.1.2）舊資料跟上新版：App 更新帶來新的官方答案更正、補入的考古題，而你手機裡的題庫還沒套用時，首頁顯示「📥 題庫更新 N」，按了先列細項給你確認才套用（你自己改過的答案、解析不動，作答紀錄保留）；修正檢查更正時按「取消」，有 18 題補註記會被當成已套用、之後不再出現⓪（5.1.1）覆核修正：活動總覽裡你先付的分帳那筆誤顯示「別人先付」，改成和記帳列表一樣顯示「我付 多少（帳戶）」；改過分帳記的那筆之後，記一筆、一句話記帳的預設帳戶不會變成「🤝 分帳往來」（手機上已經記成這樣的也會自動改回）；拍外幣收據的明細第一行標幣別（例：金額為 JPY），不會和台幣金額搞混⓪（5.1.0）記帳明細：每筆可展開「📝 明細／詳細備註」自己打；拍收據時 AI 讀出品項（品名 ×數量 小計，折扣、稅各一行）自動填進明細，可改；有明細的帳在列表顯示 📝；🔍 搜尋找得到明細裡的字；匯出 CSV 多一欄明細；通知待確認卡片拍收據、和通知合併時明細也一起存⓪（5.0.0）分帳連活動（參考 Splitwise／Tricount 建群組時選旅行、Cashew 旅行模式）：建立分帳群組就選歸到哪個活動（預設建立同名活動，室友、聚餐可選不歸）；群組設定可換活動；群組和活動同名時改一邊另一邊跟著改（共享中的群組不動）；記帳列表同名只顯示一個標籤加 🤝；活動總覽列出連到的分帳和你應收／要付；分帳畫面顯示活動總花費（含自己另外記的）；跟群組一起建的活動日期跟著帳目延長⓪（4.99.1）AI 遇到 Google 忙線（503）自動等 2 秒重試，再不行換備用模型，都忙才顯示「請過幾分鐘再試」⓪（4.99.0）AI 輔助擴充（填 Gemini 金鑰才出現，存之前都讓你確認，官方答案和題庫不改）：答錯可按「AI 解說」（對照法規資料庫的條文）；申論題可 AI 批改打的或拍的手寫答案；新增題目可拍筆記出題（考試別「筆記出題」，勾選才加入）；單字本自動補詞性、意思、例句；計畫表一句話排行程；記帳一句話記帳（可一次多筆）、統計頁 AI 月摘要；記帳「常用」一鍵帶入、名稱自動完成；拍收據可保留照片（只存手機）⓪（4.98.1）拍收據覆核：連不上網路、逾時、金鑰錯誤、AI 回答格式不對都顯示清楚的中文原因（不再出現英文錯誤或一直轉圈）；先記了外幣帳、之後銀行通知的台幣金額差一點，也會標「可能重複」；說明寫清楚會一併送出已記過的店名⓪（4.98.0）拍收據整合通知記帳：待確認卡片多一個 📷，拍收據補名稱、分類（金額照通知的實際扣款，不一樣會提醒）；記一筆拍的收據若對到待確認的通知（日期差 1 天內、金額相同或外幣換算差 3% 內），可一鍵合併成一筆，不會重複記⓪（4.97.0）記帳加 AI 收據辨識：記一筆按「📷 拍收據自動填」，Gemini 讀出店名、金額、幣別、日期、分類填進表單，確認後才存，照片不存；名稱統一寫法、沿用已記過的；更多 → AI 收據辨識 可填金鑰、整理已記的名稱（勾選才改）⓪（4.96.0）第二輪逐題覆核：再補 20 題題目更正（題幹被併入選項、選項黏在一起、多出選項、頁尾或注意事項混入選項、題幹多餘符號）；183 題外觀相同但編碼不同的字換成標準字（之前搜尋找不到）；5 題官方更正後解析仍寫舊答案的句子改正；官方答案不改⓪（4.95.0）原有題庫全面覆核：題目文字逐字對照官方試卷，68 題更正（控制字元、二技 109 英文題幹錯放選項、警佐班 112–113 數題重排、5 題題意與官方相反改回並註記）；答案對照考選部與警大最終修正版，共 36 題補官方「擇一給分／一律給分」；官方答案一律不改，按「考古題答案更正」檢查後套用⓪（4.94.0）補入考古題逐題覆核：700 題答案以另一方法重讀官方答案表全部相符；題目選項逐字對照官方試卷，修正英文題組格式（多餘空格線、106 克漏字題號、106 第41–45題電子郵件題組、108 句子插入題選項 It、108 第48題選項）與 108 國文多餘空格線；警佐班 106 再加 4 題修法註記；答案不改⓪（4.93.0）補入官方考古題 700 題：警佐班 106（第 37 期）100 題、升官等 115（考選部警正）160 題、三等 106–109 各 110 題；題目與答案照官方 PDF（含更正答案、一律給分），題數與答案卷逐題核對；設定 → 資料維護 →「考古題答案更正」檢查後套用即補入，題庫已有的不動、不重複；申論題未放⓪（4.91.0）考點記憶庫：警察法規、憲法、刑法、刑事訴訟法、警察勤務各加一章「警佐班 111–115 命題趨勢」（題數用本題庫重算、條文對照法規庫；法規庫沒有全文的作業規定標待核對；第 47 期可關注的修法與憲判、跨科一起讀三組）⓪（4.90.0）介面：小圖示按鈕外觀不變、可點範圍加大到約 44px；長的灰色說明收成一行「ⓘ …」點一下展開；首頁搜尋、速讀、筆記、朗讀、限時模擬考、閱讀統計、記帳工具列改用同一套線條圖示（內容裡的 emoji 保留）⓪（4.89.0）對照市面 App 與 GitHub 熱門專案的功能補強：自動雲端備份（每天最多一次、條件都符合才傳）、單字本＋卡片複習（單字和記憶庫閃卡一起用 FSRS 排程，四個按鈕）、每天複習上限、⚡很簡單、頑固題提示、作答歷史、申論建議時間、首頁連續天數／明天到期／卡片、統計複習預測與熟練度、模擬考走勢、法條被引用反查、閱讀統計與年度目標、媒體播放清單與最常播放、YouTube 稍後觀看、運動目標圈與 30 天走勢、計畫日檢視長按拖曳改時間、每日任務 30 天達成格與連續天數、記帳月曆、信用卡結帳週期、分帳收據照片（只存本機）、通知記帳學到的規則可改可刪、首頁全部搜尋⓪（4.88.0）記帳明細整理：每筆改成兩行（上面是項目名稱，下面是分類・帳戶），分帳記進來的「我分攤」和「我先付」合成一筆顯示（例如「晚餐｜餐飲・我付 900（現金）✈️ 東京　−300」），代墊、還款也標清楚；不常用的（帳戶與餘額、預算、固定收支、分類、匯出、通知記帳）收進「⋯ 更多」。分帳自動記的那筆，在記帳裡金額、日期、備註鎖住（要改請到分帳），不會改了又被蓋回去。從記帳按「這筆要跟朋友分」到還沒連動記帳的分帳，會先問一次要不要開連動（不然記帳這邊會漏記）。分帳設定的結算幣別、匯率、收款方式收進「進階」。說明文字整理得更短更準（分帳共享部署步驟改成 Google 畫面上的實際字樣「誰可以存取：所有人」）。修正：固定收支設 31 號（或 29、30 號），遇到小月會在月底當天記，不會拖到下個月⓪（4.87.0）⓪分帳新增「比例」分法：每人填百分比（例如 60%／30%／10%），加起來要 100%，選了會先幫你平均填好；朋友用連結打開的網頁也能用（需更新分帳共享程式，已幫你更新）。分帳介面整理：新增帳目時「誰付、怎麼分」收成一行摘要（例如「我付・平分 4 人」），要改再展開，填錯會自動打開；分類改成一排可左右滑；下方即時顯示「✓ 我分 多少」；帳目列表右下角有 ＋ 新增，邀朋友和自動記帳的提示縮成小按鈕；結算頁「記一筆還款」移到最下面⓪（4.86.0）⓪記帳可以直接記外幣：「記一筆」金額旁選幣別（例如日圓），自動查今天的即時匯率（可以自己改；同一天只查一次，沒網路用上次查到的），存的時候換成台幣記，原本的外幣金額會顯示在那筆下面、匯出 CSV 也有；12 小時內用過外幣，下一筆自動沿用（出國連續記）。分帳第一次用某個外幣時也會自動帶入即時匯率。修正：分帳自動記進記帳時，如果你剛好同時記了別的帳，不會被蓋掉；你在記帳裡自己把分帳那幾筆歸到活動，之後自動更新不會再被拿掉；分帳群組換活動時，舊活動的標記會一起移掉⓪（4.85.0）⓪分帳和記帳連動：在分帳設定一次「📒 自動記進記帳」，之後你自己在 App 記的、朋友用連結記的，你分攤的那份都自動變成記帳裡的支出（改了、刪了也跟著更新，不會重複）；可選「帳戶餘額也對得上」，你先墊的錢從帳戶扣掉、記到新帳戶「🤝 分帳往來」（＝別人欠你的），還款記成轉帳（參考 Moze、Splitwise 的應收應付做法）。記帳「記一筆」多一個「✈️ 這筆要跟朋友分」，金額、備註直接帶到分帳；記帳裡點分帳記的那筆，會說明並可以一鍵打開分帳。結算多了「提醒」：整理一段只給那個人的訊息（要付誰多少、收款方式、明細連結），可以直接傳 LINE（參考 LINE 分帳機器人、Splitwise）；分帳設定可以填「我的收款方式」，分享結算也會附上。記帳頁打開時，共享中的分帳會順便拿朋友新記的⓪（4.84.0）⓪分帳新增「🔗 一起記」：產生一個連結貼到群組，朋友用手機瀏覽器打開就能一起記帳、看結算，不用裝 App、不用登入（參考開源的 Spliit、IHateMoney、Cospend）。朋友打開先選「我是誰」，手機會記住；名單上沒有的人可以自己加入（可關）。可以設多久後失效（1／3／7／14／30 天或指定日期），到期後朋友只能看或打不開；隨時能延長、立即關閉、重新開放。朋友的權限可選：記帳和改自己記的、改全部、只能看；可加通行碼（錯太多次會暫停）。朋友記的帳會自動回到你的分帳（打開群組、回到 App 時同步，帳目上標「誰記的」），有新動態會提醒，也看得到動態紀錄；你沒網路時改的帳會先留著，有網路再送出。後端是你自己 Google 帳號裡另一支「分帳共享」Apps Script（跟雲端備份分開，資料存在你的雲端硬碟），第一次照畫面步驟貼上部署即可⓪（4.83.0）⓪⓪記帳新增「🏷️ 活動」：把出國、旅行、婚禮、搬家這類花費歸成一組，看這次總共花多少。活動可設日期和預算，開「進行中自動歸入」後，那段期間新記的帳（包含通知記帳）會自動歸進去，記的時候可以改；記帳首頁會顯示進行中的活動已花多少、預算剩多少，還有這個月有哪些活動各花多少；活動總覽有總花費、每天平均、分類比例和全部帳目（跨月份），可以匯出；「整理舊帳」用日期和關鍵字挑出以前的帳，一次勾選歸進來；分帳記進記帳時可以一起歸到活動（或直接建一個）；🔍 搜尋打活動名稱也找得到，匯出 CSV 多一欄活動⓪（4.82.0）⓪記帳新增「✈️ 分帳」：旅遊、聚餐、室友一起花錢，算誰該還誰多少（參考 Splitwise、Tricount、開源 Spliit 的做法）。開一個群組加成員，每筆記誰付的（可以好幾個人一起付）、分給誰：平分、按份數（大人 2 份小孩 1 份）、指定金額；可以記外幣，每筆用自己填的匯率換算（可按「查今天匯率」）；結算頁看每人結餘和「最少次數」還款建議，按「還了」記一筆還款；統計看分類、每人付了多少花了多少；結算可以分享成文字貼到 LINE、匯出 CSV；還能把「我分攤的部分」記進自己的記帳，重按只會更新不會重複。零頭分配保證每人加起來剛好等於總額⓪（4.81.0）⓪記帳新增「通知記帳」（只有手機 App）：讀狀態列的消費通知（只讀你勾選的 App，例如銀行、信用卡、LINE Pay、街口），自動抓金額、商家，猜分類和帳戶，放在記帳頁上方「待確認」，按一下才記；抓錯可以點通知原文裡正確的數字，App 會記住這個 App 的金額寫在哪，商家分類、帳戶也會記住；同一筆銀行和支付 App 都跳通知、或已經記過，會標「可能重複」；驗證碼、優惠廣告不會當成消費；某個 App 連續猜對 5 次可開自動記帳（只記很確定的）。通知原文只留在手機，確認或略過就刪⓪（4.80.1）⓪覆核這幾天新功能後修正：計畫表單日事件改成重複時，「重複到」日期不對會先擋下（原本會先把原事件刪掉）；Google 日曆同步中又改了計畫，同步完會再送一次（原本要等 15 分鐘）；日曆全部取消勾選就真的不顯示（原本會改顯示主要日曆）；記帳統計點分類搜尋改用統計的那個月；金額算式接受全形 −＋；固定收支新增的提示文字更正；App 音樂同一首不會同時寫兩份暫存檔；影片三點選單收藏時下方收藏鈕一起更新；連點日／週／月或連續翻月份時只顯示最後一次（慢的手機上可能被舊的蓋掉）；記帳同時重畫兩次不會把固定收支記兩筆；清掉沒用到的程式⓪（4.80.0）⓪學習規劃大改：①計畫表多了週、月檢視（月曆格看整個月，里程碑是色帶），可設重複事件（每天／週一到五／每週幾／每月）、全天與跨好幾天的事件、提醒（App 開著時跳通知）、備註；兩週前的計畫不再自動刪掉 ②Google 日曆同步：用設定頁雲端備份那支 Apps Script（要更新成新版並允許日曆權限），計畫表會顯示你 Google 日曆的行程（只讀），App 的事件、里程碑寫進專用日曆「Y.C. 計畫」（手機 Google 日曆照提醒時間通知） ③新增「記帳」分頁：快速記一筆（金額可打算式）、支出／收入／轉帳、分類與帳戶、每月及分類預算（快超支會提醒）、固定收支每月自動記、帳戶餘額、統計圖（分類圓餅、近 6 個月）、匯出 CSV ④🔍 搜尋：計畫、重複事件、里程碑、Google 行程、記帳一起找，可篩來源與日期，記帳結果直接加總⓪（4.79.1）⓪App 版所有輸入框從中間打字跑到最後（三星鍵盤）：App 外殼原本把鍵盤接到一個看不到文字和游標的簡化輸入介面（Capacitor captureInput），改回 Android 標準的輸入方式；4.79.0 關掉的標題、分類選字建議也恢復⓪（4.79.0）⓪影音庫的影片播放器重做（原本是瀏覽器內建的陽春控制列）：上面影片、下面名稱與「接著看」清單（同分類優先）；點一下顯示／收起控制列，左右兩側點兩下倒退／快轉 10 秒（連點再加），長按畫面 2 倍速，進度條可拖曳；速度、字幕、循環、子母畫面、全螢幕（App 會轉橫向）；播完 5 秒後自動接下一部（可關）；記住看到哪，最後 5 秒內關掉下次從頭⓪（4.78.1）⓪考點記憶庫「期限總表」「考古對照」的篩選框：從中間補字，游標不再跳到最後（重畫後放回原位；注音選字中先不重畫）⓪（4.78.0）⓪App 版影音庫音樂改用原生播放器：通知列、鎖定畫面有歌名、封面、播放／暫停、上一首／下一首（像 Spotify），關螢幕照樣接下一首（待播清單放在原生端，先備好後面 30 首），睡眠定時在原生端計時；第一次播時把音樂複製一份到 App 暫存區（超過 600MB 從最久沒播的刪），刪除影音時一起刪。瀏覽器版不變⓪（4.77.2）⓪影音庫歌詞時間對不上（MV 多了開場、版本不同）可以調：歌詞卡上 −0.5／＋0.5 秒、「⏱ 對準」再點正在唱的那一句，每首會記住；換一份歌詞自動歸零。沒有時間軸的歌詞會提示換一份⓪（4.77.1）⓪影音庫主畫面的封面卡片也能改名稱、分類：長按封面（電腦按右鍵）開編輯，點一下照樣播放⓪（4.77.0）⓪題庫「升官等」偶數年（106、108、110、112、114，459 題）依考選部考卷卷頭是「公務、關務人員升官等考試（薦任）」，不是警正升官等：考點記憶庫的警正升官等預設不算這些題（排名、法條樹、篇章題數、申論題），可按「改成包含」切換；題庫本身不動⓪影音庫每一筆都能改名稱、分類：卡片的 ✎、列表的 ⋯ 詳細資料、播放器的選單（原本只有存 YouTube 連結的能改）⓪（4.76.0）⓪其他科目三考覆核後調整：二技可選行政警察／刑事警察學系，只列該學系的考科（刑法與刑事訴訟法是刑事警察學系才考）⓪憲法法條樹的「法學緒論」章節對二技、警佐班標「近年少考」⓪警察勤務的學理名詞、規範排名：警佐班、升官等也有（用同一份名詞比對自己考試的題目）⓪升官等行政法新增「🌳 考點法條樹」：考過的條文依法規、章節排，附條文原文與題數 ⓪升官等刑法刑訴、警察勤務是申論：改成「✍️ 申論題」依年度直接練⓪（4.75.0）警察法規三考覆核後調整：二技 108 學年度起不考行政執行法，105–107 年只考行政執行法的 20 題預設不算進二技的排名、🔥、篇章練習、考試範圍（同時考職權法的照樣算；可切換包含）⓪考試範圍新增「🔗 警察法延伸考點」：人事條例、警察教育條例、行政程序法、國家賠償法、憲法這些不在公告範圍、卻年年出現的題目，分類可直接練 ⓪考試範圍預設只看所選考試的歷屆題，換考試自動換成那個考試的公告範圍⓪（4.74.0）「考點記憶庫」：記憶庫和考古題排名合併成一個功能，考試別多了警正升官等（三個：警大二技、警佐班（佐二類）、警正升官等）；選考試後只列題庫裡這個考試真的有的科目（升官等多了行政法；國文、英文只有二技有題型分析），每科分頁＝法條排名、法規、考試範圍、題型、趨勢＋法條樹、篇章練習、對照表、易錯、數字口訣、閃卡、修法 ⓪記憶庫刪掉三個考試都沒考過的內容 369 項（依題庫關聯法條＋題目文字裡的法條判斷；剛修法的「新法」保留），清單在 docs/考點記憶庫_刪除清單.md ⓪法條範圍「§299～§304」、釋字憲判不同寫法都對得上⓪（4.73.0）考古題排名、記憶庫整合：法條與法規題數改成依題庫每一題的「關聯法條」即時統計（原本取自 11/5 預測資料包，每科只有前 120 條、有些題目歸錯條，例如「秘密通訊自由規定於憲法§12，非§15」被算進§15），分警大二技／警佐班（佐二類）；考古題排名可看全部法條、警佐班也有法規排名、點法規直接練題；記憶庫上方切換考試別，🔥 題數跟著變（可看兩者合計），點 🔥 練那幾題；篇章練習只算該考試的考古題；回測、趨勢仍依預測資料包並標明⓪（4.72.0）手寫筆記（參考 GoodNotes、Notability 的做法，程式自己寫）：◯ 自動圖形（筆、螢光筆畫完停住半秒，變成整齊的直線、圓、方框；寫字的小筆畫不會變）、常用三支筆（點一下換、長按存成目前的筆，收起的工具列也有）⓪背誦模式可勾「手寫筆記」：筆記變模糊，點卡片右下「👁 筆記」才看清楚 ⓪法規 ⋮「🖼 筆記存成圖片」：有手寫筆記的條文連同條文存成 PNG（html-to-image，MIT）⓪（4.71.0）YouTube 播放器（參考 RiMusic、Spotube、ncspot 的做法，程式自己寫）：⏾ 睡眠定時（15～90 分或這部播完就停）、A-B 段落重複、☰ 待播清單（調順序、下一個播、移除）、鍵盤快捷鍵（空白、←→、Shift+N／P、< >、A／B）；App 另有 🔇 跳過靜音（講課停頓自動跳過）、🔊 音量平均⓪（4.70.0）法規閱讀紀錄：每天每部法規記讀了多久、讀過的範圍（第幾條到第幾條），分析頁「📖 法規閱讀」顯示近 7 天每天幾分鐘、近 30 天讀最久的法規與目前讀到哪；法規頁開著、畫面在前景、3 分鐘內有操作才計時；資料很小（每天每部一筆，180 天前的併成每月），隨備份⓪（4.69.0）法規 ⋮「🙈 背誦模式」：合併原本的「遮住重點」與「數字挖空」，可勾數字、法律用語（應、得、不得、準用、除外、但）、我的挖空、舊重點；「✎ 調整挖空」點色塊＝不要遮、選取文字＝加挖空，調整存在那一條（隨備份），條文不改 ⓪備份提醒：有沒備份的作答或修改時，在首頁按返回要離開先問一次要不要備份；首頁提醒改成「有沒備份的資料且超過 3 天」；電腦瀏覽器關分頁時也會問 ⓪拿掉簡體轉繁體搜尋（省 1.1 MB）⓪（4.68.0）搜尋找不到時列出「相近結果」（大部分字詞有出現的條文、題目，依相符程度，原本的搜尋結果不變）⓪法規 ⋮「🔢 數字挖空」：期間、金額、年齡等數字變色塊，點一下顯示，背數字用 ⓪設定頁診斷：網頁版申請資料永久保存（空間不足時瀏覽器不會自動清掉題庫）、錯誤紀錄重開還在、可複製給 Claude ⓪套件更新：Dexie 4.4.7、Chart.js 4.6.2、ts-fsrs 5.4.2（複習排程結果不變）⓪（4.67.2）手寫粗細：手指、滑鼠寫的字粗細固定（原本依速度模擬，寫越慢越粗）；S Pen 只依真實筆壓變粗細，快慢不影響⓪（4.67.1）模擬器實測修正：①心智圖條文名稱換行時，點到行與行之間或字旁空白也會跳到那一條（原本只有點在字上才有反應）②目錄「只看本次修正的條文」勾選框貼齊文字（原本被撐開跑到中間）、篩選框不再超出右邊⓪（4.67.0）整合四個開源套件（都放在本機 js/lib，離線可用）：①手寫筆壓（perfect-freehand）：S Pen 依真實筆壓粗細變化、手指依速度，像紙上的鋼筆 ②修法前後對照（jsdiff）：桌面工具官網一鍵更新內容有改的條文留下修正前文字，條號旁出現「修」，點開看紅綠對照（刪除／新增幾字、修正前、修正後）；目錄可「只看本次修正的條文」 ③法規心智圖（markmap＋d3）：目錄裡 🧠 心智圖，編章節＋每一條，點圓點展開收合、點條文跳過去 ④簡體搜尋（opencc-js）：資料庫、題目、本法搜尋找不到時，自動把簡體轉繁體再找；另外程式全面檢查（語法、跨檔函式、404 個按鈕、17 個頁面）沒有發現錯誤（4.66.1）⓪手寫標註打中文（注音、拼音、手寫輸入）按「好了」後字不見：還在組字的字先收進來，鍵盤收起後才送來的清除事件不再把字洗掉（4.66.0）⓪手寫標註的文字改得像手機相簿：點一下選取（出現 ✎ 編輯、🗑），拖曳移動、拉右下角 ⤡ 縮放，再點一下才編輯；手機上拖曳不會再變成編輯；字放大（小中大約 18／25／35px）；打字框的大小、樣式、顏色按鈕不會因為鍵盤收起而按不到；文字拖不出這一條 ⓪法規資料庫參考書庫與專業法律 App（Lawsnote、法源）：資料庫頁上方「繼續閱讀」大卡、「最近瀏覽」，每部法規卡片顯示讀到第幾條；打開法規自動回到上次那一條；上方閱讀進度條；📑 目錄（編章節＋每一條，標出目前位置，可篩選，點一下跳過去）；Aa 閱讀設定（字級、行距、紙張：白紙／羊皮紙／護眼綠／純黑）；條文裡的「第X條」「本法第X條」「○○法第X條」可以點，跳出那一條的小視窗；每一條 ⧉ 複製（連同法規名、條號、條名） ⓪App 圖示、啟動畫面換成和網頁版一樣的圖示（4.65.0）⓪手寫標註升級（參考手機相簿「編輯→畫筆／文字」）：新增「T 文字」可以打字——點一下要放的地方就地輸入，可選顏色、大小（小中大）、樣式（純文字／白底／色底），文字可拖曳移動、點一下再改或刪除；新增 ⌫ 橡皮擦（只擦筆跡）、↷ 重做；復原不再限 8 步；工具列可收成一條（▾）；筆畫更平滑；螢光筆不再越畫越深；記住上次用的顏色、粗細、工具 ⓪法規資料庫筆記改成手寫：每一條右上角 ✍ 直接在條文上手寫、圈畫、打字（和答題的手寫標註同一套工具），兩指可上下捲動，有手寫筆時筆畫圖、手指捲動；平常看條文時筆記疊在原位 ⓪「📝 筆記」總覽（資料庫頁上方、法規頁 ⋮）：有手寫的條文依法規排列，可搜尋打的字、點一下跳回條文、匯出 Markdown ⓪拿掉 4.64 的「選字畫重點」，以前畫的重點照樣顯示、可改可刪，「遮住重點」只在有舊重點的法規出現（4.64.0）⓪法規資料庫「重點筆記」：條文裡長按選字就能畫重點（黃、綠、藍、粉、紫）、加筆記，點已畫的重點可改色、改筆記、複製、刪除；跨行、SOP 作業內容也能畫 ⓪每一條右上角 📝 直接寫整條的筆記（閱讀模式也能寫，不必進編輯表單） ⓪「🖍 重點」總覽（資料庫頁上方、法規頁 ⋮ 選單）：所有法規的重點與筆記依法規、條號排列，可搜尋、依顏色或「有筆記」篩選、只看這部法規，點一下跳回原條文並閃一下；匯出 Markdown ⓪⋮ 選單「🙈 遮住重點（背誦）」：重點變成色塊，點一下才顯示，背條文用 ⓪條文被更正後找不到原文的重點不會消失，總覽標「原文已修改」；編輯條文存檔不再弄丟重點與 SOP 原檔逐字文字（4.63.0）⓪設定最下方版本號旁加「🔄 檢查更新」：按下去馬上查 GitHub 上的最新版，有新版就直接下載、換新並重新載入，不用等背景偵測；沒有就顯示「已是最新版」；剛推上去還在發布時會請你過幾分鐘再按。App 版會告訴你有沒有新版、要裝新的 APK。背景偵測（每 30 分鐘、回到 App 時）和「發現新版本」提示照舊（4.62.0）⓪SOP 拿掉「原檔整頁」：「流程圖＋作業內容」是從 PDF 逐字抽出、每頁核對過字數的完整內容，整頁圖是重複的；打開 SOP 直接看流程圖與作業內容，附表照舊用原檔圖。按設定的考古題答案更正「檢查」套用後，資料裡的整頁清單拿掉、看過而存在手機的整頁圖也一併刪除；還沒套用前也已不顯示。SOP 圖檔從 2.0 MB 減到 0.4 MB，以後每份新 SOP 約省 1～1.5 MB；掃描檔等切不出整理版的仍顯示原檔整頁（4.61.0）⓪App 版設定新增「朗讀語音（手機系統）」：顯示目前的朗讀引擎與中文（台灣）聲音數量，建議改用免費的 Google 語音服務，一鍵開手機語音設定、下載語音、到 Play 商店安裝、試聽；從手機設定回來自動換成新引擎與新聲音；聲音選單改成「中文（台灣）聲音 1・高品質」這類看得懂的名稱，高品質排前面（4.60.0）⓪書庫閱讀器再升級（參考 Readest 的功能，自己寫）：選字「查詢」——萌典國語辭典、維基百科摘要（繁體）、中英翻譯（MyMemory），英文單字查英英字典；匯入自己的字型（TTF／OTF／WOFF，存在這台裝置）；閱讀尺（一條亮帶、其他變暗，可拖曳）；速讀（一次一小段、可調每分鐘字數、讀完接下一章，關掉時書停在讀到的那段）；並排閱讀（再開一本，橫放左右、直放上下，例如教科書對法條）；閱讀時間（每本累計、今天、最近 7 天圖） ⓪書庫：書架／封面兩種檢視、排序（自訂、最近閱讀、書名、進度、加入時間）、一次匯入多本（自動帶書名、作者、封面，重複的略過）、電腦上把檔案拖進書庫就匯入；PDF 一律單頁顯示、書名改用檔名（PDF 內的書名作者常是錯的）（4.59.0）⓪書庫閱讀器換成 foliate-js（Readest 用的同一套引擎，MIT）：支援 EPUB、MOBI、AZW3、FB2、CBZ、PDF（App 也能看 PDF）；沉浸式閱讀（點中間叫出工具列）、目錄、書籤、選字畫重點（五色）與筆記（可匯出 Markdown）、全書搜尋（含 PDF）、註腳小視窗、字級行距邊距字型、左右翻頁／上下捲動、寬螢幕兩欄、夜間／羊皮紙／護眼綠／白紙、本章剩幾頁與預估時間；朗讀接上新閱讀器；書裡的程式碼不會執行 ⓪書庫：最上面「繼續閱讀」大卡、最近閱讀顯示進度；新增書自動帶入書名、作者、封面（PDF 用第一頁）；沒有封面的舊書自動從檔案補封面與書背；沒有封面圖的用書名排成封面 ⓪拿掉電子紙模式（Boox 跑不動），以前選過的自動改回標準（4.58.2）⓪本機（資料夾）備份的 exam_data.json 改成和雲端備份一樣壓縮（gz1:），中文資料約剩 3 成（15MB → 約 4.6MB），App、手機寫入更快；從資料夾還原、選 history 舊版本、電腦桌面掃題工具都讀得懂，舊的未壓縮備份照樣能還原（4.58.1）⓪黑膠唱片改用程式畫：正圓、轉起來不再偏心晃動（原本的唱片圖不是正方形），溝紋、分隔亮圈、固定不轉的反光、中心軸；暫停時停在原角度、唱針抬開，播放時唱針放回唱片 ⓪播放畫面背景改成一條連續漸層（封面色→深色），拿掉唱片周圍的大片黑影，唱片和下方控制區之間不再有顏色斷層（4.58.0）⓪影音庫黑膠播放器改成 Spotify 式版面：背景依封面配色、控制列改成 隨機／上一首／播放／下一首／循環，倍速、定時、歌詞、清單改成下方小按鈕；唱盤依螢幕高度自動縮放；往下滑有「歌詞」卡（同步歌詞逐句亮起、自動捲動、點一句跳過去、可全螢幕）與「接下來播放」 ⓪同步歌詞離線可看：App 下載音樂時一併存 LRCLIB 同步歌詞（找不到存字幕）；舊的音樂播放時有網路會自動找一次並存起來，也可按「找歌詞」自己改關鍵字；有存字幕的直接當歌詞顯示 ⓪Dexie、Chart.js 改放本機（與 cdnjs SRI 相同）：App 更新後離線開啟不再整個打不開（4.57.3）⓪App 版 YouTube 下載：下載網址失效（HTTP 403，換網路或放太久）時自動重新取得同一格式的新網址，從已下載的位置接著下載；仍失敗時說明原因（4.57.2）⓪App 版運動健康庫熱量改成和三星健康同樣的分法：🔥卡片顯示總燃燒熱量，下方色條拆成基礎代謝、活動消耗、健身（今天各筆運動的熱量）；熱量結餘改用 攝取－總燃燒；最近 7 天加總燃燒欄（4.57.1）⓪App 版運動健康庫：消耗熱量改對三星健康——三星健康寫進 Health Connect 的是「總消耗」和「基礎代謝」、沒有「活動消耗」，原本讀成 0；現在活動消耗＝總消耗－基礎代謝（有活動消耗紀錄的 App 照用），卡片下方列出總消耗、基礎代謝、活動的拆解；「今天的運動」列出三星健康、手錶等所有來源的運動與各自消耗熱量；今天只算到現在（4.57.0）⓪Android App 版：運動健康庫連接三星健康（Health Connect）——步數、運動時間、活動消耗、攝取熱量自動帶入（最近 7 天一覽），可在 App「記一筆運動」「記一筆飲食」寫回 Health Connect，本 App 記的可刪除；開三星健康、權限設定一鍵到 ⓪App 版補齊網頁功能：匯出（考題 HTML／JSON／Markdown、電子書下載等）改存到手機「下載／Y.C.」；朗讀（法規、電子書、英文）改用 Android 系統朗讀；開啟 App 內檔案（Apps Script 程式碼）改在視窗顯示可複製，不再整個 App 跳走；英文跟讀可錄音；App 版藏起用不到的 YouTube 金鑰設定（4.56.0）⓪Android App 版：資料夾備份／還原可在 App 用（Android 資料夾選擇器，格式和電腦、平板相同，可互相還原；與資料夾相同的檔案不重寫）；影片播放中切到別的 App 或回主畫面自動縮成系統子母畫面；App 更新後不再沿用舊版網頁快取 ⓪今日複習改用 FSRS 排程（ts-fsrs）：依每題記憶穩定度與難度排下次複習，答錯照舊隔天再考，標「猜對的」會提早複習；第一次用時以以前的作答紀錄重算；設定「複習排程」可選目標記住 85／90／95％或切回原本固定間隔 ⓪YouTube：自動跳過業配、自我宣傳、訂閱提醒等片段（SponsorBlock，可選類別，只送影片編號雜湊前 4 碼；App 原生播放器、瀏覽器版、下載到影音庫的檔案都會跳）；音樂自動顯示同步歌詞（LRCLIB，逐句亮起、點一句跳過去、迷你播放列顯示目前這句，可自己改關鍵字找） ⓪備份到資料夾：有檔案或封面在這台讀不到時略過那一個並列出，不再整份失敗（4.55.0）⓪YouTube 加：①搜尋建議（打字時下拉、最近搜尋）與篩選（排序：上傳日期／觀看次數／評分；時間：一小時～今年；長度：4 分內／4～20 分／20 分以上；瀏覽器版用官方 API 參數）②頻道訂閱：App 版可搜頻道、頻道頁、訂閱，「訂閱」分頁列出各頻道新影片（標「新」）；可匯入 NewPipe 匯出的訂閱 .json 與 Google Takeout 的 subscriptions.csv、匯出成 NewPipe 格式 ③觀看紀錄分頁：收不收進影音庫都記、從看到的地方接著看、可刪除單筆、全部清除、暫停記錄 ④字幕（App 版）：原文＋第二語言（例如英文＋中文）同時顯示在畫面上，下方逐字稿點一句跳過去並跟著播放標示，可下載 .srt；下載影片時可一併存字幕，離線播放可切換 ⑤浮動小視窗（App 版）：影片縮成可拖曳的小視窗，邊看邊做題，點畫面暫停、三種大小 ⑥清單播完自動接一部沒看過的相關影片（可關）；上傳時間改中文（4.54.0）⓪Android App 版（E:\YC-app）：YouTube 搜尋不需金鑰；原生播放器（影片沒有廣告、關螢幕或切到別的 App 繼續播、通知列與藍牙耳機可上一部／下一部、全螢幕、畫質上限 360～1080p）；音樂關掉播放畫面繼續在背景播，任何頁面下方有迷你播放列；下載依影片實際格式列出（聲音 M4A／Opus、影片 MP4 H.264／WebM VP9，附檔案大小），可另存一份到手機「下載／Y.C.」；App 返回鍵逐層關閉、回上一頁，首頁才退到背景；狀態列不再蓋住頁首、顏色跟著主題；影音庫首頁音頻卡片封面修正（4.53.0）⓪影音庫加 YouTube：App 內搜尋（設定填自己的免費 YouTube Data API 金鑰，每天約 100 次；貼影片或播放清單網址不需要金鑰）、用 YouTube 官方播放器在 App 內播放（要連網，不下載、不去廣告）；可收進影音庫（分類、影片／音樂、筆記），同分類依收進順序連續播放、記住看到哪裡下次接著看、速度 0.75～2 倍、單部重複、筆記裡的時間點可點了跳過去；播放清單網址可整份收進來；影音庫搜尋找不到時可直接搜 YouTube；資料夾還原不把 YouTube 項目算成缺檔（4.52.0）⓪考古題解析更正 3 題（題庫稽核發現解析與官方答案矛盾，答案維持官方答案）：115 二技刑法第29題誣告罪（一狀誣告數人僅成立一罪，(E)錯）、115 二技勤務第26題訪查執行基準（依規定第3點為治安、婦幼、交通、安寧秩序，(E)毒品錯）、114 警佐勤務第27題 Ratcliffe 4I（第四個 I 為意圖 Intent，(C)資訊錯）；自己改過的解析不覆蓋；到設定「考古題答案更正 → 檢查」套用（4.51.0）⓪考古題排名：可選每次練習 20／50／100 題或全部（範圍大時洗牌後只出 N 題）；🎯 考試範圍每部法律顯示做過幾題、最近一次答對率；新增題庫唯讀稽核工具 tools/tests/bank_audit.py 與稽核報告 docs/題庫稽核_2026-11-22.md（4.50.0）⓪考古題排名・警察法規加「🎯 考試範圍」：依各考試公告的重點法律（警佐班、警正班、二技、一般警察四等、警察三四等、警正升官等）把題庫所有警察法規題分成本法題、相關命令題、範圍外，可依法律練習、只看該考試歷屆題、只出答錯過的；覆核修正：押前「全部」改成實際的「前 120」、只出答錯過的時每條題數也只算答錯過的、交互驗證資料空白時不當掉（4.49.0）⓪資料夾備份／還原補強（GPT 複查）：①history 舊檔名只到秒，同一秒兩份會互蓋，檔名加上備份編號；②資料夾裡的 exam_data.json 損毀時，原本當成「沒有備份」直接蓋掉，現在原封不動移進 history（_damaged）再備份，權限等其他錯誤就停下不寫；③從資料夾還原認得雲端檔多包一層 {data:…} 的格式；④書、影音缺檔時只沿用「同一筆」的檔案（編號＋建立時間相同），不會把這台別本書的檔案接過去；⑤刪掉的書、影音，備份時拿掉資料夾裡的說明檔，還原不會復活（檔案本體留著）；⑥同名同大小的檔案再比內容，換過內容會重寫；⑦選 history 舊版本還原，參考書、教材清單照那個版本，不再被資料夾目前的清單蓋掉⓪（4.48.0）從首頁（沒選區）直接進設定時，底部導覽列只有「設定」一格、沒有「首頁」，只能靠手機返回鍵回去；現在不在首頁又不屬於任何區時，導覽列是「首頁／設定」兩格，按首頁就回去；選了考試／休閒／成長區時的導覽列不變⓪（4.47.0）SOP 流程圖的線從頭到尾是一筆：原檔一條線是好幾段分開畫的（箭頭線身、轉角前後各一段、跨頁接線），段與段錯位 0.3～1pt、轉角是兩段方頭疊在一起，看起來像拼接；現在同一條線的片段對齊後合併成一筆畫，轉角是尖角，跨頁接線的小折角也拉直（另一側那段線整段平移、仍接到同一個框），流程和接到哪個框都不變；更新後到設定「考古題答案更正 → 檢查」套用⓪（4.46.0）SOP 流程圖線條粗細統一：原檔的箭頭線（實心細長方形）和其他線（框線）是兩種畫法，放大後一粗一細、像斷成幾段；現在所有線、框、跨頁接線都是同一個粗細，箭頭線和接線接成一條，放大縮小粗細一起變；更新後到設定「考古題答案更正 → 檢查」套用⓪（4.45.0）SOP、補充資料可由桌面掃題「📄 匯入 SOP PDF／匯入補充資料 PDF」在電腦上轉好，圖包在資料裡（data URI）隨備份走，不必推 GitHub、離線也看得到：整理版的流程圖、附表圖片行認得 data:image/svg+xml／jpeg／png，原檔整頁照常顯示；整頁 SVG 有內嵌圖片（掃描、印章）時不內嵌、維持原圖 ⓪（4.44.0）⓪SOP 流程圖版面放鬆：整張圖只往垂直方向等比例拉高 1.25 倍（框、線、箭頭的相對位置與連線不變），字略縮小，行距和框邊都留出空隙，原檔字疊在一起的地方也分開了；跨頁接點拿掉停在線中間、原本指向圓圈的箭頭，接線從真正的線頭接，接起來是一條完整的線⓪（4.43.0）SOP 流程圖改成文字＋線條：框、箭頭、是／否都是原檔的線條，照原檔座標搬過來（不重畫、不重排），裡面的字是真的文字，可以選取、搜尋，跟著深色／淺色／電子紙主題變色；「🔍 放大」可看單張；原檔因為一頁放不下而用Ａ／Ｂ／Ｃ圓圈跨頁的地方，直接用線連起來，好幾頁接成一張完整流程圖⓪（4.42.0）SOP 整理版：流程圖和作業內容分開、兩邊都完整——流程圖（含權責人員）從原檔原樣裁出，手機上放大顯示、可左右滑動、點圖放大；作業內容、使用表單、注意事項是原檔逐字文字（程式逐頁核對字數）；附表是整頁圖。上方可切到「原檔整頁」對照。取代先前手動重排的版本。設定頁按「考古題答案更正 → 檢查」套用 ⓪（4.41.0）⓪SOP 原檔頁面：PDF 每一頁直接轉成圖顯示，樣式、流程圖、箭頭和原檔完全一樣，點圖可放大；搜尋用的文字由程式從 PDF 逐字抽出，不經人工重排。原本有文字排版的（取締疑似施用毒品後駕車作業程序）可切換「原檔／文字排版」。設定頁按「考古題答案更正 → 檢查」套用；頁面圖看過一次就留在裝置裡，離線可看 ⓪放大的圖片按返回鍵會先關閉圖片 ⓪（4.40.0）⓪備份還原逐項回報：題庫、法規、作答、電子書、影音各自顯示已還原／缺檔／失敗（失敗的那一類維持原本資料，其他照常還原）；資料夾缺檔時沿用這台原本的檔案；還原中途被關掉，下次開啟告知哪幾類完成 ⓪首頁「待複習」與今日複習同一判斷（只算有答案的選擇題，不再把申論題算進去），「危險」只出危險題；首頁新增主要操作：繼續練習／開始今日複習，下方限時模擬考、法規搜尋捷徑；開放雙指縮放、鍵盤可操作首頁標籤 ⓪離線與更新：Dexie、Chart.js 列為必要快取；頁面一律用同一版快取，不再出現新 HTML 配舊程式；作答中不跳更新通知，離開作答畫面才顯示 ⓪法規附表【標題】3 個以上時列「跳到」段落按鈕，標題與表格間距加大；書庫空白與缺檔提示說明怎麼做；書的編號是文字時書架不再整個空白 ⓪（4.39.0）⓪底部導覽列跟著區變：首頁三區都沒選時只有「設定」；選考試區顯示首頁／測驗／題庫／資料庫／更多，休閒區顯示首頁／書庫／影音庫／設定，成長區顯示首頁／英語／運動／設定；在該區頁面按「首頁」會回首頁並展開該區 ⓪（4.38.0）底部導覽列：首頁／測驗／題庫／資料庫／更多（記憶庫、考古題排名、分析、設定），取代右下角圓形選單鈕，頁面按鈕不再被擋住；「測驗」直接展開測驗專區 ⓪首頁正確率改為只算有判對錯的作答（與分析頁一致） ⓪考試倒數：已過的顯示「N 天前」並排到最後 ⓪「接續上次的進度？」確認鈕改藍色 ⓪分析頁練習量圖標題不再被捲走，近 7 天沒作答時加說明 ⓪電子紙模式首頁標題改不透明（往下捲不再疊字） ⓪過小文字（10px 上下）放大到 11px、篩選籤加高 ⓪（4.37.0）⓪法規資料庫類別可自訂：新增資料、大量新增、變更類別的選單最後一項「＋ 新增類別…」，篩選列自動列出用過的自訂類別（自訂類別比照補充資料，可用圖片、【標題】與表格排版） ⓪「考古題答案更正」可新增法規資料庫資料（lawNew）：新增 SOP「取締疑似施用毒品後駕車作業程序」（115.5.13 修正版，流程圖、作業內容、注意事項、附表一～三） ⓪修正：離線快取（sw.js）原本一律先用快取，「考古題答案更正」讀不到只改資料的新版 exam_fixes.json；改為帶 no-store 的請求先連網路 ⓪（4.36.0）⓪法規資料庫的警勤加給表、尿液毒品濃度值、警械種類、特種工商業範圍表排成表格（GPT 第二版文字＋Claude 排版，內容逐詞核對無遺漏）；已套用 4.35.0 文字版的，按「考古題答案更正」會換成表格版 ⓪補充資料、行政規則等（法規條文以外）有【標題】或「|」表格時照 SOP 排版顯示（不畫流程圖）；兩欄的表在手機上維持表格，三欄以上才改卡片 ⓪（4.35.0）⓪考古題解析覆核：139 題解析把「⚠待查」補成有出處的公布／施行日期、條號與裁判字號（GPT 覆核、Claude 對照法規資料庫與原始文件複核；GPT 刪掉但沒錯的選項解說以「原解析（覆核前版本）」保留；109 二技勤務第24題性侵害犯罪防治法登記報到條號更正為§41） ⓪法規資料庫 4 筆以圖片存的表（警勤加給表、尿液毒品濃度值、警械種類、特種工商業範圍表）改成可搜尋的文字 ⓪設定「考古題答案更正」可整段更新解析與法規文字，自己改過的解析不覆蓋並列出，套用前先存快照 ⓪（4.34.1）⓪有手寫標註的題目不再打亂選項（標註照原題版面畫，原本選完答案選項會跳回原順序） ⓪解析選項字母改為一次換算（「答案為A選項」這類寫法不會被換兩次） ⓪SOP 表格不在開頭時也能辨識 ⓪（4.34.0）⓪⓪選項隨機排列時，答案與解析直接用本次的選項字母，不再顯示「原題字母」與換算對照；解析裡「選項A」「答案為B」「官方答案：A、C」也一併換算，每行一個選項的解析（(A)錯：…⏎(B)錯：…）照本次 A→E 重排；查證狀態的官方答案字母同步換算 ⓪資料庫 SOP 可用文字新增：【標題】、○ 起訖、◇ 判斷（是／否分支）、步驟方框自動畫箭頭、「|」分隔的表格（手機上每列變卡片），排成接近實際標準作業程序的流程圖與表格，文字照樣搜尋得到；新增資料表單有範本與預覽；SOP 仍可改用圖片 ⓪資料夾還原也能讀從 Google Drive 下載的壓縮雲端備份 ⓪（4.33.0）⓪⓪題庫新增（逐一、大量、批次修改）的「考試別」改成和科目一樣可自訂：點欄位列出題庫已有的考試別與科目（附題數），打字即時篩選，沒有的名稱直接輸入就是新的一類；科目選單改用同一種清單（不再用手機上常被擋住的原生下拉） ⓪選科目練習（今日複習、加強複習、申論等）可再選「考試別」，只練某一種考試；題庫分類頁的考試別只列有題目的 ⓪移除猜題庫（116 猜題、變化題、二類方向）與篇章練習的猜題按鈕，考試區入口改名「📈 考古題排名」（歷屆高頻法條、趨勢與對應考古題練習）；設定「資料維護」可一鍵移除以前匯入題庫的猜題（連同作答紀錄，刪除前存快照） ⓪移除升官等記憶樹連結 ⓪雲端備份壓縮後上傳（約剩 4 成，不必更新 Apps Script，舊備份照樣能還原）；資料夾備份裡已有、大小相同的書籍與影音檔不再重寫 ⓪（4.32.0）⓪新增「🎯 考前衝刺」：錯兩次以上、目前仍是錯題、標了錯因、答對但猜的、收藏、申論自評未掌握，收成一份可勾選的清單，並列出最常考的法規 ⓪答對後可標「猜對的」，申論看完參考答案可自評（掌握／部分／不會）並顯示作答時間 ⓪分析頁新增「📆 本週學習報告」（作答量、正確率、練習天數與上週比較、最弱的法規、下週建議）與「📜 修法提醒」（法規修正年度晚於出題年度的考古題；作答後也會提醒） ⓪設定頁新增「考試規則」：各考試別的模擬考預設計分可自訂 ⓪首頁超過 7 天沒備份會提醒 ⓪篇章練習：沒有關聯法條的觀念題一律歸「其他」，不再用關鍵字硬對篇章 ⓪題目卡片題幹超過上限時以「……」結尾 ⓪「考古題答案更正」確認視窗不再蓋滿螢幕：先列分類統計（答案更正／官方另接受／解析／關聯法條各幾項），細項在視窗內捲動、答案有變的排最前，按鈕固定在下方；所有確認視窗內容過長時都改為內文捲動 ⓪設定頁頂端加分區快速跳轉；設定列右側按鈕不再被擠成兩行；首頁幾處過小的說明字放大 ⓪（4.31.0）⓪限時模擬考升級：可選「整份考古題」（考試別／年度／科目，照原題號）或隨機抽題；可略過不答；計分照考試規則（警大二技、警佐班：單選答錯倒扣 1/3、多選每選項獨立計分；升官等不倒扣）；交卷後成績單（分數、答對／答錯／未答、倒扣失分、各科得分、逐題狀況）、「檢討錯題與未答」直接看解析並標出當時選的答案；最近成績留存 ⓪答錯後可點「這題錯在」標記錯因（觀念不會／記錯數字或要件／看錯題目／二選一猜錯／粗心），分析頁新增「錯因分布」與分類練習 ⓪記憶庫新增「📝 篇章練習」：考古題與猜題依關聯法條（無法條者用篇章關鍵字）對到法條樹各章，顯示每章題數、已做、待加強，可只練沒做過＋錯題 ⓪（4.30.2）⓪猜題庫回到 800 題（四科各 200）：國文 10 題移除（國文改練考古題）；警佐二類補寫的社維法 3 題、刑法 5 題併入原規劃，替換 8 題重複或冷門題（刑訴§116-2、§348Ⅲ、§416、§119，刑法§42，警察法施行細則§13，補償辦法與拘留所辦法各 1 題）；已匯入猜題庫的題目按匯入時會一併移除這 18 題 ⓪（4.30.1）⓪存檔題庫全面複核（5,647 題）：答案全數已對照官方答案；刑法§321 刪除「夜間」修法日期更正為 108.5.29（4 題解析）；115 題「分析建議答案、非官方」改為「官方答案已核對」；113 警佐勤務 6、7 題舊句改擇一給分說明；9 題只有簡短筆記的警察法規題補完整解題（保留原筆記）；猜題庫 425 題只寫條號的詳解補上法規庫條文原文（長條文只摘相關款項）、大法官解釋附解釋文 ⓪（4.30.0）⓪考古題整合 GPT 研究主檔（5,647 題 V1～V6 累積）並由 Claude 對照官方答案原檔複核：108 警佐刑法 6 題原為分析建議答案，依警大修正版(二)更正（第5、23、24、32、33、37題）並重寫解析；官方「A或B」擇一給分 16 題改為可接受多組答案（選任一組都算對）、官方一律給分 8 題作答任選皆算對；5 題空白解析、1 題「測試」補上解析，6 題補關聯法條，113 警佐國文補題號；作答後解析下方新增「官方答案核對狀態」與可展開的「🔎 查證紀錄」（GPT 來源與限制說明，不併入解析）；在設定按「考古題答案更正」套用 ⓪（4.29.0）⓪考古題 5,647 題對照官方答案：有官方答案檔的 3,965 題選擇題逐題比對（考選部、中央警察大學答案 PDF 及釋疑結果），6 題仍為舊公告答案已更正（109 二技勤務 24、29、30、刑法 23；115 警佐憲法 18、勤務 26），2 題送分補說明、2 題英文補題號；設定新增「考古題答案更正」一鍵套用（保留作答紀錄、不蓋過自己改的答案）；猜題 police_v1#15 補註母題官方見解 ⓪（4.28.0）⓪猜題庫 800 題由 Claude 逐題核對：對照法規庫條文原文（含 115.5.13 刑訴、115.8.17 道交條例）及大法官解釋、憲法判決全文，另修正 2 題（釋461 應邀說明對象、刑法§227-1「十八歲以下」）；依 GPT 警佐二類題型補寫 18 題：國文 10 題（錯字、字音、成語、出處、文言閱讀）、社維法管轄與特種工商業 3 題、刑法聚眾施強暴、妨害公務、酒駕再犯 5 題，可在「🧭 二類方向」練習 ⓪（4.27.0）⓪猜題庫整合 GPT 第12～18輪覆核與警佐二類研究：6 題依法條修題（警察命令發布機關改 ABC、偶發集會禁制區核准例外、竊盜罪數補事實、路檢順序限定作業程序、外籍配偶補就服法§48、波士頓警察年代）、8 題補強詳解（快速組合警力計畫 115.1.2 新名稱、114.7.3 刑案報告修正等）；最後 77 題詳解附 GPT 第18輪覆核等級，可只練「本科未定案題」；警佐班新增「🧭 二類方向」：40 個題型（國文與憲法、警察法規、警察勤務、刑法刑訴各 10）、考科與計分說明、每個題型連到相關猜題 ⓪（4.26.1）⓪跨裝置介面調整：電腦版選單鈕改靠內容欄右側（做題時不再露在畫面外側）；平板、電腦做題字級與留白加大，滑鼠懸停有回饋；做題可用鍵盤（1–6／A–F 選答、Enter 送出或下一題、→ 下一題）；記憶庫篩選下拉改並排（手機兩個一列、寬螢幕一列）；手機橫放（S23+ 等）做題畫面壓縮上下留白、維持手機字級；手機觸控的小按鈕加大點擊範圍；平板轉向、視窗縮放時版型即時切換 ⓪（4.26.0）⓪記憶庫新增第六科「期限時效（警法＋行政法）」：整合 Claude 時效期間總整理與 GPT 期限時效考古題復核包——GPT 官方抽核 12 項易混期限（已對條文）、考前記憶圖 5 張、易錯 19 則、修法時間軸；新分頁「📋 期限總表」（45 部法規 1,853 筆期限原句，可依科別／類型／法規／關鍵字篩選，同數字反查、法源查漏）與「📝 考古對照」（284 題時間題、341 題修法提醒、升官等 500 題官答比對含 3 題複數給分），每筆可直接連到題庫練習；原稿行訴§106 項次更正、集遊法加註釋字718 ⓪（4.25.6）⓪猜題庫依 GPT 第1～11輪覆核完整封存包補修 39 題：§319-3散布性影像須告訴乃論（無正解題改正）、修憲複決須「超過」半數、刑訴§205-2採尿須檢察官許可（114.11.11修正）、勤休要點第6點、警察人員人事條例§27加給、釋653、釋718緊急性集會等；歷史判決題補註現行法 ⓪（4.25.5）⓪猜題庫補修 GPT 第6、7、9輪標記但未改的 20 題：組織基準法§21獨立機關改5～11人（答案更正）、§319-6性影像罪告訴乃論（無正解題改正）、警職法§11雙解、提審駁回與拒絕區分、檢察官命具結、特勤§12地區等 ⓪（4.25.4）⓪猜題庫依 GPT 第11輪覆核修正 8 題：身家調查免查要件、擴張解釋例改兇器、§121／§122 受賄條號、酒測器檢定期間與 1,000 次、Ratcliffe 4I（Intent）、同車乘客 70 歲例外、§35 強制抽血要件、115.5.13 唾液快篩新制 ⓪（4.25.3）⓪介面與操作優化：猜題庫考試別改為獨立分段按鈕、記住上次的考試別／科目／分頁（記憶庫、考試英文亦同）、每次練習題數可選（10／20／50／全部）、公平洗牌；已匯入猜題改以穩定編號同步更新，使用者自改題幹不會被刪；記憶樹🔥標示加註警佐班題數；修正跨科重複題（113憲判2） ⓪（4.25.2）⓪猜題庫註明二技與警佐班共用同一份題庫，並列出變化題母題來源 ⓪（4.25.1）⓪猜題庫依 GPT＋Claude 全數複核報告第3版修正：預防性羈押罪名題改正答案選項、題幹用語與詳解補強（113憲判5要件、114採尿修法、刑法§78、111憲判9字號等） ⓪（4.25.0）⓪猜題庫改版：116 年二技＋警佐班猜題庫（憲法、警察法規、警察勤務、刑法刑訴各猜題 100＋變化題 100，取代升官等題庫，可刪除舊題）；二技／警佐班切換（警佐班條文排名）；趨勢分頁加入近三年出題理由回測與交互驗證 ⓪（4.24.0）⓪依警大二技＋警佐班統計補強記憶庫（社維法分則、法律性質與救濟途徑、基本國策與憲法訴訟、勤務與刑法高頻條文）；GPT 複核修正（緊急避難§24Ⅱ、§63、勤前教育等）；猜題庫新增「📈 趨勢」 ⓪（4.23.1）⓪內容複核：補社維§29、修正引用條號、法條標籤只對法規做按鈕；臨時題收藏與備註提示；電子紙樣式 ⓪（4.23.0）⓪考試區新增記憶庫（法條樹連結資料庫、對照表、易錯爭點、數字口訣、閃卡）與猜題庫（預測資料包排名、押題練習、猜題變化題匯入）；成長區新增考試英文重點；臨時題（virt:）不寫入題庫 ⓪（4.22.38）⓪多裝置防誤蓋：備份記錄時間／裝置／筆數，覆蓋前讀取雲端（資料夾）現有那份並排比較、紅色警告；裝置名稱與同步紀錄只存本機；檢查同步狀態 ⓪還原前自動快照、可一鍵復原（db version 6：snapshots） ⓪資料夾備份保留 history 10 份、還原可選版本；新版 Apps Script（docs/gas-backup.gs）雲端保留 10 份 ①法條↔考題雙向：題幹自動偵測引用、法條彈窗／條文卡顯示相關考題與答對率、一鍵練習；分析頁弱點法條排行；法條彈窗關聯與法規頁一致；查無時連到全國法規資料庫 ②法規頁 onclick 跳脫修正
const DATA_VERSION = '1150614-01';   // 題庫版本（題庫/法條資料更新時遞增）
