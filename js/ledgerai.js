// ════════════════════════════════════════════════════════════
// 【記帳】AI 收據辨識（v4.97）：拍收據 → Gemini 讀出店名、金額、幣別、日期、分類，填進「記一筆」表單，按儲存才記
//   照片只在記憶體裡縮小後送去辨識，不存檔。金鑰存 settings 的 gemini_api_key（跟 Azure 金鑰一樣，還原時不蓋掉本機的）
//   名稱規則：只寫店家／品牌的通用名稱，台灣有慣用中文名就用中文名；已經記過的同一家店沿用舊寫法
//   整理舊名稱：把寫法不同的同一家店列出「舊名 → 新名」，勾選的才改，只改備註
//   通知記帳（v4.98）：待確認卡片可拍收據補名稱、分類；記一筆拍的收據若對到待確認的通知，可合併成一筆（不重複記）
// ════════════════════════════════════════════════════════════
const _AI_KEY = 'gemini_api_key';
const _AI_MODELS = ['gemini-flash-latest', 'gemini-2.5-flash'];
const _AI_RULE = '名稱規則：只寫店家或品牌的通用名稱，不含分店、地址、統編；台灣有慣用中文名就用中文名（例：スターバックス→星巴克、세븐일레븐→7-ELEVEN），' +
  '沒有就用原文常見寫法；連鎖品牌固定同一種寫法（7-11、小七、統一超商 都寫 7-ELEVEN）。';

async function _aiCall(parts, schema){
  const key = String(await getSetting(_AI_KEY, '') || '').trim();
  if(!key){ _aiKeySheet(); throw new Error('請先填 Gemini 金鑰'); }
  if(!navigator.onLine) throw new Error('沒有網路，請手動記');
  const body = JSON.stringify({ contents:[{ parts }], generationConfig:{ temperature:0, responseMimeType:'application/json', responseSchema:schema } });
  let err;
  for(const m of _AI_MODELS){
    let r, j;
    try{
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,
        { method:'POST', headers:{ 'Content-Type':'application/json', 'x-goog-api-key':key }, body, signal:AbortSignal.timeout?.(45000) });
      j = await r.json().catch(() => ({}));
    }catch(e){ throw new Error(e.name === 'TimeoutError' ? 'AI 太久沒回應，請再試一次' : '連不上 AI 服務，請檢查網路'); }
    if(r.status === 404){ err = new Error('找不到模型'); continue; }
    if(!r.ok) throw new Error(/API key|API_KEY|PERMISSION/i.test(j.error?.message || '') || r.status === 403 ? '金鑰無效或沒有權限' :
      r.status === 429 ? '今天的免費額度用完了，請稍後再試' : 'AI 服務錯誤 ' + r.status);
    const t = j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
    if(!t) throw new Error('AI 沒有回答，請再試一次');
    try{ return JSON.parse(t); }catch(e){ throw new Error('AI 回答的格式不對，請再試一次'); }
  }
  throw err;
}
// 已記過的名稱（最常用的在前），給 AI 沿用同一種寫法
async function _aiNames(){
  const c = {};
  for(const t of await _ldAllTx()) if(t.type !== 'tr' && !t.sp && t.note) c[t.note] = (c[t.note] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}
// 縮成長邊 1600px 的 JPEG（夠讀字，傳得快）
function _aiShrink(file){
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      ok(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(u); no(new Error('讀不到這張照片')); };
    img.src = u;
  });
}

// ── 記一筆：📷 拍收據 ─────────────────────────────────────
function _aiLdBtn(){
  return `<label class="spl-ldbtn ai-ldbtn">📷 拍收據自動填<input type="file" accept="image/*" hidden onchange="_aiScan(this)"></label><div id="ai-match"></div>`;
}
// 收據 → { name, amount, currency, date, cat }（cat 只會是 type 那邊現有的分類，不是就留空）
async function _aiReceipt(f, type){
  const cfg = await _ldCfg(), cats = cfg.cats[type === 'in' ? 'in' : 'out'].filter(c => !c.hidden), curs = _ldCurs();
  const names = (await _aiNames()).slice(0, 200).map(x => x[0]);
  const prompt = '這是一張收據或發票的照片。讀出：店家名稱、實付總金額（含稅、扣除折扣後的最後金額，不是小計）、幣別、消費日期。\n' + _AI_RULE +
    (names.length ? '\n以下是已經記過的名稱，同一家店請完全沿用這裡的寫法：' + names.join('、') : '') +
    '\n分類從這些 id 選一個最合適的：' + cats.map(c => c.id + '=' + c.name).join('、') +
    '\n幣別用 ISO 代碼，只能是：' + curs.join('、') + '，不在其中就填 OTHER。日期 YYYY-MM-DD，民國年要換成西元，看不到就留空。看不出是收據就 amount 填 0。';
  const r = await _aiCall([{ text:prompt }, { inline_data:{ mime_type:'image/jpeg', data:await _aiShrink(f) } }], {
    type:'OBJECT', properties:{ name:{ type:'STRING' }, amount:{ type:'NUMBER' }, currency:{ type:'STRING' }, date:{ type:'STRING' }, cat:{ type:'STRING' } },
    required:['name', 'amount', 'currency', 'date', 'cat'] });
  if(!(r.amount > 0)) throw new Error('看不出是收據，請再拍清楚一點');
  r.name = String(r.name || '').trim().slice(0, 80);
  r.amount = Math.round(r.amount * 100) / 100;
  r.currency = String(r.currency || '').toUpperCase(); if(!curs.includes(r.currency)) r.currency = '';
  r.date = /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= today() ? r.date : '';
  if(!cats.some(c => c.id === r.cat)) r.cat = '';
  return r;
}
async function _aiScan(inp){
  const f = inp.files && inp.files[0]; inp.value = '';
  const ov = document.getElementById('ld-ed'); if(!f || !ov) return;
  const lbl = ov.querySelector('.ai-ldbtn')?.firstChild, mb = document.getElementById('ai-match');
  if(mb) mb.innerHTML = '';
  try{
    if(lbl) lbl.textContent = '⏳ 辨識中…';
    const r = await _aiReceipt(f, 'out');
    if(!document.getElementById('ld-ed')) return;
    if(ov._type !== 'out') _ldType('out');
    document.getElementById('ld-amt').value = String(r.amount);
    const cs = document.getElementById('ld-cur');
    if(r.currency){ if(cs.value !== r.currency){ cs.value = r.currency; await _ldCur(); } }
    else toast('幣別不在清單裡，請自己選幣別', 3500);
    if(r.date){ document.getElementById('ld-date').value = r.date; if(typeof _evEdDate === 'function') _evEdDate(); }
    if(r.name) document.getElementById('ld-note').value = r.name;
    if(r.cat){ ov._cat = r.cat; _ldRenderCats(); }
    _ldAmtHint();
    if(!_aiMatch(r)) toast('已填好，請確認後按儲存', 3000);
  }catch(e){ toast(e.message || String(e), 3500); }
  finally{ if(lbl) lbl.textContent = '📷 拍收據自動填'; }
}
// 待確認的通知裡有同一筆（日期差 1 天內、台幣金額差 3% 內）：提示合併，用通知的實際扣款金額和帳戶，名稱、分類用收據的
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
  const t = await _lnRecord(it, e, false);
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
    let msg = '已填好名稱和分類，請確認後按記帳';
    if(!(e.amount > 0) && r.currency === 'TWD'){ e.amount = r.amount; e.pick = it.p.nums.findIndex(x => x.v === r.amount); }
    else if(r.currency === 'TWD' && Math.abs(r.amount - e.amount) >= 1) msg = `收據 ${_ldMoney(r.amount)} 和通知 ${_ldMoney(e.amount)} 不一樣，請確認金額`;
    toast(msg, 3500);
    _lnRenderReview();
  }catch(err){ toast(err.message || String(err), 3500); }
}

// ── 設定：金鑰、整理舊名稱 ─────────────────────────────────
async function ledgerAI(){
  const has = !!String(await getSetting(_AI_KEY, '') || '').trim();
  _ldSheet('ld-ai', 'AI 收據辨識', `
    <label class="ld-lbl">Gemini 金鑰</label>
    <input id="ai-key" type="password" class="plan-ed-input" placeholder="${has ? '已設定（要換才填）' : '貼上金鑰'}" autocomplete="off">
    <div class="gc-dim">到 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> 用 Google 帳號免費申請。
      收據照片只拿來辨識，不會存起來；為了讓寫法一致，會一併送出已記過的店名（不送金額）。金鑰只存在這台裝置和你的雲端備份。</div>
    <div class="plan-ed-actions">${has ? '<button class="plan-ed-del" onclick="_aiKeySave(true)">清除金鑰</button>' : ''}<button class="plan-ed-save" onclick="_aiKeySave()">儲存</button></div>
    <div class="ld-row" style="margin-top:14px" onclick="_aiTidy()"><span class="ld-ic">🧹</span>
      <span class="ld-tx"><b>整理已記的名稱</b><small>同一家店寫法不同的，統一成一種（勾選的才改）</small></span><span class="ld-go">›</span></div>`);
}
const _aiKeySheet = ledgerAI;
async function _aiKeySave(clear){
  const v = clear ? '' : document.getElementById('ai-key').value.trim();
  if(!clear && !v){ toast('請貼上金鑰'); return; }
  await setSetting(_AI_KEY, v);
  toast(clear ? '金鑰已清除' : '金鑰已儲存 ✓');
  document.getElementById('ld-ai')?.remove();
}
async function _aiTidy(){
  const all = await _aiNames();
  if(all.length < 2){ toast('記過的名稱還不夠多'); return; }
  toast('AI 整理中…', 2500);
  let r;
  try{
    r = await _aiCall([{ text:'以下是記帳的名稱清單（括號內是筆數）。找出指同一家店或品牌但寫法不同的，統一成一種寫法。\n' + _AI_RULE +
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
  ov.remove(); document.getElementById('ld-ai')?.remove();
  toast('已改 ' + n + ' 筆 ✓'); renderLedger();
}
