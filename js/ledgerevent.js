// ════════════════════════════════════════════════════════════
// 【記帳 › 活動】（v4.83）把帳歸到一個活動：出國、旅行、婚禮、搬家、生日聚會…，一眼看這次總共花多少
//   參考 Cashew（Objectives／旅行模式）、Money Manager（事件）、MoneyWiz（標籤）：
//   ① 活動有日期範圍和預算；「進行中自動歸入」開著時，這段期間新記的帳（手動、通知記帳）會自動標上，可以改
//   ② 活動總覽：總花費、預算剩多少、每天平均、分類比例、全部帳目（跨月份）
//   ③ 整理舊帳：日期範圍＋關鍵字挑出來，一次勾選歸進去
//   ④ 記帳首頁：進行中的活動、這個月有哪些活動各花多少，點一下看總覽
//   ⑤ 分帳群組連到活動（v5.0：建立群組時選、同名一起改名、總覽列出分帳）；🔍 搜尋打活動名稱也找得到
// 資料：ledger_cfg.events = [{ id, name, icon, from, to, budget, auto, done, at }]；帳目 tx.ev = 活動 id（一筆最多一個活動）
// ════════════════════════════════════════════════════════════
const _EV_ICONS = ['✈️','🏖️','🗾','🏕️','🎉','🎂','💍','🎓','🏠','🚗','🎄','🛍️','🎁','🏥','👶','📦'];
const _EV = { view:null };

function _evList(cfg){ return (cfg.events = cfg.events || []); }
function _evGet(cfg, id){ return _evList(cfg).find(e => e.id === id); }
const _evIn = (e, d) => !!e.from && e.from <= d && (!e.to || d <= e.to);
// 這天自動歸入哪個活動（進行中、開了自動歸入；好幾個重疊就用最新建的）
function _evAuto(cfg, date){
  return _evList(cfg).filter(e => e.auto && !e.done && _evIn(e, date)).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
}
function _evRange(e){
  if(!e.from) return '沒有設日期';
  const f = d => +d.slice(5, 7) + '/' + +d.slice(8);
  const y = e.from.slice(0, 4) !== today().slice(0, 4) ? e.from.slice(0, 4) + '/' : '';
  return y + f(e.from) + (e.to ? (e.to !== e.from ? ' – ' + f(e.to) : '') : ' 起');
}
function _evDays(e, L){
  let a = e.from, b = e.to;
  if(!a && L.length){ a = L.reduce((m, t) => t.date < m ? t.date : m, L[0].date); b = L.reduce((m, t) => t.date > m ? t.date : m, L[0].date); }
  if(!a) return 0;
  if(!b || b > today()) b = today() < a ? a : today();
  return Math.max(1, Math.round((_planDate(b) - _planDate(a)) / 86400000) + 1);
}
function _evSum(L){
  const out = L.filter(t => t.type === 'out').reduce((s, t) => s + t.amount, 0), inc = L.filter(t => t.type === 'in').reduce((s, t) => s + t.amount, 0);
  return { out, inc, net:out - inc };
}

// ── 記帳首頁：進行中的活動＋這個月的活動 ──────────────────────
async function _evBar(cfg, monthList){
  const el = document.getElementById('ev-bar'); if(!el) return;
  const evs = _evList(cfg); if(!evs.length){ el.innerHTML = ''; return; }
  const all = await _ldAllTx(), by = {};
  all.forEach(t => { if(t.ev) (by[t.ev] = by[t.ev] || []).push(t); });
  const act = _evAuto(cfg, today());
  let h = '';
  if(act){
    const s = _evSum(by[act.id] || []), B = +act.budget || 0;
    h += `<button class="ev-live" onclick="evView('${act.id}')"><span>${act.icon} <b>${esc(act.name)}</b> 進行中 · 已花 ${_ldMoney(s.net)}${B ? (B >= s.net ? `，預算剩 ${_ldMoney(B - s.net)}` : `，<em>超支 ${_ldMoney(s.net - B)}</em>`) : ''}<small>這段期間新記的帳會自動歸進來</small></span><i>›</i></button>`;
  }
  const inM = {}; monthList.forEach(t => { if(t.ev && _evGet(cfg, t.ev)) (inM[t.ev] = inM[t.ev] || []).push(t); });
  const ids = Object.keys(inM).filter(id => !act || id !== act.id);
  if(ids.length) h += `<div class="ev-chips"><span>本月活動</span>${ids.map(id => { const e = _evGet(cfg, id); return `<button onclick="evView('${id}')">${e.icon} ${esc(e.name)} <b>${_ldMoney(_evSum(inM[id]).net)}</b></button>`; }).join('')}</div>`;
  el.innerHTML = h;
  if(_EV.view && document.getElementById('ev-vw')) evView(_EV.view);   // 總覽開著（剛改了帳）：跟著更新
}

// ── 活動清單 ───────────────────────────────────────────────
async function ledgerEvents(){
  const cfg = await _ldCfg(), all = await _ldAllTx(), by = {};
  all.forEach(t => { if(t.ev) (by[t.ev] = by[t.ev] || []).push(t); });
  const evs = _evList(cfg).slice().sort((a, b) => (!!a.done - !!b.done) || (b.from || '').localeCompare(a.from || '') || (b.at || 0) - (a.at || 0));
  const row = e => { const L = by[e.id] || [], s = _evSum(L), B = +e.budget || 0, live = e.auto && !e.done && _evIn(e, today());
    return `<div class="ld-row" onclick="evView('${e.id}')"><span class="ld-ic">${e.icon}</span>
      <span class="ld-tx"><b>${esc(e.name)}${live ? ' <small class="ev-on">進行中</small>' : ''}</b><small>${_evRange(e)} · ${L.length} 筆${B ? ' · 預算 ' + _ldMoney(B) : ''}</small>
      ${B ? `<span class="ld-bud-bar ev-mini${s.net > B ? ' over' : ''}"><i style="width:${Math.min(100, s.net / B * 100)}%"></i></span>` : ''}</span>
      <span class="ld-amt out">${_ldMoney(s.net)}</span></div>`; };
  const on = evs.filter(e => !e.done), off = evs.filter(e => e.done);
  _ldSheet('ev-ls', '🏷️ 活動', `
    <div class="gc-dim">把出國、旅行、婚禮、搬家這類花費歸成一組，看這次總共花多少。設了日期就能「進行中自動歸入」：那段期間新記的帳自動標上。</div>
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="evEdit()">＋ 新增活動</button></div>
    ${on.length ? on.map(row).join('') : '<div class="plan-wk-none">還沒有活動</div>'}
    ${off.length ? `<div class="gc-h">已結束</div>${off.map(row).join('')}` : ''}`, true);
}

// ── 新增／編輯活動 ─────────────────────────────────────────
async function evEdit(id, preset){
  const cfg = await _ldCfg(), e = id ? _evGet(cfg, id) : null;
  const d = e || { name:'', icon:'✈️', from:today(), to:'', budget:'', auto:true, ...(preset || {}) };
  const ov = _ldSheet('ev-ed', e ? '編輯活動' : '新增活動', `
    <label class="ld-lbl">名稱</label>
    <input class="plan-ed-input" id="ev-name" value="${esc(d.name)}" placeholder="例如：日本五日遊、婚禮、搬家" maxlength="24">
    <label class="ld-lbl">圖示</label>
    <div class="ev-icons" id="ev-icons">${[...new Set([d.icon, ..._EV_ICONS])].map(i => `<button class="${i === d.icon ? 'on' : ''}" onclick="_evPickIcon(this)">${i}</button>`).join('')}</div>
    <div class="ld-row2">
      <label><span>開始</span><input type="date" id="ev-from" value="${d.from || ''}"></label>
      <label><span>結束（可空白）</span><input type="date" id="ev-to" value="${d.to || ''}"></label>
    </div>
    <label class="ld-lbl">預算（可空白）</label>
    <input class="plan-ed-input" id="ev-bud" inputmode="decimal" value="${d.budget || ''}" placeholder="例如 40000">
    <label class="ev-sw"><input type="checkbox" id="ev-auto"${d.auto ? ' checked' : ''}><span><b>進行中自動歸入</b><small>這段日期新記的帳（包含通知記帳）自動標上這個活動，記的時候可以改。固定收支（房租、月租）不會被歸進來</small></span></label>
    ${e ? `<label class="ev-sw"><input type="checkbox" id="ev-done"${e.done ? ' checked' : ''}><span><b>已結束</b><small>不再出現在記一筆的活動選項，總覽照樣看得到</small></span></label>` : ''}
    <div class="plan-ed-actions">
      ${e ? `<button class="plan-ed-del" onclick="_evDel('${e.id}')">刪除</button>` : ''}
      <button class="plan-ed-save" onclick="_evSave('${e ? e.id : ''}')">${e ? '儲存' : '建立'}</button>
    </div>`);
  ov._icon = d.icon;
  if(!e) setTimeout(() => document.getElementById('ev-name')?.focus(), 80);
}
function _evPickIcon(b){ document.querySelectorAll('#ev-icons button').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('ev-ed')._icon = b.textContent; }
async function _evSave(id){
  const cfg = await _ldCfg(), $ = x => document.getElementById(x);
  const name = $('ev-name').value.trim(); if(!name){ toast('請輸入名稱'); return; }
  const from = $('ev-from').value, to = $('ev-to').value;
  if(from && to && to < from){ toast('結束日期在開始之前'); return; }
  if(!from && to){ toast('有結束日期就要填開始日期'); return; }
  const b = _ldEval($('ev-bud').value), auto = $('ev-auto').checked;
  if(auto && !from){ toast('要自動歸入，請填開始日期'); return; }
  let e = id ? _evGet(cfg, id) : null, isNew = !e, old = e && e.name;
  if(!e){ e = { id:'v' + Date.now().toString(36), at:Date.now() }; _evList(cfg).push(e); }
  Object.assign(e, { name, icon:$('ev-ed')._icon || '🏷️', from, to, budget:b > 0 ? b : 0, auto, done:$('ev-done') ? $('ev-done').checked : false });
  await _ldSaveCfg();
  // 改名：連到這個活動、原本同名的分帳群組一起改（共享中的群組名稱朋友也看得到，不動）
  if(old && old !== name){
    const G = (await _spLoadSafe()).filter(t => t.ev === id && t.name.slice(0, 24) === old && !(t.share && !t.share.gone));
    G.forEach(t => { t.name = name; });
    if(G.length){ await _spSave(); G.forEach(t => typeof _spAuto === 'function' && _spAuto(t.id)); }
  }
  $('ev-ed').remove();
  // 新活動的日期範圍裡已經有帳：問要不要整理進來
  if(isNew && from && !document.getElementById('ld-ed')){
    const n = (await _ldAllTx()).filter(t => t.type !== 'tr' && !t.ev && !t.recur && _evIn(e, t.date)).length;
    if(n){ toast(`已建立。這段日期已經有 ${n} 筆帳，可以勾選要歸進來的`, 3500); renderLedger(); return evBulk(e.id); }
  }
  // 從「記一筆」裡建立的：建好直接選上，回到記一筆
  const ed = document.getElementById('ld-ed');
  if(ed && isNew){ ed._ev = e.id; ed._evTouched = true; _evEdBox(); toast('已建立，這筆會歸到「' + name + '」'); renderLedger(); return; }
  toast(isNew ? '已建立' : '已儲存');
  document.getElementById('ev-ls')?.remove();
  renderLedger(); evView(e.id);
}
async function _evDel(id){
  const cfg = await _ldCfg(), e = _evGet(cfg, id);
  if(!await askConfirm(`刪除活動「${e.name}」？`, '只刪活動本身，裡面的帳都還在（只是不再歸在這個活動）。', '刪除', '取消', 'danger')) return;
  await _evRetag(t => t.ev === id, null);
  cfg.events = _evList(cfg).filter(x => x.id !== id);
  (await _spLoadSafe()).forEach(t => { if(t.ev === id) t.ev = ''; });
  if(_SP_OK()) await _spSave();
  await _ldSaveCfg();
  ['ev-ed', 'ev-vw'].forEach(x => document.getElementById(x)?.remove()); _EV.view = null;
  toast('已刪除'); renderLedger(); ledgerEvents();
}
const _SP_OK = () => typeof _spLoad === 'function' && typeof _spSave === 'function';
async function _spLoadSafe(){ return _SP_OK() ? await _spLoad(true) : []; }
// 改很多筆的活動：match(t) 的帳 ev 改成 ev（null＝拿掉）。回傳改了幾筆
async function _evRetag(match, ev){
  const rows = (await da('settings')).filter(r => /^ledger_\d{4}-\d{2}$/.test(r.key) && Array.isArray(r.value));
  let n = 0;
  for(const r of rows){
    let ch = false;
    const L = r.value.map(t => {
      if(!match(t)) return t;
      const want = typeof ev === 'function' ? ev(t) : ev;
      if((t.ev || null) === (want || null)) return t;
      ch = true; n++;
      const x = { ...t }; if(want) x.ev = want; else delete x.ev; return x;
    });
    if(ch) await _ldSaveMonth(r.key.slice(7), L);
  }
  return n;
}

// ── 活動總覽 ───────────────────────────────────────────────
async function evView(id){
  const cfg = await _ldCfg(), e = _evGet(cfg, id); if(!e) return;
  _EV.view = id;
  document.getElementById('ev-ls')?.remove();
  const A = await _ldAllTx(), P = {}; A.forEach(t => { if(t.sp && t.sp.endsWith(':p')) P[t.sp.slice(0, -2)] = t; });   // 分帳我先付的（轉帳不歸活動）
  const L = A.filter(t => t.ev === id).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
  const s = _evSum(L), B = +e.budget || 0, days = _evDays(e, L);
  const byCat = {}; L.filter(t => t.type === 'out').forEach(t => { byCat[t.cat] = (byCat[t.cat] || 0) + t.amount; });
  const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const byDay = {}; L.forEach(t => (byDay[t.date] = byDay[t.date] || []).push(t));
  const live = e.auto && !e.done && _evIn(e, today());
  const G = (await _spLoadSafe()).filter(g => g.ev === id);
  const html = `
    <div class="gc-dim">${_evRange(e)}${days ? ` · ${days} 天` : ''}${live ? ' · <b class="ev-on">進行中，新記的帳會自動歸進來</b>' : ''}</div>
    <div class="ld-sum">
      <div><small>總花費</small><b class="out">${_ldMoney(s.net)}</b></div>
      <div><small>${B ? (B >= s.net ? '預算剩' : '超支') : '筆數'}</small><b class="${B && B < s.net ? 'out' : ''}">${B ? _ldMoney(Math.abs(B - s.net)) : L.length}</b></div>
      <div><small>每天平均</small><b>${days ? _ldMoney(Math.round(s.net / days)) : '—'}</b></div>
    </div>
    ${B ? `<div class="ld-bud${s.net > B ? ' over' : s.net > B * .8 ? ' warn' : ''}"><div class="ld-bud-t"><span>預算 ${_ldMoney(B)}</span><span>已用 ${Math.round(s.net / B * 100)}%</span></div>
      <div class="ld-bud-bar"><i style="width:${Math.min(100, s.net / B * 100)}%"></i></div></div>` : ''}
    ${s.inc ? `<div class="gc-dim">支出 ${_ldMoney(s.out)} − 收入／退款 ${_ldMoney(s.inc)}＝${_ldMoney(s.net)}</div>` : ''}
    <div class="spl-acts ev-acts">
      <button class="plan-ed-del spl-sec" onclick="ledgerAdd({ ev:'${id}', date:'${live ? today() : (e.from && e.from > today() ? e.from : today())}' })">＋ 記一筆</button>
      <button class="plan-ed-del spl-sec" onclick="evBulk('${id}')">📥 整理舊帳</button>
      <button class="plan-ed-del spl-sec" onclick="evEdit('${id}')">✏️ 編輯</button>
    </div>
    ${G.length ? `<div class="gc-h">分帳</div>${G.map(g => `<div class="ld-row spl-trow" onclick="spTrip('${g.id}','settle')"><span class="ld-ic">🤝</span>
      <span class="ld-tx"><b>${esc(g.name)}</b><small>${g.members.length} 人 · 共 ${_spFmtU(_spCalc(g).spend, g.base)}${g.synced ? '' : ' · 還沒記進記帳，活動總花費沒算到'}</small></span>${_spSt(g, _spCalc(g))}</div>`).join('')}` : ''}
    ${rows.length ? `<div class="gc-h">分類</div>${rows.map(([cid, v]) => { const c = _ldCat(cfg, 'out', cid); return `<div class="spl-bal"><span>${c.icon} ${esc(c.name)}</span>
      <span class="spl-bbar full"><i style="width:${v / rows[0][1] * 100}%"></i></span><b>${_ldMoney(v)} <small>${Math.round(v / s.out * 100)}%</small></b></div>`; }).join('')}` : ''}
    <div class="gc-h">帳目（${L.length} 筆）</div>
    ${Object.keys(byDay).sort().reverse().map(d => { const dt = _planDate(d), dd = byDay[d], o = _evSum(dd).net;
      return `<div class="ld-day"><div class="ld-day-h"><span>${dt.getMonth() + 1}/${dt.getDate()}（${_PLAN_WD[dt.getDay()]}）</span><span>${o ? '<b class="out">' + _ldMoney(o) + '</b>' : ''}</span></div>${dd.map(t => _ldRow(cfg, { ...t, ev:'', _evN:e.name }, t.type === 'out' && t.sp && P[t.sp])).join('')}</div>`; }).join('')
      || '<div class="plan-wk-none">還沒有帳。記帳時選這個活動，或按「📥 整理舊帳」把以前的帳歸進來</div>'}
    ${L.length ? `<div class="plan-ed-actions"><button class="plan-ed-del spl-sec" onclick="_evCsv('${id}')">⬇ 匯出這個活動</button></div>` : ''}`;
  const title = `<button class="spl-back" onclick="_EV.view=null;ledgerEvents()" aria-label="全部活動">‹</button>${e.icon} ${esc(e.name)}`;
  const ex = document.getElementById('ev-vw');
  if(ex && ex._id === id){ const sh = ex.querySelector('.sh'), y = sh ? sh.scrollTop : 0; ex.querySelector('.sht span').innerHTML = title; ex.querySelector('.ld-shb').innerHTML = html; if(sh) sh.scrollTop = y; }
  else _ldSheet('ev-vw', title, html, true)._id = id;
}
async function _evCsv(id){
  const cfg = await _ldCfg(), e = _evGet(cfg, id), q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const L = (await _ldAllTx()).filter(t => t.ev === id).sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0));
  const rows = [['日期','類型','金額','分類','帳戶','備註']].concat(L.map(t => [t.date, t.type === 'out' ? '支出' : '收入', t.amount, _ldCat(cfg, t.type, t.cat).name, _ldAcc(cfg, t.acc).name, t.note || '']));
  dl('﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), '活動_' + e.name.replace(/[\\/:*?"<>|]/g, '_') + '.csv', 'text/csv');
  toast('已匯出 ' + L.length + ' 筆');
}

// ── 整理舊帳：日期範圍＋關鍵字挑出來，勾選歸入 ───────────────────
async function evBulk(id){
  const cfg = await _ldCfg(), e = _evGet(cfg, id); if(!e) return;
  const mk = _ldMk();
  const ov = _ldSheet('ev-bk', `📥 歸進「${esc(e.name)}」`, `
    <div class="ld-row2">
      <label><span>從</span><input type="date" id="ev-bk-f" value="${e.from || mk + '-01'}" onchange="_evBulkList()"></label>
      <label><span>到</span><input type="date" id="ev-bk-t" value="${e.to || today()}" onchange="_evBulkList()"></label>
    </div>
    <input class="plan-ed-input" id="ev-bk-q" placeholder="關鍵字（備註、分類、帳戶，可空白），例如 日本、JCB" oninput="_evBulkList()">
    <label class="ev-sw sm"><input type="checkbox" id="ev-bk-o" onchange="_evBulkList()"><span>也列出已經歸到別的活動的帳</span></label>
    <div class="ev-bk-h"><span id="ev-bk-n"></span><button onclick="_evBulkAll(1)">全選</button><button onclick="_evBulkAll(0)">全不選</button></div>
    <div id="ev-bk-list"></div>
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_evBulkSave()">儲存</button></div>`, true);
  ov._id = id; ov._pick = {};
  await _evBulkList();
}
async function _evBulkList(){
  const ov = document.getElementById('ev-bk'); if(!ov) return;
  const cfg = await _ldCfg(), id = ov._id, $ = x => document.getElementById(x);
  const f = $('ev-bk-f').value, to = $('ev-bk-t').value, toks = $('ev-bk-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean), other = $('ev-bk-o').checked;
  const L = (await _ldAllTx()).filter(t => t.type !== 'tr' && (!f || t.date >= f) && (!to || t.date <= to) && (other || !t.ev || t.ev === id))
    .filter(t => { if(!toks.length) return true; const s = (_ldCat(cfg, t.type, t.cat).name + ' ' + (t.note || '') + ' ' + _ldAcc(cfg, t.acc).name + ' ' + t.amount).toLowerCase(); return toks.every(k => s.includes(k)); })
    .sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
  ov._list = L;
  // 預設勾：已經在這個活動的；還沒歸類、不是固定收支的支出
  L.forEach(t => { if(!(t.id in ov._pick)) ov._pick[t.id] = t.ev === id || (!t.ev && !t.recur && t.type === 'out'); });
  $('ev-bk-list').innerHTML = L.map(t => { const c = _ldCat(cfg, t.type, t.cat), oe = t.ev && t.ev !== id ? _evGet(cfg, t.ev) : null;
    return `<label class="ev-bk-r"><input type="checkbox" data-t="${t.id}"${ov._pick[t.id] ? ' checked' : ''} onchange="_evBulkTick(this)">
      <span class="ld-ic">${c.icon}</span><span class="ld-tx"><b>${esc(t.note || c.name)}</b><small>${t.date.slice(5).replace('-', '/')} · ${esc(c.name)} · ${esc(_ldAcc(cfg, t.acc).name)}${t.recur ? ' · 🔁固定' : ''}${oe ? ` · 在「${esc(oe.name)}」` : ''}</small></span>
      <span class="ld-amt ${t.type}">${t.type === 'out' ? '−' : '+'}${_ldMoney(t.amount)}</span></label>`; }).join('') || '<div class="plan-wk-none">這段日期沒有符合的帳</div>';
  _evBulkN();
}
function _evBulkTick(i){ document.getElementById('ev-bk')._pick[i.dataset.t] = i.checked; _evBulkN(); }
function _evBulkAll(v){ const ov = document.getElementById('ev-bk'); ov.querySelectorAll('[data-t]').forEach(i => { i.checked = !!v; ov._pick[i.dataset.t] = !!v; }); _evBulkN(); }
function _evBulkN(){
  const ov = document.getElementById('ev-bk'), sel = (ov._list || []).filter(t => ov._pick[t.id]);
  document.getElementById('ev-bk-n').textContent = `勾了 ${sel.length} 筆，${_ldMoney(_evSum(sel).net)}`;
}
async function _evBulkSave(){
  const ov = document.getElementById('ev-bk'); if(!ov) return;
  const id = ov._id, shown = new Set((ov._list || []).map(t => t.id)), pick = ov._pick;
  // 只動畫面上列出來的：勾了→歸入；原本在這個活動、取消勾→拿掉
  const n = await _evRetag(t => shown.has(t.id) && (pick[t.id] || t.ev === id), t => pick[t.id] ? id : null);
  ov.remove(); toast(n ? `已更新 ${n} 筆` : '沒有變動');
  renderLedger(); evView(id);
}

// ── 記一筆的活動選項 ─────────────────────────────────────────
async function _evEdBox(){
  const ov = document.getElementById('ld-ed'), box = document.getElementById('ld-evbox'); if(!ov || !box) return;
  const cfg = await _ldCfg();
  if(ov._type === 'tr'){ box.innerHTML = ''; return; }
  const d = document.getElementById('ld-date')?.value || today();
  const evs = _evList(cfg).filter(e => !e.done || e.id === ov._ev).sort((a, b) => (_evIn(b, d) - _evIn(a, d)) || (b.at || 0) - (a.at || 0));
  if(!evs.length){ box.innerHTML = ''; return; }   // 沒有活動就不佔位置（要建立到「🏷️ 活動」）
  box.innerHTML = `<div class="ev-pick"><span>活動</span><button class="${!ov._ev ? 'on' : ''}" onclick="_evEdPick('')">無</button>${evs.map(e => `<button class="${ov._ev === e.id ? 'on' : ''}" onclick="_evEdPick('${e.id}')">${e.icon} ${esc(e.name)}</button>`).join('')}</div>`;
}
function _evEdPick(id){ const ov = document.getElementById('ld-ed'); ov._ev = id; ov._evTouched = true; _evEdBox(); }
// 新的一筆改了日期：還沒手動選過活動，就照新日期重新自動挑
async function _evEdDate(){
  const ov = document.getElementById('ld-ed'); if(!ov || ov._t || ov._evTouched) return;
  const cfg = await _ldCfg(), a = _evAuto(cfg, document.getElementById('ld-date').value || today());
  ov._ev = a ? a.id : ''; _evEdBox();
}
