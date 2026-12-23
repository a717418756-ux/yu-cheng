// ════════════════════════════════════════════════════════════
// 【記帳連動】v5.1.29：記一筆時順便記到別的地方，勾了、按儲存才記
//   🍱 餐飲 → 健康（熱量＋蛋白質）。熱量依序帶入：拍收據／一句話記帳時 AI 順便估的、同名稱同明細上次確認過的（settings ld_kcal_mem）；
//      也可以按 🤖 文字估、📷 拍餐點估、🏷 掃條碼查 Open Food Facts（多件會累加）；數字都可以改。下方顯示當天已記熱量和每日目標（fit_goals.kcal）
//   🏃 運動、🚌 交通（備註有 YouBike、單車…）→ 健康記一筆運動
//   📚 學習 → 存好後打開「新增書籍」，書名帶好
//   寫到哪：App 連三星健康（有寫入權限）寫 Health Connect（clientRecordId yc-food-／yc-ex-帳目id，刪記帳時可一起刪），不然寫本機 healthLogs
//   帳目欄位：kc 熱量、kp 蛋白質、kcH 寫在 Health Connect；ex {m 分, k kcal, ty 種類, h 寫在 Health Connect}
// ════════════════════════════════════════════════════════════
const _LK_BIKE = /youbike|ubike|微笑單車|單車|腳踏車|自行車|bike/i;
const _lkEl = id => document.getElementById(id);
const _LK_AI = '依台灣常見份量；有明細就逐項估再加總，數量要乘進去；飲料照常見杯型和甜度；看不出份量用一般一人份；不是食物的品項（袋子、折扣）不算。' +
  'kcal 總熱量（大卡），protein 蛋白質（克），basis 一行簡短寫各項估多少，例如「雞腿便當 750＋紅茶 150」。';
const _LK_SCH = { type:'OBJECT', properties:{ kcal:{ type:'NUMBER' }, protein:{ type:'NUMBER' }, basis:{ type:'STRING' } }, required:['kcal', 'protein', 'basis'] };

function _lkKind(ov){
  if(ov._type !== 'out' || (ov._t && ov._t.sp)) return '';
  if(ov._cat === 'food') return 'food';
  if(ov._cat === 'sport' || ov._cat === 'traffic' && _LK_BIKE.test(_lkEl('ld-note')?.value || '')) return 'ex';
  return ov._cat === 'study' ? 'book' : '';
}
function _lkOn(k){ try{ const v = localStorage.getItem('yc_lk_' + k); return v ? v === '1' : k !== 'book'; }catch(e){ return k !== 'book'; } }
async function _lkBox(){
  const ov = _lkEl('ld-ed'), box = _lkEl('ld-lk'); if(!ov || !box) return;
  const t = ov._t;
  if(t && (t.kc || t.ex)){ box.innerHTML = `<div class="ld-lk">${t.kc ? `🍽️ 已記到健康 ${t.kc} kcal${t.kp ? '・蛋白質 ' + t.kp + ' g' : ''}`
    : `🏃 已記到健康 ${t.ex.m} 分${t.ex.k ? '・' + t.ex.k + ' kcal' : ''}`}</div>`; return; }
  const k = _lkKind(ov);
  if(box.dataset.k !== k){
    box.dataset.k = k; const h = k ? await _lkHtml(k, ov) : '';
    if(box.dataset.k !== k) return;   // 等待中又換了分類
    box.innerHTML = h; box.classList.toggle('off', !!k && !_lkOn(k));
  }
  if(k === 'food') _lkFoodFill(ov);
}
async function _lkHtml(k, ov){
  const cb = lab => `<label><input type="checkbox" id="lk-on"${_lkOn(k) ? ' checked' : ''} onchange="_lkEl('ld-lk').classList.toggle('off',!this.checked)"> ${lab}</label>`;
  if(k === 'book') return `<div class="ld-lk">${cb('📚 也加進書櫃（存好後打開「新增書籍」）')}</div>`;
  if(k === 'ex'){
    let ty = ov._cat === 'traffic' ? 'bike' : 'run'; try{ if(ov._cat !== 'traffic') ty = localStorage.getItem('yc_lk_ty') || ty; }catch(e){}
    return `<div class="ld-lk">${cb('🏃 同時記一筆運動到健康')}<span class="lk-w"><select id="lk-ty" class="plan-ed-input">${_FIT_TYPES.map(([v, n]) =>
      `<option value="${v}"${v === ty ? ' selected' : ''}>${n}</option>`).join('')}</select>
      <input id="lk-min" class="plan-ed-input" type="number" inputmode="numeric" min="1" placeholder="分鐘"> 分
      <input id="lk-exk" class="plan-ed-input" type="number" inputmode="numeric" min="0" placeholder="消耗"> kcal</span></div>
      <div class="ld-hint lk-w">消耗熱量不知道可以不填</div>`;
  }
  const ai = typeof aiHasKey === 'function' && await aiHasKey(), cam = (f, lab) => `<label>${lab}<input type="file" accept="image/*" capture="environment" hidden onchange="${f}(this)"></label>`;
  return `<div class="ld-lk">${cb('🍽️ 同時記到健康')}<span class="lk-w">
      <input id="lk-kc" class="plan-ed-input" type="number" inputmode="numeric" min="1" placeholder="熱量" oninput="_lkEl('ld-ed')._lkAuto=false;_lkDay()"> kcal
      <input id="lk-kp" class="plan-ed-input" type="number" inputmode="numeric" min="0" placeholder="蛋白質"> g</span></div>
    <div class="ld-lk lk-w lk-btns">${ai ? `<button type="button" onclick="_lkAiText(this)">🤖 估算</button>${cam('_lkAiPhoto', '📷 拍餐點')}` : ''}${window.ycScan ? '<button type="button" onclick="_lkBarcode()">🏷 掃條碼</button>' : 'BarcodeDetector' in window ? cam('_lkBarcode', '🏷 掃條碼') : ''}</div>
    <div class="ld-hint lk-w" id="lk-h"></div><div class="ld-hint lk-w" id="lk-day"></div>`;
}
function _lkReset(){
  const b = _lkEl('ld-lk'), ov = _lkEl('ld-ed'); if(b){ b.innerHTML = ''; delete b.dataset.k; }
  if(ov){ ov._lkAi = null; ov._lkAuto = false; ov._lkBc = null; }
  _lkBox();
}
const _lkKey = () => [_lkEl('ld-note')?.value.trim(), (_lkEl('ld-memo')?.value || '').trim()].filter(Boolean).join('\n');
function _lkSet(kc, kp, hint, auto){
  const a = _lkEl('lk-kc'); if(!a) return;
  a.value = kc; _lkEl('lk-kp').value = kp || ''; _lkEl('lk-h').textContent = hint; _lkEl('ld-ed')._lkAuto = !!auto; _lkDay();
}
// 熱量欄空的（或是自動帶的）才帶：AI 順便估的優先，其次記憶
async function _lkFoodFill(ov){
  const a = _lkEl('lk-kc'); if(!a) return;
  if(!a.value || ov._lkAuto){
    if(ov._lkAi) _lkSet(ov._lkAi.k, ov._lkAi.p, '🤖 ' + (ov._lkAi.b || '依名稱估') + '（估算，可以改）', true);
    else { const m = (await getSetting('ld_kcal_mem', {}) || {})[_lkKey()];
      if(!a.isConnected) return;
      if(m) _lkSet(m.k || m, m.p || '', '帶入同樣名稱和明細上次確認過的熱量', true);
      else if(ov._lkAuto) _lkSet('', '', '', false); }   // 換了名稱沒記憶：清掉上一個自動帶的
  }
  _lkDay();
}
// 當天已記多少、離每日目標還差多少（App 連三星健康就看三星健康的數字）
async function _lkIntake(date){
  const d = await _getFitData(date), H = typeof _fitHC === 'function' && _fitHC();
  return Math.round(H && _fitHcState.read && d.hc ? d.hc.intake || 0 : +d.intake || 0);
}
async function _lkDay(){
  const el = _lkEl('lk-day'); if(!el) return;
  const date = _lkEl('ld-date')?.value || today(), had = await _lkIntake(date), add = Math.round(+_lkEl('lk-kc')?.value) || 0;
  const goal = +((await getSetting('fit_goals', {}) || {}).kcal) || 0, sum = had + add;
  el.innerHTML = `${date === today() ? '今天' : date.slice(5).replace('-', '/')}已記 ${had} kcal${add ? `，加這筆 ${sum}` : ''}` +
    (goal ? `／目標 ${goal}，${sum <= goal ? '還可以吃 ' + (goal - sum) : '超過 ' + (sum - goal)} kcal` : '') +
    ` <button type="button" class="spl-link-btn" onclick="_lkGoal()">${goal ? '改目標' : '設每日目標'}</button>`;
}
async function _lkGoal(){
  const g = await getSetting('fit_goals', {}) || {};
  const v = await askInput('每日攝取熱量目標（kcal）', '留空就不顯示', g.kcal ? String(g.kcal) : '', { okText:'確定' });
  if(v == null) return;
  if(+v > 0) g.kcal = Math.round(+v); else delete g.kcal;
  await setSetting('fit_goals', g); _lkDay();
}
async function _lkAiRun(b, parts, busy){
  const h = _lkEl('lk-h'), t0 = b.firstChild.textContent; if(b.dataset.busy) return; b.dataset.busy = 1;
  b.firstChild.textContent = busy; h.textContent = '估算中…';
  try{
    const r = await aiCall(parts, _LK_SCH), k = Math.round(+r.kcal);
    if(!(k > 0 && k < 10000)) throw new Error('估不出來，請自己填');
    _lkSet(k, Math.round(+r.protein) || '', '🤖 ' + String(r.basis || '').slice(0, 120) + '（估算，可以改）');
  }catch(e){ h.textContent = ''; toast(e.message || String(e)); }
  b.firstChild.textContent = t0; delete b.dataset.busy;
}
function _lkAiText(b){
  const note = _lkEl('ld-note').value.trim(), memo = (_lkEl('ld-memo')?.value || '').trim();
  if(!note && !memo){ toast('先填備註或明細，例如：雞腿便當'); return; }
  _lkAiRun(b, [{ text:'估算這一餐的熱量。' + _LK_AI + '\n名稱：' + (note || '（沒填）') + (memo ? '\n明細：\n' + memo : '') }], '⏳ 估算中');
}
async function _lkAiPhoto(inp){
  const f = inp.files && inp.files[0]; inp.value = ''; if(!f) return;
  let img; try{ img = await aiImg(f); }catch(e){ toast(e.message || String(e)); return; }
  const note = _lkEl('ld-note').value.trim();
  _lkAiRun(inp.parentElement, [{ text:'這是一餐食物或飲料的照片，估算照片裡全部食物的熱量。' + _LK_AI + (note ? '\n使用者寫的名稱：' + note : '') }, aiPic(img.b64)], '⏳ 辨識中');
}
// 條碼：App 開相機即時掃（ycScan）、網頁版拍照讀 → Open Food Facts 查（整包熱量優先，沒有就一份，再沒有就問吃了幾克）；連續掃會累加
async function _lkBarcode(inp){
  const f = inp?.files[0], ov = _lkEl('ld-ed'), h = _lkEl('lk-h'); if(inp) inp.value = ''; if(inp && !f || !ov) return;
  try{
    let c;
    if(inp){
      h.textContent = '讀條碼中…';
      c = (await new BarcodeDetector({ formats:['ean_13', 'ean_8', 'upc_a', 'upc_e'] }).detect(await createImageBitmap(f)))[0]?.rawValue;
      if(!c) throw new Error('看不到條碼，請拍近一點、拍清楚');
    } else if(!(c = await ycScan())) return;
    h.textContent = '查 Open Food Facts…';
    const j = await (await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(c)}.json?fields=product_name,nutriments,product_quantity`)).json();
    const p = j.product || {}, n = p.nutriments || {}, per = +n['energy-kcal_100g'] || 0;
    let q = +p.product_quantity || 0, unit = '整包';
    if(per && !q && !(+n['energy-kcal_serving'] > 0)){   // 只有每 100 克的數字：問吃了多少再換算
      q = +await askInput('吃了幾克（毫升）？', `${p.product_name || c}：每 100 克（毫升）${Math.round(per)} kcal，資料庫沒有寫包裝重量`, '', { okText:'確定', type:'number' }) || 0;
      if(!(q > 0)){ h.textContent = ''; return; }
      unit = q + ' 克（毫升）';
    }
    const whole = !!(q && per), kc = Math.round(whole ? per * q / 100 : +n['energy-kcal_serving'] || 0);
    const kp = Math.round(whole ? (+n.proteins_100g || 0) * q / 100 : +n.proteins_serving || 0);
    if(!j.status || !(kc > 0)) throw new Error(`Open Food Facts 查不到條碼 ${c} 的熱量，請用 AI 估或自己填`);
    const B = ov._lkBc && _lkEl('lk-kc').value ? ov._lkBc : { k:0, p:0, n:[] };
    B.k += kc; B.p += kp; B.n.push((p.product_name || c) + ' ' + kc); ov._lkBc = B;
    _lkSet(B.k, B.p || '', '🏷 ' + B.n.join('＋') + '（Open Food Facts，' + (whole ? unit : '一份') + '，可以改；再掃會加上去）');
  }catch(e){ h.textContent = ''; toast(e.message || String(e), 3500); }
}
// 存之前先檢查：勾了但熱量／分鐘沒填回 false
function _lkOk(){
  const on = _lkEl('lk-on'), k = _lkEl('ld-lk')?.dataset.k;
  if(!on || !on.checked) return true;
  if(k === 'food' && !(Math.round(+_lkEl('lk-kc')?.value) > 0)){ toast('請填熱量，或取消勾選「同時記到健康」'); return false; }
  if(k === 'ex' && !(Math.round(+_lkEl('lk-min')?.value) > 0)){ toast('請填運動分鐘，或取消勾選「同時記一筆運動」'); return false; }
  return true;
}
// 儲存時呼叫：沒勾回 0；勾了沒填回 false（不存）；有記就回 1，連動欄位補在 t
async function _lkPut(t){
  const ov = _lkEl('ld-ed'), on = _lkEl('lk-on'), k = _lkEl('ld-lk')?.dataset.k;
  if(!ov || !on || !k || t.kc || t.ex || k !== _lkKind(ov)) return 0;
  try{ localStorage.setItem('yc_lk_' + k, on.checked ? '1' : '0'); }catch(e){}
  if(!on.checked) return 0;
  if(k === 'book'){ setTimeout(() => _lkBook(t.note), 350); return 1; }
  if(k === 'food'){
    const kcal = Math.round(+_lkEl('lk-kc').value), protein = Math.round(+_lkEl('lk-kp').value) || 0;
    if(!(kcal > 0)){ toast('請填熱量，或取消勾選「同時記到健康」'); return false; }
    const key = _lkKey();
    if(!await _lkHealth(t, 'food', { kcal, protein })) return 0;
    t.kc = kcal; if(protein) t.kp = protein;
    if(key){ const mem = await getSetting('ld_kcal_mem', {}) || {}; delete mem[key]; mem[key] = protein ? { k:kcal, p:protein } : kcal;
      const ks = Object.keys(mem); ks.slice(0, Math.max(0, ks.length - 300)).forEach(x => delete mem[x]); await setSetting('ld_kcal_mem', mem); }
    return 1;
  }
  const m = Math.round(+_lkEl('lk-min').value), kc = Math.round(+_lkEl('lk-exk').value) || 0, ty = _lkEl('lk-ty').value;
  if(!(m > 0)){ toast('請填運動分鐘，或取消勾選「同時記一筆運動」'); return false; }
  if(ov._cat !== 'traffic') try{ localStorage.setItem('yc_lk_ty', ty); }catch(e){}
  const h = await _lkHealth(t, 'ex', { m, k:kc, ty }); if(!h) return 0;
  t.ex = { m, k:kc, ty }; if(h === 2) t.ex.h = 1;
  return 1;
}
// 寫進健康：Health Connect 回 2、本機回 1、失敗回 0
async function _lkHealth(t, kind, v){
  try{
    const H = typeof _fitHC === 'function' && _fitHC();
    if(H && _fitHcState.status == null) await _fitHcStatus();
    if(H && _fitHcState.read && !_fitHcState.write) throw new Error('三星健康沒有寫入權限，請到健康頁按「權限設定」開啟');   // 不然加在本機會被三星健康的數字蓋住
    if(H && _fitHcState.write){
      const n = new Date(), hr = n.getHours(), at = t.date === today() ? n.getTime() : new Date(t.date + 'T' + _fitHm(n.getTime())).getTime();
      if(kind === 'food'){
        const meal = /早/.test(t.note) ? 1 : /午餐|中餐/.test(t.note) ? 2 : /晚餐/.test(t.note) ? 3 : hr < 10 ? 1 : hr < 15 ? 2 : hr < 21 ? 3 : 4;
        await H.addFood({ kcal:v.kcal, protein:v.protein, name:t.note, meal, atMs:at, cid:'yc-food-' + t.id }); t.kcH = 1;
      } else await H.addExercise({ type:v.ty, minutes:v.m, kcal:v.k, endMs:at, title:t.note, cid:'yc-ex-' + t.id });
      return 2;
    }
    const d = await _getFitData(t.date);
    if(kind === 'food'){ d.intake = (+d.intake || 0) + v.kcal; if(v.protein) d.protein = (+d.protein || 0) + v.protein; }
    else { d.activeMin = (+d.activeMin || 0) + v.m; d.burned = (+d.burned || 0) + v.k; }
    d.updatedAt = Date.now(); await dp('healthLogs', d);
    return 1;
  }catch(e){ toast('健康沒記到：' + (e.message || e), 4000); return 0; }
}
async function _lkDel(t){
  if(!t.kc && !t.ex) return;
  if(!await askConfirm('健康那筆也刪掉？', `這筆記帳同時記了${t.kc ? ' ' + t.kc + ' kcal 的飲食' : ' ' + t.ex.m + ' 分鐘的運動'}到健康。`, '一起刪', '保留')) return;
  try{
    if(t.kc ? t.kcH : t.ex.h){
      const H = typeof _fitHC === 'function' && _fitHC(); if(!H) throw new Error('要在 App 裡才刪得到三星健康的紀錄');
      await H.remove({ kind:t.kc ? 'food' : 'exercise', id:'', cid:(t.kc ? 'yc-food-' : 'yc-ex-') + t.id });
    } else {
      const d = await _getFitData(t.date), sub = (a, b) => Math.max(0, (+a || 0) - (+b || 0));
      if(t.kc){ d.intake = sub(d.intake, t.kc); if(t.kp) d.protein = sub(d.protein, t.kp); }
      else { d.activeMin = sub(d.activeMin, t.ex.m); d.burned = sub(d.burned, t.ex.k); }
      d.updatedAt = Date.now(); await dp('healthLogs', d);
    }
  }catch(e){ toast('健康那筆沒刪到：' + (e.message || e), 4000); }
}
function _lkBook(title){
  if(typeof openAddBook !== 'function') return;
  openAddBook(); const i = _lkEl('ab-title'); if(i && title) i.value = title;
  toast('書名已帶好，可補作者、封面或電子書檔，再按儲存', 3500);
}
// 統計頁（支出）：餐飲去哪最多、記了熱量的每 100 kcal 花多少、平均熱量最高的
async function _lkFoodStats(L){
  const F = L.filter(t => t.type === 'out' && t.cat === 'food'); if(F.length < 2) return '';
  const by = {};
  for(const t of F){ const o = by[t.note || '（沒寫名稱）'] ||= { n:t.note || '（沒寫名稱）', c:0, a:0, kc:0, ka:0, kn:0 };
    o.c++; o.a += t.amount; if(t.kc){ o.kc += t.kc; o.ka += t.amount; o.kn++; } }
  const S = Object.values(by), top = [...S].sort((a, b) => b.a - a.a).slice(0, 5), K = S.filter(o => o.kn);
  const kk = K.reduce((s, o) => s + o.kc, 0), ka = K.reduce((s, o) => s + o.ka, 0);
  const hi = [...K].sort((a, b) => b.kc / b.kn - a.kc / a.kn).slice(0, 3);
  return `<div class="gc-h">🍱 餐飲</div><div class="ld-fs">${top.map(o => `<div><span>${esc(o.n)}<small>${o.c} 次</small></span><b>${_ldMoney(o.a)}</b></div>`).join('')}</div>
    ${kk ? `<div class="gc-dim">記了熱量的 ${K.reduce((s, o) => s + o.kn, 0)} 筆共 ${kk.toLocaleString()} kcal，平均每 100 kcal 花 ${_ldMoney(Math.round(ka / kk * 100))}；
      平均熱量最高：${hi.map(o => esc(o.n) + ' ' + Math.round(o.kc / o.kn) + ' kcal').join('、')}</div>` : ''}`;
}
// 每日報告：那天的餐飲花費和記到健康的熱量
async function _lkDayFood(date){
  const F = (await _ldMonth(date.slice(0, 7))).filter(t => t.date === date && t.type === 'out' && t.cat === 'food'); if(!F.length) return '';
  const kc = F.reduce((s, t) => s + (t.kc || 0), 0);
  return `<div class="hm-fit-food">🍱 餐飲 ${F.length} 筆 ${_ldMoney(F.reduce((s, t) => s + t.amount, 0))}${kc ? '・記到健康 ' + kc + ' kcal' : ''}</div>`;
}
