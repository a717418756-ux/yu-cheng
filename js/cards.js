// ══ cards.js — v4.89 單字本＋卡片複習 ═══════════════════════════
// 單字本：englishVocab（word, meaning, example, source, fsrs）；英語教材選字可加入、文中已收的字加底色。
// 卡片複習：到期的單字＋翻過的記憶庫閃卡（memory.js memCardsDue／memRateCard），FSRS 排程（db.js ycCardNext）。
//   四個按鈕：忘了／模糊／記得／很簡單；每天複習張數記在 settings 'cards_log'（{日期:張數}，連續天數一起算）。
// 依賴：db.js、utils.js（esc、toast、askConfirm）、ledger.js（_ldSheet：底部面板）
(function(){

const _V = { list:null, q:'' };
const _vDue = v => ycCardDue(v.fsrs);
async function _vocab(){ return _V.list = await da('englishVocab').catch(() => []); }
function _say(w){
  try{ const u = new SpeechSynthesisUtterance(w); u.lang = 'en-US'; u.rate = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u); }catch(e){}
}
const _ivl = d => d < 1 ? '今天' : d < 30 ? d + ' 天' : d < 365 ? Math.round(d / 30) + ' 個月' : Math.round(d / 365) + ' 年';

// ── 單字本 ───────────────────────────────────────────────
async function openVocab(){
  const L = await _vocab(), due = L.filter(_vDue).length;
  _ldSheet('vb-sh', '📒 單字本', `<div class="vb-hd"><span>共 ${L.length} 個・到期 ${due}</span>
      <button class="btn bp" ${due ? '' : 'disabled'} onclick="cardsReview('vocab')">▶ 複習單字</button>
      <button class="btn bg" onclick="vocabAdd()">＋ 新增</button></div>
    <input class="ld-in vb-q" type="search" placeholder="搜尋單字或意思" value="${esc(_V.q)}" oninput="_vbFilter(this.value)">
    <div id="vb-list"></div>`, true);
  _vbRender();
}
function _vbFilter(q){ _V.q = q; _vbRender(); }
function _vbRender(){
  const el = document.getElementById('vb-list'); if(!el) return;
  const q = _V.q.trim().toLowerCase();
  const L = (_V.list || []).filter(v => !q || (v.word + ' ' + (v.meaning || '')).toLowerCase().includes(q))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  el.innerHTML = L.length ? L.map(v => {
    const st = !v.fsrs ? '<i class="vb-new">新</i>' : _vDue(v) ? '<i class="vb-due">到期</i>' : '<i>' + _ivl(Math.ceil((v.fsrs.due - Date.now()) / 86400000)) + '後</i>';
    return `<div class="vb-row"><button class="vb-say" onclick="_vbSay(${v.id})" aria-label="朗讀">🔊</button>
      <div class="vb-tx"><b>${esc(v.word)}</b> ${st}<span>${esc(v.meaning || '')}</span>${v.example ? `<small>${esc(v.example)}</small>` : ''}</div>
      <button class="vb-del" onclick="_vbDel(${v.id})" aria-label="刪除">✕</button></div>`;
  }).join('') : `<div class="ld-empty">${_V.list?.length ? '沒有符合的單字' : '還沒有單字。讀英語教材時選取單字可以加入，考試英文重點也能加。'}</div>`;
}
function _vbSay(id){ const v = (_V.list || []).find(x => x.id === id); if(v) _say(v.word); }
async function _vbDel(id){
  const v = (_V.list || []).find(x => x.id === id); if(!v) return;
  if(!await askConfirm('刪除單字', '從單字本刪除「' + v.word + '」？複習進度也會一起刪除。', '刪除')) return;
  await dd('englishVocab', id); await _vocab(); _vbRender(); _vbMarks();
}
// 新增：w／ex 從教材帶入時先查中文意思；有 Gemini 金鑰就用 AI（詞性、意思、例句），沒有就用 MyMemory 免費翻譯；查不到就自己填
async function vocabAdd(w, ex){
  w = String(w || '').trim();
  const ov = _ldSheet('vb-add', '＋ 加入單字本', `<label class="ld-lbl">單字</label><input class="ld-in" id="vb-w" value="${esc(w)}" placeholder="例如 warrant" onchange="_vbLook()">
    <label class="ld-lbl">意思</label><input class="ld-in" id="vb-m" placeholder="中文意思">
    <label class="ld-lbl">例句</label><textarea class="ld-in" id="vb-e" rows="2">${esc(ex || '')}</textarea>
    <button class="btn bp bw" style="margin-top:12px" onclick="_vbSave()">加入</button>`);
  if(!w) return setTimeout(() => ov.querySelector('#vb-w')?.focus(), 50);
  _vbLook();
}
async function _vbLook(){
  const $ = id => document.getElementById(id), w = ($('vb-w')?.value || '').trim();
  if(!w || $('vb-m').value.trim()) return;
  $('vb-m').placeholder = '查詢中…';
  try{
    if(typeof aiHasKey === 'function' && await aiHasKey()){
      const r = await aiVocab(w);
      if($('vb-w')?.value.trim() !== w) return;
      if(!$('vb-m').value && r.meaning) $('vb-m').value = r.meaning.trim();
      if(!$('vb-e').value && r.example) $('vb-e').value = r.example.trim();
    } else {
      const j = await (await fetch('https://api.mymemory.translated.net/get?langpair=en|zh-TW&q=' + encodeURIComponent(w))).json();
      const t = j?.responseData?.translatedText;
      if($('vb-m') && !$('vb-m').value && t && !/MYMEMORY|LIMIT/i.test(t)) $('vb-m').value = t;
    }
  }catch(e){}
  if($('vb-m')) $('vb-m').placeholder = '中文意思';
}
async function _vbSave(){
  const g = id => (document.getElementById(id)?.value || '').trim();
  const word = g('vb-w'); if(!word) return toast('請填單字');
  const L = await _vocab();
  if(L.some(v => v.word.toLowerCase() === word.toLowerCase())) return toast('「' + word + '」已經在單字本裡');
  await dp('englishVocab', { word, meaning:g('vb-m'), example:g('vb-e'), materialId:window._engCurId || 0, source:window._engCurId ? '英語教材' : '手動',
    reviewLevel:0, nextReview:Date.now(), createdAt:Date.now() });
  document.getElementById('vb-add')?.remove();
  toast('已加入單字本');
  await _vocab(); _vbRender(); _vbMarks();
}

// ── 英語教材：選字加入、已收的字加底色 ─────────────────────────
function _vbMarks(){
  const body = document.getElementById('eng-reader-body');
  if(!body || !_V.list) return;
  const ws = [...new Set(_V.list.map(v => v.word.toLowerCase()).filter(w => /^[a-z][a-z' -]*$/.test(w)))].sort((a, b) => b.length - a.length);
  body.querySelectorAll('mark.eng-vw').forEach(m => m.replaceWith(m.textContent));
  body.normalize();
  if(!ws.length) return;
  const re = new RegExp('\\b(' + ws.map(w => w.replace(/[-']/g, '\\$&')).join('|') + ')\\b', 'gi');
  body.querySelectorAll('.eng-sent').forEach(p => { if(re.test(p.textContent)){ re.lastIndex = 0; p.innerHTML = esc(p.textContent).replace(re, '<mark class="eng-vw">$1</mark>'); } re.lastIndex = 0; });
}
async function vocabMarkReader(){ await _vocab(); _vbMarks(); }
let _selT = 0;
document.addEventListener('selectionchange', () => {
  clearTimeout(_selT);
  _selT = setTimeout(() => {
    const s = window.getSelection(), body = document.getElementById('eng-reader-body');
    let bar = document.getElementById('vb-selbar');
    const w = s && !s.isCollapsed ? s.toString().trim() : '';
    const inBody = body && w && body.contains(s.anchorNode);
    if(!inBody || !/^[A-Za-z][A-Za-z' -]{0,40}$/.test(w)){ bar?.remove(); return; }
    if(!bar){ bar = document.createElement('div'); bar.id = 'vb-selbar'; bar.className = 'vb-selbar'; document.body.appendChild(bar); }
    const sent = s.anchorNode.parentElement?.closest('.eng-sent')?.textContent || '';
    bar.innerHTML = `<button>＋ 單字本「${esc(w)}」</button>`;
    bar.firstChild.onclick = () => { bar.remove(); s.removeAllRanges(); vocabAdd(w, sent); };
  }, 350);
});

// ── 卡片複習 ─────────────────────────────────────────────
const _C = { q:[], i:0, flip:false, n:0 };
async function cardsDue(){
  const [L, M] = await Promise.all([_vocab(), typeof memCardsDue === 'function' ? memCardsDue().catch(e => { logError('memCardsDue', e); return []; }) : []]);
  return { vocab:L.filter(_vDue), mem:M };
}
async function cardsReview(kind){
  const d = await cardsDue();
  const q = (kind === 'mem' ? [] : d.vocab.map(v => ({ t:'v', v })))
    .concat(kind === 'vocab' ? [] : d.mem.map(m => ({ t:'m', m })));
  for(let i = q.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
  if(!q.length) return toast('沒有到期的卡片 🎉');
  Object.assign(_C, { q:q.slice(0, 200), i:0, flip:false, n:0 });
  document.getElementById('vb-sh')?.remove();
  const ov = _ldSheet('cd-rev', '🃏 卡片複習', '<div id="cd-body"></div>', true);
  ov.onclick = null;   // 點外面不關，避免誤觸
  _cdRender();
}
function _cdRender(){
  const el = document.getElementById('cd-body'); if(!el) return;
  const c = _C.q[_C.i];
  if(!c){
    el.innerHTML = `<div class="cd-done">🎉 完成 ${_C.n} 張</div><button class="btn bp bw" onclick="document.getElementById('cd-rev').remove();window.renderHome?.()">好</button>`;
    return;
  }
  const v = c.v, m = c.m, st = v ? v.fsrs : m.f;
  const front = v ? `<div class="cd-w">${esc(v.word)} <button class="vb-say" data-w="${esc(v.word)}" onclick="event.stopPropagation();_vbSaySt(this.dataset.w)">🔊</button></div>`
                  : `<div class="cd-q">${esc(m.q)}</div>`;
  const back = v ? `<div class="cd-a">${esc(v.meaning || '（沒有填意思）')}</div>${v.example ? `<div class="cd-ex">${esc(v.example)}</div>` : ''}`
                 : `<div class="cd-a">${esc(m.a).replace(/\n/g, '<br>')}</div>${m.ref ? `<div class="cd-ex">${esc(m.ref)}</div>` : ''}`;
  const P = _C.flip ? ycCardPreview(st) : null;
  el.innerHTML = `<div class="cd-top"><span>${_C.i + 1} / ${_C.q.length}</span><span>${v ? '📒 單字' : '🃏 ' + esc(m.sname)}</span></div>
    <div class="cd-card" onclick="_cdFlip()">${front}${_C.flip ? back : '<div class="cd-hint">點一下看答案</div>'}</div>
    ${_C.flip ? `<div class="cd-btns">${['忘了', '模糊', '記得', '很簡單'].map((t, i) => `<button class="cd-r cd-r${i + 1}" onclick="_cdRate(${i + 1})"><b>${t}</b><small>${_ivl(P[i])}</small></button>`).join('')}</div>`
      : '<button class="btn bp bw" onclick="_cdFlip()">看答案</button>'}`;
  if(v && !_C.flip) _say(v.word);
}
function _vbSaySt(w){ _say(w); }
function _cdFlip(){ if(!_C.flip){ _C.flip = true; _cdRender(); } }
async function _cdRate(r){
  const c = _C.q[_C.i]; if(!c || !_C.flip) return;
  _C.flip = false;   // 先鎖住，避免連點評兩次
  try{
    if(c.v){ c.v.fsrs = ycCardNext(c.v.fsrs, r); c.v.nextReview = c.v.fsrs.due; await dp('englishVocab', c.v); }
    else memRateCard(c.m.sid, c.m.key, r);
    _C.n++;
    const k = today(), log = await getSetting('cards_log', {}) || {};
    log[k] = (log[k] || 0) + 1;
    for(const d of Object.keys(log)) if(d < _ago(400)) delete log[d];
    await setSetting('cards_log', log);
  }catch(e){ logError('cardsRate', e); toast('存檔失敗：' + e.message); }
  _C.i++; _cdRender();
}
const _ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };

Object.assign(window, { openVocab, vocabAdd, _vbLook, vocabMarkReader, cardsDue, cardsReview, _vbFilter, _vbSay, _vbDel, _vbSave, _vbSaySt, _cdFlip, _cdRate });
})();
