// ════════════════════════════════════════════════════════════
// 【記帳】AI 輔助（v4.97 起；共用呼叫在 ai.js）
//   📷 拍收據：Gemini 讀出店名、金額、幣別、日期、分類，填進「記一筆」表單，按儲存才記。
//      照片只拿來辨識；「保留收據照片」打開才存這支手機（settings 'ld_ph_帳目id'，不進雲端備份）
//   ✍ 一句話記帳（參考 Gullak）：「昨天午餐 120 現金、捷運 30」→ 一筆就填表單，多筆列出來勾選後記下
//   名稱規則：只寫店家／品牌的通用名稱，台灣有慣用中文名就用中文名；已經記過的同一家店沿用舊寫法
//   整理舊名稱：把寫法不同的同一家店列出「舊名 → 新名」，勾選的才改，只改備註
//   通知記帳（v4.98）：待確認卡片可拍收據補名稱、分類；記一筆拍的收據若對到待確認的通知，可合併成一筆（不重複記）
//   月摘要（v4.99）：統計頁只送各分類合計、預算和最大幾筆給 AI，寫出這個月錢花在哪、和上個月比
// ════════════════════════════════════════════════════════════
const _AI_RULE = '名稱規則：只寫店家或品牌的通用名稱，不含分店、地址、統編；台灣有慣用中文名就用中文名（例：スターバックス→星巴克、세븐일레븐→7-ELEVEN），' +
  '沒有就用原文常見寫法；連鎖品牌固定同一種寫法（7-11、小七、統一超商 都寫 7-ELEVEN）；不是店家的（午餐、房租、薪水）照原意簡短寫。';
const _AI_PH = 'ld_keep_ph';
// 外文品項翻譯規則（拍收據、翻譯已記的明細共用）
const _AI_TR = '外文品項寫成「繁體中文翻譯（原文）」，翻譯要準確、用台灣慣用說法（例：ツナマヨおにぎり → 鮪魚美乃滋飯糰（ツナマヨおにぎり）、Iced Americano → 冰美式咖啡（Iced Americano）、値引 → 折扣（値引）、消費税 → 消費稅（消費税））；' +
  '收據上的縮寫、簡稱先依店家類型判斷完整品名再翻；品牌、店名、專有名詞用台灣通用譯名，沒有就用英文或羅馬拼音；中文部分不可留日文假名、韓文，日文漢字改成台灣用字（本体→本體）；括號裡只放收據原文；尺寸、口味、數量單位照實翻出。真的無法確定意思的，照原文寫並在後面加（?），不要亂翻。';

// 已記過的名稱（最常用的在前），給 AI 沿用同一種寫法
async function _aiNames(){
  const c = {};
  for(const t of await _ldAllTx()) if(t.type !== 'tr' && !t.sp && t.note) c[t.note] = (c[t.note] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}
const _aiCatList = (cfg, type) => cfg.cats[type].filter(c => !c.hidden).map(c => c.id + '=' + c.name).join('、');

// ── 記一筆：📷 拍收據、✍ 一句話（有金鑰才出現）──────────────
async function _aiLdInit(){
  const box = document.getElementById('ai-ld'); if(!await aiHasKey()) return;
  document.getElementById('ld-memotr')?.removeAttribute('hidden');
  if(!box) return;
  const ov = document.getElementById('ld-ed');
  // 已記的帳（例如刷卡通知記的）：補拍收據，只補名稱、分類、明細、照片，金額日期照原本的
  if(ov && ov._t){ box.innerHTML = `<div class="ai-bar rc"><label>📷 補拍收據<input type="file" accept="image/*" capture="environment" hidden onchange="_aiScan(this)"></label>
    <label>🖼 從相簿選收據<input type="file" accept="image/*" hidden onchange="_aiScan(this)"></label></div>`; return; }
  box.innerHTML = `<div class="ai-bar"><input id="ai-line" placeholder="一句話記帳，例：昨天午餐120現金" enterkeyhint="go" onkeydown="event.key==='Enter'&&_aiLine()">
    <button onclick="_aiLine()" aria-label="AI 填入">✨</button>
    <label aria-label="拍收據">📷<input type="file" accept="image/*" capture="environment" hidden onchange="_aiScan(this)"></label>
    <label aria-label="從相簿選收據">🖼<input type="file" accept="image/*" hidden onchange="_aiScan(this)"></label></div><div id="ai-match"></div>`;
}
// 收據 → { name, amount, currency, date, cat, ph }（cat 只會是 type 那邊現有的分類，不是就留空；ph：要保留時的縮圖）
async function _aiReceipt(f, type){
  const cfg = await _ldCfg(), tp = type === 'in' ? 'in' : 'out', curs = _ldCurs();
  const names = (await _aiNames()).slice(0, 200).map(x => x[0]), img = await aiImg(f);
  const r = await aiCall([{ text:'這是一張收據或發票的照片。讀出：店家名稱、實付總金額（含稅、扣除折扣後的最後金額，不是小計）、幣別、消費日期。\n' + _AI_RULE +
    (names.length ? '\n以下是已經記過的名稱，同一家店請完全沿用這裡的寫法：' + names.join('、') : '') +
    '\n分類從這些 id 選一個最合適的：' + _aiCatList(cfg, tp) +
    '\n幣別用 ISO 代碼，只能是：' + curs.join('、') + '，不在其中就填 OTHER。日期 YYYY-MM-DD，民國年要換成西元，看不到就留空。看不出是收據就 amount 填 0。' +
    '\nitems：收據上的每個品項（qty 數量；price 這個品項的小計），折扣、稅、服務費也各列一行（折扣 price 寫負數）；看不清楚或沒有明細就空陣列，不要猜。' +
    '\nitems 的 name：中文收據照寫。' + _AI_TR +
    '\n如果買的是吃的（餐廳、飲料、超商食物）：kcal 估收據上食物飲料的總熱量（大卡，依台灣常見份量，數量要乘進去），protein 估蛋白質克數，kbasis 一行簡短寫各項估多少；不是吃的 kcal、protein 填 0、kbasis 空字串。' }, aiPic(img.b64)], {
    type:'OBJECT', properties:{ name:{ type:'STRING' }, amount:{ type:'NUMBER' }, currency:{ type:'STRING' }, date:{ type:'STRING' }, cat:{ type:'STRING' },
      items:{ type:'ARRAY', items:{ type:'OBJECT', properties:{ name:{ type:'STRING' }, qty:{ type:'NUMBER' }, price:{ type:'NUMBER' } }, required:['name', 'price'] } },
      kcal:{ type:'NUMBER' }, protein:{ type:'NUMBER' }, kbasis:{ type:'STRING' } },
    required:['name', 'amount', 'currency', 'date', 'cat', 'items', 'kcal', 'protein', 'kbasis'] });
  if(!(r.amount > 0)) throw new Error('看不出是收據，請再拍清楚一點');
  r.name = String(r.name || '').trim().slice(0, 80);
  r.amount = Math.round(r.amount * 100) / 100;
  r.currency = String(r.currency || '').toUpperCase(); if(!curs.includes(r.currency)) r.currency = '';
  r.date = /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= today() ? r.date : '';
  if(!cfg.cats[tp].some(c => c.id === r.cat && !c.hidden)) r.cat = '';
  // 明細：「品名 ×數量　小計」一行一項
  r.memo = (Array.isArray(r.items) ? r.items : []).filter(x => x && String(x.name || '').trim()).slice(0, 60)
    .map(x => String(x.name).trim().slice(0, 100) + (x.qty > 1 ? ' ×' + +x.qty : '') + (+x.price ? '　' + _ldMoney(+x.price) : '')).join('\n').slice(0, 2000);
  if(r.memo && r.currency && r.currency !== 'TWD') r.memo = '（金額為 ' + r.currency + '）\n' + r.memo;   // 外幣收據：明細照收據幣別
  delete r.items;
  if(await getSetting(_AI_PH, false)) r.ph = (await aiImg(f, 1000, 0.7)).url;
  return r;
}
// 把一筆填進「記一筆」表單
async function _aiFill(r){
  const ov = document.getElementById('ld-ed'); if(!ov) return;
  if(ov._type !== (r.type || 'out')) _ldType(r.type || 'out');
  document.getElementById('ld-amt').value = String(r.amount);
  const cs = document.getElementById('ld-cur'), cur = r.currency || 'TWD';
  if(cs.value !== cur){ cs.value = cur; await _ldCur(); }
  if(r.date){ document.getElementById('ld-date').value = r.date; if(typeof _evEdDate === 'function') _evEdDate(); }
  if(r.name) document.getElementById('ld-note').value = r.name;
  if(r.cat){ ov._cat = r.cat; ov._catPicked = true; _ldRenderCats(); }
  const mm = document.getElementById('ld-memo'); if(r.memo && mm && !mm.value.trim()){ mm.value = r.memo; document.getElementById('ld-memod').open = true; }
  const a = document.getElementById('ld-acc'); if(r.acc && a && [...a.options].some(o => o.value === r.acc)) a.value = r.acc;
  ov._lkAi = r.kcal > 0 && r.kcal < 10000 ? { k:Math.round(r.kcal), p:Math.round(r.protein) || 0, b:String(r.kbasis || '').slice(0, 120) } : null;   // 吃的：AI 順便估的熱量（ledgerlink.js 帶進健康欄）
  _ldAmtHint(); _lkBox();
}
async function _aiScan(inp){
  const f = inp.files && inp.files[0]; inp.value = '';
  const ov = document.getElementById('ld-ed'); if(!f || !ov) return;
  const lbl = inp.parentElement, mb = document.getElementById('ai-match'), lt = lbl.firstChild.textContent;
  if(mb) mb.innerHTML = '';
  try{
    lbl.firstChild.textContent = lt.length > 2 ? '⏳ 辨識中…' : '⏳';
    const r = await _aiReceipt(f, ov._t ? ov._type : 'out');
    if(!document.getElementById('ld-ed')) return;
    if(ov._t) return _aiScanOld(ov, r);
    if(!r.currency) toast('幣別不在清單裡，請自己選幣別', 3500);
    await _aiFill(Object.assign({}, r, { currency:r.currency || document.getElementById('ld-cur').value }));
    if(r.ph){ ov._ph = r.ph; _ldPhR(); }
    if(!_aiMatch(r)) toast('已填好，請確認後按儲存', 3000);
  }catch(e){ toast(e.message || String(e), 3500); }
  finally{ lbl.firstChild.textContent = lt; }
}
// 已記的帳補收據：金額、幣別、日期不動（刷卡、通知記的才是實際扣款）；名稱空的才補名稱和分類；明細空的才填
//   台幣記的帳、收據是外幣：明細每行台幣用「這筆台幣 ÷ 收據總額」的實際匯率換算，加起來就是刷卡金額
async function _aiScanOld(ov, r){
  const $ = id => document.getElementById(id), note = $('ld-note'), mm = $('ld-memo'), got = [];
  if(r.name && !note.value.trim()){ note.value = r.name; got.push('名稱');
    if(r.cat && r.cat !== ov._cat){ ov._cat = r.cat; ov._catPicked = true; _ldRenderCats(); got.push('分類'); } }
  if(r.memo && !mm.value.trim()){
    const amt = _ldEval($('ld-amt').value), cur = $('ld-cur').value, fx = cur !== 'TWD' ? (_ldFxR() ? { c:cur, r:_ldFxR() } : null)
      : r.currency && r.currency !== 'TWD' && amt > 0 ? { c:r.currency, r:amt / r.amount } : null;
    mm.value = await _ldMemoCur(r.memo, fx); $('ld-memod').open = true; got.push('明細');
  }
  if(r.ph){ ov._ph = r.ph; _ldPhR(); got.push('照片'); }
  const cur = $('ld-cur').value, amt = _ldEval($('ld-amt').value), diff = (r.currency || cur) === cur && Math.abs(r.amount - amt) >= 1;
  toast((got.length ? '已補上' + got.join('、') : '名稱、明細已經有了，沒有改') + (diff ? `；收據 ${_ldMoney(r.amount)} 和這筆 ${_ldMoney(amt)} 不一樣，金額沒改，請確認` : '') + '，確認後按儲存', 4500);
}
// ✍ 一句話記帳：一筆就填表單；好幾筆就列出來勾選後一起記
async function _aiLine(){
  const inp = document.getElementById('ai-line'), s = (inp?.value || '').trim(); if(!s) return;
  const cfg = await _ldCfg(), curs = _ldCurs(), t0 = today(), names = (await _aiNames()).slice(0, 150).map(x => x[0]);
  const btn = inp.nextElementSibling;
  try{
    aiBusy(btn, true, '⏳');
    const L = await aiCall([{ text:`今天是 ${t0}（星期${'日一二三四五六'[new Date().getDay()]}）。把這段記帳的話拆成一筆一筆：「${s}」
type：out 支出、in 收入；amount 數字；currency 只能是 ${curs.join('、')}（沒說就 TWD）；date YYYY-MM-DD（沒說就今天）；
cat：支出從 ${_aiCatList(cfg, 'out')}，收入從 ${_aiCatList(cfg, 'in')} 選 id；
acc：帳戶從 ${cfg.accs.filter(a => !a.hidden && a.id !== 'split').map(a => a.id + '=' + a.name).join('、')} 選 id，沒說就空字串；
name：${_AI_RULE}${names.length ? '已經記過的名稱（同一個就沿用寫法）：' + names.join('、') : ''}
kcal、protein：買的是吃的就依台灣常見份量估熱量（大卡）和蛋白質（克），不是吃的填 0。` }],
      { type:'ARRAY', items:{ type:'OBJECT', properties:{ type:{ type:'STRING', enum:['out', 'in'] }, amount:{ type:'NUMBER' }, currency:{ type:'STRING' },
        date:{ type:'STRING' }, cat:{ type:'STRING' }, acc:{ type:'STRING' }, name:{ type:'STRING' }, kcal:{ type:'NUMBER' }, protein:{ type:'NUMBER' } },
        required:['type', 'amount', 'currency', 'date', 'cat', 'acc', 'name', 'kcal', 'protein'] } });
    const ok = (Array.isArray(L) ? L : []).filter(e => e.amount > 0 && (e.type === 'out' || e.type === 'in')).map(e => Object.assign(e, {
      amount:Math.round(e.amount * 100) / 100, name:String(e.name || '').trim().slice(0, 80),
      currency:curs.includes(String(e.currency).toUpperCase()) ? String(e.currency).toUpperCase() : 'TWD',
      date:/^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : t0,
      cat:cfg.cats[e.type].some(c => c.id === e.cat && !c.hidden) ? e.cat : '',
      acc:cfg.accs.some(a => a.id === e.acc && !a.hidden && a.id !== 'split') ? e.acc : '' }));
    if(!ok.length) throw new Error('看不出金額，請寫清楚一點，例如「午餐 120」');
    if(ok.length === 1){ await _aiFill(ok[0]); inp.value = ''; toast('已填好，請確認後按儲存', 3000); return; }
    const sh = _ldSheet('ai-multi', `✍ 一次記 ${ok.length} 筆`, `<div class="gc-dim">勾選的才會記，帳戶沒說的用表單上選的帳戶；記好可以再點進去改。</div>
      ${ok.map((e, i) => { const c = _ldCat(cfg, e.type, e.cat || (cfg.cats[e.type][0] || {}).id);
        return `<label class="ld-row ai-tidy"><input type="checkbox" checked data-i="${i}"><span class="ld-ic">${c.icon}</span>
        <span class="ld-tx"><b>${esc(e.name || c.name)}</b><small>${e.date.slice(5).replace('-', '/')} · ${esc(c.name)}${e.acc ? ' · ' + esc(_ldAcc(cfg, e.acc).name) : ''}</small></span>
        <span class="ld-amt ${e.type}">${e.type === 'out' ? '−' : '+'}${e.currency === 'TWD' ? '' : e.currency + ' '}${_ldMoney(e.amount)}</span></label>`; }).join('')}
      <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_aiLineSave()">記下勾選的</button></div>`);
    sh._L = ok; sh._acc = document.getElementById('ld-acc')?.value;
  }catch(e){ toast(e.message || String(e), 3500); }
  finally{ aiBusy(btn, false, '✨'); }
}
async function _aiLineSave(){
  const sh = document.getElementById('ai-multi'); if(!sh) return;
  const cfg = await _ldCfg(), pick = [...sh.querySelectorAll('input[data-i]:checked')].map(b => sh._L[b.dataset.i]);
  if(!pick.length){ toast('沒有勾選'); return; }
  const by = {};
  for(const [i, e] of pick.entries()){
    let amount = e.amount, fx = null;
    if(e.currency !== 'TWD'){
      const x = await fxRate(e.currency, 'TWD');
      if(!x){ toast(`查不到 ${e.currency} 匯率，這筆請手動記：${e.name}`, 4000); continue; }
      fx = { c:e.currency, a:e.amount, r:x.r }; amount = Math.round(e.amount * x.r);
    }
    const t = { id:'t' + Date.now() + i, date:e.date, type:e.type, amount, cat:e.cat || (cfg.cats[e.type].find(c => !c.hidden) || {}).id || '',
      acc:e.acc || sh._acc || (cfg.accs.find(a => !a.hidden && a.id !== 'split') || {}).id, acc2:'', note:e.name, at:Date.now() + i };
    if(fx) t.fx = fx;
    if(typeof _evAuto === 'function'){ const ev = _evAuto(cfg, e.date); if(ev) t.ev = ev.id; }
    (by[e.date.slice(0, 7)] ||= []).push(t);
  }
  let n = 0;
  for(const [mk, add] of Object.entries(by)){ await _ldSaveMonth(mk, (await _ldMonth(mk)).concat(add)); n += add.length; }
  sh.remove(); document.getElementById('ld-ed')?.remove();
  toast('已記 ' + n + ' 筆 ✓'); renderLedger();
}
// 待確認的通知裡有同一筆（日期差 1 天內、台幣金額相同或外幣換算差 3% 內）：提示合併，用通知的實際扣款金額和帳戶，名稱、分類用收據的
function _aiMatch(r){
  const box = document.getElementById('ai-match'); if(!box) return false;
  box.innerHTML = '';
  const items = typeof _LN !== 'undefined' ? _LN.items || [] : [];
  const twd = r.currency === 'TWD' ? r.amount : r.currency && +document.getElementById('ld-rate')?.value > 0 ? r.amount * +document.getElementById('ld-rate').value : 0;
  const d0 = r.date || document.getElementById('ld-date').value, day = s => Date.parse(s) / 864e5;
  const it = twd > 0 && items.filter(x => !x.p.weak && !x.p.skip && x.p.type === 'out').map(x => ({ x, a:(_LN.edit[x.id] || _lnDefaults(x)).amount }))
    .filter(o => o.a > 0 && Math.abs(o.a - twd) <= Math.max(1, twd * (r.currency === 'TWD' ? 0 : 0.03)) && Math.abs(day(o.x.date) - day(d0)) <= 1)
    .sort((a, b) => Math.abs(a.a - twd) - Math.abs(b.a - twd))[0];
  if(!it) return false;
  box.innerHTML = `<div class="ai-match">🔔 這張收據可能是「${esc(it.x.app)}」${+it.x.date.slice(5,7)}/${+it.x.date.slice(8)} 的通知（台幣 ${_ldMoney(it.a)}）
    <button class="plan-ed-save" onclick="_aiMerge('${it.x.id}')">合併成一筆</button><small>用通知的扣款金額和帳戶，名稱、分類用收據的；不合併就照常按儲存</small></div>`;
  return true;
}
async function _aiMerge(id){
  const ov = document.getElementById('ld-ed'), it = _LN.items.find(x => x.id === id); if(!ov || !it){ toast('這則通知已經處理過了'); return; }
  const e = Object.assign({}, _LN.edit[id] || _lnDefaults(it), { merchant:document.getElementById('ld-note').value.trim(), cat:ov._cat || (_LN.edit[id] || _lnDefaults(it)).cat });
  if(!_lkOk()) return;   // 連動勾了沒填，先別合併
  const memo = (document.getElementById('ld-memo')?.value || '').trim().slice(0, 2000);
  const t = await _lnRecord(it, memo ? { ...e, memo } : e, false);
  if(ov._ph) await setSetting('ld_ph_' + t.id, ov._ph);
  if(await _lkPut(t)){   // 記帳連動（ledgerlink.js）：合併的這筆也記，連動欄位補回帳目
    const mk = t.date.slice(0, 7), L = await _ldMonth(mk), i = L.findIndex(y => y.id === t.id);
    if(i >= 0){ L[i] = t; await _ldSaveMonth(mk, L); } }
  await _ldBudgetWarn(t);
  _lnDrop([id]); ov.remove(); _LD.month = t.date.slice(0, 7);
  toast('已合併記帳 ✓ ' + _ldMoney(t.amount)); renderLedger();
}
// 通知待確認卡片：拍收據補名稱、分類（金額照通知的實際扣款）
async function _aiLnScan(inp, id){
  const f = inp.files && inp.files[0]; inp.value = '';
  const it = _LN.items.find(x => x.id === id); if(!f || !it) return;
  const e = _LN.edit[id] || (_LN.edit[id] = _lnDefaults(it));
  try{
    toast('⏳ 辨識中…', 8000);
    const r = await _aiReceipt(f, e.type);
    if(r.name) e.merchant = r.name;
    if(r.cat) e.cat = r.cat;
    if(r.memo) e.memo = r.memo;
    let msg = '已填好名稱和分類' + (r.memo ? '，明細記帳後點那筆可以看' : '') + '，請確認後按記帳';
    if(!(e.amount > 0) && r.currency === 'TWD'){ e.amount = r.amount; e.pick = it.p.nums.findIndex(x => x.v === r.amount); }
    else if(r.currency === 'TWD' && Math.abs(r.amount - e.amount) >= 1) msg = `收據 ${_ldMoney(r.amount)} 和通知 ${_ldMoney(e.amount)} 不一樣，請確認金額`;
    toast(msg, 3500);
    _lnRenderReview();
  }catch(err){ toast(err.message || String(err), 3500); }
}

// ── v5.1.5 外文明細翻成中文：已記的帳不用重拍（單筆在明細下按、全部在 AI 設定裡整理，都先給你看才改）──
const _aiMemoName = l => l.split('　')[0].replace(/ ×\d+(\.\d+)?$/, '').trim();   // 明細一行「品名 ×數量　小計」→ 品名
// 括號前還有日韓泰文、或只有英文沒有中文的才翻（已經是「中文（原文）」的不動；日文漢字夾假名「本体」「14包」也要翻；「（金額為 JPY）」那行不算）
const _aiNeedTr = n => { if(n.startsWith('（金額為')) return false; const h = n.split(/[（(]/)[0];
  return /[\u3040-\u30ff\uac00-\ud7af\u0e00-\u0e7f]/.test(h) || /[A-Za-z]{2,}/.test(n) && !/[\u4e00-\u9fff]/.test(h); };
async function _aiTrNames(names){
  const r = await aiCall([{ text:'以下是記帳明細裡的收據品項名稱，一行一個。逐一翻成繁體中文。' + _AI_TR +
    '\n已經寫成「原文（中文）」或「原文 (拼音)」的，改成「中文（原文）」，舊的翻譯、拼音不用留。from 照抄原本那一行。\n' + names.join('\n') }],
    { type:'ARRAY', items:{ type:'OBJECT', properties:{ from:{ type:'STRING' }, to:{ type:'STRING' } }, required:['from', 'to'] } });
  const set = new Set(names), m = {};
  for(const x of Array.isArray(r) ? r : []) if(set.has(x.from) && x.to && x.to.trim() !== x.from) m[x.from] = x.to.trim().slice(0, 100);
  return m;
}
const _aiMemoTr = (memo, m) => memo.split('\n').map(l => { const n = _aiMemoName(l); return m[n] && l.startsWith(n) ? m[n] + l.slice(n.length) : l; }).join('\n');
async function _aiMemoOne(btn){
  const ta = document.getElementById('ld-memo'), names = ta ? [...new Set(ta.value.split('\n').map(_aiMemoName).filter(_aiNeedTr))] : [];
  const c = document.getElementById('ld-cur')?.value, r = _ldFxR(), fx = c !== 'TWD' && r ? { c, r } : null;
  if(!names.length){   // 品名都是中文了：只標外幣金額
    const v = ta ? await _ldMemoCur(ta.value, fx) : '';
    if(ta && v !== ta.value){ ta.value = v; toast('已標好金額，確認後按儲存', 3000); }
    else toast(/^\s*（金額為 [A-Z]{3}）/.test(ta?.value || '') ? '查不到匯率，連上網路再按一次' : '明細裡沒有要翻譯的外文');
    return;
  }
  try{
    aiBusy(btn, true, '⏳ 翻譯中…');
    const v = await _ldMemoCur(_aiMemoTr(ta.value, await _aiTrNames(names)), fx);   // 外幣金額一起標好
    if(v === ta.value) toast('AI 沒有找到要改的'); else { ta.value = v; toast('已翻好，確認後按儲存', 3000); }
  }catch(e){ toast(e.message || String(e), 3500); }
  finally{ aiBusy(btn, false, '🌐 外文翻成中文'); }
}
async function _aiMemoAll(){
  const rows = [];
  for(const row of await da('settings')) if(/^ledger_\d{4}-\d{2}$/.test(row.key) && Array.isArray(row.value))
    for(const t of row.value) if(t.memo && (t.memo.split('\n').some(l => _aiNeedTr(_aiMemoName(l))) || /^\s*（金額為 [A-Z]{3}）/.test(t.memo) || _ldMemoFx(t.memo, t.fx) !== t.memo)) rows.push(t);
  if(!rows.length){ toast('沒有要翻譯的外文明細 ✓'); return; }
  const names = [...new Set(rows.flatMap(t => t.memo.split('\n').map(_aiMemoName).filter(_aiNeedTr)))].slice(0, 300);
  let m = {};
  if(names.length){ toast('AI 翻譯 ' + names.length + ' 個品項中…', 5000); try{ m = await _aiTrNames(names); }catch(e){ toast(e.message || String(e), 3500); return; } }
  const L = (await Promise.all(rows.map(async t => ({ t, memo:(await _ldMemoCur(_aiMemoTr(t.memo, m), t.fx)).slice(0, 2000) })))).filter(x => x.memo !== x.t.memo);   // 外幣明細順便標上幣別、台幣
  if(!L.length){ toast('AI 沒有找到要改的'); return; }
  const sh = _ldSheet('ld-memotr', '🌐 外文明細翻成中文', `<div class="gc-dim">共 ${L.length} 筆，勾選的才會改；只改明細的品名、外幣金額標上幣別和台幣（台幣記的帳用參考匯率），帳的金額、日期、名稱都不動。${names.length >= 300 ? '一次最多翻 300 個品項，套用後再按一次翻其餘的。' : ''}</div>
    ${L.map((x, i) => `<label class="ld-row ai-tidy"><input type="checkbox" checked data-i="${i}">
      <span class="ld-tx"><b>${x.t.date.slice(5).replace('-', '/')} ${esc(x.t.note || '')}</b><small style="white-space:pre-line">${esc(x.memo)}</small></span></label>`).join('')}
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_aiMemoApply()">套用</button></div>`);
  sh._L = L;
}
async function _aiMemoApply(){
  const sh = document.getElementById('ld-memotr'); if(!sh) return;
  const pick = new Map();
  sh.querySelectorAll('input[data-i]:checked').forEach(b => { const x = sh._L[b.dataset.i]; pick.set(x.t.id, x); });
  if(!pick.size){ toast('沒有勾選'); return; }
  let n = 0;
  for(const row of await da('settings')){
    if(!/^ledger_\d{4}-\d{2}$/.test(row.key) || !Array.isArray(row.value)) continue;
    let hit = 0;
    const L = row.value.map(t => { const x = pick.get(t.id); return x && t.memo === x.t.memo ? (hit++, { ...t, memo:x.memo }) : t; });   // 這段時間你改過的那筆不動
    if(hit){ await _ldSaveMonth(row.key.slice(7), L); n += hit; }
  }
  sh.remove(); document.getElementById('ai-set')?.remove();
  toast('已改 ' + n + ' 筆 ✓'); renderLedger();
}

// ── 統計頁：🤖 AI 月摘要（只送合計和最大幾筆，不送每一筆）────────────
async function _aiSumBtn(){
  const el = document.getElementById('ai-sum'); if(!el || !await aiHasKey()) return;
  el.innerHTML = '<button class="ai-qbtn" onclick="_aiSum(this)">🤖 AI 本月摘要</button><div class="ai-qout"></div>';
}
async function _aiSum(btn){
  const cfg = await _ldCfg(), mk = _LD.month || _ldMk(), pm = _ldShift(mk, -1);
  const [L, P] = await Promise.all([_ldMonth(mk), _ldMonth(pm)]);
  const sum = (A, type) => { const o = {}; A.filter(t => t.type === type).forEach(t => { const n = _ldCat(cfg, type, t.cat).name; o[n] = (o[n] || 0) + t.amount; }); return o; };
  const fmt = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([n, v]) => n + ' ' + Math.round(v)).join('、') || '無';
  const tot = o => Math.round(Object.values(o).reduce((s, v) => s + v, 0));
  const co = sum(L, 'out'), po = sum(P, 'out'), ci = sum(L, 'in');
  if(!tot(co) && !tot(ci)){ toast('這個月還沒有帳'); return; }
  const bc = Object.entries(cfg.budget.cats || {}).filter(([, v]) => +v > 0).map(([id, v]) => _ldCat(cfg, 'out', id).name + ' ' + v).join('、');
  const big = L.filter(t => t.type === 'out').sort((a, b) => b.amount - a.amount).slice(0, 5).map(t => (t.note || _ldCat(cfg, 'out', t.cat).name) + ' ' + Math.round(t.amount)).join('、');
  const isNow = mk === _ldMk();
  try{
    aiBusy(btn, true, '⏳ 整理中…');
    const t = await aiCall([{ text:`你是個人理財小幫手。用繁體中文、口語、200 字以內，條列 3–5 點，寫這個月的記帳摘要：錢主要花在哪、和上個月比明顯變多或變少的分類、預算狀況，最後一點給一個具體可做的建議。金額用台幣整數，不要編造沒給的數字。
${mk}${isNow ? `（今天是 ${new Date().getDate()} 號，這個月還沒過完，和上個月比要考慮天數）` : ''}
本月支出合計 ${tot(co)}：${fmt(co)}
本月收入合計 ${tot(ci)}：${fmt(ci)}
上個月（${pm}）支出合計 ${tot(po)}：${fmt(po)}
每月總預算：${cfg.budget.total || '未設定'}；分類預算：${bc || '未設定'}
本月最大的幾筆支出：${big || '無'}` }]);
    btn.nextElementSibling.innerHTML = `<div class="ai-qtx">${aiTxt(t)}</div><small>AI 依各分類合計整理，僅供參考。</small>`;
    btn.remove();
  }catch(e){ toast(e.message || String(e), 3500); aiBusy(btn, false, '🤖 AI 本月摘要'); }
}

// ── 設定：金鑰（共用）、保留收據照片、整理舊名稱 ─────────────────
async function ledgerAI(){
  const keep = !!await getSetting(_AI_PH, false);
  aiSettings(`<label class="ld-row ai-tidy" style="margin-top:12px"><input type="checkbox" ${keep ? 'checked' : ''} onchange="setSetting('${_AI_PH}',this.checked);toast(this.checked?'拍收據時會保留照片（只存這支手機）':'不保留收據照片')">
      <span class="ld-tx"><b>保留收據照片</b><small>拍收據記的帳，照片存在這支手機（不進雲端備份），之後點那筆帳可以看</small></span></label>
    <div class="ld-row" onclick="_aiTidy()"><span class="ld-ic">🧹</span>
      <span class="ld-tx"><b>整理已記的名稱</b><small>同一家店寫法不同的，統一成一種（勾選的才改）</small></span><span class="ld-go">›</span></div>
    <div class="ld-row" onclick="_aiMemoAll()"><span class="ld-ic">🌐</span>
      <span class="ld-tx"><b>外文明細翻成中文</b><small>之前拍收據記的外文品項，改成「中文（原文）」（勾選的才改）</small></span><span class="ld-go">›</span></div>
    <div class="gc-dim">拍收據、一句話記帳時，為了讓寫法一致，會一併送出已記過的店名（不送金額）。</div>`);
}
async function _aiTidy(){
  const all = await _aiNames();
  if(all.length < 2){ toast('記過的名稱還不夠多'); return; }
  toast('AI 整理中…', 2500);
  let r;
  try{
    r = await aiCall([{ text:'以下是記帳的名稱清單（括號內是筆數）。找出指同一家店或品牌但寫法不同的，統一成一種寫法。\n' + _AI_RULE +
      '\n優先沿用清單中筆數最多的寫法（除非它違反規則）。只列需要改的，不要改成和原本一樣；不是店名的（例如「午餐」「房租」）不要改；不確定就不要改。\n' +
      all.slice(0, 400).map(([n, c]) => n + '（' + c + '）').join('\n') }],
      { type:'ARRAY', items:{ type:'OBJECT', properties:{ from:{ type:'STRING' }, to:{ type:'STRING' } }, required:['from', 'to'] } });
  }catch(e){ toast(e.message || String(e), 3500); return; }
  const cnt = Object.fromEntries(all);
  const L = (Array.isArray(r) ? r : []).filter(x => cnt[x.from] && x.to && x.to.trim() && x.to.trim() !== x.from);
  if(!L.length){ toast('名稱都很一致，不用改 ✓'); return; }
  _ldSheet('ld-tidy', '整理名稱', `<div class="gc-dim">勾選的才會改，只改名稱，金額日期不動。</div>
    ${L.map((x, i) => `<label class="ld-row ai-tidy"><input type="checkbox" checked data-i="${i}">
      <span class="ld-tx"><b>${esc(x.from)} → ${esc(x.to.trim())}</b><small>${cnt[x.from]} 筆</small></span></label>`).join('')}
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_aiTidyApply()">套用</button></div>`);
  document.getElementById('ld-tidy')._L = L;
}
async function _aiTidyApply(){
  const ov = document.getElementById('ld-tidy'); if(!ov) return;
  const map = {};
  ov.querySelectorAll('input[data-i]:checked').forEach(b => { const x = ov._L[b.dataset.i]; map[x.from] = x.to.trim().slice(0, 80); });
  if(!Object.keys(map).length){ toast('沒有勾選'); return; }
  let n = 0;
  for(const row of await da('settings')){
    if(!/^ledger_\d{4}-\d{2}$/.test(row.key) || !Array.isArray(row.value)) continue;
    let hit = 0;
    const L = row.value.map(t => t.type !== 'tr' && !t.sp && map[t.note] ? (hit++, { ...t, note:map[t.note] }) : t);
    if(hit){ await _ldSaveMonth(row.key.slice(7), L); n += hit; }
  }
  ov.remove(); document.getElementById('ai-set')?.remove();
  toast('已改 ' + n + ' 筆 ✓'); renderLedger();
}
