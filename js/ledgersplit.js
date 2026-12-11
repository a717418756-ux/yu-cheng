// ════════════════════════════════════════════════════════════
// 【記帳 › 分帳】（v4.82）旅遊、聚餐、室友一起花錢，算誰該還誰多少
//   參考 Splitwise、Tricount、Splid 與開源的 Spliit、SplitPro、IHateMoney：
//   群組＋成員、誰付的（可以好幾個人一起付）、平分／按份數／指定金額、外幣（每筆記匯率）、
//   每人結餘、「最少次數」還款建議、記一筆還款、分類與每人統計、複製結算文字、匯出 CSV，
//   另外可以把「我分攤的部分」記進自己的記帳（重按會更新，不會重複）
// 資料存 settings（跟著雲端備份走）：
//   split_trips = [{ id, name, base, me, members:[{id,name}], rates:{JPY:0.21}, lastCur, exps:[…], at, synced }]
//   exps：支出 { id, kind:'exp', date, title, cat, amount, cur, rate, payer | payers:{成員:金額}, mode:'eq'|'share'|'amt', parts:{成員:值}, at }
//         還款 { id, kind:'pay', date, title, amount, cur(=base), from, to, at }
//   算錢一律換成結算幣別的「最小單位」整數（台幣、日圓 1 元，美元 0.01）再分，零頭用最大餘數法分，
//   所以每個人分到的加起來剛好等於總額，結餘加總永遠是 0
// 記進記帳的那幾筆：ledger_YYYY-MM 裡的 tx 帶 sp:'群組id:帳目id'（v4.85 起可自動更新、帳戶也對得上，見檔案最後）
// ════════════════════════════════════════════════════════════
const _SP_CUR = [['TWD','台幣','',0],['JPY','日圓','¥',0],['KRW','韓元','₩',0],['USD','美元','US$',2],['EUR','歐元','€',2],['HKD','港幣','HK$',2],
  ['CNY','人民幣','CN¥',2],['MOP','澳門幣','MOP$',2],['THB','泰銖','฿',2],['VND','越南盾','₫',0],['SGD','新加坡幣','S$',2],['MYR','馬幣','RM',2],
  ['PHP','菲律賓披索','₱',2],['IDR','印尼盾','Rp',0],['GBP','英鎊','£',2],['AUD','澳幣','A$',2],['NZD','紐幣','NZ$',2],['CAD','加幣','C$',2],['CHF','瑞士法郎','CHF ',2]];
const _SP = { trips:null, tab:'list' };

function _spCur(c){ return _SP_CUR.find(x => x[0] === c) || [c, c, c + ' ', 2]; }
const _spDec = c => _spCur(c)[3];
// u＝結算幣別的最小單位整數
function _spFmtU(u, cur){ const d = _spDec(cur); return _spCur(cur)[2] + (u / 10 ** d).toLocaleString('zh-TW', { maximumFractionDigits:d }); }
function _spFmtA(a, cur){ return _spCur(cur)[2] + (+a || 0).toLocaleString('zh-TW', { maximumFractionDigits:_spDec(cur) }); }
const _spCents = a => Math.round((+a || 0) * 100);
// 匯率：不能像金額一樣四捨五入到小數 2 位（0.20497 會變 0.2）
function _spRateNum(s){ s = String(s == null ? '' : s).replace(/[，,\s]/g, ''); return /^(\d+\.?\d*|\.\d+)$/.test(s) && +s > 0 ? +s : NaN; }

async function _spLoad(force){
  if(force || !_SP.trips){ const v = await getSetting('split_trips', []); _SP.trips = Array.isArray(v) ? v : []; }
  return _SP.trips;
}
async function _spSave(){ await setSetting('split_trips', _SP.trips); }
const _spT = id => (_SP.trips || []).find(t => t.id === id);
function _spN(t, id){ const m = t.members.find(x => x.id === id); return m ? m.name : '（已移除）'; }
const _spUid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// 依權重把 total（整數）分出去；零頭給小數部分最大的（一樣大就給排前面的），加起來一定等於 total
function _spAlloc(total, ws){
  ws = ws.filter(([, w]) => w > 0);
  const W = ws.reduce((s, [, w]) => s + w, 0), r = {};
  if(!(W > 0)) return r;
  let used = 0; const fr = [];
  ws.forEach(([id, w], i) => { const x = total * w / W, f = Math.floor(x + 1e-9); r[id] = (r[id] || 0) + f; used += f; fr.push([x - f, i, id]); });
  fr.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for(let k = 0; used < total && k < fr.length; k++){ r[fr[k][2]]++; used++; }
  return r;
}
// 一筆帳 → 結算幣別單位：總額、每人付了多少、每人該分攤多少
function _spExpU(t, e){
  const d = _spDec(t.base);
  if(e.kind === 'pay'){ const u = Math.round(e.amount * 10 ** d); return { tot:u, paid:{ [e.from]:u }, owed:{ [e.to]:u } }; }
  const tot = Math.round(e.amount * (e.cur === t.base ? 1 : +e.rate) * 10 ** d);
  const paid = e.payers ? _spAlloc(tot, Object.entries(e.payers).map(([k, v]) => [k, +v])) : { [e.payer]:tot };
  const owed = _spAlloc(tot, Object.entries(e.parts || {}).map(([k, v]) => [k, e.mode === 'eq' ? (+v > 0 ? 1 : 0) : +v]));
  return { tot, paid, owed };
}
function _spCalc(t){
  const bal = {}, paid = {}, owed = {}, cat = {};
  t.members.forEach(m => { bal[m.id] = 0; paid[m.id] = 0; owed[m.id] = 0; });
  let spend = 0, n = 0;
  for(const e of t.exps){
    const x = _spExpU(t, e);
    for(const [k, u] of Object.entries(x.paid)) bal[k] = (bal[k] || 0) + u;
    for(const [k, u] of Object.entries(x.owed)) bal[k] = (bal[k] || 0) - u;
    if(e.kind === 'exp'){
      spend += x.tot; n++; cat[e.cat] = (cat[e.cat] || 0) + x.tot;
      for(const [k, u] of Object.entries(x.paid)) paid[k] = (paid[k] || 0) + u;
      for(const [k, u] of Object.entries(x.owed)) owed[k] = (owed[k] || 0) + u;
    }
  }
  return { bal, paid, owed, cat, spend, n };
}
// 最少次數還款：欠最多的先還給該收最多的（n 個人最多 n−1 次）
function _spSettle(t, bal){
  const order = id => t.members.findIndex(m => m.id === id);
  const cr = [], db = [];
  for(const [id, v] of Object.entries(bal)){ if(v > 0) cr.push([id, v]); else if(v < 0) db.push([id, -v]); }
  const by = (a, b) => b[1] - a[1] || order(a[0]) - order(b[0]);
  cr.sort(by); db.sort(by);
  const out = []; let i = 0, j = 0;
  while(i < db.length && j < cr.length){
    const x = Math.min(db[i][1], cr[j][1]);
    out.push({ from:db[i][0], to:cr[j][0], u:x });
    db[i][1] -= x; cr[j][1] -= x;
    if(!db[i][1]) i++;
    if(!cr[j][1]) j++;
  }
  return out;
}

// ── 群組清單 ───────────────────────────────────────────────
async function ledgerSplit(){
  await _spLoad(true);
  document.getElementById('sp-tr')?.remove();
  const L = _SP.trips.slice().sort((a, b) => (b.at || 0) - (a.at || 0)), cfg = await _ldCfg(), EV = typeof _evGet === 'function';
  const ev0 = EV ? ((_evAuto(cfg, today()) || {}).id || '__new') : '';
  _ldSheet('sp-ls', '✈️ 分帳', `
    <div class="gc-dim">旅遊、聚餐、室友一起花錢：每筆記誰付的、分給誰，App 算出誰該還誰多少（用最少次數還完）。</div>
    ${L.length ? L.map(t => {
      const c = _spCalc(t), ev = EV && t.ev && _evGet(cfg, t.ev);
      return `<div class="ld-row spl-trow" onclick="spTrip('${t.id}','list')"><span class="ld-ic">${t.share && !t.share.gone ? '🔗' : ev ? ev.icon : '✈️'}</span>
        <span class="ld-tx"><b>${esc(t.name)}</b><small>${t.members.length} 人 · ${c.n} 筆 · 共 ${_spFmtU(c.spend, t.base)}${ev && ev.name !== t.name.slice(0, 24) ? ' · 活動 ' + esc(ev.name) : ''}</small></span>
        ${_spSt(t, c)}</div>`;
    }).join('') : '<div class="plan-wk-none">還沒有分帳群組</div>'}
    <div class="gc-h">新增分帳群組</div>
    <label class="ld-lbl">名稱</label><input class="plan-ed-input" id="sp-n-name" placeholder="例如：東京五日遊、週五聚餐" maxlength="30">
    <div class="ld-row2">
      <label><span>我的名字</span><input id="sp-n-me" value="我" maxlength="12"></label>
      <label><span>結算幣別</span><select id="sp-n-base">${_SP_CUR.map(c => `<option value="${c[0]}">${c[1]} ${c[0]}</option>`).join('')}</select></label>
    </div>
    <label class="ld-lbl">其他成員（用空白、逗號或換行隔開）</label>
    <textarea class="plan-ed-input" id="sp-n-mem" rows="2" placeholder="例如：小明 小華 阿凱"></textarea>
    ${EV ? `<label class="ld-lbl">歸到活動（記進記帳的帳會算在這個活動）</label><select class="plan-ed-input" id="sp-n-ev">${_spEvOpts(cfg, ev0)}</select>` : ''}
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_spCreate()">建立</button></div>
    <div class="gc-dim">結算幣別＝最後要用什麼錢還（通常是台幣）。出國的消費可以直接記外幣，每筆會用你填的匯率換算。</div>`, true);
}
// 我在這個群組的狀態（群組清單、活動總覽共用）
function _spSt(t, c){
  const mb = c.bal[t.me] || 0, done = c.n && !Object.values(c.bal).some(v => v);
  return `<span class="spl-st ${done ? 'ok' : mb > 0 ? 'in' : mb < 0 ? 'out' : ''}">${done ? '✓ 已結清' : mb > 0 ? '應收 ' + _spFmtU(mb, t.base) : mb < 0 ? '要付 ' + _spFmtU(-mb, t.base) : '我不用付'}</span>`;
}
// ── 群組連到活動（v5.0，參考 Splitwise／Tricount 建群組時選旅行、Cashew 旅行模式）──
//   一個群組最多連一個活動；記進記帳的那幾筆歸到這個活動；改群組名稱時，同名的活動一起改（活動改名也會改回群組）
function _spEvOpts(cfg, cur, nm){
  return `<option value="__new"${cur === '__new' ? ' selected' : ''}>＋ 建立活動${nm ? '「' + esc(nm.slice(0, 24)) + '」' : '（跟群組同名）'}</option>`
    + _evList(cfg).filter(e => !e.done || e.id === cur).map(e => `<option value="${e.id}"${e.id === cur ? ' selected' : ''}>${e.icon} ${esc(e.name)}</option>`).join('')
    + `<option value=""${cur === '' ? ' selected' : ''}>不歸到活動（室友、聚餐這類）</option>`;
}
async function _spSetEv(t, ev, cfg){
  if(typeof _evList !== 'function') return;
  if(ev === '__new'){
    const ds = t.exps.map(e => e.date).sort();
    const ne = { id:'v' + Date.now().toString(36), at:Date.now(), name:t.name.slice(0, 24), icon:'✈️', from:ds[0] || today(), to:ds[ds.length - 1] || '', budget:0, auto:false, done:false, sp:t.id };
    _evList(cfg).push(ne); await _ldSaveCfg(); ev = ne.id;
  }
  const old = t.ev || '';
  // 已經記進記帳的：原本歸在舊活動（或沒歸）的跟著換；你在記帳裡自己歸到別的活動的不動
  if(old !== ev) await _evRetag(x => x.sp && x.sp.startsWith(t.id + ':') && x.type !== 'tr' && (x.ev ? x.ev === old : !!ev), ev || null);
  t.ev = ev;
}
// 跟群組一起建立的活動：日期跟著帳目延長（只會變長，不會縮短你自己改的）
async function _spEvFit(t, cfg){
  const e = t.ev && typeof _evGet === 'function' && _evGet(cfg, t.ev);
  if(!e || e.sp !== t.id || !t.exps.length) return;
  const ds = t.exps.map(x => x.date).sort(), a = ds[0], b = ds[ds.length - 1];
  if(a < e.from || b > (e.to || '')){ if(a < e.from) e.from = a; if(b > (e.to || '')) e.to = b; await _ldSaveCfg(); }
}
function _spSplitNames(s){ return [...new Set(String(s || '').split(/[\s,，、;；]+/).map(x => x.trim()).filter(Boolean))]; }
async function _spCreate(){
  const name = document.getElementById('sp-n-name').value.trim();
  const meN = document.getElementById('sp-n-me').value.trim() || '我';
  const others = _spSplitNames(document.getElementById('sp-n-mem').value).filter(x => x !== meN);
  if(!name){ toast('請輸入名稱'); return; }
  if(!others.length){ toast('至少要再加一位成員'); return; }
  const members = [meN, ...others].slice(0, 30).map((n, i) => ({ id:'m' + i, name:n.slice(0, 12) }));
  const t = { id:_spUid('g'), name, base:document.getElementById('sp-n-base').value || 'TWD', me:'m0', members, rates:{}, lastCur:'', exps:[], at:Date.now() };
  const sel = document.getElementById('sp-n-ev'); if(sel) await _spSetEv(t, sel.value, await _ldCfg());
  _SP.trips.push(t); await _spSave();
  spTrip(t.id, 'list');
}

// ── 群組畫面：帳目／結算／統計／設定 ─────────────────────────
async function spTrip(tid, tab){
  await _spLoad();
  const t = _spT(tid); if(!t) return;
  if(tab) _SP.tab = tab;
  document.getElementById('sp-ls')?.remove();
  const cfg = await _ldCfg(), c = _spCalc(t), mb = c.bal[t.me] || 0, B = t.base;
  const ev = t.ev && typeof _evGet === 'function' && _evGet(cfg, t.ev);
  if(ev) await _spEvFit(t, cfg);
  const evS = ev ? _evSum((await _ldAllTx()).filter(x => x.ev === ev.id)).net : 0;
  const tabs = [['list','帳目'],['settle','結算'],['stats','統計'],['set','設定']];
  let inner = '';
  if(_SP.tab === 'list'){
    const L = t.exps.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    const days = {}; L.forEach(e => (days[e.date] = days[e.date] || []).push(e));
    const tips = [!t.share && typeof spShare === 'function' ? `<button onclick="spShare('${t.id}')">🔗 邀朋友一起記</button>` : '',
      !t.auto ? `<button onclick="_spToLedger('${t.id}')">📒 自動記進記帳</button>` : ''].join('');
    inner = `${tips ? `<div class="spl-tips">${tips}</div>` : ''}
      ${Object.keys(days).sort().reverse().map(d => {
        const dt = _planDate(d), sum = days[d].filter(e => e.kind === 'exp').reduce((s, e) => s + _spExpU(t, e).tot, 0);
        return `<div class="ld-day"><div class="ld-day-h"><span>${dt.getMonth() + 1}/${dt.getDate()}（${_PLAN_WD[dt.getDay()]}）</span><span>${sum ? _spFmtU(sum, B) : ''}</span></div>
          ${days[d].map(e => _spRow(t, cfg, e)).join('')}</div>`;
      }).join('') || '<div class="plan-wk-none">還沒有帳目，按右下「＋」開始</div>'}
      <button class="spl-fab" onclick="spExp('${t.id}')" aria-label="新增支出">＋</button>`;
  } else if(_SP.tab === 'settle'){
    const tr = _spSettle(t, c.bal), mx = Math.max(1, ...Object.values(c.bal).map(Math.abs));
    inner = `<div class="gc-h">每個人的結餘</div>
      ${t.members.map(m => { const v = c.bal[m.id] || 0; return `<div class="spl-bal"><span>${esc(m.name)}${m.id === t.me && m.name !== '我' ? ' <small>（我）</small>' : ''}</span>
        <span class="spl-bbar"><i class="${v < 0 ? 'neg' : ''}" style="width:${Math.abs(v) / mx * 50}%"></i></span>
        <b class="${v > 0 ? 'in' : v < 0 ? 'out' : ''}">${v > 0 ? '應收 ' + _spFmtU(v, B) : v < 0 ? '要付 ' + _spFmtU(-v, B) : '0'}</b></div>`; }).join('')}
      <div class="gc-h">怎麼還（最少 ${tr.length} 次）</div>
      ${tr.length ? tr.map(x => `<div class="ld-row spl-tr"><span class="ld-ic">💸</span>
          <span class="ld-tx"><b>${esc(_spN(t, x.from))} → ${esc(_spN(t, x.to))}</b>${x.from === t.me ? '<small>你要付</small>' : x.to === t.me ? '<small>你要收</small>' : ''}</span>
          <span class="ld-amt">${_spFmtU(x.u, B)}</span>
          ${x.from !== t.me ? `<button class="spl-done spl-remind" onclick="_spRemind('${t.id}','${x.from}','${x.to}',${x.u})">提醒</button>` : ''}
          <button class="spl-done" onclick="spPay('${t.id}','${x.from}','${x.to}',${x.u})">還了</button></div>`).join('')
        + `<div class="plan-ed-actions"><button class="plan-ed-del spl-sec" onclick="_spPayAll('${t.id}')">全部記為已還</button><button class="plan-ed-save" onclick="_spShare('${t.id}')">📋 分享結算</button></div>`
      : `<div class="plan-wk-none">${c.n ? '✓ 已經結清，沒有人欠錢' : '還沒有帳目'}</div>`}
      <div class="spl-acts"><button class="plan-ed-del spl-sec" onclick="spPay('${t.id}')">🤝 記一筆還款（金額自己填）</button></div>
      <div class="gc-dim">「還了」記一筆還款；「提醒」整理一段只給那個人的訊息（要付誰、多少${t.share && !t.share.gone ? '、明細連結' : ''}、你的收款方式），可直接傳 LINE；「分享結算」是給整個群組的。</div>`;
  } else if(_SP.tab === 'stats'){
    const rows = Object.entries(c.cat).sort((a, b) => b[1] - a[1]);
    const mx = Math.max(1, ...t.members.map(m => Math.max(c.paid[m.id] || 0, c.owed[m.id] || 0)));
    inner = `<div class="gc-h">分類</div>
      ${rows.length ? rows.map(([cid, u]) => { const k = _ldCat(cfg, 'out', cid); return `<div class="spl-bal"><span>${k.icon} ${esc(k.name)}</span>
        <span class="spl-bbar full"><i style="width:${u / rows[0][1] * 100}%"></i></span><b>${_spFmtU(u, B)} <small>${Math.round(u / c.spend * 100)}%</small></b></div>`; }).join('') : '<div class="plan-wk-none">還沒有支出</div>'}
      <div class="gc-h">每個人：付了多少／花了多少</div>
      ${t.members.map(m => `<div class="spl-pp"><span>${esc(m.name)}</span>
        <span class="spl-pb"><i class="p" style="width:${(c.paid[m.id] || 0) / mx * 100}%"></i><i class="o" style="width:${(c.owed[m.id] || 0) / mx * 100}%"></i></span>
        <small>付 ${_spFmtU(c.paid[m.id] || 0, B)}<br>花 ${_spFmtU(c.owed[m.id] || 0, B)}</small></div>`).join('')}
      <div class="gc-dim">「付了」＝他先墊的錢；「花了」＝分到他身上的錢（還款不算）。共 ${c.n} 筆，平均每人花 ${_spFmtU(Math.round(c.spend / t.members.length), B)}。</div>`;
  } else {
    const used = new Set(); t.exps.forEach(e => { const x = _spExpU(t, e); Object.keys(x.paid).concat(Object.keys(x.owed)).forEach(k => used.add(k)); });
    inner = `<label class="ld-lbl">名稱</label><input class="plan-ed-input" id="sp-s-name" value="${esc(t.name)}" maxlength="30">
      ${typeof _evList === 'function' ? `<label class="ld-lbl">歸到活動</label><select class="plan-ed-input" id="sp-s-ev">${_spEvOpts(cfg, ev ? ev.id : '', t.name)}</select>` : ''}
      <div class="gc-h">成員</div>
      ${t.members.map(m => `<div class="ld-ct"><span class="spl-me">${m.id === t.me ? '我' : ''}</span>
        <input class="plan-ed-input" data-m="${m.id}" value="${esc(m.name)}" maxlength="12">
        ${m.id === t.me || used.has(m.id) ? '<span class="spl-xph"></span>' : `<button class="ld-x" onclick="_spMemDel('${t.id}','${m.id}')" aria-label="移除">✕</button>`}</div>`).join('')}
      <input class="plan-ed-input" id="sp-s-add" placeholder="＋ 加成員（可一次打好幾個，用空白隔開）">
      <details class="spl-adv"><summary>進階<small>結算幣別、常用匯率、我的收款方式</small></summary>
      <label class="ld-lbl">結算幣別</label>
      <select class="plan-ed-input" id="sp-s-base" ${t.exps.length ? 'disabled' : ''}>${_SP_CUR.map(x => `<option value="${x[0]}"${x[0] === B ? ' selected' : ''}>${x[1]} ${x[0]}</option>`).join('')}</select>
      ${t.exps.length ? '<div class="gc-dim">已經有帳目，結算幣別不能改。</div>' : ''}
      ${Object.keys(t.rates).length ? `<label class="ld-lbl">常用匯率（新增支出時自動帶入，改這裡不會動到已記的帳）</label>
        ${Object.entries(t.rates).map(([k, v]) => `<div class="spl-rate">1 ${k} = <input data-r="${k}" inputmode="decimal" value="${v}"> ${B}</div>`).join('')}` : ''}
      <label class="ld-lbl">我的收款方式（提醒、分享結算時附上，所有群組共用）</label>
      <input class="plan-ed-input" id="sp-s-payinfo" value="${esc(await getSetting('split_payinfo', ''))}" maxlength="80" placeholder="例如：國泰 013 帳號…、LINE Pay、街口"></details>
      <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_spSetSave('${t.id}')">儲存設定</button></div>
      <div class="gc-h">跟我的記帳連動</div>
      <div class="spl-ldst${t.auto ? ' on' : ''}" onclick="_spToLedger('${t.id}')">
        <span>${t.auto ? '📒 自動記進記帳中' : t.synced ? '📒 記過一次（沒有自動更新）' : '📒 還沒記進記帳'}
          <small>${t.auto ? `新增、修改、刪除、朋友記的，都會自動更新到記帳${t.flow ? '；帳戶餘額也對得上（🤝 分帳往來）' : ''}` : '我分攤的部分可以記成我的支出，之後自動更新、不會重複'}</small></span><b>›</b></div>
      ${t.synced ? `<div class="gc-dim">上次更新記帳：${new Date(t.synced).toLocaleString('zh-TW')}</div>` : ''}
      <div class="gc-h">其他</div>
      <div class="spl-acts col">
        ${typeof spShare === 'function' ? `<button class="plan-ed-del spl-sec" onclick="spShare('${t.id}')">🔗 一起記（分享連結給朋友）${t.share && !t.share.gone ? '・共享中' : ''}</button>` : ''}
        <button class="plan-ed-del spl-sec" onclick="_spCsv('${t.id}')">⬇ 匯出 CSV</button>
        <button class="plan-ed-del spl-danger" onclick="_spDelTrip('${t.id}')">刪除這個分帳群組</button>
      </div>`;
  }
  const title = `<button class="spl-back" onclick="ledgerSplit()" aria-label="全部分帳">‹</button>${esc(t.name)}`;
  const html = `
    <div class="ld-sum">
      <div><small>總花費</small><b>${_spFmtU(c.spend, B)}</b></div>
      <div><small>我分攤</small><b>${_spFmtU(c.owed[t.me] || 0, B)}</b></div>
      <div><small>${mb > 0 ? '我應收' : mb < 0 ? '我要付' : '我的結餘'}</small><b class="${mb > 0 ? 'in' : mb < 0 ? 'out' : ''}">${_spFmtU(Math.abs(mb), B)}</b></div>
    </div>
    ${t.share && typeof _shBar === 'function' ? _shBar(t) : ''}
    ${ev ? `<button class="ev-live" onclick="evView('${ev.id}')"><span>${ev.icon} <b>${esc(ev.name)}</b> 活動總花費 ${_ldMoney(evS)}<small>含你自己另外記的帳${t.synced ? '' : '；這個分帳要「記進記帳」才會算進去'}</small></span><i>›</i></button>` : ''}
    <div class="ld-seg spl-tabs">${tabs.map(([v, n]) => `<button class="${_SP.tab === v ? 'on' : ''}" onclick="spTrip('${t.id}','${v}')">${n}</button>`).join('')}</div>
    ${inner}`;
  // 已經開著：只換內容（切分頁、存完帳不要整張重新滑上來）；同一分頁保留捲動位置
  const ex = document.getElementById('sp-tr');
  if(ex && ex._tid === tid){
    const sh = ex.querySelector('.sh'), y = ex._tab === _SP.tab && sh ? sh.scrollTop : 0;
    ex.querySelector('.sht span').innerHTML = title; ex.querySelector('.ld-shb').innerHTML = html;
    if(sh) sh.scrollTop = y;
  } else {
    _ldSheet('sp-tr', title, html, true)._tid = tid;
    // 共享中：一打開就拿朋友最新記的
    if(t.share && !t.share.gone && typeof _shSync === 'function' && Date.now() - (t.share.last || 0) > 8000) _shSync(tid, true);
  }
  document.getElementById('sp-tr')._tab = _SP.tab;
}
const _spHow = (t, e, np) => e.mode === 'eq' ? (np === t.members.length ? '全部人平分' : np + ' 人平分') : np + ' 人' + { share:'按份數', pct:'按比例', amt:'各付各的' }[e.mode];
function _spRow(t, cfg, e){
  if(e.kind === 'pay'){
    return `<div class="ld-row" onclick="spPay('${t.id}',null,null,null,'${e.id}')"><span class="ld-ic">🤝</span>
      <span class="ld-tx"><b>${esc(_spN(t, e.from))} 還給 ${esc(_spN(t, e.to))}</b><small>還款${e.by && e.by.g ? ' · ' + esc(_spN(t, e.by.m)) + '記' : ''}</small></span><span class="ld-amt in">${_spFmtA(e.amount, t.base)}</span></div>`;
  }
  const k = _ldCat(cfg, 'out', e.cat), x = _spExpU(t, e);
  const who = e.payers ? Object.keys(e.payers).filter(id => +e.payers[id] > 0).map(id => _spN(t, id)).join('、') : _spN(t, e.payer);
  const np = Object.keys(x.owed).length;
  const how = _spHow(t, e, np);
  const mine = x.owed[t.me] || 0;
  return `<div class="ld-row" onclick="spExp('${t.id}','${e.id}')"><span class="ld-ic">${k.icon}</span>
    <span class="ld-tx"><b>${esc(e.title || k.name)}</b><small>${esc(who)} 付 · ${how}${e.by && e.by.g ? ' · ' + esc(_spN(t, e.by.m)) + '記' : ''}</small></span>
    <span class="spl-amt"><b>${_spFmtA(e.amount, e.cur)}</b><small>${e.cur !== t.base ? '≈' + _spFmtU(x.tot, t.base) + ' · ' : ''}${mine ? '我 ' + _spFmtU(mine, t.base) : '我不用分'}</small></span></div>`;
}

// ── 新增／編輯支出 ─────────────────────────────────────────
// pre：從記帳「這筆要跟朋友分」帶過來的 { amount, cur, fxr(1 外幣＝幾台幣), title, cat, date, acc, tx(已記的那筆), memo }
async function spExp(tid, eid, pre){
  const t = _spT(tid); if(!t) return;
  const old = eid ? t.exps.find(x => x.id === eid) : null;
  const cur = old ? old.cur : pre ? pre.cur || 'TWD' : (t.lastCur || t.base);
  const e = old ? JSON.parse(JSON.stringify(old))
    : { kind:'exp', date:today(), title:'', amount:'', cur, rate:cur === t.base ? 1 : (t.rates[cur] || (cur === 'TWD' && t.twd ? +(1 / t.twd).toPrecision(5) : '')), cat:'', payer:t.me, payers:null, mode:'eq',
        parts:Object.fromEntries(t.members.map(m => [m.id, 1])) };
  if(pre && !old){ e.amount = pre.amount; e.title = pre.title || ''; if(pre.cat) e.cat = pre.cat; if(pre.date) e.date = pre.date;
    if(!e.rate && pre.fxr > 0){ const k = t.base === 'TWD' ? 1 : +t.twd; if(k > 0) e.rate = +(pre.fxr / k).toPrecision(5); } }   // 記帳那筆的匯率帶過來
  const curs = [t.base, ...Object.keys(t.rates).filter(k => k !== t.base), ..._SP_CUR.map(x => x[0]).filter(k => k !== t.base && !(k in t.rates))];
  if(!curs.includes(e.cur)) curs.push(e.cur);
  const ov = _ldSheet('sp-ed', old ? '編輯支出' : '新增支出', `
    <label class="ld-lbl">項目</label>
    <input class="plan-ed-input" id="sp-ti" value="${esc(e.title)}" placeholder="例如：晚餐、計程車、住宿、門票" maxlength="40" oninput="_spEdTitle()">
    <div class="ld-amtbox spl-amtbox"><input id="sp-amt" inputmode="decimal" placeholder="0" value="${e.amount}" autocomplete="off" oninput="_spEdPrev()">
      <select id="sp-cur" onchange="_spEdCur()">${curs.map(k => `<option value="${k}"${k === e.cur ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="ld-hint" id="sp-amth"></div>
    <div class="ld-ops">${['+','−','×','÷','='].map(o => `<button type="button" onmousedown="event.preventDefault()" onclick="_spOp('${o}')">${o}</button>`).join('')}</div>
    <div id="sp-ratebox"></div>
    <div id="sp-catbox"></div>
    <div class="ld-row2"><label><span>日期</span><input type="date" id="sp-date" value="${e.date}"></label></div>
    <div class="sp-ph" id="sp-ph"></div>
    <details class="spl-how" id="sp-how"><summary><span id="sp-howt"></span><b>改</b></summary>
      <div class="gc-h">誰付的</div><div id="sp-paybox"></div>
      <div class="gc-h">分給誰</div>
      <div class="ld-seg" id="sp-mode">${[['eq','平分'],['share','份數'],['pct','比例'],['amt','金額']].filter(([v]) => v !== 'pct' || e.mode === 'pct' || !t.share || t.share.gone || t.share.sv >= 2).map(([v, n]) => `<button class="${e.mode === v ? 'on' : ''}" data-v="${v}" onclick="_spMode('${v}')">${n}</button>`).join('')}</div>
      <div id="sp-splitbox"></div>
    </details>
    <div class="spl-prev" id="sp-prev"></div>
    <div class="plan-ed-actions">
      ${old ? `<button class="plan-ed-del" onclick="_spExpDel('${t.id}','${old.id}')">刪除</button>` : ''}
      <button class="plan-ed-save" onclick="_spExpSave()">儲存</button>
    </div>`);
  ov._e = e; ov._tid = tid; ov._old = old; ov._catPicked = !!old || !!(pre && pre.cat); ov._pre = pre || null;
  // 記帳連動「帳戶也對得上」：我先付的錢從哪個帳戶扣
  if(t.auto && t.flow){
    const cfg = await _ldCfg(), a0 = (t.payAcc || {})[old ? old.id : ''] || (pre && pre.acc) || t.acc;
    ov._accs = cfg.accs.filter(a => (!a.hidden || a.id === a0) && a.id !== _SP_ACC); ov._acc = a0;
  }
  ov._ph = old ? await getSetting('sp_ph_' + old.id, '') : ''; ov._ph0 = ov._ph; _spPhR();
  _spRenderRate(); await _spRenderCats(); _spRenderPay(); _spRenderSplit(); _spEdPrev();
  if(!old) setTimeout(() => document.getElementById(pre ? 'sp-amt' : 'sp-ti')?.focus(), 80);
}
const _spOv = () => document.getElementById('sp-ed');
// v4.89 收據照片：縮到長邊 1000px、JPEG，存 settings 'sp_ph_帳目id'；只存這支手機（不進雲端備份、不分享給朋友）
function _spPhR(){
  const ov = _spOv(), el = document.getElementById('sp-ph'); if(!ov || !el) return;
  el.innerHTML = ov._ph ? `<img src="${ov._ph}" alt="收據" onclick="_spPhView()"><button class="spl-link-btn" onclick="_spPhSet('')">移除照片</button>`
    : `<label class="spl-link-btn">📷 拍收據<input type="file" accept="image/*" capture="environment" hidden onchange="_spPhPick(this.files[0])"></label><label class="spl-link-btn">🖼 相簿<input type="file" accept="image/*" hidden onchange="_spPhPick(this.files[0])"></label><small>只存這支手機</small>`;
}
async function _spPhPick(f){
  if(!f) return;
  try{
    const img = await createImageBitmap(f), k = Math.min(1, 1000 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    _spPhSet(c.toDataURL('image/jpeg', 0.7));
  }catch(e){ toast('照片讀不到：' + e.message); }
}
function _spPhSet(v){ const ov = _spOv(); if(ov){ ov._ph = v; _spPhR(); } }
function _spPhView(){ const ov = _spOv(); if(ov && ov._ph) _ldSheet('sp-phv', '收據', `<img src="${ov._ph}" alt="收據" style="width:100%;border-radius:8px">`, true); }
// 把畫面上的值讀回草稿
function _spEdRead(){
  const ov = _spOv(); if(!ov || !ov._e) return null;
  const e = ov._e, $ = id => document.getElementById(id);
  e.title = $('sp-ti').value.trim();
  e.amount = _ldEval($('sp-amt').value);
  e.cur = $('sp-cur').value;
  e.date = $('sp-date').value || today();
  const r = $('sp-rate'); e.rate = e.cur === _spT(ov._tid).base ? 1 : (r ? _spRateNum(r.value) : NaN);
  if(e.payers){ e.payers = {}; ov.querySelectorAll('[data-p]').forEach(i => { const v = _ldEval(i.value); e.payers[i.dataset.p] = v > 0 ? v : 0; }); }
  e.parts = {};
  ov.querySelectorAll('[data-q]').forEach(i => {
    if(e.mode === 'eq') e.parts[i.dataset.q] = i.checked ? 1 : 0;
    else { const v = _ldEval(i.value); e.parts[i.dataset.q] = v > 0 ? v : 0; }
  });
  return e;
}
function _spOp(o){
  const i = document.getElementById('sp-amt'); if(!i) return;
  if(o === '='){ const v = _ldEval(i.value); if(!isNaN(v)) i.value = String(v); _spEdPrev(); i.focus(); return; }
  const c = { '−':'-', '×':'*', '÷':'/' }[o] || o;
  const a = i.selectionStart ?? i.value.length, b = i.selectionEnd ?? i.value.length;
  i.value = i.value.slice(0, a) + c + i.value.slice(b);
  i.focus(); try{ i.setSelectionRange(a + 1, a + 1); }catch(err){}
  _spEdPrev();
}
// 旅遊常見的字（先看這個，再用通知記帳的商家關鍵字）
const _SP_KW = [['home', /住宿|飯店|酒店|旅館|民宿|旅店|青旅|hotel|hostel|airbnb|booking|agoda/i],
  ['traffic', /機票|航空|班機|新幹線|高鐵|火車|台鐵|電車|地鐵|捷運|巴士|公車|客運|計程車|taxi|uber|grab|租車|加油|油錢|停車|過路費|渡輪|船票|交通卡|suica|icoca|西瓜卡|一日券|周遊券|pass/i],
  ['fun', /門票|樂園|迪士尼|環球影城|博物館|美術館|水族館|動物園|展覽|纜車|導覽|體驗|行程|tour|ticket/i],
  ['food', /早餐|午餐|晚餐|宵夜|餐|吃|喝|咖啡|飲料|燒肉|拉麵|壽司|居酒屋|便利商店|超商|7-?11|全家|lawson/i],
  ['shop', /伴手禮|紀念品|名產|免稅|outlet|藥妝|唐吉訶德|donki|購物/i],
  ['phone', /網卡|sim|esim|wifi|分享器/i],
  ['health', /保險|藥/]];
async function _spEdTitle(){
  const ov = _spOv(); if(!ov || ov._catPicked) return;
  const s = document.getElementById('sp-ti').value, cfg = await _ldCfg();
  const vis = id => cfg.cats.out.some(c => c.id === id && !c.hidden);
  let cat = (_SP_KW.find(([id, re]) => vis(id) && re.test(s)) || [])[0];
  if(!cat && typeof _lnGuessCat === 'function'){ const g = _lnGuessCat(cfg, { m:{} }, 'out', s, s); if(g.src === 'keyword') cat = g.cat; }
  if(cat && cat !== ov._e.cat){ _spEdRead(); ov._e.cat = cat; _spRenderCats(); }
}
function _spEdCur(){
  const e = _spEdRead(); if(!e) return;
  const t = _spT(_spOv()._tid);
  e.rate = e.cur === t.base ? 1 : (t.rates[e.cur] || '');
  _spRenderRate(); _spEdPrev();
  if(e.cur !== t.base && !(e.rate > 0)) _spFetchRate(true);   // 第一次用這個幣別：自動查即時匯率
}
function _spRenderRate(){
  const ov = _spOv(), e = ov._e, t = _spT(ov._tid), box = document.getElementById('sp-ratebox');
  box.innerHTML = e.cur === t.base ? '' : `<div class="spl-rate">1 ${e.cur} = <input id="sp-rate" inputmode="decimal" value="${isNaN(e.rate) ? '' : e.rate}" placeholder="匯率" oninput="_spEdPrev()"> ${t.base}
    <button type="button" onclick="_spFetchRate()">查今天匯率</button></div>`;
}
async function _spFetchRate(auto){
  const ov = _spOv(); if(!ov) return;
  const e = _spEdRead(), t = _spT(ov._tid), x = await fxRate(e.cur, t.base), i = document.getElementById('sp-rate');
  if(!i || _spOv() !== ov || document.getElementById('sp-cur').value !== e.cur) return;
  if(!x){ toast('查不到匯率（要有網路），請自己輸入'); return; }
  if(auto && i.value) return;
  i.value = x.r; _spEdPrev();
  toast(`${x.d === today() ? '今天的' : x.d.slice(5).replace('-', '/') + ' 的'}參考匯率 1 ${e.cur} = ${x.r} ${t.base}，可以自己改`, 3500);
}
async function _spRenderCats(){
  const ov = _spOv(); if(!ov) return;
  const cfg = await _ldCfg(), e = ov._e;
  const cats = cfg.cats.out.filter(c => !c.hidden || c.id === e.cat);
  if(!cats.some(c => c.id === e.cat)) e.cat = (cats.find(c => c.id === 'food') || cats[0] || {}).id || '';
  document.getElementById('sp-catbox').innerHTML = `<div class="ld-cats spl-cats">${cats.map(c => `<button class="${c.id === e.cat ? 'on' : ''}" onclick="_spPickCat('${c.id}')"><span>${c.icon}</span>${esc(c.name)}</button>`).join('')}</div>`;
}
function _spPickCat(id){ const ov = _spOv(); _spEdRead(); ov._e.cat = id; ov._catPicked = true; _spRenderCats(); }
function _spRenderPay(){
  const ov = _spOv(), e = ov._e, t = _spT(ov._tid);
  document.getElementById('sp-paybox').innerHTML = `<div class="spl-chips">${t.members.map(m => `<button class="${!e.payers && e.payer === m.id ? 'on' : ''}" onclick="_spPayer('${m.id}')">${esc(m.name)}</button>`).join('')}
      <button class="${e.payers ? 'on' : ''}" onclick="_spPayer('*')">好幾個人付</button></div>
    ${e.payers ? t.members.map(m => `<div class="spl-mr"><span>${esc(m.name)}</span><input data-p="${m.id}" inputmode="decimal" placeholder="0" value="${e.payers[m.id] || ''}" oninput="_spEdPrev()"><small>${e.cur}</small></div>`).join('')
      + '<div class="ld-hint" id="sp-payh"></div>' : ''}
    ${ov._accs && (e.payers || e.payer === t.me) ? `<div class="ld-row2 spl-payacc"><label><span>我付的錢從哪個帳戶扣（記帳用）</span><select onchange="_spOv()._acc=this.value">${ov._accs.map(a => `<option value="${a.id}"${a.id === ov._acc ? ' selected' : ''}>${a.icon} ${esc(a.name)}</option>`).join('')}</select></label></div>` : ''}`;
}
function _spPayer(id){
  const e = _spEdRead(); if(!e) return;
  if(id === '*'){ if(!e.payers) e.payers = { [e.payer]:e.amount > 0 ? e.amount : '' }; }
  else { e.payers = null; e.payer = id; }
  _spRenderPay(); _spEdPrev();
}
function _spMode(v){
  const e = _spEdRead(); if(!e || e.mode === v) return;
  const inc = Object.keys(e.parts).filter(k => e.parts[k] > 0);
  const t = _spT(_spOv()._tid), on = inc.length ? inc : t.members.map(m => m.id);
  e.parts = {};
  const pc = v === 'pct' ? _spAlloc(10000, on.map(id => [id, 1])) : {};
  t.members.forEach(m => { e.parts[m.id] = v === 'amt' ? 0 : v === 'pct' ? (pc[m.id] || 0) / 100 : (on.includes(m.id) ? 1 : 0); });
  e.mode = v;
  document.querySelectorAll('#sp-mode button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  _spRenderSplit(); _spEdPrev();
}
function _spRenderSplit(){
  const ov = _spOv(), e = ov._e, t = _spT(ov._tid);
  document.getElementById('sp-splitbox').innerHTML = (e.mode === 'eq'
    ? `<div class="spl-allrow"><button onclick="_spAllEq(1)">全選</button><button onclick="_spAllEq(0)">全不選</button></div>` + t.members.map(m => `<label class="spl-mr"><input type="checkbox" data-q="${m.id}"${+e.parts[m.id] > 0 ? ' checked' : ''} onchange="_spEdPrev()"><span>${esc(m.name)}</span><em data-s="${m.id}"></em></label>`).join('')
    : t.members.map(m => `<div class="spl-mr"><span>${esc(m.name)}</span><input data-q="${m.id}" inputmode="decimal" placeholder="0" value="${+e.parts[m.id] > 0 ? e.parts[m.id] : ''}" oninput="_spEdPrev()"><small>${{ share:'份', pct:'%' }[e.mode] || e.cur}</small><em data-s="${m.id}"></em></div>`).join(''))
    + (e.mode === 'eq' ? '' : `<div class="gc-dim">${{ share:'例如大人 2 份、小孩 1 份', pct:'例如 60% / 40%，加起來要 100%', amt:'每個人各自花多少（例如各點各的）' }[e.mode]}；不分的人留空。</div>`);
}
function _spAllEq(v){ document.querySelectorAll('#sp-splitbox [data-q]').forEach(i => { i.checked = !!v; }); _spEdPrev(); }
// 檢查：回傳錯誤訊息（空字串＝可以存）
function _spCheck(t, e){
  if(!(e.amount > 0)) return '請輸入金額';
  if(e.cur !== t.base && !(e.rate > 0)) return `請填匯率：1 ${e.cur} 是多少 ${t.base}`;
  if(e.payers){
    const s = Object.values(e.payers).reduce((a, v) => a + (+v || 0), 0);
    if(!(s > 0)) return '請填每個人付了多少';
    if(_spCents(s) !== _spCents(e.amount)) return `付款加起來 ${_spFmtA(s, e.cur)}，和金額 ${_spFmtA(e.amount, e.cur)} 不一樣`;
  }
  const ps = Object.values(e.parts).filter(v => v > 0);
  if(!ps.length) return '至少要分給一個人';
  const s = ps.reduce((a, v) => a + v, 0);
  if(e.mode === 'amt' && _spCents(s) !== _spCents(e.amount)) return s < e.amount ? `還有 ${_spFmtA(e.amount - s, e.cur)} 沒分到` : `分出去的多了 ${_spFmtA(s - e.amount, e.cur)}`;
  if(e.mode === 'pct' && _spCents(s) !== 10000) return `比例加起來要 100%（現在 ${+s.toFixed(2)}%）`;
  return '';
}
function _spEdPrev(){
  const ov = _spOv(); if(!ov) return;
  const e = _spEdRead(), t = _spT(ov._tid), $ = id => document.getElementById(id);
  const raw = $('sp-amt').value;
  $('sp-amth').textContent = /[+\-*/×÷]/.test(raw.replace(/^-/, '')) ? (isNaN(e.amount) ? '算式看不懂' : '＝ ' + _spFmtA(e.amount, e.cur)) : '可以打算式，例如 1200+350';
  if(e.payers && $('sp-payh')){
    const s = Object.values(e.payers).reduce((a, v) => a + (+v || 0), 0), left = (e.amount > 0 ? e.amount : 0) - s;
    $('sp-payh').textContent = _spCents(left) === 0 ? '✓ 加起來剛好' : left > 0 ? '還差 ' + _spFmtA(left, e.cur) : '多了 ' + _spFmtA(-left, e.cur);
  }
  const err = _spCheck(t, e);
  const np = Object.values(e.parts).filter(v => v > 0).length, pay = e.payers ? Object.keys(e.payers).filter(k => e.payers[k] > 0) : [e.payer];
  $('sp-howt').textContent = `${pay.map(k => _spN(t, k)).join('、') || '還沒選'} 付 · ${_spHow(t, e, np)}`;
  if(err && !/^請(輸入金額|填匯率)/.test(err)) $('sp-how').open = true;
  ov.querySelectorAll('[data-s]').forEach(x => { x.textContent = ''; });
  if(!err){
    const x = _spExpU(t, e);
    for(const [k, u] of Object.entries(x.owed)){ const el = ov.querySelector(`[data-s="${k}"]`); if(el) el.textContent = _spFmtU(u, t.base); }
    $('sp-prev').innerHTML = (e.cur !== t.base ? `≈ ${_spFmtU(x.tot, t.base)}　` : '') + `<span class="ok">✓ ${x.owed[t.me] ? '我分 ' + _spFmtU(x.owed[t.me], t.base) : '我不用分'}</span>`;
  } else $('sp-prev').innerHTML = `<span class="warn">${esc(err)}</span>`;
}
async function _spExpSave(){
  const ov = _spOv(); if(!ov) return;
  const e = _spEdRead(), t = _spT(ov._tid), cfg = await _ldCfg();
  const err = _spCheck(t, e); if(err){ toast(err); return; }
  const out = { id:ov._old ? ov._old.id : _spUid('e'), kind:'exp', date:e.date, title:e.title || _ldCat(cfg, 'out', e.cat).name, cat:e.cat,
    amount:e.amount, cur:e.cur, rate:e.cur === t.base ? 1 : e.rate, mode:e.mode, parts:{}, at:ov._old ? ov._old.at : Date.now() };
  for(const [k, v] of Object.entries(e.parts)) if(v > 0) out.parts[k] = e.mode === 'eq' ? 1 : v;
  if(e.payers){
    const p = Object.entries(e.payers).filter(([, v]) => v > 0);
    if(p.length === 1) out.payer = p[0][0]; else out.payers = Object.fromEntries(p);
  } else out.payer = e.payer;
  if(e.cur !== t.base) t.rates[e.cur] = out.rate;
  t.lastCur = e.cur; t.at = Date.now();
  const i = t.exps.findIndex(x => x.id === out.id);
  if(i >= 0){ if(ov._old && ov._old.by) out.by = ov._old.by; t.exps[i] = out; } else t.exps.push(out);
  if(typeof _shMark === 'function') _shMark(t, out.id);
  if(ov._acc){ t.payAcc = t.payAcc || {}; t.payAcc[out.id] = ov._acc; }
  if(ov._ph !== ov._ph0) await (ov._ph ? setSetting('sp_ph_' + out.id, ov._ph) : dd('settings', 'sp_ph_' + out.id).catch(() => {}));
  await _spSave();
  if(typeof _shSoon === 'function') _shSoon(t.id);
  // 從已記的帳移過來：那筆改成這次分帳「我分攤的部分」（id、明細、照片、活動都留著，金額由分帳更新，不會重複）
  const px = ov._pre && ov._pre.tx;
  if(px && t.auto){
    const mk = px.date.slice(0, 7), L = await _ldMonth(mk), x = L.find(y => y.id === px.id);
    if(x && !x.sp){ const mm = await _ldMemoCur(ov._pre.memo, x.fx); if(mm) x.memo = mm; else delete x.memo; x.sp = t.id + ':' + out.id; await _ldSaveMonth(mk, L); }
    ov._pre.tx = null;
  }
  ov.remove();
  toast((i >= 0 ? '已更新 ' : '已記下 ') + _spFmtA(out.amount, out.cur));
  spTrip(t.id, 'list');
  _spAuto(t.id);
}
async function _spExpDel(tid, eid){
  if(!await askConfirm('刪除這筆？', '刪掉後結餘會重算。', '刪除', '取消', 'danger')) return;
  const t = _spT(tid); t.exps = t.exps.filter(x => x.id !== eid); t.at = Date.now();
  if(typeof _shMark === 'function') _shMark(t, eid, true);
  if(t.payAcc) delete t.payAcc[eid];
  dd('settings', 'sp_ph_' + eid).catch(() => {});
  await _spSave(); _spOv()?.remove(); spTrip(tid);
  if(typeof _shSoon === 'function') _shSoon(tid);
  _spAuto(tid);
}

// ── 還款 ───────────────────────────────────────────────────
function spPay(tid, from, to, u, eid){
  const t = _spT(tid); if(!t) return;
  const old = eid ? t.exps.find(x => x.id === eid) : null;
  const d = _spDec(t.base);
  from = old ? old.from : from || t.members.find(m => m.id !== t.me)?.id || t.me;
  to = old ? old.to : to || t.me;
  const amt = old ? old.amount : u ? u / 10 ** d : '';
  const sel = (id, v) => `<select id="${id}">${t.members.map(m => `<option value="${m.id}"${m.id === v ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`;
  const ov = _ldSheet('sp-ed', old ? '編輯還款' : '記一筆還款', `
    <div class="ld-row2"><label><span>誰還錢</span>${sel('sp-pf', from)}</label><label><span>還給誰</span>${sel('sp-pt', to)}</label></div>
    <div class="ld-amtbox spl-amtbox"><input id="sp-pa" inputmode="decimal" placeholder="0" value="${amt}"><span class="spl-cur">${t.base}</span></div>
    <div class="ld-row2"><label><span>日期</span><input type="date" id="sp-pd" value="${old ? old.date : today()}"></label></div>
    <div class="plan-ed-actions">
      ${old ? `<button class="plan-ed-del" onclick="_spExpDel('${t.id}','${old.id}')">刪除</button>` : ''}
      <button class="plan-ed-save" onclick="_spPaySave()">儲存</button>
    </div>`);
  ov._tid = tid; ov._old = old;
}
async function _spPaySave(){
  const ov = _spOv(); if(!ov) return;
  const t = _spT(ov._tid), $ = id => document.getElementById(id);
  const from = $('sp-pf').value, to = $('sp-pt').value, amount = _ldEval($('sp-pa').value), d = _spDec(t.base);
  if(from === to){ toast('還錢的和收錢的是同一個人'); return; }
  if(!(amount > 0)){ toast('請輸入金額'); return; }
  const o = { id:ov._old ? ov._old.id : _spUid('p'), kind:'pay', date:$('sp-pd').value || today(), title:'還款', amount:Math.round(amount * 10 ** d) / 10 ** d,
    cur:t.base, from, to, at:ov._old ? ov._old.at : Date.now() };
  const i = t.exps.findIndex(x => x.id === o.id);
  if(i >= 0){ if(ov._old && ov._old.by) o.by = ov._old.by; t.exps[i] = o; } else t.exps.push(o);
  if(typeof _shMark === 'function') _shMark(t, o.id);
  t.at = Date.now(); await _spSave(); ov.remove();
  if(typeof _shSoon === 'function') _shSoon(t.id);
  toast(`已記下：${_spN(t, from)} 還給 ${_spN(t, to)} ${_spFmtA(o.amount, t.base)}`);
  spTrip(t.id);
  _spAuto(t.id);
}
async function _spPayAll(tid){
  const t = _spT(tid), tr = _spSettle(t, _spCalc(t).bal); if(!tr.length) return;
  if(!await askConfirm('全部記為已還？', tr.map(x => `${_spN(t, x.from)} → ${_spN(t, x.to)}　${_spFmtU(x.u, t.base)}`).join('\n') + '\n\n會記 ' + tr.length + ' 筆還款，之後還能個別刪掉。', '記為已還', '取消')) return;
  const d = _spDec(t.base), now = Date.now();
  tr.forEach((x, i) => { const p = { id:_spUid('p') + i, kind:'pay', date:today(), title:'還款', amount:x.u / 10 ** d, cur:t.base, from:x.from, to:x.to, at:now + i };
    t.exps.push(p); if(typeof _shMark === 'function') _shMark(t, p.id); });
  t.at = now; await _spSave(); toast('✓ 已結清'); spTrip(tid);
  if(typeof _shSoon === 'function') _shSoon(tid);
  _spAuto(tid);
}

// ── 分享結算、匯出 ───────────────────────────────────────────
// 共享中（朋友還能看）就附上明細連結
async function _spGuestLink(t){
  const sh = t.share; if(!sh || sh.gone || typeof _shStatus !== 'function' || _shStatus(sh) === 'off') return '';
  try{ const c = await _shConf(); return c.url ? _shLink(c.url, sh.tok) : ''; }catch(e){ return ''; }
}
async function _spText(t){
  const c = _spCalc(t), B = t.base, tr = _spSettle(t, c.bal), pay = await getSetting('split_payinfo', ''), link = await _spGuestLink(t);
  const meN = _spN(t, t.me);
  return [`✈️ ${t.name} 分帳`, `總花費 ${_spFmtU(c.spend, B)}（${c.n} 筆，${t.members.length} 人）`, '',
    '每個人：', ...t.members.map(m => `・${m.name}　付了 ${_spFmtU(c.paid[m.id] || 0, B)}，花了 ${_spFmtU(c.owed[m.id] || 0, B)}`), '',
    tr.length ? '怎麼還：' : '✓ 已經結清', ...tr.map(x => `・${_spN(t, x.from)} → ${_spN(t, x.to)}　${_spFmtU(x.u, B)}`),
    ...(pay && tr.some(x => x.to === t.me) ? ['', `付給${meN}：${pay}`] : []),
    ...(link ? ['', '明細（也可以自己記）：' + link] : [])].join('\n');
}
async function _spSendText(txt, done){
  try{ if(navigator.share){ await navigator.share({ text:txt }); return; } }catch(e){ if(e && e.name === 'AbortError') return; }
  try{ await navigator.clipboard.writeText(txt); toast(done || '已複製，可以貼到 LINE'); }
  catch(e){ askInput('要傳的文字', '自己複製下面的文字', txt, { multiline:true }); }
}
async function _spShare(tid){ _spSendText(await _spText(_spT(tid)), '結算已複製，可以貼到 LINE'); }
// 提醒某個人：只講他要付誰、多少（參考 LINE 分帳機器人「傳明細連結提醒付款」、Splitwise 的 Remind）
async function _spRemind(tid, from, to, u){
  const t = _spT(tid); if(!t) return;
  const pay = to === t.me ? await getSetting('split_payinfo', '') : '', link = await _spGuestLink(t);
  const txt = [`${_spN(t, from)} 你好～「${t.name}」的分帳算好了：`, `你要付給 ${_spN(t, to)} ${_spFmtU(u, t.base)}${_spCur(t.base)[2] ? '' : ' 元'}`,
    ...(pay ? ['付款方式：' + pay] : []), ...(link ? ['明細：' + link] : [])].join('\n');
  _spSendText(txt, '提醒文字已複製，可以傳給 ' + _spN(t, from));
}
function _spCsv(tid){
  const t = _spT(tid), cfg = _LD.cfg, q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', d = _spDec(t.base);
  const L = t.exps.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0));
  if(!L.length){ toast('還沒有帳目'); return; }
  const rows = [['日期', '項目', '分類', '幣別', '金額', '匯率', '換算 ' + t.base, '誰付的', ...t.members.map(m => m.name + ' 分攤')]];
  L.forEach(e => {
    const x = _spExpU(t, e);
    const who = e.kind === 'pay' ? _spN(t, e.from) + ' 還給 ' + _spN(t, e.to) : Object.entries(x.paid).map(([k, u]) => _spN(t, k) + (Object.keys(x.paid).length > 1 ? ' ' + u / 10 ** d : '')).join('、');
    rows.push([e.date, e.title, e.kind === 'pay' ? '還款' : _ldCat(cfg, 'out', e.cat).name, e.cur, e.amount, e.kind === 'pay' ? 1 : e.rate, x.tot / 10 ** d, who,
      ...t.members.map(m => e.kind === 'pay' ? '' : (x.owed[m.id] || 0) / 10 ** d)]);
  });
  dl('﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), '分帳_' + t.name.replace(/[\\/:*?"<>|]/g, '_') + '.csv', 'text/csv');
  toast('已匯出 ' + L.length + ' 筆');
}

// ── 設定 ───────────────────────────────────────────────────
async function _spSetSave(tid){
  const t = _spT(tid), $ = id => document.getElementById(id), cfg = await _ldCfg(), old = t.name;
  const name = $('sp-s-name').value.trim(); if(name) t.name = name;
  // 活動：換了就換；沒換、名稱改了，同名的活動一起改
  const sel = $('sp-s-ev'), e0 = t.ev && typeof _evGet === 'function' && _evGet(cfg, t.ev);
  if(sel && sel.value !== (e0 ? e0.id : '')) await _spSetEv(t, sel.value, cfg);
  else if(e0 && t.name !== old && e0.name === old.slice(0, 24)){ e0.name = t.name.slice(0, 24); await _ldSaveCfg(); }
  const names = new Set();
  for(const i of document.querySelectorAll('#sp-tr [data-m]')){
    const m = t.members.find(x => x.id === i.dataset.m), v = i.value.trim().slice(0, 12);
    if(m && v) m.name = v;
  }
  t.members.forEach(m => names.add(m.name));
  let seq = t.members.reduce((s, m) => Math.max(s, +m.id.slice(1) || 0), 0);
  for(const n of _spSplitNames($('sp-s-add').value)){ if(!names.has(n) && t.members.length < 30){ t.members.push({ id:'m' + (++seq), name:n.slice(0, 12) }); names.add(n); } }
  if(!t.exps.length) t.base = $('sp-s-base').value || t.base;
  document.querySelectorAll('#sp-tr [data-r]').forEach(i => { const v = _spRateNum(i.value); if(v > 0) t.rates[i.dataset.r] = v; });
  t.at = Date.now();
  if(typeof _shMeta === 'function') _shMeta(t);
  const pi = $('sp-s-payinfo'); if(pi) await setSetting('split_payinfo', pi.value.trim().slice(0, 80));
  await _spSave(); toast('已儲存'); spTrip(tid, 'set');
  if(typeof _shSoon === 'function') _shSoon(tid);
  _spAuto(tid);
}
async function _spMemDel(tid, mid){
  const t = _spT(tid);
  if(!await askConfirm(`移除「${_spN(t, mid)}」？`, '這個人沒有任何帳目才能移除。', '移除', '取消')) return;
  t.members = t.members.filter(m => m.id !== mid); t.at = Date.now();
  if(typeof _shMeta === 'function') _shMeta(t, mid);
  await _spSave(); spTrip(tid, 'set');
  if(typeof _shSoon === 'function') _shSoon(tid);
}
async function _spDelTrip(tid){
  const t = _spT(tid);
  const shared = t.share && !t.share.gone;
  if(!await askConfirm(`刪除「${t.name}」？`, '整個分帳群組和裡面的帳目都會刪掉，無法復原（雲端備份裡的舊版本還在）。已經記進你記帳的那幾筆不會刪。' + (shared ? '\n\n這個群組正在共享：朋友的連結也會一起失效。' : ''), '刪除', '取消', 'danger')) return;
  if(shared){ try{ await _shPost({ action:'drop', tok:t.share.tok }); }catch(e){ toast('雲端上的分享沒刪到（連結到期後就會失效）', 3500); } }
  _SP.trips = _SP.trips.filter(x => x.id !== tid); await _spSave();
  document.getElementById('sp-tr')?.remove(); ledgerSplit();
}

// ── 跟我的記帳連動（v4.85）──────────────────────────────────
//   我分攤的 → 記帳裡的「支出」（sp:'群組id:帳目id'），統計、預算、活動都算得到
//   勾「帳戶也對得上」（參考 Moze、Splitwise＋記帳 App 的應收應付做法）多一個帳戶「🤝 分帳往來」：
//     · 我分攤的支出記在「分帳往來」
//     · 我先付的錢：從我的帳戶 → 分帳往來（轉帳，sp:'…:p'）
//     · 我還別人：我的帳戶 → 分帳往來；別人還我：分帳往來 → 我的帳戶
//     所以「分帳往來」的餘額＝我在這個群組的結餘（正的＝別人欠我），真的帳戶只扣真的付出去的錢
//   開了「自動」：這裡新增、修改、刪除、朋友記的同步回來，都會自動更新（重算一次，不會重複）
//   你在記帳裡改的分類、（轉帳那筆的）帳戶會保留
const _SP_ACC = 'split';
const _SPA = { timer:{}, bg:0 };
async function _spFlowAcc(cfg){
  const a = cfg.accs.find(x => x.id === _SP_ACC);
  if(!a){ cfg.accs.push({ id:_SP_ACC, name:'分帳往來', icon:'🤝', init:0 }); await _ldSaveCfg(); }
  else if(a.hidden){ a.hidden = false; await _ldSaveCfg(); }
}
function _spAuto(tid, ms){
  const t = _spT(tid); if(!t || !t.auto) return;
  clearTimeout(_SPA.timer[tid]);
  _SPA.timer[tid] = setTimeout(async () => {
    try{
      const r = await _spLedger(_spT(tid));
      if(r && r.add + r.upd + r.del && document.getElementById('ledger-body')) renderLedger();
    }catch(e){ console.warn('split→ledger', e); }
  }, ms || 400);
}
// 記帳頁打開時：共享中、有連動記帳的群組，順便拿朋友新記的（每 2 分鐘最多一次）
async function _spBg(){
  if(Date.now() - _SPA.bg < 60000 || typeof _shSync !== 'function') return;
  _SPA.bg = Date.now();
  for(const t of await _spLoad())
    if(t.auto && t.share && !t.share.gone && _shStatus(t.share) !== 'off' && Date.now() - (t.share.last || 0) > 120000) _shSync(t.id, true);
}
async function _spLedger(t){
  if(!t) return null;
  const cfg = await _ldCfg(), d = _spDec(t.base), k = t.base === 'TWD' ? 1 : +t.twd;
  if(!(k > 0)) return null;
  if(t.flow) await _spFlowAcc(cfg);
  const real = id => id && id !== _SP_ACC && cfg.accs.some(a => a.id === id) ? id : '';
  const acc0 = real(t.acc) || (cfg.accs.find(a => !a.hidden && a.id !== _SP_ACC) || {}).id || '';
  const ev = t.ev && typeof _evGet === 'function' && _evGet(cfg, t.ev) ? t.ev : '';
  if(ev) await _spEvFit(t, cfg);
  const money = u => Math.round(u / 10 ** d * k * 100) / 100;
  const visCat = id => cfg.cats.out.some(c => c.id === id && !c.hidden) ? id : (cfg.cats.out.find(c => c.id === 'other' && !c.hidden) || cfg.cats.out.find(c => !c.hidden) || {}).id || '';
  const pre = t.id + ':', want = {}, tag = `✈️ ${t.name}｜`;
  for(const e of t.exps){
    const x = _spExpU(t, e);
    if(e.kind === 'exp'){
      const u = x.owed[t.me] || 0;
      if(u) want[pre + e.id] = { type:'out', date:e.date, amount:money(u), cat:visCat(e.cat), acc:t.flow ? _SP_ACC : '', note:(tag + e.title).slice(0, 80) };
      const p = t.flow ? x.paid[t.me] || 0 : 0;
      if(p) want[pre + e.id + ':p'] = { type:'tr', date:e.date, amount:money(p), real:real((t.payAcc || {})[e.id]), toSplit:true, note:(tag + e.title + '（我先付）').slice(0, 80) };
    } else if(t.flow && e.from !== e.to && (e.from === t.me || e.to === t.me)){
      want[pre + e.id] = { type:'tr', date:e.date, amount:money(x.tot), real:'', toSplit:e.from === t.me,
        note:(tag + (e.from === t.me ? '我還給 ' + _spN(t, e.to) : _spN(t, e.from) + ' 還我')).slice(0, 80) };
    }
  }
  // 找出這個群組舊的那幾筆（舊的 id、分類、帳戶、活動沿用）
  const olds = {}, dirty = new Set(), adds = {};
  (await da('settings')).forEach(r => { if(/^ledger_\d{4}-\d{2}$/.test(r.key) && Array.isArray(r.value))
    r.value.forEach(x => { if(x.sp && x.sp.startsWith(pre)){ olds[x.sp] = x; dirty.add(r.key.slice(7)); } }); });
  let add = 0, upd = 0;
  for(const [sp, w] of Object.entries(want)){
    const o = olds[sp], mk = w.date.slice(0, 7);
    let tx;
    if(w.type === 'out'){
      const acc = w.acc || real(o && o.type === 'out' && o.acc) || acc0;
      tx = { ...(o || {}), type:'out', cat:o && o.type === 'out' ? o.cat : w.cat, acc, acc2:'' };
      if(ev) tx.ev = ev;               // 群組沒指定活動：保留你在記帳裡自己歸的
    } else {
      const oReal = o && o.type === 'tr' ? real(o.acc === _SP_ACC ? o.acc2 : o.acc) : '';
      const r = w.real || oReal || acc0;
      tx = { ...(o || {}), type:'tr', cat:'', acc:w.toSplit ? r : _SP_ACC, acc2:w.toSplit ? _SP_ACC : r };
      delete tx.ev;
    }
    delete tx.fx;
    Object.assign(tx, { id:o ? o.id : 't' + Date.now() + Math.random().toString(36).slice(2, 6), date:w.date, amount:w.amount, note:w.note, at:o ? o.at : Date.now(), sp });
    if(!o) add++;
    else if(['type', 'date', 'amount', 'note', 'acc', 'acc2', 'cat', 'ev'].some(f => (o[f] || '') !== (tx[f] || ''))) upd++;
    delete olds[sp];
    (adds[mk] = adds[mk] || []).push(tx); dirty.add(mk);
  }
  const del = Object.keys(olds).length;
  // 寫之前重讀那個月（這段時間你剛好記了別的帳也不會被蓋掉）
  if(add + upd + del) for(const mk of dirty) await _ldSaveMonth(mk, (await _ldMonth(mk)).filter(x => !(x.sp && x.sp.startsWith(pre))).concat(adds[mk] || []));
  t.synced = Date.now(); await _spSave();
  return { add, upd, del };
}
async function _spToLedger(tid){
  const t = _spT(tid), cfg = await _ldCfg();
  let acc = t.acc; try{ if(!acc) acc = localStorage.getItem('yc_ld_lastacc') || ''; }catch(e){}
  if(!cfg.accs.some(a => a.id === acc && !a.hidden && a.id !== _SP_ACC)) acc = (cfg.accs.find(a => !a.hidden && a.id !== _SP_ACC) || {}).id || '';
  const first = t.auto == null && !t.synced;
  const ov = _ldSheet('sp-sync', '📒 跟我的記帳連動', `
    <div class="gc-dim">每筆分到你身上的金額，會記成你的一筆支出（備註「✈️ ${esc(t.name)}｜項目」），統計、預算、活動都算得到，不會重複。</div>
    <label class="spl-ck"><input type="checkbox" id="sp-sy-auto"${first || t.auto ? ' checked' : ''}><span><b>自動更新</b><small>之後新增、修改、刪除，包括朋友記的，都自動更新到記帳</small></span></label>
    <label class="spl-ck"><input type="checkbox" id="sp-sy-flow"${first || t.flow ? ' checked' : ''}><span><b>帳戶餘額也對得上</b><small>我先付的錢從帳戶轉到「🤝 分帳往來」，還款記成轉帳；分帳往來的餘額＝別人欠我（負的是我欠人）。不勾就只記我分攤的支出</small></span></label>
    <div class="ld-row2"><label><span>預設帳戶（我付錢、收錢用的）</span><select id="sp-sy-acc">${cfg.accs.filter(a => !a.hidden && a.id !== _SP_ACC).map(a => `<option value="${a.id}"${a.id === acc ? ' selected' : ''}>${a.icon} ${esc(a.name)}</option>`).join('')}</select></label>
      ${t.base !== 'TWD' ? `<label><span>1 ${t.base} ＝幾台幣</span><input id="sp-sy-rate" inputmode="decimal" value="${t.twd || ''}"></label>` : ''}</div>
    ${typeof _evList === 'function' ? (() => {
      const f = t.exps.map(e => e.date).sort()[0] || today();
      const evs = _evList(cfg).filter(e => !e.done || e.id === t.ev);
      const def = t.ev != null && (t.ev === '' || _evGet(cfg, t.ev)) ? t.ev : ((evs.find(e => _evIn(e, f)) || {}).id || '__new');
      return `<div class="ld-row2"><label><span>歸到活動</span><select id="sp-sy-ev">${_spEvOpts(cfg, def, t.name)}</select></label></div>
        <div class="gc-dim">歸到活動後，活動總覽會把這次分帳和你自己另外花的一起算。</div>`; })() : ''}
    <div class="plan-ed-actions">
      ${t.auto ? `<button class="plan-ed-del" onclick="_spLdOff('${t.id}')">停止自動</button>` : ''}
      <button class="plan-ed-save" onclick="_spSyncGo('${t.id}')">${t.synced ? '儲存並更新記帳' : '記進記帳'}</button></div>`);
  return ov;
}
async function _spLdOff(tid){
  const t = _spT(tid); t.auto = false; await _spSave();
  document.getElementById('sp-sync')?.remove();
  toast('已停止自動更新（已經記進去的不會刪）'); spTrip(tid, 'set');
}
async function _spSyncGo(tid){
  const t = _spT(tid), cfg = await _ldCfg(), $ = id => document.getElementById(id);
  if(t.base !== 'TWD'){ const k = _spRateNum($('sp-sy-rate').value); if(!(k > 0)){ toast('請填 1 ' + t.base + ' 等於幾台幣'); return; } t.twd = k; }
  t.acc = $('sp-sy-acc').value;
  t.auto = $('sp-sy-auto').checked;
  t.flow = $('sp-sy-flow').checked;
  // 歸到活動
  if($('sp-sy-ev')) await _spSetEv(t, $('sp-sy-ev').value, cfg);
  const r = await _spLedger(t);
  $('sp-sync')?.remove();
  toast(r && r.add + r.upd + r.del ? `記帳：新增 ${r.add} 筆${r.upd ? `、更新 ${r.upd} 筆` : ''}${r.del ? `、刪掉 ${r.del} 筆` : ''}${t.auto ? '，之後會自動更新' : ''}` : '記帳裡已經是最新的' + (t.auto ? '，之後會自動更新' : ''), 3500);
  if(typeof renderLedger === 'function') renderLedger();
  spTrip(tid, 'set');
}

// ── 從記帳過來 ─────────────────────────────────────────────
// 記帳裡點到分帳記的那筆：說明＋打開分帳
async function _spLdNote(sp){
  const [tid, eid] = String(sp).split(':'), t = (await _spLoad()).find(x => x.id === tid);
  if(!t) return `<div class="spl-ldnote">✈️ 這筆是分帳記的（那個分帳群組已經刪了，這筆可以自己改）</div>`;
  // 自動更新的：金額、日期、類型跟著分帳走，這裡鎖住（改了也會被蓋回去）
  if(t.auto){
    document.querySelectorAll('#ld-type button, #ld-amt, #ld-cur, #ld-date, #ld-note').forEach(x => { x.disabled = true; });
    document.querySelectorAll('#ld-ed .ld-ops, #ld-amth, #ld-ed .plan-ed-del').forEach(x => { x.style.display = 'none'; });   // 刪了也會再長回來
    const a = document.getElementById('ld-acc'); if(a && a.value === _SP_ACC) a.disabled = true;
  }
  return `<div class="spl-ldnote">✈️ 分帳「${esc(t.name)}」${t.auto ? '自動' : ''}記的：金額、日期跟著分帳${t.auto ? '' : '（重新記進記帳會更新）'}，要改或刪請到分帳；這裡可以改${document.querySelector('#ld-type .on')?.dataset.v === 'tr' ? '帳戶' : '分類'}。
    <button onclick="_spOpenFromLd('${tid}','${eid}')">打開分帳</button></div>`;
}
function _spOpenFromLd(tid, eid){
  document.getElementById('ld-ed')?.remove();
  spTrip(tid, 'list').then(() => { const t = _spT(tid), e = t && t.exps.find(x => x.id === eid); if(e) e.kind === 'pay' ? spPay(tid, null, null, null, eid) : spExp(tid, eid); });
}
// 記帳「記一筆」裡的「✈️ 跟朋友分」：把這筆帶去分帳（分帳群組有連動記帳的話，記帳那邊自動變成我分攤的那份）
async function _spLdBtn(){
  const box = document.getElementById('ld-spbtn'), ov = document.getElementById('ld-ed'); if(!box || !ov) return;
  const L = await _spLoad();
  box.innerHTML = ov._type === 'out' && (L.length || !ov._t) ? `<button class="spl-ldbtn" onclick="_spFromLd()">✈️ 這筆要跟朋友分</button>` : '';
}
async function _spFromLd(){
  const ov = document.getElementById('ld-ed'); if(!ov) return;
  const amount = _ldEval(document.getElementById('ld-amt').value);
  if(!(amount > 0)){ toast('先輸入金額'); return; }
  const cur = document.getElementById('ld-cur').value, fxr = cur === 'TWD' ? 0 : _ldFxR();
  const pre = { amount, cur, fxr, title:document.getElementById('ld-note').value.trim(), cat:ov._cat, date:document.getElementById('ld-date').value || today(), acc:document.getElementById('ld-acc').value,
    tx:ov._t && !ov._t.sp ? { date:ov._t.date, id:ov._t.id } : null, memo:(document.getElementById('ld-memo')?.value || '').trim() };
  const L = (await _spLoad()).slice().sort((a, b) => (b.at || 0) - (a.at || 0));
  if(!L.length){ ov.remove(); toast('先建一個分帳群組（例如這趟旅行、室友），再回來按這筆', 4000); return ledgerSplit(); }
  const go = async tid => {
    document.getElementById('sp-pick')?.remove();
    // 這個分帳沒連動記帳：這筆只會在分帳裡，先問要不要開（不然記帳這邊等於沒記）
    const t = _spT(tid);
    if(t && !t.auto && await askConfirm('這個分帳還沒連動記帳', `開了之後，「${t.name}」裡分到你的金額會自動記進記帳（你先付的也會從帳戶扣）${pre.tx ? '，這筆會改成你分攤的部分' : ''}。不開，這筆就只記在分帳裡${pre.tx ? '，記帳這筆照原本的不動' : ''}。`, '開啟連動', '只記在分帳', 'primary')){
      t.auto = true; if(t.flow == null) t.flow = true; if(!t.acc) t.acc = pre.acc;
      if(t.base !== 'TWD' && !(+t.twd > 0)){ const x = await fxRate(t.base, 'TWD'); if(x) t.twd = x.r; }   // 外幣群組要有換台幣的匯率
      await _spSave();
    }
    ov.remove(); spTrip(tid, 'list').then(() => spExp(tid, null, pre));
  };
  if(L.length === 1) return go(L[0].id);
  window._spPickGo = go;
  _ldSheet('sp-pick', '要記到哪個分帳？', L.map(t => `<div class="ld-row" onclick="_spPickGo('${t.id}')"><span class="ld-ic">${t.share && !t.share.gone ? '🔗' : '✈️'}</span>
    <span class="ld-tx"><b>${esc(t.name)}</b><small>${t.members.length} 人${t.auto ? ' · 📒 自動記帳' : ''}</small></span></div>`).join(''));
}
