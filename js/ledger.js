// ════════════════════════════════════════════════════════════
// 【記帳】（v4.80）學習規劃的第三個分頁
//   參考開源記帳 App（Actual Budget、Cashew）的做法：快速記一筆、分類預算、固定收支自動記、帳戶餘額、月報圖表、匯出 CSV
// 資料存 settings（跟著雲端備份走）：
//   ledger_cfg      = { cats:{out:[{id,name,icon,hidden}], in:[…]}, accs:[{id,name,icon,init,hidden}],
//                       budget:{ total, cats:{catId:金額} }, recur:[{id,type,amount,cat,acc,acc2,note,day,start,last}] }
//   ledger_YYYY-MM  = [{ id, date, type:'out'|'in'|'tr', amount, cat, acc, acc2, note, at, recur }]
//   type：out 支出／in 收入／tr 轉帳（acc → acc2，不算收支）
// ════════════════════════════════════════════════════════════
const _LD_DEF = {
  cats:{
    out:[['food','餐飲','🍱'],['traffic','交通','🚌'],['shop','購物','🛍️'],['daily','日用品','🧴'],['fun','娛樂','🎮'],['study','學習','📚'],
         ['health','醫療','💊'],['home','居住','🏠'],['phone','通訊','📱'],['gift','人情','🎁'],['sport','運動','🏃'],['other','其他','📦']]
         .map(([id,name,icon]) => ({ id, name, icon })),
    in:[['salary','薪資','💰'],['bonus','獎金','🏆'],['allow','零用錢','👛'],['refund','退款','↩️'],['invest','理財收入','📈'],['oin','其他','💵']]
         .map(([id,name,icon]) => ({ id, name, icon })),
  },
  accs:[['cash','現金','💵'],['bank','銀行','🏦'],['card','信用卡','💳'],['epay','電子支付','📲']].map(([id,name,icon]) => ({ id, name, icon, init:0 })),
  budget:{ total:0, cats:{} },
  recur:[],
};
let _LD = { month:null, cfg:null, seq:0 };

async function _ldCfg(){
  if(_LD.cfg) return _LD.cfg;
  const v = await getSetting('ledger_cfg', null);
  _LD.cfg = v && v.cats ? v : JSON.parse(JSON.stringify(_LD_DEF));
  _LD.cfg.budget = _LD.cfg.budget || { total:0, cats:{} };
  _LD.cfg.recur = _LD.cfg.recur || [];
  return _LD.cfg;
}
async function _ldSaveCfg(){ await setSetting('ledger_cfg', _LD.cfg); }
async function _ldMonth(mk){ const v = await getSetting('ledger_' + mk, []); return Array.isArray(v) ? v : []; }
async function _ldSaveMonth(mk, list){ await setSetting('ledger_' + mk, list); }
async function _ldAllTx(){
  const rows = await da('settings');
  return rows.filter(r => /^ledger_\d{4}-\d{2}$/.test(r.key) && Array.isArray(r.value)).flatMap(r => r.value);
}
const _ldMk = d => (d || today()).slice(0, 7);
const _ldMoney = n => (Math.round(n * 100) / 100).toLocaleString('zh-TW', { maximumFractionDigits:2 });
function _ldCat(cfg, type, id){
  const c = (cfg.cats[type === 'in' ? 'in' : 'out'] || []).find(x => x.id === id);
  return c || { id, name:'（已刪除的分類）', icon:'❔' };
}
function _ldAcc(cfg, id){ return cfg.accs.find(x => x.id === id) || { id, name:'（已刪除的帳戶）', icon:'❔' }; }
function _ldShift(mk, n){ const [y,m] = mk.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return ymd(d).slice(0, 7); }
// 金額可以打算式：120+35、3*45
function _ldEval(s){
  s = String(s || '').replace(/[，,\s]/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/[−－]/g, '-').replace(/＋/g, '+');
  if(!s) return NaN;
  if(!/^[\d.+\-*/()]+$/.test(s)) return NaN;
  try{ const v = Function('"use strict";return (' + s + ')')(); return isFinite(v) ? Math.round(v * 100) / 100 : NaN; }catch(e){ return NaN; }
}

// 即時匯率（open.er-api.com，免金鑰、每天更新）：同一天同幣別只查一次；沒網路就用上次查到的。回傳 { r, d:查到的日期 }
async function fxRate(from, to){
  if(from === to) return { r:1, d:today() };
  const k = 'yc_fx_' + from; let c = null;
  try{ c = JSON.parse(localStorage.getItem(k) || 'null'); }catch(e){}
  if(!c || c.d !== today()){
    try{
      const j = await (await fetch('https://open.er-api.com/v6/latest/' + encodeURIComponent(from), { cache:'no-store' })).json();
      if(j && j.rates){ c = { d:today(), r:j.rates }; try{ localStorage.setItem(k, JSON.stringify(c)); }catch(e){} }
    }catch(e){}
  }
  const v = c && c.r && c.r[to];
  return v > 0 ? { r:+v.toPrecision(5), d:c.d } : null;
}
const _ldCurs = () => typeof _SP_CUR !== 'undefined' ? _SP_CUR.map(c => c[0]) : ['TWD'];
// 外幣明細（拍收據的「（金額為 JPY）」）：每行金額標成「¥437（NT$90）」，台幣照這筆的匯率；改了匯率再存會重算
function _ldMemoFx(memo, fx){
  if(!memo || !fx || !(fx.r > 0) || typeof _spCur !== 'function') return memo;
  const sym = _spCur(fx.c)[2], hd = '（金額為 ' + fx.c + '）';
  let on = false;
  const L = memo.split('\n').filter(l => l.trim() === hd ? (on = true, false) : true);
  if(!on && !L.some(l => l.includes('　' + sym) && l.includes('（NT$'))) return memo;
  const re = new RegExp('　(-?)(?:' + sym.replace(/[$.*+?()[\]{}|\\^]/g, '\\$&') + ')?(\\d[\\d,]*(?:\\.\\d+)?)(?:（-?NT\\$[\\d,.]+）)?$');
  return L.map(l => l.replace(re, (x, s, n) => { const v = +n.replace(/,/g, ''); return '　' + s + _spFmtA(v, fx.c) + '（' + s + 'NT$' + _ldMoney(Math.round(v * fx.r)) + '）'; })).join('\n');
}
// 明細標的幣別（第一行「（金額為 JPY）」，沒有就看這筆的外幣）；這筆是台幣記的（例如刷卡通知）就用參考匯率換台幣
async function _ldMemoCur(memo, fx){
  const c = (String(memo || '').match(/^\s*（金額為 ([A-Z]{3})）/) || [])[1] || fx && fx.c;
  if(!c || c === 'TWD') return memo;
  let r = fx && fx.c === c ? fx.r : 0;
  if(!r){ const x = await fxRate(c, 'TWD'); r = x ? x.r : 0; }
  return _ldMemoFx(memo, { c, r });
}
const _ldFxTxt = fx => typeof _spFmtA === 'function' ? _spFmtA(fx.a, fx.c) : fx.c + ' ' + fx.a;

// 固定收支：到了那天自動記一筆（漏開 App 的月份也補上）
//   同時重畫兩次（連續翻月份）時只跑一份，不然兩邊都以為還沒記，會記兩筆
let _ldRecurP = null;
function _ldApplyRecur(){
  if(!_ldRecurP) _ldRecurP = _ldApplyRecurNow().finally(() => { _ldRecurP = null; });
  return _ldRecurP;
}
async function _ldApplyRecurNow(){
  const cfg = await _ldCfg();
  const tk = today(), cm = _ldMk(tk), cd = +tk.slice(8);
  let changed = false;
  for(const r of cfg.recur){
    let m = r.last ? _ldShift(r.last, 1) : (r.start || cm);
    let guard = 0;
    while(m <= cm && guard++ < 36){
      const [y, mo] = m.split('-').map(Number);
      const dd = Math.min(r.day, new Date(y, mo, 0).getDate());   // 31 號遇到小月＝月底那天
      if(m === cm && cd < dd) break;
      const list = await _ldMonth(m);
      if(!list.some(t => t.recur === r.id && t.date.slice(0,7) === m)){
        list.push({ id:'t' + Date.now() + Math.random().toString(36).slice(2,6), date:m + '-' + String(dd).padStart(2,'0'), type:r.type, amount:r.amount,
          cat:r.cat, acc:r.acc, acc2:r.acc2 || '', note:r.note || '', at:Date.now(), recur:r.id });
        await _ldSaveMonth(m, list);
      }
      r.last = m; changed = true;
      m = _ldShift(m, 1);
    }
  }
  if(changed) await _ldSaveCfg();
}

// ── 主畫面 ─────────────────────────────────────────────────
async function renderLedger(){
  const body = document.getElementById('ledger-body'); if(!body) return;
  const seq = ++_LD.seq;   // 連續翻月份：只讓最後一次寫畫面
  await _ldApplyRecur();
  const cfg = await _ldCfg();
  const mk = _LD.month || (_LD.month = _ldMk());
  const list = (await _ldMonth(mk)).slice().sort((a,b) => b.date.localeCompare(a.date) || (b.at||0) - (a.at||0));
  const out = list.filter(t => t.type === 'out').reduce((s,t) => s + t.amount, 0);
  const inc = list.filter(t => t.type === 'in').reduce((s,t) => s + t.amount, 0);
  const [y, m] = mk.split('-').map(Number), isThis = mk === _ldMk();
  const B = cfg.budget.total || 0;
  let bud = '';
  if(B > 0){
    const p = out / B, days = new Date(y, m, 0).getDate(), left = B - out;
    const dleft = isThis ? days - +today().slice(8) + 1 : 0;
    bud = `<div class="ld-bud${p > 1 ? ' over' : p > .8 ? ' warn' : ''}">
      <div class="ld-bud-t"><span>本月預算 ${_ldMoney(B)}</span><span>${left >= 0 ? '剩 ' + _ldMoney(left) + (dleft > 0 ? `，每天可花 ${_ldMoney(Math.floor(left / dleft))}` : '') : '超支 ' + _ldMoney(-left)}</span></div>
      <div class="ld-bud-bar"><i style="width:${Math.min(100, p * 100)}%"></i></div></div>`;
  }
  // 依日期分組
  const days = {};
  list.forEach(t => (days[t.date] = days[t.date] || []).push(t));
  const groups = Object.keys(days).sort().reverse().map(d => {
    const L = days[d], dOut = L.filter(t => t.type === 'out').reduce((s,t) => s + t.amount, 0), dIn = L.filter(t => t.type === 'in').reduce((s,t) => s + t.amount, 0);
    const dt = _planDate(d);
    return `<div class="ld-day" id="ld-d-${d}"><div class="ld-day-h"><span>${dt.getMonth()+1}/${dt.getDate()}（${_PLAN_WD[dt.getDay()]}）${d === today() ? '<small>今天</small>' : ''}</span>
        <span>${dIn ? '<b class="in">+' + _ldMoney(dIn) + '</b> ' : ''}${dOut ? '<b class="out">−' + _ldMoney(dOut) + '</b>' : ''}</span></div>
      ${_ldRows(cfg, L)}</div>`;
  }).join('');
  if(seq !== _LD.seq) return;
  body.innerHTML = `
    <div class="plan-head">
      <button class="plan-arw" onclick="ledgerMonth(-1)" aria-label="上個月">‹</button>
      <div class="plan-nav-center" onclick="ledgerMonth(0)"><span class="plan-nav-date">${y} 年 ${m} 月</span><span class="plan-nav-rel ${isThis ? 'today' : 'plan-nav-back'}">${isThis ? '本月' : '回本月'}</span></div>
      <button class="plan-arw" onclick="ledgerMonth(1)" aria-label="下個月">›</button>
    </div>
    <div class="ld-sum">
      <div><small>支出</small><b class="out">${_ldMoney(out)}</b></div>
      <div><small>收入</small><b class="in">${_ldMoney(inc)}</b></div>
      <div><small>結餘</small><b>${_ldMoney(inc - out)}</b></div>
    </div>
    ${bud}
    <div id="ev-bar"></div>
    <div id="ln-bar"></div>
    <div class="ld-tools">
      <button class="ld-add" onclick="ledgerAdd()">＋ 記一筆</button>
      <button onclick="ledgerStats()">${ico('chart')} 統計</button>
      <button class="${_LD.cal ? 'on' : ''}" onclick="ledgerCal()">${ico('calendar')} 日曆</button>
      <button onclick="ledgerSplit()">${ico('users')} 分帳</button>
      <button onclick="ledgerEvents()">${ico('tag')} 活動</button>
      <button onclick="ledgerMore()">${ico('more')} 更多</button>
    </div>
    ${_LD.cal ? _ldCalHtml(y, m, days) : ''}
    <div class="ld-list" id="ld-list">${groups || '<div class="plan-wk-none">這個月還沒有記帳，按「＋ 記一筆」開始</div>'}</div>`;
  if(typeof _evBar === 'function') _evBar(cfg, list);              // 進行中的活動、本月活動
  if(typeof _spBg === 'function') _spBg();                          // 共享中的分帳：拿朋友新記的，自動記進記帳
  if(typeof lnRefresh === 'function'){ _lnBar(); lnRefresh(); }   // App：讀狀態列的消費通知
  const w = document.getElementById('ld-list');
  if(w && !w._sw){
    w._sw = true; let x0 = null, y0 = null;
    w.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive:true });
    w.addEventListener('touchend', e => { if(x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if(Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) ledgerMonth(dx > 0 ? -1 : 1); }, { passive:true });
  }
}
// v4.89 月曆：每天支出（顏色越深花越多），點一下跳到那天
function ledgerCal(){ _LD.cal = !_LD.cal; renderLedger(); }
function _ldCalHtml(y, m, days){
  const n = new Date(y, m, 0).getDate(), pad = new Date(y, m - 1, 1).getDay(), mk = `${y}-${String(m).padStart(2, '0')}`;
  const outOf = d => (days[d] || []).filter(t => t.type === 'out').reduce((s, t) => s + t.amount, 0);
  const vals = Array.from({ length:n }, (_, i) => outOf(`${mk}-${String(i + 1).padStart(2, '0')}`)), max = Math.max(1, ...vals);
  const short = v => v >= 10000 ? (v / 10000).toFixed(v >= 100000 ? 0 : 1) + '萬' : Math.round(v).toLocaleString();
  return `<div class="ld-cal">${_PLAN_WD.map(w => `<b>${w}</b>`).join('')}${'<i></i>'.repeat(pad)}${vals.map((v, i) => {
    const d = `${mk}-${String(i + 1).padStart(2, '0')}`;
    return `<i class="${d === today() ? 'td' : ''}${days[d] ? ' has' : ''}" style="--a:${v ? (0.12 + 0.6 * v / max).toFixed(2) : 0}"${days[d] ? ` onclick="document.getElementById('ld-d-${d}')?.scrollIntoView({behavior:'smooth',block:'start'})"` : ''}><span>${i + 1}</span>${v ? `<small>${short(v)}</small>` : ''}</i>`;
  }).join('')}</div>`;
}
// 一天的帳：分帳的「我分攤的支出」和「我先付的轉帳」合成一列（記帳裡仍是兩筆，帳戶餘額才對得上）
function _ldRows(cfg, L){
  const paid = {}; L.forEach(t => { if(t.sp && t.sp.endsWith(':p')) paid[t.sp.slice(0, -2)] = t; });
  const outs = new Set(L.filter(t => t.sp && t.type === 'out').map(t => t.sp));
  return L.filter(t => !(t.sp && t.sp.endsWith(':p') && outs.has(t.sp.slice(0, -2)))).map(t => _ldRow(cfg, t, t.type === 'out' && t.sp && paid[t.sp])).join('');
}
// 一列兩行：標題＝備註（沒有就分類），第二行＝分類・帳戶・標籤
function _ldRow(cfg, t, paid){
  const tr = t.type === 'tr', A = id => _ldAcc(cfg, id).name, S = 'split';
  const m = t.sp && /^✈️ (.+?)｜(.*)$/.exec(t.note || '');           // 分帳記的：「✈️ 群組｜項目」
  const c = tr ? { icon:t.sp ? '🤝' : '⇄', name:'轉帳' } : _ldCat(cfg, t.type, t.cat);
  const title = (m ? m[2].replace(/（我先付）$/, '') : t.note) || c.name;
  const ev = t.ev && typeof _evGet === 'function' && _evGet(cfg, t.ev);
  const sub = [];
  if(!tr && title !== c.name) sub.push(c.name);
  if(!t.sp) sub.push(tr ? A(t.acc) + ' → ' + A(t.acc2) : A(t.acc));
  else if(tr) sub.push(t.sp.endsWith(':p') ? '代墊 · ' + A(t.acc) : '還款 · ' + A(t.acc === S ? t.acc2 : t.acc));
  else sub.push(paid ? `我付 ${_ldMoney(paid.amount)}（${A(paid.acc)}）` : t.acc === S ? '別人先付' : A(t.acc));
  if(t.fx) sub.push(_ldFxTxt(t.fx));
  const same = m && m[1].slice(0, 24) === (ev ? ev.name : t._evN);   // 分帳群組和活動同名：只顯示一次，加 🤝 表示是分帳
  const tags = (m && !same ? `<i class="ev-tag">🤝 ${esc(m[1])}</i>` : same && !ev ? ' 🤝' : '') + (ev ? `<i class="ev-tag">${ev.icon} ${esc(ev.name)}${same ? ' 🤝' : ''}</i>` : '') + (t.recur ? ' 🔁' : '') + (t.nid ? ' 🔔' : '') + (t.memo ? ' 📝' : '');
  return `<div class="ld-row" onclick="ledgerEdit('${t.date}','${t.id}')">
    <span class="ld-ic">${c.icon}</span>
    <span class="ld-tx"><b>${esc(title)}</b><small>${esc(sub.join(' · '))}${tags}</small></span>
    <span class="ld-amt ${t.type}">${t.type === 'out' ? '−' : t.type === 'in' ? '+' : ''}${_ldMoney(t.amount)}</span></div>`;
}
// 不常用的收進「更多」
function ledgerMore(){
  const it = [['ledgerAccounts', '💳', '帳戶與餘額', '各帳戶現在有多少、新增帳戶'], ['ledgerBudget', '🎯', '預算', '每月總預算、分類預算'],
    ['ledgerRecur', '🔁', '固定收支', '房租、薪水、訂閱每月自動記'], ['ledgerCats', '🗂️', '分類', '改名稱、圖示、新增分類'], ['ledgerAI', '🤖', 'AI 輔助', '金鑰、保留收據照片、整理已記的名稱']]
    .concat(typeof _lnPlug === 'function' && _lnPlug() ? [['ledgerNotif', '🔔', '通知記帳', '讀銀行、支付 App 的通知']] : [], [['ledgerExport', '⬇', '匯出 CSV', '全部帳目，Excel 可以直接開']]);
  _ldSheet('ld-more', '記帳設定與工具', it.map(([f, ic, n, d]) => `<div class="ld-row" onclick="document.getElementById('ld-more').remove();${f}()">
    <span class="ld-ic">${ic}</span><span class="ld-tx"><b>${n}</b><small>${d}</small></span><span class="ld-go">›</span></div>`).join(''));
}
function ledgerMonth(n){ _LD.month = n ? _ldShift(_LD.month || _ldMk(), n) : _ldMk(); renderLedger(); }
function _ldSheet(id, title, inner, wide){
  document.getElementById(id)?.remove();
  const ov = document.createElement('div');
  ov.className = 'ov on'; ov.id = id;
  ov.onclick = e => { if(e.target === ov) ov.remove(); };
  ov.innerHTML = `<div class="sh ld-sh" onclick="event.stopPropagation()" style="max-width:${wide ? 560 : 480}px"><div class="shdl"></div>
    <div class="sht"><span>${title}</span><button class="shx" onclick="document.getElementById('${id}').remove()">✕</button></div>
    <div class="ld-shb">${inner}</div></div>`;
  document.body.appendChild(ov);
  return ov;
}

// ── 記一筆／編輯 ───────────────────────────────────────────
async function ledgerAdd(preset){ return _ldEditor(null, preset || {}); }
async function ledgerEdit(date, id){
  const t = (await _ldMonth(date.slice(0,7))).find(x => x.id === id);
  if(t) _ldEditor(t);
}
async function _ldEditor(t, preset){
  const cfg = await _ldCfg();
  const isNew = !t;
  const def = isNew ? { type:preset.type || 'out', amount:'', cat:'', acc:(cfg.accs.find(a=>!a.hidden) || {}).id, acc2:'', note:'', date:preset.date || (_LD.month && _LD.month !== _ldMk() ? _LD.month + '-01' : today()) } : t;
  // 活動：編輯沿用原本的；新的一筆照日期自動挑進行中的活動（從活動總覽按的就用那個活動）
  const ev0 = !isNew ? (t.ev || '') : preset.ev || (typeof _evAuto === 'function' ? (_evAuto(cfg, def.date) || {}).id || '' : '');
  // 上次用的帳戶
  if(isNew){ try{ const la = localStorage.getItem('yc_ld_lastacc'); if(la && la !== 'split' && cfg.accs.some(a => a.id === la && !a.hidden)) def.acc = la; }catch(e){} }
  // 幣別：編輯沿用原本的；新的一筆 12 小時內用過外幣就沿用（出國連續記），不然台幣
  let cur0 = def.fx ? def.fx.c : 'TWD';
  if(isNew){ try{ const c = JSON.parse(localStorage.getItem('yc_ld_cur') || 'null'); if(c && Date.now() - c.at < 432e5 && _ldCurs().includes(c.c)) cur0 = c.c; }catch(e){} }
  const ov = _ldSheet('ld-ed', isNew ? '記一筆' : '編輯', `
    ${!isNew && t.sp ? '<div id="ld-spnote"></div>' : ''}
    ${isNew ? '<div id="ai-ld"></div><div id="ld-fav" class="ld-fav"></div>' : ''}
    <div class="ld-seg" id="ld-type">${[['out','支出'],['in','收入'],['tr','轉帳']].map(([v,n]) => `<button class="${def.type===v?'on':''}" data-v="${v}" onclick="_ldType('${v}')">${n}</button>`).join('')}</div>
    <div class="ld-amtbox"><span id="ld-sign">${def.type==='in'?'+':def.type==='out'?'−':'⇄'}</span>
      <input id="ld-amt" inputmode="decimal" placeholder="0" value="${def.fx ? def.fx.a : def.amount}" autocomplete="off" oninput="_ldAmtHint()">
      <select id="ld-cur" class="spl-cur" onchange="_ldCur()" aria-label="幣別">${_ldCurs().map(c => `<option${c === cur0 ? ' selected' : ''}>${c}</option>`).join('')}</select>
    </div>
    <div class="ld-hint" id="ld-amth">可以打算式，例如 120+35</div>
    <div id="ld-fx"></div>
    <div class="ld-ops">${['+','−','×','÷','='].map(o => `<button type="button" onmousedown="event.preventDefault()" onclick="_ldOp('${o}')">${o}</button>`).join('')}</div>
    <div id="ld-catbox"></div>
    <div class="ld-row2">
      <label><span id="ld-acc-l">${def.type==='tr'?'從':'帳戶'}</span><select id="ld-acc">${cfg.accs.filter(a=>(!a.hidden && a.id!=='split') || a.id===def.acc).map(a => `<option value="${a.id}"${a.id===def.acc?' selected':''}>${a.icon} ${esc(a.name)}</option>`).join('')}</select></label>
      <label id="ld-acc2-w" style="${def.type==='tr'?'':'display:none'}"><span>轉到</span><select id="ld-acc2">${cfg.accs.filter(a=>(!a.hidden && a.id!=='split') || a.id===def.acc2).map(a => `<option value="${a.id}"${a.id===def.acc2?' selected':''}>${a.icon} ${esc(a.name)}</option>`).join('')}</select></label>
      <label><span>日期</span><input type="date" id="ld-date" value="${def.date}" onchange="typeof _evEdDate==='function'&&_evEdDate()"></label>
    </div>
    <div id="ld-evbox"></div>
    <label class="ld-lbl">備註</label>
    <input id="ld-note" class="plan-ed-input" value="${esc(def.note || '')}" placeholder="例如：午餐、捷運" maxlength="80" list="ld-names" onchange="_ldNoteCat();_ldKcBox()"><datalist id="ld-names"></datalist>
    <details class="ld-memo" id="ld-memod"${def.memo ? ' open' : ''}><summary>📝 明細／詳細備註</summary>
      <textarea id="ld-memo" class="plan-ed-input" rows="4" maxlength="2000" placeholder="例如：拉麵 ×2　560&#10;可樂　60&#10;或任何想記下的細節（拍收據會自動填品項）">${esc(def.memo || '')}</textarea>
      <button type="button" class="spl-link-btn" id="ld-memotr" hidden onclick="_aiMemoOne(this)">🌐 外文翻成中文</button></details>
    <div id="ld-kc"></div>
    ${!isNew && !t.sp && t.type !== 'tr' ? '<div id="ai-ld"></div>' : ''}
    <div id="ld-ph" class="ld-ph"></div>
    ${isNew || !t.sp ? '<div id="ld-spbtn"></div>' : ''}
    <div class="plan-ed-actions">
      ${!isNew ? `<button class="plan-ed-del" onclick="_ldDelete('${t.date}','${t.id}')">刪除</button>` : `<button class="plan-ed-del ld-again" onclick="_ldSave(true)">存了再記</button>`}
      <button class="plan-ed-save" onclick="_ldSave(false)">儲存</button>
    </div>`);
  ov._t = t; ov._type = def.type; ov._cat = def.cat; ov._ev = ev0; ov._evTouched = !!(preset && preset.ev);
  _ldRenderCats(); _ldCur(def.fx && def.fx.r);
  _ldFav(isNew);
  if(typeof _aiLdInit === 'function') _aiLdInit();                       // 🤖 拍收據、一句話記帳；已記的帳：補拍收據、外文明細翻成中文（ledgerai.js）
  if(!isNew && /^\s*（金額為 [A-Z]{3}）/.test(def.memo || '')) _ldMemoCur(def.memo, def.fx).then(v => { const ta = document.getElementById('ld-memo'); if(ta && ta.value === def.memo) ta.value = v; });   // 舊的外幣明細打開就標好 ¥、NT$（按儲存才存）
  ov._ph = ov._ph0 = isNew ? '' : await getSetting('ld_ph_' + t.id, ''); _ldPhR();
  if(typeof _evEdBox === 'function') _evEdBox();
  if(typeof _spLdBtn === 'function') _spLdBtn();                         // ✈️ 這筆要跟朋友分（已記的也可以移過去）
  if(!isNew && t.sp && typeof _spLdNote === 'function') _spLdNote(t.sp).then(h => { const b = document.getElementById('ld-spnote'); if(b) b.innerHTML = h; });
  if(isNew) setTimeout(() => document.getElementById('ld-amt')?.focus(), 80);
}
// ── 常用（參考 Cashew 的名稱記憶）：近 120 天記過 2 次以上的「名稱＋分類」，點一下帶入；金額固定的也帶入 ──
//   名稱欄可以從記過的名稱挑（datalist），挑了就照上次的分類（你自己點過分類就不動）
async function _ldFav(isNew){
  const cut = ymd(new Date(Date.now() - 120 * 864e5)), g = {}, names = {};
  for(const t of await _ldAllTx()){
    if(t.type === 'tr' || t.sp || !t.note) continue;
    (names[t.note] ||= {})[t.type + '|' + t.cat] = ((names[t.note] || {})[t.type + '|' + t.cat] || 0) + 1;
    if(t.date < cut) continue;
    const k = t.type + '|' + t.cat + '|' + t.note, o = g[k] ||= { type:t.type, cat:t.cat, note:t.note, n:0, amt:{}, acc:{} };
    o.n++; if(!t.fx) o.amt[t.amount] = (o.amt[t.amount] || 0) + 1; o.acc[t.acc] = (o.acc[t.acc] || 0) + 1;
  }
  const ov = document.getElementById('ld-ed'); if(!ov) return;
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0] || [];
  ov._names = Object.fromEntries(Object.entries(names).map(([n, c]) => [n, top(c)[0]]));
  const dl = document.getElementById('ld-names');
  if(dl) dl.innerHTML = Object.keys(names).slice(0, 300).map(n => `<option value="${esc(n)}">`).join('');
  const box = document.getElementById('ld-fav'); if(!box || !isNew) return;
  const cfg = await _ldCfg();
  ov._fav = Object.values(g).filter(o => o.n >= 2).sort((a, b) => b.n - a.n).slice(0, 8).map(o => {
    const [a, an] = top(o.amt);
    return { type:o.type, cat:o.cat, note:o.note, acc:top(o.acc)[0], amount:an >= Math.max(2, o.n / 2) ? +a : null };
  });
  box.innerHTML = ov._fav.map((f, i) => `<button type="button" onclick="_ldFavUse(${i})">${_ldCat(cfg, f.type, f.cat).icon} ${esc(f.note)}${f.amount != null ? ' <small>' + _ldMoney(f.amount) + '</small>' : ''}</button>`).join('');
}
function _ldFavUse(i){
  const ov = document.getElementById('ld-ed'), f = ov && ov._fav[i]; if(!f) return;
  if(ov._type !== f.type) _ldType(f.type);
  ov._cat = f.cat; ov._catPicked = true; _ldRenderCats();
  document.getElementById('ld-note').value = f.note;
  const a = document.getElementById('ld-acc'); if(a && [...a.options].some(o => o.value === f.acc)) a.value = f.acc;
  const m = document.getElementById('ld-amt');
  if(f.amount != null){ const c = document.getElementById('ld-cur'); if(c.value !== 'TWD'){ c.value = 'TWD'; _ldCur(); } m.value = String(f.amount); _ldAmtHint(); }
  else m.focus();
}
function _ldNoteCat(){
  const ov = document.getElementById('ld-ed'); if(!ov || ov._catPicked || ov._type === 'tr') return;
  const k = (ov._names || {})[document.getElementById('ld-note').value.trim()]; if(!k) return;
  const [type, cat] = k.split('|');
  if(type === ov._type){ ov._cat = cat; _ldRenderCats(); }
}
// 收據照片（拍收據且開了「保留收據照片」）：只存這支手機，settings 'ld_ph_帳目id'，不進雲端備份
function _ldPhR(){
  const ov = document.getElementById('ld-ed'), el = document.getElementById('ld-ph'); if(!ov || !el) return;
  el.innerHTML = ov._ph ? `<img src="${ov._ph}" alt="收據" onclick="_ldPhView()"><button class="spl-link-btn" onclick="_ldPhDel()">移除照片</button>` : '';
}
function _ldPhView(){ const ov = document.getElementById('ld-ed'); if(ov && ov._ph) _ldSheet('ld-phv', '收據', `<img src="${ov._ph}" alt="收據" style="width:100%;border-radius:8px">`, true); }
function _ldPhDel(){ const ov = document.getElementById('ld-ed'); if(ov){ ov._ph = ''; _ldPhR(); } }
// 數字鍵盤沒有 + × ÷：在游標位置插入運算符號；「=」直接算出結果
function _ldOp(o){
  const i = document.getElementById('ld-amt'); if(!i) return;
  if(o === '='){ const v = _ldEval(i.value); if(!isNaN(v)) i.value = String(v); _ldAmtHint(); i.focus(); return; }
  const c = { '−':'-', '×':'*', '÷':'/' }[o] || o;
  const a = i.selectionStart ?? i.value.length, b = i.selectionEnd ?? i.value.length;
  i.value = i.value.slice(0, a) + c + i.value.slice(b);
  i.focus(); try{ i.setSelectionRange(a + 1, a + 1); }catch(e){}
  _ldAmtHint();
}
function _ldAmtHint(){
  const s = document.getElementById('ld-amt').value, h = document.getElementById('ld-amth');
  if(!h) return;
  const v = _ldEval(s), calc = /[+\-*/×÷]/.test(s.replace(/^-/, '')), r = _ldFxR();
  h.textContent = r ? (v > 0 ? (calc ? '＝ ' + _ldMoney(v) + '，' : '') + '≈ 台幣 ' + _ldMoney(Math.round(v * r)) : '輸入外幣金額，會換成台幣記')
    : calc ? (isNaN(v) ? '算式看不懂' : '＝ ' + _ldMoney(v)) : '可以打算式，例如 120+35';
}
// 外幣：選了不是台幣，就查即時匯率（可以自己改），存的時候換成台幣，原本的外幣金額留在 tx.fx
const _ldFxR = () => { const c = document.getElementById('ld-cur'), i = document.getElementById('ld-rate'); return c && c.value !== 'TWD' && i && +i.value > 0 ? +i.value : 0; };
async function _ldCur(rate){
  const c = document.getElementById('ld-cur')?.value, box = document.getElementById('ld-fx'); if(!box) return;
  if(!c || c === 'TWD'){ box.innerHTML = ''; _ldAmtHint(); return; }
  box.innerHTML = `<div class="spl-rate">1 ${c} = <input id="ld-rate" inputmode="decimal" value="${rate || ''}" placeholder="匯率" oninput="_ldAmtHint()"> 台幣 <small id="ld-fxd">${rate ? '' : '查匯率中…'}</small></div>`;
  _ldAmtHint();
  if(rate) return;
  const x = await fxRate(c, 'TWD'), i = document.getElementById('ld-rate'), d = document.getElementById('ld-fxd');
  if(!i || document.getElementById('ld-cur').value !== c) return;
  if(x && !i.value) i.value = x.r;
  if(d) d.textContent = x ? (x.d === today() ? '今天的參考匯率' : x.d.slice(5).replace('-', '/') + ' 的匯率（沒網路）') : '查不到，請自己填';
  _ldAmtHint();
}
async function _ldRenderCats(){
  const ov = document.getElementById('ld-ed'); if(!ov) return;
  const cfg = await _ldCfg(), type = ov._type, box = document.getElementById('ld-catbox');
  if(type === 'tr'){ box.innerHTML = ''; _ldKcBox(); return; }
  const cats = cfg.cats[type].filter(c => !c.hidden || c.id === ov._cat);
  if(!cats.some(c => c.id === ov._cat)) ov._cat = (cats[0] || {}).id;
  box.innerHTML = `<div class="ld-cats">${cats.map(c => `<button class="${c.id===ov._cat?'on':''}" onclick="_ldPickCat('${c.id}')"><span>${c.icon}</span>${esc(c.name)}</button>`).join('')}</div>`;
  _ldKcBox();
}
function _ldPickCat(id){ const ov = document.getElementById('ld-ed'); ov._cat = id; ov._catPicked = true; _ldRenderCats(); }
function _ldType(v){
  const ov = document.getElementById('ld-ed'); ov._type = v;
  document.querySelectorAll('#ld-type button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  document.getElementById('ld-sign').textContent = v === 'in' ? '+' : v === 'out' ? '−' : '⇄';
  document.getElementById('ld-acc2-w').style.display = v === 'tr' ? '' : 'none';
  document.getElementById('ld-acc-l').textContent = v === 'tr' ? '從' : '帳戶';
  ov._cat = ''; _ldRenderCats();
  if(typeof _evEdBox === 'function') _evEdBox();
  if(typeof _spLdBtn === 'function') _spLdBtn();
}
async function _ldSave(again){
  const ov = document.getElementById('ld-ed'); if(!ov) return;
  let amount = _ldEval(document.getElementById('ld-amt').value), fx = null;
  if(!(amount > 0)){ toast('請輸入金額（大於 0）'); return; }
  const cur = document.getElementById('ld-cur').value;
  if(cur !== 'TWD'){
    const r = _ldFxR(); if(!r){ toast(`請填匯率：1 ${cur} 是多少台幣`); return; }
    fx = { c:cur, a:amount, r }; amount = Math.round(amount * r);
    if(!(amount > 0)){ toast('換成台幣不到 1 元'); return; }
  }
  const type = ov._type, date = document.getElementById('ld-date').value || today();
  const acc = document.getElementById('ld-acc').value, acc2 = type === 'tr' ? document.getElementById('ld-acc2').value : '';
  if(type === 'tr' && acc === acc2){ toast('轉出、轉入是同一個帳戶'); return; }
  const note = document.getElementById('ld-note').value.trim();
  const old = ov._t;
  let cat = type === 'tr' ? '' : ov._cat;
  if(type !== 'tr' && !cat){ const cfg = await _ldCfg(); cat = (cfg.cats[type].find(c => !c.hidden) || {}).id || ''; }
  const t = { ...(old || {}), id:old ? old.id : 't' + Date.now(), date, type, amount, cat, acc, acc2, note, at:old ? old.at : Date.now() };
  if(type !== 'tr' && ov._ev) t.ev = ov._ev; else delete t.ev;
  const memo = (await _ldMemoCur((document.getElementById('ld-memo')?.value || '').trim(), fx)).slice(0, 2000); if(memo) t.memo = memo; else delete t.memo;
  if(fx) t.fx = fx; else delete t.fx;
  if(await _ldKcPut(t) === false) return;
  if(old && old.date.slice(0,7) !== date.slice(0,7)){
    const L = await _ldMonth(old.date.slice(0,7)); await _ldSaveMonth(old.date.slice(0,7), L.filter(x => x.id !== old.id));
  }
  const L = await _ldMonth(date.slice(0,7));
  const i = L.findIndex(x => x.id === t.id);
  if(i >= 0) L[i] = t; else L.push(t);
  await _ldSaveMonth(date.slice(0,7), L);
  if(ov._ph !== ov._ph0) await (ov._ph ? setSetting('ld_ph_' + t.id, ov._ph) : dd('settings', 'ld_ph_' + t.id).catch(() => {}));
  try{ if(acc !== 'split') localStorage.setItem('yc_ld_lastacc', acc);   // 改分帳記的那筆（🤝 分帳往來）不算「上次用的帳戶」
    localStorage.setItem('yc_ld_cur', JSON.stringify({ c:cur, at:Date.now() })); }catch(e){}
  _LD.month = date.slice(0,7);
  await _ldBudgetWarn(t);
  if(again){
    document.getElementById('ld-amt').value = ''; document.getElementById('ld-note').value = ''; document.getElementById('ld-memo').value = ''; document.getElementById('ld-memod').open = false; _ldAmtHint();
    ov._ph = ov._ph0 = ''; ov._catPicked = false; _ldPhR(); document.getElementById('ld-kc').innerHTML = ''; _ldKcBox(); const mb = document.getElementById('ai-match'); if(mb) mb.innerHTML = '';
    toast('已記下 ✓ ' + _ldMoney(amount) + (fx ? `（${_ldFxTxt(fx)}）` : ''));
    document.getElementById('ld-amt').focus();
  } else ov.remove();
  renderLedger();
}
async function _ldBudgetWarn(t){
  if(t.type !== 'out') return;
  const cfg = await _ldCfg(), mk = t.date.slice(0,7), L = await _ldMonth(mk);
  const lim = +(cfg.budget.cats || {})[t.cat] || 0;
  if(lim > 0){
    const used = L.filter(x => x.type === 'out' && x.cat === t.cat).reduce((s,x) => s + x.amount, 0);
    if(used > lim){ toast(`⚠ ${_ldCat(cfg,'out',t.cat).name} 這個月超過預算 ${_ldMoney(used - lim)}`, 4000); return; }
    if(used > lim * .8){ toast(`${_ldCat(cfg,'out',t.cat).name} 預算已用 ${Math.round(used / lim * 100)}%`, 3000); return; }
  }
  const B = cfg.budget.total || 0;
  if(B > 0){
    const used = L.filter(x => x.type === 'out').reduce((s,x) => s + x.amount, 0);
    if(used > B) toast(`⚠ 這個月總支出超過預算 ${_ldMoney(used - B)}`, 4000);
  }
}
async function _ldDelete(date, id){
  if(!await askConfirm('刪除這筆記帳？', '刪掉後無法復原（雲端備份裡的舊版本還在）。', '刪除', '取消', 'danger')) return;
  const L = await _ldMonth(date.slice(0,7)), t = L.find(x => x.id === id);
  if(t && t.kc && await askConfirm('健康那筆也刪掉？', `這筆記帳同時記了 ${t.kc} kcal 到健康。`, '一起刪', '保留')) await _ldKcDel(t);
  await _ldSaveMonth(date.slice(0,7), L.filter(x => x.id !== id));
  dd('settings', 'ld_ph_' + id).catch(() => {});
  document.getElementById('ld-ed')?.remove();
  renderLedger();
}

// ── 餐飲連動健康（v5.1.29）：支出「餐飲」可勾「同時記到健康」，按儲存才記 ──
//   App 連了三星健康（有寫入權限）寫進 Health Connect（clientRecordId yc-food-帳目id），不然加進當天攝取熱量（healthLogs）
//   熱量：同一個名稱上次確認過的（settings ld_kcal_mem）先帶入；🤖 讓 AI 依名稱和明細估；都可以改。帳目記 kc（kcal）、kcH（寫在 Health Connect）
async function _ldKcBox(){
  const ov = document.getElementById('ld-ed'), box = document.getElementById('ld-kc'); if(!ov || !box) return;
  const t = ov._t;
  if(t && t.kc){ box.innerHTML = `<div class="ld-kc">🍽️ 已記到健康 ${t.kc} kcal</div>`; return; }
  if(ov._type !== 'out' || ov._cat !== 'food' || (t && t.sp)){ box.innerHTML = ''; return; }
  if(!box.firstChild){
    let on = true; try{ on = localStorage.getItem('yc_ld_kc') !== '0'; }catch(e){}
    box.innerHTML = `<div class="ld-kc"><label><input type="checkbox" id="ld-kc-on"${on ? ' checked' : ''} onchange="_ldKcBox()"> 🍽️ 同時記到健康</label>
      <span id="ld-kc-w"><input id="ld-kc-v" class="plan-ed-input" type="number" inputmode="numeric" min="1" placeholder="熱量" oninput="document.getElementById('ld-ed')._kcAuto=false"> kcal
      <button type="button" class="spl-link-btn" id="ld-kc-ai" hidden onclick="_ldKcAi()">🤖 估算</button></span></div><div class="ld-hint" id="ld-kc-h"></div>`;
    if(typeof aiHasKey === 'function' && await aiHasKey()) document.getElementById('ld-kc-ai')?.removeAttribute('hidden');
  }
  const cb = document.getElementById('ld-kc-on'), v = document.getElementById('ld-kc-v'); if(!cb) return;   // 等待中換了分類，框已清掉
  const on = cb.checked; document.getElementById('ld-kc-w').hidden = !on;
  const k = (await getSetting('ld_kcal_mem', {}) || {})[document.getElementById('ld-note')?.value.trim()];
  if(on && k && v.isConnected && (!v.value || ov._kcAuto)){ v.value = k; ov._kcAuto = true; document.getElementById('ld-kc-h').textContent = '帶入這個名稱上次確認過的熱量'; }
}
async function _ldKcAi(){
  const note = document.getElementById('ld-note').value.trim(), memo = (document.getElementById('ld-memo')?.value || '').trim();
  const b = document.getElementById('ld-kc-ai'), h = document.getElementById('ld-kc-h');
  if(!note && !memo){ toast('先填備註或明細，例如：雞腿便當'); return; }
  b.disabled = true; h.textContent = '估算中…';
  try{
    const r = await aiCall([{ text:'估算這一餐的總熱量（大卡）。依台灣常見份量；有明細就逐項估再加總，數量要乘進去；飲料照常見杯型和甜度；看不出份量用一般一人份；不是食物的品項（袋子、折扣）不算。' +
      '\n名稱：' + (note || '（沒填）') + (memo ? '\n明細：\n' + memo : '') + '\nbasis：一行簡短寫各項估多少，例如「雞腿便當 750＋紅茶 150」。' }],
      { type:'OBJECT', properties:{ kcal:{ type:'NUMBER' }, basis:{ type:'STRING' } }, required:['kcal', 'basis'] });
    const k = Math.round(+r.kcal);
    if(!(k > 0 && k < 10000)) throw new Error('估不出來，請自己填');
    document.getElementById('ld-kc-v').value = k; document.getElementById('ld-ed')._kcAuto = false;
    h.textContent = '🤖 ' + String(r.basis || '').slice(0, 120) + '（估算，可以改）';
  }catch(e){ h.textContent = ''; toast(e.message || String(e)); }
  b.disabled = false;
}
// 儲存時呼叫：沒勾回 0；勾了沒填熱量回 false（不存）；記好了在 t 補 kc
async function _ldKcPut(t){
  const on = document.getElementById('ld-kc-on');
  if(!on || t.kc || t.type !== 'out' || t.cat !== 'food') return 0;
  try{ localStorage.setItem('yc_ld_kc', on.checked ? '1' : '0'); }catch(e){}
  if(!on.checked) return 0;
  const kcal = Math.round(+document.getElementById('ld-kc-v').value);
  if(!(kcal > 0)){ toast('請填熱量，或取消勾選「同時記到健康」'); return false; }
  try{
    const H = typeof _fitHC === 'function' && _fitHC();
    if(H && _fitHcState.status == null) await _fitHcStatus();
    // App 連了三星健康卻沒寫入權限：健康頁顯示三星健康的數字，加在本機會看不到
    if(H && _fitHcState.read && !_fitHcState.write) throw new Error('三星健康沒有寫入權限，請到健康頁按「權限設定」開啟');
    if(H && _fitHcState.write){
      const n = new Date(), hr = n.getHours(), at = t.date === today() ? n.getTime() : new Date(t.date + 'T' + _fitHm(n.getTime())).getTime();
      const m = /早/.test(t.note) ? 1 : /午餐|中餐/.test(t.note) ? 2 : /晚餐/.test(t.note) ? 3 : hr < 10 ? 1 : hr < 15 ? 2 : hr < 21 ? 3 : 4;
      await H.addFood({ kcal, name:t.note, meal:m, atMs:at, cid:'yc-food-' + t.id }); t.kcH = 1;
    } else { const d = await _getFitData(t.date); d.intake = (+d.intake || 0) + kcal; d.updatedAt = Date.now(); await dp('healthLogs', d); }
    t.kc = kcal;
    if(t.note){ const mem = await getSetting('ld_kcal_mem', {}) || {}; delete mem[t.note]; mem[t.note] = kcal;
      const ks = Object.keys(mem); ks.slice(0, Math.max(0, ks.length - 300)).forEach(k => delete mem[k]); await setSetting('ld_kcal_mem', mem); }
  }catch(e){ toast('健康沒記到：' + (e.message || e), 4000); }
  return kcal;
}
async function _ldKcDel(t){
  try{
    if(t.kcH){ const H = _fitHC(); if(!H) throw new Error('要在 App 裡才刪得到三星健康的紀錄'); await H.remove({ kind:'food', id:'', cid:'yc-food-' + t.id }); }
    else { const d = await _getFitData(t.date); d.intake = Math.max(0, (+d.intake || 0) - t.kc); d.updatedAt = Date.now(); await dp('healthLogs', d); }
  }catch(e){ toast('健康那筆沒刪到：' + (e.message || e), 4000); }
}

// ── 統計：分類圓餅圖、排行、近 6 個月 ──────────────────────────
let _ldCharts = [];
async function ledgerStats(type){
  type = type || 'out';
  const cfg = await _ldCfg(), mk = _LD.month || _ldMk();
  const L = await _ldMonth(mk);
  const byCat = {};
  L.filter(t => t.type === type).forEach(t => { byCat[t.cat] = (byCat[t.cat] || 0) + t.amount; });
  const total = Object.values(byCat).reduce((s,v) => s + v, 0);
  const rows = Object.entries(byCat).sort((a,b) => b[1] - a[1]);
  const pal = ['#6ea8fe','#4caf7d','#e0a020','#c87de0','#e05c8a','#3fb8c4','#f08c4a','#8f9bb3','#b5d56a','#d4a5ff','#ff8a80','#80cbc4'];
  const months = []; for(let i = 5; i >= 0; i--) months.push(_ldShift(mk, -i));
  const ms = await Promise.all(months.map(_ldMonth));
  const mOut = ms.map(l => l.filter(t => t.type === 'out').reduce((s,t) => s + t.amount, 0));
  const mIn = ms.map(l => l.filter(t => t.type === 'in').reduce((s,t) => s + t.amount, 0));
  const [y, m] = mk.split('-').map(Number);
  _ldSheet('ld-st', `${y} 年 ${m} 月統計`, `
    <div class="ld-seg">${[['out','支出'],['in','收入']].map(([v,n]) => `<button class="${type===v?'on':''}" onclick="ledgerStats('${v}')">${n}</button>`).join('')}</div>
    ${total ? `<div class="ld-pie"><canvas id="ld-pie"></canvas><div class="ld-pie-c"><small>${type==='out'?'支出':'收入'}</small><b>${_ldMoney(total)}</b></div></div>
    <div class="ld-rank">${rows.map(([cid, v], i) => {
      const c = _ldCat(cfg, type, cid), lim = type === 'out' ? +(cfg.budget.cats || {})[cid] || 0 : 0;
      const n = L.filter(t => t.type === type && t.cat === cid).length;
      return `<div class="ld-rk" onclick="ledgerSearchCat('${cid}')"><span class="ld-ic" style="background:${pal[i % pal.length]}33">${c.icon}</span>
        <span class="ld-rk-m"><span><b>${esc(c.name)}</b><small>${n} 筆 · ${Math.round(v / total * 100)}%</small></span>
        <span class="ld-rk-bar"><i style="width:${v / rows[0][1] * 100}%;background:${pal[i % pal.length]}"></i></span>
        ${lim ? `<small class="${v > lim ? 'over' : ''}">預算 ${_ldMoney(lim)}，${v > lim ? '超支 ' + _ldMoney(v - lim) : '剩 ' + _ldMoney(lim - v)}</small>` : ''}</span>
        <span class="ld-amt">${_ldMoney(v)}</span></div>`; }).join('')}</div>`
      : '<div class="plan-wk-none">這個月沒有' + (type==='out'?'支出':'收入') + '</div>'}
    <div class="gc-h">近 6 個月</div>
    <div class="ld-bars"><canvas id="ld-bar"></canvas></div>
    <div class="gc-dim">平均每月支出 ${_ldMoney(Math.round(mOut.reduce((s,v)=>s+v,0) / 6))}，收入 ${_ldMoney(Math.round(mIn.reduce((s,v)=>s+v,0) / 6))}</div>
    <div id="ai-sum"></div>`, true);
  if(typeof _aiSumBtn === 'function') _aiSumBtn();
  _ldCharts.forEach(c => { try{ c.destroy(); }catch(e){} }); _ldCharts = [];
  if(typeof Chart === 'undefined') return;
  const tc = getComputedStyle(document.body).getPropertyValue('--t2') || '#999';
  if(total) _ldCharts.push(new Chart(document.getElementById('ld-pie'), { type:'doughnut',
    data:{ labels:rows.map(([c]) => _ldCat(cfg, type, c).name), datasets:[{ data:rows.map(r => r[1]), backgroundColor:rows.map((_, i) => pal[i % pal.length]), borderWidth:0 }] },
    options:{ cutout:'68%', plugins:{ legend:{ display:false }, tooltip:{ callbacks:{ label:x => x.label + ' ' + _ldMoney(x.raw) } } }, maintainAspectRatio:false } }));
  _ldCharts.push(new Chart(document.getElementById('ld-bar'), { type:'bar',
    data:{ labels:months.map(x => +x.slice(5) + '月'), datasets:[{ label:'支出', data:mOut, backgroundColor:'#e05c8a' }, { label:'收入', data:mIn, backgroundColor:'#4caf7d' }] },
    options:{ maintainAspectRatio:false, plugins:{ legend:{ labels:{ color:tc } } }, scales:{ x:{ ticks:{ color:tc }, grid:{ display:false } }, y:{ ticks:{ color:tc }, grid:{ color:'rgba(128,128,128,.15)' } } } } }));
}
function ledgerSearchCat(cid){
  document.getElementById('ld-st')?.remove();
  if(typeof plannerSearch === 'function') plannerSearch({ src:'ledger', cat:cid, ym:_LD.month || _ldMk() });
}

// ── 預算 ───────────────────────────────────────────────────
async function ledgerBudget(){
  const cfg = await _ldCfg(), b = cfg.budget;
  _ldSheet('ld-bg', '每月預算', `
    <label class="ld-lbl">每月總支出預算（0＝不設）</label>
    <input class="plan-ed-input" id="ld-bg-total" inputmode="decimal" value="${b.total || ''}" placeholder="例如 15000">
    <div class="gc-h">分類預算（可以只設幾個）</div>
    ${cfg.cats.out.filter(c => !c.hidden).map(c => `<div class="ld-bg-row"><span>${c.icon} ${esc(c.name)}</span>
      <input class="plan-ed-input" inputmode="decimal" data-c="${c.id}" value="${(b.cats || {})[c.id] || ''}" placeholder="不設"></div>`).join('')}
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_ldBudgetSave()">儲存</button></div>`);
}
async function _ldBudgetSave(){
  const cfg = await _ldCfg();
  const tv = _ldEval(document.getElementById('ld-bg-total').value);
  cfg.budget = { total: tv > 0 ? tv : 0, cats:{} };
  document.querySelectorAll('#ld-bg [data-c]').forEach(i => { const v = _ldEval(i.value); if(v > 0) cfg.budget.cats[i.dataset.c] = v; });
  await _ldSaveCfg();
  document.getElementById('ld-bg')?.remove();
  toast('預算已儲存'); renderLedger();
}

// ── 固定收支（房租、薪水、訂閱…每月自動記）─────────────────────
async function ledgerRecur(){
  const cfg = await _ldCfg();
  _ldSheet('ld-rc', '固定收支', `
    <div class="gc-dim">每個月到了那一天自動記一筆（沒開 App 的話，下次打開補上；31 號遇到小月記在月底）。</div>
    ${cfg.recur.length ? cfg.recur.map(r => {
      const c = r.type === 'tr' ? { icon:'⇄', name:'轉帳' } : _ldCat(cfg, r.type, r.cat);
      return `<div class="ld-row"><span class="ld-ic">${c.icon}</span><span class="ld-tx"><b>${esc(r.note || c.name)}</b><small>每月 ${r.day} 號 · ${esc(_ldAcc(cfg, r.acc).name)}${r.last ? ' · 已記到 ' + r.last : ''}</small></span>
        <span class="ld-amt ${r.type}">${r.type==='out'?'−':r.type==='in'?'+':''}${_ldMoney(r.amount)}</span>
        <button class="ld-x" onclick="_ldRecurDel('${r.id}')" aria-label="刪除">✕</button></div>`; }).join('') : '<div class="plan-wk-none">還沒有固定收支</div>'}
    <div class="gc-h">新增</div>
    <div class="ld-seg" id="ld-rc-type">${[['out','支出'],['in','收入']].map(([v,n],i) => `<button class="${i?'':'on'}" data-v="${v}" onclick="document.querySelectorAll('#ld-rc-type button').forEach(b=>b.classList.toggle('on',b===this));_ldRcCats()">${n}</button>`).join('')}</div>
    <div class="ld-row2">
      <label><span>金額</span><input id="ld-rc-amt" inputmode="decimal" placeholder="例如 8000"></label>
      <label><span>每月幾號</span><input id="ld-rc-day" type="number" min="1" max="31" value="${+today().slice(8)}"></label>
    </div>
    <div class="ld-row2">
      <label><span>分類</span><select id="ld-rc-cat"></select></label>
      <label><span>帳戶</span><select id="ld-rc-acc">${cfg.accs.filter(a=>!a.hidden).map(a => `<option value="${a.id}">${a.icon} ${esc(a.name)}</option>`).join('')}</select></label>
    </div>
    <label class="ld-lbl">名稱</label><input class="plan-ed-input" id="ld-rc-note" placeholder="例如：房租、手機月租、Netflix" maxlength="40">
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_ldRecurAdd()">新增固定收支</button></div>`);
  _ldRcCats();
}
async function _ldRcCats(){
  const cfg = await _ldCfg(), t = document.querySelector('#ld-rc-type .on')?.dataset.v || 'out';
  const s = document.getElementById('ld-rc-cat'); if(!s) return;
  s.innerHTML = cfg.cats[t].filter(c => !c.hidden).map(c => `<option value="${c.id}">${c.icon} ${esc(c.name)}</option>`).join('');
}
async function _ldRecurAdd(){
  const cfg = await _ldCfg();
  const type = document.querySelector('#ld-rc-type .on')?.dataset.v || 'out';
  const amount = _ldEval(document.getElementById('ld-rc-amt').value), day = Math.min(31, Math.max(1, parseInt(document.getElementById('ld-rc-day').value) || 1));
  if(!(amount > 0)){ toast('請輸入金額'); return; }
  const cm = _ldMk();
  // 這個月的那天已經過了：從下個月開始（不補記這個月）
  const start = +today().slice(8) > day ? _ldShift(cm, 1) : cm;
  cfg.recur.push({ id:'r' + Date.now(), type, amount, day, cat:document.getElementById('ld-rc-cat').value, acc:document.getElementById('ld-rc-acc').value,
    note:document.getElementById('ld-rc-note').value.trim(), start, last:'' });
  await _ldSaveCfg();
  toast(start !== cm ? '已新增，從下個月 ' + day + ' 號開始記' : +today().slice(8) === day ? '已新增，今天就記一筆' : '已新增，這個月 ' + day + ' 號開始記');
  await renderLedger(); ledgerRecur();
}
async function _ldRecurDel(id){
  if(!await askConfirm('刪除這個固定收支？', '以後不會再自動記；已經記下的那些筆不會刪。', '刪除', '取消', 'danger')) return;
  const cfg = await _ldCfg(); cfg.recur = cfg.recur.filter(r => r.id !== id); await _ldSaveCfg(); ledgerRecur();
}

// ── 帳戶與餘額 ─────────────────────────────────────────────
async function ledgerAccounts(){
  const cfg = await _ldCfg(), all = await _ldAllTx();
  const bal = {}; cfg.accs.forEach(a => bal[a.id] = +a.init || 0);
  all.forEach(t => {
    if(t.type === 'out') bal[t.acc] = (bal[t.acc] || 0) - t.amount;
    else if(t.type === 'in') bal[t.acc] = (bal[t.acc] || 0) + t.amount;
    else { bal[t.acc] = (bal[t.acc] || 0) - t.amount; bal[t.acc2] = (bal[t.acc2] || 0) + t.amount; }
  });
  const vis = cfg.accs.filter(a => !a.hidden);
  const tot = vis.reduce((s,a) => s + (bal[a.id] || 0), 0);
  _ldSheet('ld-ac', '帳戶', `
    <div class="ld-sum one"><div><small>全部帳戶合計</small><b>${_ldMoney(tot)}</b></div></div>
    ${vis.map(a => `<div class="ld-ac">
      <span class="ld-ic">${a.icon}</span>
      <span class="ld-tx"><input class="ld-ac-n" data-a="${a.id}" data-f="name" value="${esc(a.name)}" maxlength="16"><small>${a.id === 'split' ? '分帳的應收應付：正的＝別人欠我，負的＝我欠別人' : `起始金額 <input class="ld-ac-i" data-a="${a.id}" data-f="init" inputmode="decimal" value="${a.init || 0}">`}</small>${a.icon === '💳' || a.bill ? _ldCardHtml(a, all) : ''}</span>
      <span class="ld-amt ${(bal[a.id]||0) < 0 ? 'out' : ''}">${_ldMoney(bal[a.id] || 0)}</span>
      <button class="ld-x" onclick="_ldAccHide('${a.id}')" aria-label="移除">✕</button></div>`).join('')}
    <div class="plan-ed-actions"><button class="plan-ed-del" onclick="_ldAccAdd()">＋ 新增帳戶</button><button class="plan-ed-save" onclick="_ldAccSave()">儲存</button></div>
    <div class="gc-dim">餘額＝起始金額＋收入−支出±轉帳（全部月份）。信用卡可以把起始金額設成負的欠款。</div>`);
}
// v4.89 信用卡：填結帳日（和繳款日）→ 上期帳單金額、繳款期限、本期已刷（只算記在這張卡的支出）
function _ldCardHtml(a, all){
  const inp = (f, ph) => `<input class="ld-ac-i ld-ac-d" data-a="${a.id}" data-f="${f}" inputmode="numeric" placeholder="${ph}" value="${a[f] || ''}">`;
  let info = '';
  if(a.bill){
    const cl = (y, m) => ymd(new Date(y, m, Math.min(a.bill, new Date(y, m + 1, 0).getDate())));
    const n = new Date(), y = n.getFullYear(), mo = n.getMonth();
    const off = today() > cl(y, mo) ? 0 : -1, last = cl(y, mo + off), prev = cl(y, mo + off - 1), next = cl(y, mo + off + 1);
    const sum = (a1, b) => all.filter(t => t.type === 'out' && t.acc === a.id && t.date > a1 && t.date <= b).reduce((s, t) => s + t.amount, 0);
    const md = s => +s.slice(5, 7) + '/' + +s.slice(8);
    let due = '';
    if(a.pay){ const [ly, lm] = last.split('-').map(Number); let d = new Date(ly, lm - 1, Math.min(a.pay, new Date(ly, lm, 0).getDate())); if(ymd(d) <= last) d = new Date(ly, lm, Math.min(a.pay, new Date(ly, lm + 1, 0).getDate())); due = `，${md(ymd(d))} 前繳`; }
    info = `<small class="ld-card">上期（${md(last)} 結帳）${_ldMoney(sum(prev, last))}${due}・本期已刷 ${_ldMoney(sum(last, today()))}（${md(next)} 結帳）</small>`;
  }
  return `<small>結帳日 ${inp('bill', '日')} 繳款日 ${inp('pay', '日')}</small>${info}`;
}
async function _ldAccSave(silent){
  const cfg = await _ldCfg();
  document.querySelectorAll('#ld-ac [data-a]').forEach(i => {
    const a = cfg.accs.find(x => x.id === i.dataset.a); if(!a) return;
    if(i.dataset.f === 'name'){ if(i.value.trim()) a.name = i.value.trim(); }
    else if(i.dataset.f === 'bill' || i.dataset.f === 'pay'){ const v = parseInt(i.value, 10); if(v >= 1 && v <= 31) a[i.dataset.f] = v; else delete a[i.dataset.f]; }
    else { const v = _ldEval(i.value); a.init = isNaN(v) ? (i.value.trim() === '' ? 0 : a.init) : v; }
  });
  await _ldSaveCfg();
  if(!silent){ document.getElementById('ld-ac')?.remove(); toast('帳戶已儲存'); renderLedger(); }
}
async function _ldAccAdd(){
  await _ldAccSave(true);
  const cfg = await _ldCfg();
  cfg.accs.push({ id:'a' + Date.now(), name:'新帳戶', icon:'👛', init:0 });
  await _ldSaveCfg(); ledgerAccounts();
}
async function _ldAccHide(id){
  if(!await askConfirm('移除這個帳戶？', '以前記在這個帳戶的帳不會刪，只是以後不能再選。', '移除', '取消')) return;
  await _ldAccSave(true);
  const cfg = await _ldCfg(), a = cfg.accs.find(x => x.id === id); if(a) a.hidden = true;
  await _ldSaveCfg(); ledgerAccounts();
}

// ── 分類管理 ───────────────────────────────────────────────
async function ledgerCats(type){
  type = type || 'out';
  const cfg = await _ldCfg();
  _ldSheet('ld-ct', '分類', `
    <div class="ld-seg">${[['out','支出'],['in','收入']].map(([v,n]) => `<button class="${type===v?'on':''}" onclick="_ldCatSave(true).then(()=>ledgerCats('${v}'))">${n}</button>`).join('')}</div>
    <div id="ld-ct-list" data-t="${type}">${cfg.cats[type].filter(c => !c.hidden).map(c => `<div class="ld-ct">
      <input class="ld-ct-i" data-c="${c.id}" data-f="icon" value="${esc(c.icon)}" maxlength="4">
      <input class="plan-ed-input" data-c="${c.id}" data-f="name" value="${esc(c.name)}" maxlength="12">
      <button class="ld-x" onclick="_ldCatHide('${type}','${c.id}')" aria-label="移除">✕</button></div>`).join('')}</div>
    <div class="plan-ed-actions"><button class="plan-ed-del" onclick="_ldCatAdd('${type}')">＋ 新增分類</button><button class="plan-ed-save" onclick="_ldCatSave()">儲存</button></div>
    <div class="gc-dim">圖示可以換成任何 emoji。移除的分類，以前的帳照樣顯示。</div>`);
}
async function _ldCatSave(silent){
  const cfg = await _ldCfg(), box = document.getElementById('ld-ct-list'); if(!box) return;
  const t = box.dataset.t;
  box.querySelectorAll('[data-c]').forEach(i => {
    const c = cfg.cats[t].find(x => x.id === i.dataset.c); if(!c || !i.value.trim()) return;
    c[i.dataset.f] = i.value.trim();
  });
  await _ldSaveCfg();
  if(!silent){ document.getElementById('ld-ct')?.remove(); toast('分類已儲存'); renderLedger(); }
}
async function _ldCatAdd(t){ await _ldCatSave(true); const cfg = await _ldCfg(); cfg.cats[t].push({ id:'c' + Date.now(), name:'新分類', icon:'🏷️' }); await _ldSaveCfg(); ledgerCats(t); }
async function _ldCatHide(t, id){ await _ldCatSave(true); const cfg = await _ldCfg(), c = cfg.cats[t].find(x => x.id === id); if(c) c.hidden = true; await _ldSaveCfg(); ledgerCats(t); }

// ── 匯出 CSV（Excel 可直接開）────────────────────────────────
async function ledgerExport(){
  const cfg = await _ldCfg(), all = (await _ldAllTx()).sort((a,b) => a.date.localeCompare(b.date) || (a.at||0) - (b.at||0));
  if(!all.length){ toast('還沒有記帳資料'); return; }
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const evName = id => { const e = id && typeof _evGet === 'function' ? _evGet(cfg, id) : null; return e ? e.name : ''; };
  const rows = [['日期','類型','金額','分類','帳戶','轉入帳戶','備註','活動','外幣','明細']].concat(all.map(t => [t.date, t.type === 'out' ? '支出' : t.type === 'in' ? '收入' : '轉帳', t.amount,
    t.type === 'tr' ? '' : _ldCat(cfg, t.type, t.cat).name, _ldAcc(cfg, t.acc).name, t.type === 'tr' ? _ldAcc(cfg, t.acc2).name : '', t.note || '', evName(t.ev), t.fx ? `${t.fx.c} ${t.fx.a} @${t.fx.r}` : '', t.memo || '']));
  dl('﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), '記帳_' + today() + '.csv', 'text/csv');
  toast('已匯出 ' + all.length + ' 筆');
}
