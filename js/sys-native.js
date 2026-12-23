// ════════════════════════════════════════════════════════════
// 【手機系統功能】（v5.1.34，只有 App；原生端 YcSysPlugin／YcRemind／YcWidget）
//   ① 提醒：把未來 30 天的計畫提醒、每日複習提醒整份交給系統排程，App 關著也會響
//   ② 桌面小工具：考試倒數、每天待複習題數、今日任務
//   ③ 從通知、小工具、長按圖示捷徑、別的 App 分享進來 → 開到對應的地方
//   ④ 做題、看法條、看書時螢幕不自動關（10 分鐘沒碰就恢復）
// 每日複習提醒時間存 localStorage 'yc_rev_rem'（'20:00'／'off'，每台裝置各自設定）
// ════════════════════════════════════════════════════════════
(function(){
'use strict';
const C = window.Capacitor, P = C?.isNativePlatform?.() && C.Plugins?.YcSys;
if(!P) return;

const DAYS = 30, KEY = 'yc_rev_rem';
const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
const shown = id => { const e = $(id); return !!e && getComputedStyle(e).display !== 'none'; };
const local = d => ymd(d) + 'T' + d.toTimeString().slice(0, 8);   // 當地時間，不帶時區
const revAt = () => { const v = localStorage.getItem(KEY); return v && v !== 'off' ? v : ''; };
let _test = 0;

// ── ①② 整份重算後交給系統 ────────────────────────────────────
async function sync(){
  const now = new Date(), tk = today(), rem = [], add = (at, title, body, go) => { if(at > now) rem.push({ t:local(at), title, body, go }); };
  for(let i = 0; i <= DAYS; i++){
    const key = _planAddDays(tk, i);
    for(const e of await _planEventsFor(key)){
      if(!(e.remind >= 0) || e.done) continue;
      const at = _planDate(key); at.setMinutes(e.start - e.remind);
      add(at, e.title, e.remind >= 1440 ? '明天 ' + _minToHHMM(e.start) : e.remind ? _minToHHMM(e.start) + ' 開始（' + e.remind + ' 分鐘後）' : '現在開始', 'plan');
    }
  }
  const [qs, ats, cds, items, done] = await Promise.all([da('questions'), da('attempts'), getCountdowns(), _getDtaskItems(), _getDtaskDone()]);
  const cap = reviewCap(), next = qs.filter(q => isReviewDue(q, Infinity)).map(q => q.nextReview || 0);   // 會排複習的題目，各自的到期時間
  const count = (i, d) => { const n = next.filter(x => x <= d).length; return i ? (cap ? Math.min(n, cap) : n) : reviewLeft(ats, n); };
  const due = {}, at = revAt();
  for(let i = 0; i <= DAYS; i++){
    const key = _planAddDays(tk, i), end = _planDate(key); end.setHours(23, 59, 59);
    due[key] = count(i, i ? end : now);
    if(!at) continue;
    const t = _planDate(key); t.setHours(...at.split(':'));
    const n = t > now ? count(i, t) : 0;
    if(n) add(t, '今日複習', '有 ' + n + ' 題到期，點這裡開始', 'review');
  }
  add(new Date(_test), '測試通知', '收到這則，就表示提醒正常', 'home');
  await P.sync({ rem, w:{ cd:cds.map(c => ({ n:c.name, d:c.date })), due, day:tk,
    tasks:items.map(x => ({ t:String(x.text || '').slice(0, 40), ok:done.includes(x.id) })) } });
}
let _tm = 0;
window.ycSysSoon = (ms = 1500) => { clearTimeout(_tm); _tm = setTimeout(() => sync().catch(e => logError('sysSync', e)), ms); };

// ── 通知權限（ycNotifyOk：plan.js 用來決定還要不要自己跳提示）──────
const setOk = r => { window.ycNotifyOk = !!r.notify; render(); return r.notify; };
window.ycAskNotify = async () => {
  if(!setOk(await P.askNotify())) toast('通知是關閉的，請到「設定 → 提醒與小工具」開啟', 4000);
};

// ── ③ 進來的動作 ──────────────────────────────────────────────
const LAYERS = ['book-reader-ov', 'lv', 'eng-reader', 'yt-player-ov', 'video-player-ov', 'vinyl-player-ov'];
async function go(){
  let r;
  try{ r = await P.take(); }catch(e){ toast(e.message || String(e), 3500); return; }
  if(!r.go) return;
  if(shown('qv')){ toast('離開測驗後會自動開啟', 3000); while(shown('qv')) await sleep(1000); }
  if(!$('ld-ed')) for(let i = 0; i < 6 && LAYERS.some(shown); i++){ window._ycNativeBack(); await sleep(300); }   // 蓋在上面的閱讀器、播放器先照返回鍵收掉
  if(r.go === 'share') return share(r);
  if(r.go === 'ledger') return openLd();
  goPage(r.go === 'law' ? 'db' : 'home', null);
  if(r.go === 'law') $('lsi').focus();
  if(r.go === 'review') startQ('review');
  if(r.go === 'plan'){ await renderHome(); planGoToday(); await sleep(300); $('plan-wrap').scrollIntoView({ block:'start' }); }
}
// 正在記的那筆不動；沒有才開新的
async function openLd(){ if($('ld-ed')) return; goPage('home', null); await ledgerAdd(); }
async function share(r){
  const blob = await (await fetch(C.convertFileSrc(r.path) + '?t=' + Date.now())).blob();
  if(!/^image\//.test(r.mime)){
    const ext = r.mime === 'application/pdf' ? '.pdf' : '.epub', name = r.name || '分享的書';
    goPage('books', null); await renderBooks();
    return _booksImport([new File([blob], name.toLowerCase().endsWith(ext) ? name : name + ext, { type:r.mime })]);
  }
  const f = new File([blob], 'receipt', { type:r.mime });
  await openLd();
  if(!await aiHasKey()){
    const ov = $('ld-ed'); ov._ph = (await aiImg(f, 1000, 0.7)).url; _ldPhR();
    toast('已附上照片；設定 Gemini 金鑰後會自動讀出金額', 4000); return;
  }
  let inp; for(let i = 0; i < 20 && !(inp = document.querySelector('#ai-ld input[type=file]')); i++) await sleep(100);
  if(!inp) return;
  const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files;
  _aiScan(inp);
}
const goSafe = () => go().catch(e => { logError('sysGo', e); toast('開啟失敗：' + (e.message || e), 3500); });

// ── ④ 螢幕常亮 ────────────────────────────────────────────────
let _touch = Date.now(), _on = false;
for(const ev of ['pointerdown', 'scroll', 'keydown']) document.addEventListener(ev, () => { _touch = Date.now(); }, { capture:true, passive:true });
setInterval(() => {
  const on = !document.hidden && Date.now() - _touch < 600e3 && ['qv', 'lv', 'book-reader-ov', 'eng-reader'].some(shown);
  if(on !== _on){ _on = on; P.keepOn({ on }).catch(() => {}); }
}, 5000);

// ── 設定頁「提醒與小工具」──────────────────────────────────────
function render(){
  const at = revAt(), ok = window.ycNotifyOk;
  $('rem-on').checked = !!at; $('rem-at').value = at || '20:00'; $('rem-at').disabled = !at;
  $('rem-st').textContent = ok ? '✓ 通知已開啟' : '⚠ 通知是關閉的，提醒不會響';
  $('rem-ask').textContent = ok ? '通知設定' : '開啟通知';
  $('set-v-remind').textContent = !ok ? '⚠ 通知未開啟' : at ? '每天 ' + at + ' 提醒複習' : '計畫提醒・桌面小工具';
}
window.ycRem = {
  async set(){
    const on = $('rem-on').checked;
    localStorage.setItem(KEY, on ? $('rem-at').value || '20:00' : 'off');
    render(); ycSysSoon(0);
    if(on) await ycAskNotify();
  },
  async ask(){ if(window.ycNotifyOk || !setOk(await P.askNotify())) P.openNotify(); },   // 拒絕過系統不會再問：直接開設定頁
  async test(){
    if(!window.ycNotifyOk) return ycAskNotify();
    _test = Date.now() + 8000; await sync(); toast('8 秒後會跳通知，可以先關掉 App 試試', 4000);
  },
  async pin(){ if(!(await P.pinWidget()).ok) toast('桌面不支援直接加入，請長按桌面 → 小工具 → Y.C.', 4500); },
};

// app.js 資料庫開好後呼叫
window.ycSysInit = async () => {
  $('set-remind').style.display = '';
  setOk(await P.status());
  P.addListener('go', goSafe); goSafe();
  ycSysSoon(6000);
  document.addEventListener('visibilitychange', () => { if(document.hidden) ycSysSoon(0); else P.status().then(setOk); });
  if(localStorage.getItem(KEY)) return;
  await sleep(12000);
  if(document.hidden || shown('qv') || document.querySelector('.cov.on, .ov.on')) return;   // 正在忙：下次開 App 再問
  const yes = await askConfirm('每日複習提醒', '每天晚上 8 點，有到期的題目就通知你（App 關著也會）。時間可以到「設定 → 提醒與小工具」改。', '開啟', '不用', 'primary');
  localStorage.setItem(KEY, yes ? '20:00' : 'off'); render();
  if(yes){ ycSysSoon(0); await ycAskNotify(); }
};
})();
