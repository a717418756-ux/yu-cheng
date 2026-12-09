// ════════════════════════════════════════════════════════════
// 【學習規劃搜尋】（v4.80）一個搜尋框找：計畫表事件（含重複、全天）、里程碑、Google 日曆行程、記帳
//   空白分開＝每個字都要有；可以打金額（例如 120）；可以篩來源、日期範圍；記帳結果直接加總
// ════════════════════════════════════════════════════════════
const _PS = { q:'', src:'all', range:'all', cat:'', ym:'', items:null, t:0 };

async function _psIndex(){
  const tk = today(), items = [];
  const rows = await da('settings');
  for(const r of rows){
    const m = /^plan_(\d{4}-\d{2}-\d{2})$/.exec(r.key);
    if(m && Array.isArray(r.value)) r.value.forEach(e => items.push({ src:'plan', date:m[1], id:e.id, title:e.title || '', note:e.note || '',
      sub:_minToHHMM(e.start) + '–' + _minToHHMM(Math.min(e.end, 1440)) + (e.done ? ' · 已完成' : '') }));
  }
  const recur = await _planList('planrecur'), allday = await _planList('planallday');
  recur.forEach(r => {
    // 下一次（今天以後最近的一次；已經結束就用最後一次之前的開始日）
    let next = r.from > tk ? r.from : tk, n = 0;
    while(n++ < 400 && !_planRecurOn(r, next)){ next = _planAddDays(next, 1); if(r.until && next > r.until){ next = r.from; break; } }
    items.push({ src:'plan', date:next, id:'r_' + r.id, title:r.title || '', note:r.note || '', sub:'↻ ' + _planRecurText(r) + ' · ' + _minToHHMM(r.start), recur:true });
  });
  allday.forEach(a => items.push({ src:'plan', date:a.from, id:'a_' + a.id, title:a.title || '', note:a.note || '', sub:'全天' + (a.to && a.to !== a.from ? ' · 到 ' + a.to.slice(5).replace('-','/') : '') }));
  if(typeof _getMilestones === 'function') (await _getMilestones()).filter(m => m.start).forEach(m => items.push({ src:'ms', date:m.start, title:m.name || '', note:'', sub:'里程碑 · ' + m.start.slice(5).replace('-','/') + ' – ' + (m.end || '').slice(5).replace('-','/') }));
  if(typeof gcalCached === 'function') (await gcalCached()).forEach(g => {
    const d = g.allDay ? g.start : ymd(new Date(g.start));
    items.push({ src:'g', date:d, gid:g.gid, title:g.title || '', note:[g.loc, g.desc].filter(Boolean).join(' '), sub:(g.calName || 'Google') + (g.allDay ? ' · 全天' : ' · ' + _minToHHMM(new Date(g.start).getHours()*60 + new Date(g.start).getMinutes())) });
  });
  if(typeof _ldAllTx === 'function'){
    const cfg = await _ldCfg();
    (await _ldAllTx()).forEach(t => {
      const c = t.type === 'tr' ? { name:'轉帳', icon:'⇄' } : _ldCat(cfg, t.type, t.cat);
      const ev = t.ev && typeof _evGet === 'function' ? _evGet(cfg, t.ev) : null;
      const acc = _ldAcc(cfg, t.acc).name + (t.type === 'tr' ? ' → ' + _ldAcc(cfg, t.acc2).name : '') + (ev ? ' · ' + ev.icon + ' ' + ev.name : '');
      items.push({ src:'ledger', date:t.date, id:t.id, title:c.icon + ' ' + c.name + (t.note ? '　' + t.note : ''), note:acc + ' ' + t.amount + (t.memo ? ' ' + t.memo : ''), sub:acc,
        amount:t.amount, type:t.type, cat:t.cat, catName:c.name });
    });
  }
  return items;
}

async function plannerSearch(opts){
  opts = opts || {};
  _PS.items = null;
  if(opts.src) _PS.src = opts.src;
  _PS.cat = opts.cat || '';
  _PS.ym = opts.ym || '';          // 指定月份（統計頁點分類進來）
  if(opts.cat){ _PS.range = 'all'; _PS.q = ''; }
  document.getElementById('ps-ov')?.remove();
  const ov = document.createElement('div');
  ov.className = 'ov on'; ov.id = 'ps-ov';
  ov.onclick = e => { if(e.target === ov) ov.remove(); };
  ov.innerHTML = `<div class="sh ps-sh" onclick="event.stopPropagation()"><div class="shdl"></div>
    <div class="sht"><span>搜尋計畫・行程・記帳</span><button class="shx" onclick="document.getElementById('ps-ov').remove()">✕</button></div>
    <div class="ps-top">
      <input id="ps-q" type="search" placeholder="例如：行政法、午餐、120" value="${esc(_PS.q)}">
      <div class="ps-chips" id="ps-src">${[['all','全部'],['plan','計畫'],['ms','里程碑'],['g','Google'],['ledger','記帳']].map(([v,t]) => `<button data-v="${v}" class="${_PS.src===v?'on':''}">${t}</button>`).join('')}</div>
      <div class="ps-chips" id="ps-range">${[['all','不限日期'],['month','本月'],['past30','過去 30 天'],['future','今天以後'],['year','今年']].map(([v,t]) => `<button data-v="${v}" class="${_PS.range===v?'on':''}">${t}</button>`).join('')}</div>
    </div>
    <div class="ps-res" id="ps-res"><div class="plan-wk-none">讀取中…</div></div></div>`;
  document.body.appendChild(ov);
  const q = document.getElementById('ps-q');
  const go = () => { clearTimeout(_PS.t); _PS.t = setTimeout(() => { _PS.q = q.value; _psRender(); }, 180); };
  q.addEventListener('input', e => { if(e.isComposing) return; go(); });   // 注音選字中先不搜
  q.addEventListener('compositionend', go);
  ov.querySelectorAll('#ps-src button').forEach(b => b.onclick = () => { _PS.src = b.dataset.v; _PS.cat = ''; _PS.ym = ''; ov.querySelectorAll('#ps-src button').forEach(x => x.classList.toggle('on', x === b)); _psRender(); });
  ov.querySelectorAll('#ps-range button').forEach(b => b.onclick = () => { _PS.range = b.dataset.v; _PS.ym = ''; ov.querySelectorAll('#ps-range button').forEach(x => x.classList.toggle('on', x === b)); _psRender(); });
  if(!opts.cat) setTimeout(() => q.focus(), 80);
  _PS.items = await _psIndex();
  _psRender();
}

function _psHi(s, toks){
  let h = esc(s);
  toks.forEach(t => { const e = esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); if(e) h = h.replace(new RegExp(e, 'gi'), m => '<mark>' + m + '</mark>'); });
  return h;
}
function _psRender(){
  const box = document.getElementById('ps-res'); if(!box || !_PS.items) return;
  const tk = today(), toks = _PS.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const inRange = d => _PS.range === 'all' ? true : _PS.range === 'month' ? d.slice(0,7) === tk.slice(0,7)
    : _PS.range === 'past30' ? d >= _planAddDays(tk, -30) && d <= tk : _PS.range === 'future' ? d >= tk : d.slice(0,4) === tk.slice(0,4);
  let res = _PS.items.filter(it => (_PS.src === 'all' || it.src === _PS.src) && (!_PS.cat || it.cat === _PS.cat) && (!_PS.ym || it.date.startsWith(_PS.ym)) && inRange(it.date)
    && toks.every(t => (it.title + ' ' + it.note + ' ' + it.sub + ' ' + it.date).toLowerCase().includes(t)));
  if(!toks.length && !_PS.cat && _PS.src === 'all' && _PS.range === 'all'){
    box.innerHTML = '<div class="plan-wk-none">打字搜尋，或選上面的分類、日期範圍</div>'; return;
  }
  // 今天以後的照時間先後，過去的從近到遠
  res.sort((a,b) => (a.date >= tk) !== (b.date >= tk) ? (a.date >= tk ? -1 : 1) : a.date >= tk ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date));
  const lg = res.filter(r => r.src === 'ledger');
  const sumOut = lg.filter(r => r.type === 'out').reduce((s,r) => s + r.amount, 0), sumIn = lg.filter(r => r.type === 'in').reduce((s,r) => s + r.amount, 0);
  const label = { plan:'計畫', ms:'里程碑', g:'Google', ledger:'記帳' };
  const total = res.length; res = res.slice(0, 300);
  box.innerHTML = (lg.length ? `<div class="ps-sum">記帳 ${lg.length} 筆${_PS.cat ? '（' + esc(lg[0]?.catName || '') + (_PS.ym ? '・' + +_PS.ym.slice(5) + ' 月' : '') + '）' : ''}：${sumOut ? '支出 <b class="out">' + _ldMoney(sumOut) + '</b>' : ''}${sumOut && sumIn ? '　' : ''}${sumIn ? '收入 <b class="in">' + _ldMoney(sumIn) + '</b>' : ''}</div>` : '')
    + (total ? `<div class="ps-n">找到 ${total} 筆${total > 300 ? '（顯示前 300 筆）' : ''}</div>` : '<div class="plan-wk-none">找不到</div>')
    + res.map((r, i) => {
      const d = _planDate(r.date);
      return `<div class="ps-it" data-i="${i}"><span class="ps-d${r.date === tk ? ' today' : r.date < tk ? ' past' : ''}"><b>${d.getMonth()+1}/${d.getDate()}</b><small>${d.getFullYear() !== +tk.slice(0,4) ? d.getFullYear() : '週' + _PLAN_WD[d.getDay()]}</small></span>
        <span class="ps-m"><b>${_psHi(r.title, toks)}</b><small><em class="ps-tag ${r.src}">${label[r.src]}</em>${_psHi(r.sub, toks)}${r.src !== 'ledger' && r.note ? ' · ' + _psHi(r.note.slice(0, 60), toks) : ''}</small></span>
        ${r.src === 'ledger' ? `<span class="ld-amt ${r.type}">${r.type === 'out' ? '−' : r.type === 'in' ? '+' : ''}${_ldMoney(r.amount)}</span>` : ''}</div>`;
    }).join('');
  box.querySelectorAll('.ps-it').forEach(el => el.onclick = () => _psOpen(res[+el.dataset.i]));
}
function _psOpen(r){
  document.getElementById('ps-ov')?.remove();
  if(r.src === 'g') return gcalShowEvent(r.gid);
  if(r.src === 'ms') return switchPlanner('ms');
  if(r.src === 'ledger'){
    _LD.month = r.date.slice(0,7);
    switchPlanner('ledger');
    return ledgerEdit(r.date, r.id);
  }
  planOpenDay(r.date);
  if(r.date >= today()) setTimeout(() => openPlanEventEdit(r.date, r.id), 150);
}

// ════════════════════════════════════════════════════════════
// 【全部搜尋】（v4.89）首頁 🔍：一次找題目、法條、書、記憶庫、計畫行程記帳；每區列前幾筆，「看全部」用那一區原本的搜尋
// ════════════════════════════════════════════════════════════
const _GS = { q:'', t:0 };
function gsOpen(){
  const ov = _ldSheet('gs-ov', '🔍 全部搜尋', `<input class="ld-in" id="gs-q" type="search" placeholder="題目、法條、書名、記憶庫、計畫、記帳…" value="${esc(_GS.q)}">
    <div id="gs-res"></div>`, true);
  const q = ov.querySelector('#gs-q');
  const go = () => { clearTimeout(_GS.t); _GS.t = setTimeout(() => { _GS.q = q.value; _gsRender(); }, 220); };
  q.addEventListener('input', e => { if(!e.isComposing) go(); });
  q.addEventListener('compositionend', go);
  setTimeout(() => q.focus(), 80);
  _gsRender();
}
async function _gsRender(){
  const el = document.getElementById('gs-res'); if(!el) return;
  const kw = _GS.q.trim(), toks = kw.toLowerCase().split(/\s+/).filter(Boolean);
  if(!toks.length){ el.innerHTML = '<div class="plan-wk-none">打關鍵字，空白分開＝每個字都要有</div>'; return; }
  const hit = s => { s = String(s || '').toLowerCase(); return toks.every(t => s.includes(t)); };
  const [qs, ls, bs] = await Promise.all(['questions', 'laws', 'ebooks'].map(t => da(t).catch(() => [])));
  if(_GS.q.trim() !== kw) return;
  const Q = qs.filter(q => hit(q.searchBlob || [q.stem, q.groupStem, q.subject, q.year, q.exam, (q.keywords || []).join(' ')].join(' ')));
  const L = ls.filter(l => hit(typeof _lawBlob === 'function' ? _lawBlob(l) : [l.lawName, l.article, l.title, l.content].join(' ')));
  const B = bs.filter(b => hit((b.title || '') + ' ' + (b.author || '')));
  const sec = (ic, name, n, rows, go) => `<div class="gs-sec"><div class="gs-h" onclick="${go}"><b>${ic} ${name}</b><span>${n == null ? '搜尋' : n + ' 筆'} ›</span></div>${rows}</div>`;
  const row = (t, s, on) => `<div class="gs-it" onclick="${on}"><b>${esc(String(t || '').slice(0, 60))}</b>${s ? `<small>${esc(s)}</small>` : ''}</div>`;
  el.innerHTML = (Q.length ? sec('📝', '題目', Q.length, Q.slice(0, 3).map(q => row(q.stem || q.groupStem, [q.subject, q.year, q.exam].filter(Boolean).join(' · '), "_gsGo('list')")).join(''), "_gsGo('list')") : '')
    + (L.length ? sec('⚖️', '法條', L.length, L.slice(0, 3).map(l => row(l.lawName + ' ' + (l.article || ''), l.title || '', `_gsLaw('${escJs((l.lawName || '') + (l.article || ''))}')`)).join(''), "_gsGo('db')") : '')
    + (B.length ? sec('📚', '書', B.length, B.slice(0, 3).map(b => row(b.title || '未命名', b.author || '', "_gsGo('books')")).join(''), "_gsGo('books')") : '')
    + sec('🌳', '記憶庫', null, '', "_gsGo('memory')")
    + sec('🗓️', '計畫・行程・記帳', null, '', "_gsGo('plan')")
    + (Q.length + L.length + B.length ? '' : '<div class="gc-dim">題目、法條、書沒有找到；記憶庫和計畫記帳可以點上面去找</div>');
}
function _gsLaw(ref){ document.getElementById('gs-ov')?.remove(); showLawPop(ref); }
function _gsGo(pg){
  const kw = _GS.q.trim();
  document.getElementById('gs-ov')?.remove();
  if(pg === 'plan'){ _PS.q = kw; _PS.src = 'all'; _PS.range = 'all'; return plannerSearch(); }
  goPage(pg, null);
  setTimeout(() => {
    const set = id => { const i = document.getElementById(id); if(i) i.value = kw; };
    if(pg === 'list'){ set('si'); renderList(); }
    else if(pg === 'db'){ set('lsi'); renderDB(); }
    else if(pg === 'books'){ set('books-si'); searchBooks(); }
    else if(pg === 'memory'){ set('mem-search'); memSearch(kw); }
  }, 120);
}
