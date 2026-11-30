// ════════════════════════════════════════════════════════════
// 【Google 日曆同步】（v4.80）透過設定頁那支雲端備份的 Apps Script（docs/gas-backup.gs v3）
//   · 讀：你勾選的 Google 日曆行程 → 顯示在計畫表（只讀，不會改到）
//   · 寫：計畫表事件、重複事件、全天事件、里程碑 → 專用日曆「Y.C. 計畫」（只動這個日曆，提醒也帶過去）
//   · 不用在 App 裡登入 Google：用 Apps Script 的網址＋密碼（跟雲端備份同一組）
//   ★ 舊版腳本不認識日曆動作，可能把不認識的請求當成備份 → 先用 GET 確認腳本有 'calendar' 才送
// 設定 gcal_cfg = { on, ids:[日曆 id], push, at, err, last }；快取 gcal_cache = { at, events }
// ════════════════════════════════════════════════════════════
const _GC = { cache:null, busy:false, again:false, soonT:0, feat:{}, cals:null };
const _GC_PULL = [-31, 180];   // 讀 Google：過去一個月～未來半年
const _GC_PUSH = [-3, 60];     // 寫 Google：前 3 天～未來 60 天（重複事件會展開成一天一筆）

async function _gcCfg(){ const v = await getSetting('gcal_cfg', null); return v && typeof v === 'object' ? v : { on:false, ids:[], push:true, at:0 }; }
async function _gcSetCfg(c){ await setSetting('gcal_cfg', c); }
async function gcalCached(){
  if(!_GC.cache){ const v = await getSetting('gcal_cache', null); _GC.cache = v && Array.isArray(v.events) ? v.events : []; }
  const c = await _gcCfg();
  return c.on ? _GC.cache : [];
}

// 計畫表右上的小鈕
let _gcBadgeState = { on:false, err:'' };
function gcalBadge(){
  const s = _gcBadgeState;
  const cls = !s.on ? '' : s.err ? ' err' : _GC.busy ? ' busy' : ' on';
  return `<button class="gc-badge${cls}" onclick="gcalOpen()" title="Google 日曆同步" aria-label="Google 日曆同步">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>${s.on ? '<path d="M9 16l2 2 4-4"/>' : ''}</svg></button>`;
}
async function _gcRefreshBadge(){
  const c = await _gcCfg();
  _gcBadgeState = { on:!!c.on, err:c.err || '' };
  document.querySelectorAll('.gc-badge').forEach(b => { b.outerHTML = gcalBadge(); });
}
_gcCfg().then(c => { _gcBadgeState = { on:!!c.on, err:c.err || '' }; }).catch(()=>{});

// 打開計畫表時：超過 15 分鐘沒同步就背景同步一次
async function gcalAuto(){
  const c = await _gcCfg();
  if(c.on && !_GC.busy && Date.now() - (c.at || 0) > 15 * 60000 && navigator.onLine !== false) gcalSync(false);
}
// 改了計畫：5 秒後把變動寫進 Google（連續改只送一次）
async function gcalSoon(){
  const c = await _gcCfg();
  if(!c.on || !c.push) return;
  clearTimeout(_GC.soonT);
  _GC.soonT = setTimeout(() => gcalSync(false), 5000);
}

async function _gcConn(){
  const url = await getSetting(typeof GAS_URL_KEY !== 'undefined' ? GAS_URL_KEY : 'gasWebAppUrl', '');
  const pwd = await getSetting(typeof GAS_PWD_KEY !== 'undefined' ? GAS_PWD_KEY : 'gasPassword', '');
  if(!url || !pwd) throw new Error('請先在「設定 → 雲端備份」填好 Apps Script 網址和密碼');
  if(!_GC.feat[url]){
    let j = null;
    try{ const r = await fetch(url, { cache:'no-store' }); j = JSON.parse(await r.text()); }catch(e){}
    if(!j) throw new Error('連不到 Apps Script（網路，或網址不對）');
    if(!Array.isArray(j.features) || !j.features.includes('calendar'))
      throw Object.assign(new Error('雲端腳本還是舊版，要更新才能同步日曆'), { old:true });
    _GC.feat[url] = true;
  }
  return { url, pwd };
}
async function _gcPost(conn, action, extra){
  const j = await _gasCall(conn.url, JSON.stringify({ password:conn.pwd, action, ...extra }));
  if(!j || !j.ok) throw new Error((j && j.error) || 'Apps Script 沒有回應');
  return j;
}

// 要寫進 Google 的事件（範圍內）
async function _gcBuildPush(fromK, toK){
  const out = [];
  const [recur, allday, ms] = [await _planList('planrecur'), await _planList('planallday'), typeof _getMilestones === 'function' ? await _getMilestones() : []];
  const at = (key, min) => { const d = _planDate(key); d.setMinutes(min); return d.getTime(); };
  const tag = '（由 Y.C. App 同步；請在 App 裡修改）';
  const desc = n => (n ? n + '\n\n' : '') + tag;
  for(let k = fromK; k <= toK; k = _planAddDays(k, 1)){
    for(const e of await _getPlanEvents(k))
      out.push({ k:'o:' + k + ':' + e.id, title:(e.done ? '✓ ' : '') + e.title, allDay:false, start:at(k, e.start), end:at(k, e.end), desc:desc(e.note), remind:e.remind == null ? -1 : e.remind });
    for(const r of recur) if(_planRecurOn(r, k))
      out.push({ k:'r:' + r.id + ':' + k, title:((r.done||[]).includes(k) ? '✓ ' : '') + r.title, allDay:false, start:at(k, r.start), end:at(k, r.end), desc:desc(r.note), remind:r.remind == null ? -1 : r.remind });
  }
  for(const a of allday) if(a.from <= toK && (a.to || a.from) >= fromK)
    out.push({ k:'a:' + a.id + ':' + a.from + ':' + (a.to || a.from), title:a.title, allDay:true, start:a.from, end:a.to || a.from, desc:desc(a.note), remind:-1 });
  for(const m of ms) if(m.start && m.end && m.start <= toK && m.end >= fromK)
    out.push({ k:'m:' + (m.id || m.name) + ':' + m.start + ':' + m.end, title:'📍 ' + m.name, allDay:true, start:m.start, end:m.end, desc:desc('複習里程碑'), remind:-1 });
  return out;
}

async function gcalSync(manual){
  if(_GC.busy){ _GC.again = true; if(manual) toast('正在同步…'); return; }
  const c = await _gcCfg();
  if(!c.on && !manual) return;
  _GC.busy = true; _gcRefreshBadge();
  try{
    const conn = await _gcConn();
    if(manual) toast('同步 Google 日曆中…');
    const tk = today();
    // 讀
    const pull = await _gcPost(conn, 'calPull', { from:_planAddDays(tk, _GC_PULL[0]), to:_planAddDays(tk, _GC_PULL[1]), ids:c.ids || [] });
    _GC.cache = pull.events || [];
    await setSetting('gcal_cache', { at:Date.now(), events:_GC.cache });
    // 寫
    let pushed = null;
    if(c.push){
      const fromK = _planAddDays(tk, _GC_PUSH[0]), toK = _planAddDays(tk, _GC_PUSH[1]);
      const events = await _gcBuildPush(fromK, toK);
      pushed = await _gcPost(conn, 'calPush', { from:fromK, to:toK, events });
    }
    const c2 = await _gcCfg();
    c2.at = Date.now(); c2.err = '';
    c2.last = { pulled:_GC.cache.length, added:pushed?.added || 0, updated:pushed?.updated || 0, deleted:pushed?.deleted || 0 };
    await _gcSetCfg(c2);
    if(manual) toast(`已同步 ✓ 讀到 ${_GC.cache.length} 筆行程` + (pushed ? `，寫入 Google：新增 ${pushed.added}、更新 ${pushed.updated}、刪除 ${pushed.deleted}` : ''), 3500);
  }catch(e){
    const c2 = await _gcCfg(); c2.err = e.message || String(e); c2.at = Date.now(); await _gcSetCfg(c2);
    if(manual) toast('同步失敗：' + c2.err, 4500);
    logError('gcalSync', e);
  }finally{
    _GC.busy = false;
    if(_GC.again){ _GC.again = false; setTimeout(() => gcalSync(false), 1000); }
    await _gcRefreshBadge();
    if(document.getElementById('gc-sheet')) _gcRenderSheet();
    if(typeof _plannerTab !== 'undefined' && _plannerTab === 'plan' && typeof renderPlan === 'function') renderPlan();
  }
}

// ── 設定面板 ───────────────────────────────────────────────
async function gcalOpen(){
  document.getElementById('gc-ov')?.remove();
  const ov = document.createElement('div');
  ov.className = 'ov on'; ov.id = 'gc-ov';
  ov.onclick = e => { if(e.target === ov) ov.remove(); };
  ov.innerHTML = `<div class="sh" onclick="event.stopPropagation()" style="max-width:480px">
    <div class="shdl"></div>
    <div class="sht"><span>Google 日曆同步</span><button class="shx" onclick="document.getElementById('gc-ov').remove()">✕</button></div>
    <div id="gc-sheet" style="padding:2px 18px 22px"></div></div>`;
  document.body.appendChild(ov);
  await _gcRenderSheet();
  const c = await _gcCfg();
  if(c.on && !_GC.cals) _gcLoadCals();
}
function _gcAgo(t){
  if(!t) return '還沒同步過';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? '剛剛' : m < 60 ? m + ' 分鐘前' : m < 1440 ? Math.round(m/60) + ' 小時前' : Math.round(m/1440) + ' 天前';
}
async function _gcRenderSheet(){
  const box = document.getElementById('gc-sheet'); if(!box) return;
  const c = await _gcCfg();
  const old = /舊版/.test(c.err || '');
  const cals = _GC.cals;
  box.innerHTML = `
    <label class="gc-row"><span><b>開啟同步</b><small>計畫表顯示你的 Google 行程；App 的事件寫進 Google</small></span>
      <input type="checkbox" class="gc-sw" ${c.on?'checked':''} onchange="_gcToggle(this.checked)"></label>
    ${c.on ? `
    <label class="gc-row"><span><b>把 App 的事件寫進 Google</b><small>寫在專用日曆「Y.C. 計畫」（今天前 3 天～未來 60 天），手機的 Google 日曆會照「提醒」時間通知</small></span>
      <input type="checkbox" class="gc-sw" ${c.push?'checked':''} onchange="_gcSet('push',this.checked)"></label>
    <div class="gc-h">要顯示哪些 Google 日曆</div>
    <div id="gc-cals">${cals ? (cals.length ? cals.map(x => `<label class="gc-cal"><input type="checkbox" ${(c.ids||[]).includes(x.id) || (!(c.ids||[]).length && x.primary) ? 'checked' : ''} onchange="_gcPickCal('${escJs(x.id)}',this.checked)"><i style="background:${x.color||'#9aa0a6'}"></i>${esc(x.name)}${x.primary?' <small>主要</small>':''}</label>`).join('') : '<div class="gc-dim">沒有其他日曆</div>')
      : `<button class="ss-btn" onclick="_gcLoadCals()">讀取我的日曆清單</button>`}</div>
    <div class="gc-stat">${_GC.busy ? '同步中…' : '上次同步：' + _gcAgo(c.at)}${c.last && !c.err ? `<br><small>讀到 ${c.last.pulled} 筆行程；寫入新增 ${c.last.added}、更新 ${c.last.updated}、刪除 ${c.last.deleted}</small>` : ''}
      ${c.err ? `<div class="gc-err">⚠ ${esc(c.err)}</div>` : ''}</div>
    <button class="plan-ed-save gc-now" onclick="gcalSync(true)" ${_GC.busy?'disabled':''}>立即同步</button>` : ''}
    <details class="gc-help"${old || !c.on ? ' open' : ''}><summary>第一次使用／出現「舊版」：更新雲端腳本</summary>
      <ol>
        <li>先在「設定 → 雲端備份」填好 Apps Script 網址和密碼（跟備份同一組）。</li>
        <li>按下面「複製最新腳本」，到 <b>script.google.com</b> 打開原本那個專案，全選貼上取代。<b>第一行的密碼改回你原本的密碼</b>。</li>
        <li>部署 → 管理部署 → ✏ 編輯 → 版本選「新版本」→ 部署（網址不變）。</li>
        <li>編輯器上方的函式選單選「ycAuthCalendar」→ 執行 → 審查權限 → 選你的帳號 → 進階 → 前往 → 允許（沒做這步，網頁應用程式讀不到日曆）。</li>
      </ol>
      <button class="ss-btn" onclick="copyGasScript()">複製最新腳本</button>
      <div class="gc-dim">App 只會改「Y.C. 計畫」這個日曆；你其他日曆只讀不改。在 Google 那邊改「Y.C. 計畫」的事件，下次同步會被 App 的版本蓋回來，請在 App 裡改。</div>
    </details>`;
}
async function _gcToggle(on){
  const c = await _gcCfg(); c.on = on; if(on){ c.err = ''; c.at = 0; } await _gcSetCfg(c);
  await _gcRefreshBadge(); await _gcRenderSheet();
  if(on){ _gcLoadCals(); gcalSync(true); }
  else if(typeof renderPlan === 'function') renderPlan();
}
async function _gcSet(k, v){ const c = await _gcCfg(); c[k] = v; await _gcSetCfg(c); _gcRenderSheet(); if(k === 'push' && v) gcalSync(true); }
async function _gcPickCal(id, on){
  const c = await _gcCfg();
  let ids = (c.ids || []).slice();
  if(!ids.length && _GC.cals) ids = _GC.cals.filter(x => x.primary).map(x => x.id);   // 原本預設只讀主要日曆
  ids = on ? [...new Set([...ids.filter(x => x !== 'none'), id])] : ids.filter(x => x !== id);
  c.ids = ids.length ? ids : ['none'];   // 一個都不勾：不讀任何日曆（空清單 Apps Script 會改讀主要日曆）
  c.at = 0; await _gcSetCfg(c);
}
async function _gcLoadCals(){
  try{
    const conn = await _gcConn();
    const j = await _gcPost(conn, 'calList', {});
    _GC.cals = (j.calendars || []).sort((a,b) => ((!!b.primary) - (!!a.primary)) || String(a.name).localeCompare(String(b.name), 'zh-Hant'));
  }catch(e){
    const c = await _gcCfg(); c.err = e.message; await _gcSetCfg(c);
  }
  _gcRenderSheet();
}

// Google 行程詳細（只讀）
function gcalShowEvent(gid){
  const g = (_GC.cache || []).find(x => x.gid === gid); if(!g) return;
  const fmt = t => { const d = new Date(t); return `${d.getMonth()+1}/${d.getDate()}（${_PLAN_WD[d.getDay()]}）${_minToHHMM(d.getHours()*60+d.getMinutes())}`; };
  const when = g.allDay ? (g.start === g.end ? g.start.slice(5).replace('-','/') + ' 全天' : g.start.slice(5).replace('-','/') + ' – ' + g.end.slice(5).replace('-','/') + ' 全天')
    : fmt(g.start) + ' – ' + (new Date(g.start).toDateString() === new Date(g.end).toDateString() ? _minToHHMM(new Date(g.end).getHours()*60 + new Date(g.end).getMinutes()) : fmt(g.end));
  const ov = document.createElement('div');
  ov.className = 'ov on';
  ov.onclick = e => { if(e.target === ov) ov.remove(); };
  ov.innerHTML = `<div class="sh" onclick="event.stopPropagation()" style="max-width:440px"><div class="shdl"></div>
    <div class="sht"><span>${esc(g.title)}</span><button class="shx" onclick="this.closest('.ov').remove()">✕</button></div>
    <div class="gc-ev">
      <div><i style="background:${g.color||'#9aa0a6'}"></i>${esc(g.calName || 'Google 日曆')}</div>
      <div>🕒 ${esc(when)}</div>
      ${g.loc ? `<div>📍 ${esc(g.loc)}</div>` : ''}
      ${g.desc ? `<div class="gc-desc">${esc(g.desc)}</div>` : ''}
      <div class="gc-dim">這是 Google 日曆上的行程（只讀），要改請到 Google 日曆。</div>
    </div></div>`;
  document.body.appendChild(ov);
}
