// ── blob URL 釋放（事件代理，避免 inline onload 問題）
document.addEventListener('load', e => {
  if(e.target.tagName === 'IMG' && e.target.dataset.revoke && e.target.src.startsWith('blob:')){
    URL.revokeObjectURL(e.target.src);
  }
}, true);

// ── 書庫初始化
// ══ books.js — 書庫（高質感書架版）══════════════════════════
// 依賴：db.js（_db, dp, dd, dg, logError, updateEbookProgress）
// 頁面：pg-books
// ════════════════════════════════════════════════════════════

// ── 狀態 ────────────────────────────────────────────────────
const _B = {
  filter:    'all',
  kw:        '',
  page:      0,
  PAGE:      30,
  allBooks:  [],
  bookOrder: [],   // 書架手動排序（存 DB settings，取代 localStorage）
  mode:      'spine',
  bulkMode:  false,
  bulkSelected: new Set(),
};

// epub 章節目錄是否已載入（每本書重置）
let _epubTocLoaded = false;
let _epubChapterMap = null;  // {href(無錨點): label} 供進度顯示章節名

// ── 尺寸換算 ─────────────────────────────────────────────────
// 1mm → px（基於手機螢幕合理顯示大小）
const MM_TO_PX = 1.7;
function mmToPx(mm){ return Math.round(mm * MM_TO_PX); }

// 預設尺寸（mm）：A5 平裝書
const _BOOK_DEFAULT_MM = {
  thickMM:  20,
  heightMM: 210,
  widthMM:  148,
};

// 書背視覺修正：書背厚度 × 1.5（讓書名可讀）
const SPINE_SCALE = 1.5;
// 書高顯示縮放（手機螢幕限制）
const HEIGHT_SCALE = 0.5;

// ── 書背顏色主題（依 id 分配）────────────────────────────────
const _SPINE_THEMES = [
  { bg:'#1e2d4e', light:'#4a7ab5', dark:'#0e1a2e' },  // 深藍
  { bg:'#2d1e1e', light:'#b54a4a', dark:'#1a0e0e' },  // 深紅
  { bg:'#1e2d1e', light:'#4ab54a', dark:'#0e1a0e' },  // 深綠
  { bg:'#2d241e', light:'#b5844a', dark:'#1a150e' },  // 深棕
  { bg:'#24182d', light:'#844ab5', dark:'#150e1a' },  // 深紫
  { bg:'#1e2d2d', light:'#4ab5b5', dark:'#0e1a1a' },  // 深青
  { bg:'#2d1e24', light:'#b54a84', dark:'#1a0e15' },  // 玫瑰
  { bg:'#242d1e', light:'#84b54a', dark:'#151a0e' },  // 橄欖
  { bg:'#2d2820', light:'#b5a050', dark:'#1a1610' },  // 金棕
  { bg:'#1e2028', light:'#5060b5', dark:'#0e1018' },  // 靛藍
];

// ════════════════════════════════════════════════════════════
// 書庫渲染入口
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【書庫：清單載入與渲染】
// ════════════════════════════════════════════════════════════
async function renderBooks(){
  try{
    _B.page     = 0;
    // 載入書架排序（從 DB settings，含舊 localStorage 自動遷移）
    _B.bookOrder = await _loadBooksOrder();
    _B.allBooks = await _getBooksMetaList();
    _B.view = await getSetting('books_view', 'shelf');
    _B.sort = await getSetting('books_sort', 'custom');
    _booksDropInit();
    _renderBooksPage();
    // v4.59：沒有封面的 EPUB／PDF 等，從檔案補上封面與書背（背景慢慢做，只做一次）
    if(typeof rdAutoCovers === 'function') setTimeout(() => rdAutoCovers().catch(()=>{}), 900);
  }catch(e){ logError('renderBooks',e); }
}

// 讀書架排序：優先 DB，若 DB 無但 localStorage 有舊資料→自動遷移到 DB
async function _loadBooksOrder(){
  try{
    let order = await getSetting('booksOrder', null);
    if(order == null){
      // 一次性遷移舊的 localStorage 資料
      const legacy = localStorage.getItem('booksOrder');
      if(legacy){
        order = JSON.parse(legacy);
        await setSetting('booksOrder', order);
        try{ localStorage.removeItem('booksOrder'); }catch(_){}
      }
    }
    return Array.isArray(order) ? order : (order ? JSON.parse(order) : []);
  }catch(e){ return []; }
}

async function _getBooksMetaList(){
  const all = await _db.ebooks.toArray();
  // blob/coverBlob（大檔）和 coverThumb/spineThumb（縮圖）都排除
  // 縮圖透過 _getBookThumb(id) 按需讀取，避免清單載入時一次吃掉所有縮圖記憶體
  return all.map(({blob:_b, coverBlob:_cb, coverThumb:_ct, spineThumb:_st, ...meta}) => meta);
}

// 按需讀取單本縮圖（回傳 {coverThumb, spineThumb} 或 {}）
async function _getBookThumb(id){
  try{
    const row = await _db.ebooks.get(id);
    return { coverThumb: row?.coverThumb, spineThumb: row?.spineThumb };
  }catch(e){ return {}; }
}

// 書背縮圖 lazy 覆蓋（有 spineThumb 才覆蓋，無則保持純色書背）

// 非同步填充縮圖到指定元素
async function _fillThumb(el, id, type){
  try{
    const th = await _getBookThumb(id);
    const raw = type==='spine' ? th.spineThumb : th.coverThumb;
    if(!raw || !el || !el.isConnected) return;
    // 相容舊 base64 字串和新 Blob
    const src = (raw instanceof Blob) ? URL.createObjectURL(raw) : raw;
    const img = document.createElement('img');
    img.loading = 'lazy'; img.alt = '';
    img.className = 'book-thumb-fill';
    if(raw instanceof Blob){
      img.onload = ()=> URL.revokeObjectURL(src);  // 顯示後立即釋放
    }
    img.src = src;
    if(el.isConnected){ el.innerHTML=''; el.appendChild(img); }
  }catch(e){}
}

// ── 主渲染邏輯 ───────────────────────────────────────────────
function _renderBooksPage(){
  const el  = document.getElementById('books-list');
  const cnt = document.getElementById('books-count');
  if(!el) return;

  const filtered = _filteredBooks();
  if(cnt) cnt.textContent = filtered.length ? `共 ${filtered.length} 本` : '';

  el.innerHTML = '';

  // 最近閱讀區（首次進入且無篩選時顯示）
  if(_B.filter==='all' && !_B.kw){
    const recent = [..._B.allBooks]
      .filter(b=>b.lastRead)
      .sort((a,b)=>(b.lastRead||0)-(a.lastRead||0))
      .slice(0,10);
    if(recent.length) el.appendChild(_mkRecentSection(recent));
  }

  // 模式切換列
  el.appendChild(_mkModeBar());

  if(!filtered.length){
    const emptyDiv = document.createElement('div');
    emptyDiv.className='empty books-empty';
    emptyDiv.innerHTML='<span class="ic">📚</span><span>' +
      (_B.filter==='fav' ? '尚未收藏任何書籍' : '尚無書籍，點右上角＋新增（EPUB、PDF、MOBI、AZW3、FB2、CBZ、TXT）') + '</span>';
    el.appendChild(emptyDiv);
    return;
  }

  const batch = filtered.slice(0, (_B.page+1)*_B.PAGE);

  // v4.60：書架（書背）或封面格；拖曳排序只在書架
  if(_B.view === 'grid' && !_sortMode){
    el.appendChild(_mkGrid(batch));
  } else {
    const shelfEl = _mkShelf(batch, filtered.length);
    el.appendChild(shelfEl);
    if(_sortMode) _enableDragSort(shelfEl, _B.allBooks);
  }

  // 批量模式：底部確認列
  if(_B.bulkMode){
    const bar=document.createElement('div');
    bar.className='books-bulk-bar';
    bar.innerHTML=`
      <button onclick="toggleBooksBulk(document.getElementById('books-bulk-btn'))"
        style="flex:1;padding:11px;background:rgba(255,255,255,0.06);border:1px solid var(--bd);
        color:var(--t1);border-radius:10px;cursor:pointer;font-size:13px">取消</button>
      <button id="books-bulk-confirm" onclick="_executeBooksDelete()"
        style="flex:2;padding:11px;background:rgba(200,50,50,0.8);color:#fff;
        border:none;border-radius:10px;cursor:pointer;font-size:13px;font-weight:700">
        刪除 0 本</button>`;
    el.appendChild(bar);
  }

  // 無限捲動
  if(batch.length < filtered.length){
    const trig = document.createElement('div');
    trig.style.height='20px';
    el.appendChild(trig);
    const obs = new IntersectionObserver(entries=>{
      if(entries[0].isIntersecting){ obs.disconnect(); _B.page++; _renderBooksPage(); }
    },{rootMargin:'80px'});
    obs.observe(trig);
  }
}

// ── 最近閱讀橫向捲動區 ──────────────────────────────────────
// ════════════════════════════════════════════════════════════
// 【書庫：最近閱讀橫向區】
// ════════════════════════════════════════════════════════════
function _mkRecentSection(books){
  const wrap = document.createElement('div');
  wrap.className = 'shelf-recent-wrap';
  const [first, ...rest] = books;
  // v4.59：繼續閱讀（最近讀的那本）：封面、書名、作者、進度、一鍵接著讀
  const hero = document.createElement('div');
  hero.className = 'shelf-hero';
  const pct = _bookPct(first);
  hero.innerHTML = `
    <div class="shelf-hero-cover" onclick="openBookCover(${+first.id})"></div>
    <div class="shelf-hero-info">
      <div class="shelf-hero-kicker">繼續閱讀</div>
      <div class="shelf-hero-title">${esc(first.title || '未命名')}</div>
      ${first.author ? `<div class="shelf-hero-author">${esc(first.author)}</div>` : ''}
      <div class="shelf-hero-prog"><i style="width:${pct}%"></i></div>
      <div class="shelf-hero-meta">${pct ? '已讀 ' + pct + '%' : '還沒開始'}${first.lastRead ? '　·　' + _bookAgo(first.lastRead) : ''}${_booksTodaySec() >= 60 ? '　·　今天讀了 ' + Math.round(_booksTodaySec() / 60) + ' 分鐘' : ''}</div>
      <button class="shelf-hero-btn" onclick="openBookReader(${+first.id})">${pct ? '接著讀' : '開始閱讀'}</button>
      <button class="shelf-stat-btn" onclick="booksStats()">${ico('chart')} 閱讀統計</button>
    </div>`;
  _bookCoverInto(hero.querySelector('.shelf-hero-cover'), first);
  wrap.appendChild(hero);
  if(rest.length){
    const ttl = document.createElement('div');
    ttl.className = 'shelf-recent-title';
    ttl.textContent = '最近閱讀';
    wrap.appendChild(ttl);
    const row = document.createElement('div');
    row.className = 'shelf-recent-row';
    rest.forEach(b=>{
      const card = document.createElement('div');
      card.className = 'shelf-recent-card';
      card.onclick = ()=> openBookCover(b.id);
      const cover = document.createElement('div');
      cover.className = 'shelf-recent-cover';
      _bookCoverInto(cover, b);
      const p = _bookPct(b);
      const bar = document.createElement('div');
      bar.className = 'shelf-recent-prog';
      bar.innerHTML = `<i style="width:${p}%"></i>`;
      const name = document.createElement('div');
      name.className = 'shelf-recent-name';
      name.textContent = b.title || '未命名';
      card.append(cover, bar, name);
      row.appendChild(card);
    });
    wrap.appendChild(row);
  }
  return wrap;
}
// v4.89 閱讀統計：近 30 天每天幾分鐘、讀最久的書、今年讀完幾本（進度 98% 以上、今年讀過）／年度目標（settings books_goal）
//   每天的紀錄在每本書的 readDays（閱讀器保留約 120 天）
async function booksStats(){
  const B = _B.allBooks || [], day = k => B.reduce((s, b) => s + ((b.readDays || {})[k] || 0), 0);
  const ks = Array.from({ length:30 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 29 + i); return ymd(d); });
  const v = ks.map(day), mx = Math.max(60, ...v), sum = n => v.slice(-n).reduce((a, b) => a + b, 0);
  const y = String(new Date().getFullYear()), goal = +(await getSetting('books_goal', 0)) || 0;
  const done = B.filter(b => +b.progress >= 0.98 && b.lastRead && String(new Date(b.lastRead).getFullYear()) === y);
  const top = B.map(b => [b, ks.reduce((s, k) => s + ((b.readDays || {})[k] || 0), 0)]).filter(x => x[1] >= 60).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const f = s => typeof _rdFmtSec === 'function' ? _rdFmtSec(s) : Math.round(s / 60) + ' 分鐘';
  _ldSheet('bk-stat', '📊 閱讀統計', `<div class="bks-sum"><div><b>${f(day(ks[29]))}</b><small>今天</small></div><div><b>${f(sum(7))}</b><small>近 7 天</small></div>
      <div><b>${f(sum(30))}</b><small>近 30 天・${v.filter(x => x >= 60).length} 天有讀</small></div></div>
    <div class="bks-bars">${v.map((s, i) => `<i style="height:${Math.round(s / mx * 100)}%" title="${ks[i]} ${f(s)}"></i>`).join('')}</div>
    <div class="bks-ax"><span>${ks[0].slice(5)}</span><span>今天</span></div>
    <div class="ld-lbl" style="margin-top:14px">${y} 年讀完 ${done.length} 本${goal ? '／目標 ' + goal + ' 本' : ''}
      <button class="ss-btn" onclick="booksGoal()">${goal ? '改目標' : '設目標'}</button></div>
    ${goal ? `<div class="bks-goal"><i style="width:${Math.min(100, done.length / goal * 100)}%"></i></div>` : ''}
    ${done.length ? `<div class="bks-done">${done.map(b => esc(b.title || '未命名')).join('、')}</div>` : ''}
    ${top.length ? `<div class="ld-lbl" style="margin-top:14px">近 30 天讀最久</div>${top.map(([b, s]) => `<div class="ld-row" onclick="document.getElementById('bk-stat').remove();openBookReader(${+b.id})">
      <span class="ld-tx"><b>${esc(b.title || '未命名')}</b><small>${f(s)}・進度 ${_bookPct(b)}%</small></span><span class="ld-go">›</span></div>`).join('')}` : '<div class="ld-empty">近 30 天還沒有閱讀紀錄</div>'}`);
}
async function booksGoal(){
  const v = await askInput('年度閱讀目標', '今年想讀完幾本？（0＝不設）', String(+(await getSetting('books_goal', 0)) || ''), { okText:'確定', placeholder:'12' });
  if(v == null) return;
  await setSetting('books_goal', Math.max(0, Math.round(+v) || 0));
  booksStats();
}
// 今天所有書加起來讀了幾秒（新閱讀器記在每本書的 readDays）
function _booksTodaySec(){
  const d = new Date(), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return (_B.allBooks || []).reduce((s, b) => s + ((b.readDays || {})[k] || 0), 0);
}
// 閱讀進度 0～100（新閱讀器存 progress；舊的 txt 沒有）
function _bookPct(b){
  const p = +b?.progress;
  return p > 0 ? Math.max(1, Math.min(100, Math.round(p * 100))) : 0;
}
function _bookAgo(t){
  const m = Math.floor((Date.now() - t) / 60000);
  if(m < 1) return '剛剛';
  if(m < 60) return m + ' 分鐘前';
  const h = Math.floor(m / 60); if(h < 24) return h + ' 小時前';
  const d = Math.floor(h / 24); if(d < 30) return d + ' 天前';
  return new Date(t).toLocaleDateString('zh-TW');
}
// 封面：先放書名做的封面（依書號配色），有封面圖再換上
function _bookCoverInto(el, b){
  const t = _SPINE_THEMES[_spineSeed(b.id) % _SPINE_THEMES.length];
  el.style.background = `linear-gradient(160deg,${t.bg},${t.dark})`;
  el.innerHTML = `<div class="book-gen-cover"><b>${esc(b.title || '未命名')}</b>${b.author ? `<small>${esc(b.author)}</small>` : ''}</div>`;
  if(b.id) _fillThumb(el, b.id, 'cover');
}

// ── 模式切換列 ───────────────────────────────────────────────
function _mkModeBar(){
  const bar = document.createElement('div');
  bar.className='shelf-mode-bar';
  // 「藏書 / 收藏」切換標題（點擊切換）
  const isShowingFav = _B.filter === 'fav';
  bar.innerHTML=`
    <div style="display:flex;align-items:center;gap:0">
      <button class="shelf-section-tab${!isShowingFav?' on':''}"
        onclick="toggleShelfSection('all')">藏書</button>
      <span style="color:rgba(255,200,80,0.3);font-size:14px;padding:0 4px">｜</span>
      <button class="shelf-section-tab${isShowingFav?' on':''}"
        onclick="toggleShelfSection('fav')">收藏</button>
    </div>
    <div class="shelf-tools">
      <select class="shelf-sort" onchange="_booksSetSort(this.value)" aria-label="排序">
        ${[['custom','自訂順序'],['recent','最近閱讀'],['title','書名'],['progress','閱讀進度'],['added','加入時間']]
          .map(([v,n])=>`<option value="${v}"${(_B.sort||'custom')===v?' selected':''}>${n}</option>`).join('')}
      </select>
      <div class="shelf-view-seg">
        <button class="${_B.view!=='grid'?'on':''}" onclick="_booksSetView('shelf')" aria-label="書架" title="書架"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4v16M8 6v14M12 4v16M17 6l3 14M2 20h20"/></svg></button>
        <button class="${_B.view==='grid'?'on':''}" onclick="_booksSetView('grid')" aria-label="封面" title="封面"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="9" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></button>
      </div>
    </div>`;
  return bar;
}

function _booksSetSort(v){
  _B.sort = v; _B.page = 0;
  setSetting('books_sort', v).catch(()=>{});
  if(v !== 'custom' && _sortMode){ const b = document.getElementById('books-sort-btn'); if(b) toggleBooksSort(b); return; }
  _renderBooksPage();
}
function _booksSetView(v){
  _B.view = v; _B.page = 0;
  setSetting('books_view', v).catch(()=>{});
  _renderBooksPage();
}
// 封面格（Readest 式）：封面、進度、書名、作者、格式
function _mkGrid(books){
  const g = document.createElement('div');
  g.className = 'book-grid';
  books.forEach(b => {
    const card = document.createElement('div');
    card.className = 'book-grid-card';
    if(_B.bulkMode && _B.bulkSelected.has(b.id)) card.style.outline = '3px solid var(--acc)';
    const pct = _bookPct(b);
    card.innerHTML = `<div class="book-grid-cover"></div>
      <div class="shelf-recent-prog"><i style="width:${pct}%"></i></div>
      <div class="book-grid-title">${esc(b.title || '未命名')}</div>
      <div class="book-grid-sub">${b.favorite ? '<span class="fav">♥</span>' : ''}<span>${esc((b.fileType || '').toUpperCase() || '—')}</span>${pct ? `<span>${pct}%</span>` : ''}${b.author ? `<span class="au">${esc(b.author)}</span>` : ''}</div>`;
    _bookCoverInto(card.querySelector('.book-grid-cover'), b);
    card.onclick = () => _B.bulkMode ? _toggleBookSelect(b.id, card) : openBookCover(b.id);
    g.appendChild(card);
  });
  return g;
}

// ── 一次匯入多本（v4.60）：每本從檔案讀書名、作者、封面；TXT 用檔名當書名 ──
function _booksBatchPick(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true;
  inp.accept = '.pdf,.epub,.txt,.mobi,.azw3,.azw,.fb2,.fbz,.cbz';
  inp.onchange = () => { document.getElementById('add-book-ov')?.remove(); _booksImport([...inp.files]); };
  inp.click();
}
async function _booksImport(files){
  const ok = ['pdf','epub','txt','mobi','azw3','azw','fb2','fbz','cbz'];
  files = files.filter(f => ok.includes(f.name.split('.').pop().toLowerCase()));
  if(!files.length){ toast('沒有可以匯入的電子書檔（EPUB、PDF、MOBI、AZW3、FB2、CBZ、TXT）'); return; }
  const have = new Set((_B.allBooks || []).map(b => (b.title || '') + '|' + (b.fileSize || 0)));
  let n = 0, skip = 0;
  for(let i = 0; i < files.length; i++){
    const f = files[i], ext = f.name.split('.').pop().toLowerCase();
    toast(`匯入中 ${i + 1} / ${files.length}：${f.name}`);
    let info = null, th = null;
    if(typeof rdSupports === 'function' && rdSupports(ext)){
      try{ info = await rdBookInfo(f, ext); }catch(_){}
      try{ th = await rdMakeThumbs(info?.cover, {}); }catch(_){}
    }
    const title = (info?.title || f.name.replace(/\.[^.]+$/, '')).slice(0, 200);
    if(have.has(title + '|' + f.size)){ skip++; continue; }           // 同書名、同大小：當成已經有了
    const d = _BOOK_DEFAULT_MM;
    await dp('ebooks', {
      title, author:(info?.author || '').slice(0, 120), category:'', fileType:ext, fileSize:f.size, blob:f,
      coverThumb:th?.coverThumb || null, spineThumb:th?.spineThumb || null, hasSpineImg:false,
      ...(th ? { coverAuto:1 } : {}), coverTried:1,
      thickMM:d.thickMM, heightMM:d.heightMM, widthMM:d.widthMM,
      tags:[], favorite:false, lastRead:null, lastPage:0, createdAt:Date.now(),
    });
    have.add(title + '|' + f.size); n++;
  }
  toast(`已匯入 ${n} 本` + (skip ? `，${skip} 本書庫裡已經有了（略過）` : ''));
  renderBooks();
}
// 電腦、平板：把檔案拖進書庫就匯入
function _booksDropInit(){
  const pg = document.getElementById('pg-books');
  if(!pg || pg._dropOn) return;
  pg._dropOn = true;
  pg.addEventListener('dragover', e => { if([...(e.dataTransfer?.types || [])].includes('Files')){ e.preventDefault(); pg.classList.add('book-drop'); } });
  pg.addEventListener('dragleave', e => { if(e.target === pg || !pg.contains(e.relatedTarget)) pg.classList.remove('book-drop'); });
  pg.addEventListener('drop', e => {
    if(!e.dataTransfer?.files?.length) return;
    e.preventDefault(); pg.classList.remove('book-drop');
    _booksImport([...e.dataTransfer.files]);
  });
}

// 藏書 / 收藏 切換
function toggleShelfSection(section){
  _B.filter = section;
  _B.page = 0;
  _renderBooksPage();
}

// ════════════════════════════════════════════════════════════
// 書架模式（spine）
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【書庫：書架渲染（書背排列）】
// ════════════════════════════════════════════════════════════
function _mkShelf(books, total){
  const shelf = document.createElement('div');
  shelf.className = 'bookshelf';

  // 取書架容器的實際寬度，避免計算時容器還未渲染（fallback 用 window.innerWidth）
  const shelfEl = document.getElementById('books-list');
  const containerW = Math.min(
    (shelfEl ? shelfEl.clientWidth : window.innerWidth) || window.innerWidth,
    540
  ) - 28;
  const GAP = 2;

  let rowDiv = null, plankEl = null, topEl = null;
  let rowUsed = 0;
  let rowMaxH = 0;

  function _newRow(){
    if(rowDiv){
      // 結束上一排：加空位槽
      const slot = document.createElement('div');
      slot.className='shelf-empty-slot';
      rowDiv.appendChild(slot);
      shelf.appendChild(plankEl);
    }
    // 頂板
    topEl = document.createElement('div');
    topEl.className='shelf-top-plank';
    shelf.appendChild(topEl);

    rowDiv = document.createElement('div');
    rowDiv.className='shelf-row';
    shelf.appendChild(rowDiv);

    // 底板
    plankEl = document.createElement('div');
    plankEl.className='shelf-plank';

    rowUsed = 0;
    rowMaxH = 0;
  }

  _newRow(); // 起始第一排

  books.forEach(b=>{
    const thickMM  = b.thickMM  || _BOOK_DEFAULT_MM.thickMM;
    const heightMM = b.heightMM || _BOOK_DEFAULT_MM.heightMM;
    // 書架高度固定（讓所有書等高，視覺整齊）
    const SHELF_H = 160;   // 書架基準高度（px）
    const MIN_W   = 18;    // 最薄書的最小寬度（px）
    const MIN_H   = 120;   // 書本最矮（過矮才夾住）
    const MAX_H   = 195;   // 書本最高（過高才夾住）
    // 書本高度依實際比例（以標準高度 210mm 為基準縮放），只在過高/過矮才夾住
    const STD_H_MM = 210;  // 基準書高（A4 高度，對應 SHELF_H）
    const rawH = SHELF_H * heightMM / STD_H_MM;
    const dispH = Math.round(Math.min(MAX_H, Math.max(MIN_H, rawH)));
    // 書背寬按真實比例（厚度/高度），最小 MIN_W 避免太窄
    const dispW = Math.max(MIN_W, Math.round(dispH * thickMM / heightMM));

    if(rowUsed + dispW + GAP > containerW && rowUsed > 0){
      _newRow();
    }
    rowDiv.appendChild(_mkSpine(b, dispW, dispH));
    rowUsed += dispW + GAP;
    rowMaxH  = Math.max(rowMaxH, dispH);
  });

  // 最後一排：加空位和底板
  if(rowDiv){
    const slot = document.createElement('div');
    slot.className='shelf-empty-slot';
    rowDiv.appendChild(slot);
    shelf.appendChild(plankEl);
  }

  // 填充層：讓書架延伸到 min-height 時不出現無書板的裸木背景
  // 加一個純空書架層（頂板 + 空位 + 底板）當視覺填充
  const fillTop = document.createElement('div');
  fillTop.className = 'shelf-top-plank';
  shelf.appendChild(fillTop);

  const fillRow = document.createElement('div');
  fillRow.className = 'shelf-row shelf-fill-row';
  // 撐滿剩餘空間（樣式見 .shelf-fill-row）
  const fillSlot = document.createElement('div');
  fillSlot.className = 'shelf-empty-slot';
  fillRow.appendChild(fillSlot);
  shelf.appendChild(fillRow);

  const fillPlank = document.createElement('div');
  fillPlank.className = 'shelf-plank';
  shelf.appendChild(fillPlank);

  return shelf;
}

// 書背配色編號：id 一般是自動編號的數字；萬一是文字（手動編輯過的備份）就用字元碼加總，避免 NaN 讓整個書架畫不出來
function _spineSeed(id){
  const n = Number(id);
  return Number.isFinite(n) ? Math.abs(n) : [...String(id || '')].reduce((s, c) => s + c.charCodeAt(0), 0);
}
function _mkSpine(b, dispW, dispH){
  const div = document.createElement('div');
  div.className = 'book-spine';
  div.style.width  = dispW + 'px';
  div.style.height = dispH + 'px';
  div.title = b.title||'';
  div.dataset.bid  = b.id||'';

  const t = _SPINE_THEMES[_spineSeed(b.id) % _SPINE_THEMES.length];

  // 底層：純色漸層+書名（當作佔位，有書背圖時 lazy 覆蓋）
  div.style.background =
    `linear-gradient(90deg,${t.dark} 0%,${t.bg} 30%,${t.light}22 50%,${t.bg} 70%,${t.dark} 100%)`;

  const fontSize = Math.max(9, Math.min(13, Math.round(dispW * 0.38)));
  const label = document.createElement('div');
  label.className = 'spine-label';
  label.style.fontSize = fontSize + 'px';
  label.textContent = b.title || '未命名';
  div.appendChild(label);

  if(b.author && dispW >= 20){
    const auth = document.createElement('div');
    auth.className = 'spine-author';
    auth.textContent = b.author;
    div.appendChild(auth);
  }

  // Lazy 讀取書背縮圖：
  // - hasSpineImg=true（有上傳書背圖）→ 覆蓋後隱藏書名（書背圖本身已有資訊）
  // - hasSpineImg=false（模糊封面）→ 覆蓋後保留書名疊在上面（模糊圖+書名）
  if(b.id){
    _getBookThumb(b.id).then(th=>{
      const raw = th.spineThumb;
      if(!raw || !div.isConnected) return;
      const src = (raw instanceof Blob) ? URL.createObjectURL(raw) : raw;
      const img = document.createElement('img');
      img.className = 'book-thumb-abs';
      if(raw instanceof Blob) img.onload = ()=> URL.revokeObjectURL(src);
      img.src = src;
      if(div.isConnected){
        div.style.position = 'relative';
        if(b.hasSpineImg){
          // 有上傳書背圖：隱藏文字，書背圖本身就是書背
          div.querySelectorAll('.spine-label,.spine-author').forEach(el=>el.style.display='none');
          div.appendChild(img);
        } else {
          // 模糊封面：圖在最底層加 CSS blur，書名置中疊在上面（不顯示作者）
          img.style.zIndex    = '0';
          img.style.filter    = 'blur(8px)';    // 加大 blur，搭配 canvas 縮放雙重模糊
          img.style.transform = 'scale(1.25)';  // 放大避免 blur 邊緣透明
          const spineLabel = div.querySelector('.spine-label');
          const spineAuth  = div.querySelector('.spine-author');
          if(spineLabel){
            // 不覆蓋 position:absolute（CSS 已設 inset:0 確保填滿和水平置中）
            spineLabel.style.zIndex     = '2';
            spineLabel.style.color      = '#fff';
            spineLabel.style.textShadow = '0 1px 4px rgba(0,0,0,0.9),0 0 8px rgba(0,0,0,0.6)';
          }
          if(spineAuth) spineAuth.style.display = 'none';  // 作者不顯示
          div.insertBefore(img, div.firstChild);
        }
      }
    }).catch(()=>{});
  }

  // 收藏操作已移至書籍資訊視窗（openBookDetail）

  // 排序模式：cursor grab，不觸發點擊（拖拉才操作）
  // 批量模式：勾選；一般模式：抽書動畫
  if(_sortMode){
    // 排序模式：drag 已在 _enableDragSort 設定，onclick 不執行任何動作
    div.onclick = e => e.stopPropagation();
  } else if(_B.bulkMode){
    div.style.cursor='pointer';
    if(_B.bulkSelected.has(b.id)) div.style.outline='3px solid var(--acc)';
    div.onclick = ()=> _toggleBookSelect(b.id, div);
  } else {
    div.onclick = ()=> _pullBook(b.id, div);
  }
  return div;
}

// 抽書動畫後開啟詳情
function _pullBook(id, el){
  if(el.classList.contains('pulling')) return;
  el.classList.add('pulling');
  setTimeout(()=>{
    el.classList.remove('pulling');
    openBookCover(id);
  }, 200);
}

// ════════════════════════════════════════════════════════════
// 篩選 + 搜尋
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【書庫：篩選與搜尋】
// ════════════════════════════════════════════════════════════
function _filteredBooks(){
  const kw = _B.kw.toLowerCase();
  let list = _getSortedBooks(_B.allBooks);
  // v4.60 排序：自訂（拖曳排的順序）／最近閱讀／書名／進度／加入時間
  const S = { recent:(a,b)=>(b.lastRead||0)-(a.lastRead||0), title:(a,b)=>String(a.title||'').localeCompare(String(b.title||''),'zh-Hant'),
              progress:(a,b)=>(+b.progress||0)-(+a.progress||0), added:(a,b)=>(b.createdAt||0)-(a.createdAt||0) }[_B.sort];
  if(S && !_sortMode) list = [...list].sort(S);
  if(_B.filter==='recent') list=[...list].filter(b=>b.lastRead).sort((a,b)=>(b.lastRead||0)-(a.lastRead||0));
  else if(_B.filter==='fav')  list=list.filter(b=>b.favorite);
  else if(_B.filter==='pdf')  list=list.filter(b=>b.fileType==='pdf');
  else if(_B.filter==='epub') list=list.filter(b=>b.fileType==='epub');
  if(kw) list=list.filter(b=>
    (b.title||'').toLowerCase().includes(kw)||
    (b.author||'').toLowerCase().includes(kw)||
    (b.category||'').toLowerCase().includes(kw)||
    (b.tags||[]).join(' ').toLowerCase().includes(kw)
  );
  return list;
}

// setBooksFilter：chips 已移除，保留空函式防止殘留 HTML 呼叫報錯
function setBooksFilter(btn, filter){
  _B.filter=filter; _B.page=0; _renderBooksPage();
}
function searchBooks(){
  _B.kw=(document.getElementById('books-si')?.value||'').trim();
  _B.page=0; _renderBooksPage();
}

// ════════════════════════════════════════════════════════════
// 點書背 → 封面彈窗
// ════════════════════════════════════════════════════════════
async function openBookCover(id){
  const b = await dg('ebooks',id);
  if(!b) return;

  const bookW = b.widthMM  ? mmToPx(b.widthMM)  : (b.bookW||mmToPx(_BOOK_DEFAULT_MM.widthMM));
  const bookH = b.heightMM ? mmToPx(b.heightMM) : (b.bookH||mmToPx(_BOOK_DEFAULT_MM.heightMM));
  const dispH = Math.min(bookH * HEIGHT_SCALE * 1.8, window.innerHeight * 0.62);
  const dispW = Math.round(dispH * bookW / bookH);

  const ov=document.createElement('div');
  ov.id='book-cover-ov';
  ov.className='book-ov-center';
  ov.onclick=e=>{ if(e.target===ov) ov.remove(); };

  const t=_SPINE_THEMES[(b.id||0)%_SPINE_THEMES.length];
  const _thumbRaw = b.coverThumb;
  const _thumbSrc = _thumbRaw instanceof Blob ? URL.createObjectURL(_thumbRaw) : (_thumbRaw||'');
  const coverHtml = _thumbSrc
    ? `<img src="${_thumbSrc}"
        style="width:${dispW}px;height:${dispH}px;object-fit:cover;
        border-radius:4px 8px 8px 4px;
        box-shadow:-4px 0 0 rgba(0,0,0,0.6),6px 12px 40px rgba(0,0,0,0.8)"
        data-revoke="1">`
    : `<div style="width:${dispW}px;height:${dispH}px;border-radius:4px 8px 8px 4px;
        background:linear-gradient(160deg,${t.bg},${t.dark});
        display:flex;flex-direction:column;align-items:center;justify-content:center;
        gap:12px;box-shadow:-4px 0 0 rgba(0,0,0,0.6),6px 12px 40px rgba(0,0,0,0.8);
        padding:16px;box-sizing:border-box">
        <div style="font-size:18px;font-weight:700;color:#fff;text-align:center;line-height:1.4">
          ${esc(b.title||'未命名')}</div>
        ${b.author?`<div style="font-size:12px;color:rgba(255,255,255,0.5)">${esc(b.author)}</div>`:''}
      </div>`;

  ov.innerHTML=`
    ${coverHtml}
    <div style="display:flex;gap:10px">
      <button onclick="openBookDetail(${id});document.getElementById('book-cover-ov').remove()"
        style="background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.2);
        color:#fff;padding:8px 20px;border-radius:20px;font-size:13px;cursor:pointer">
        📖 書籍資訊
      </button>
      <button onclick="document.getElementById('book-cover-ov').remove()"
        style="background:none;border:1px solid rgba(255,255,255,0.15);
        color:rgba(255,255,255,0.5);padding:8px 16px;border-radius:20px;
        font-size:13px;cursor:pointer">✕</button>
    </div>`;
  document.body.appendChild(ov);
}

// ════════════════════════════════════════════════════════════
// 新增書籍
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【新增書籍：上傳表單】
// ════════════════════════════════════════════════════════════
function openAddBook(){
  const ov=document.createElement('div');
  ov.id='add-book-ov';
  ov.className='book-ov-sheet z500';
  ov.innerHTML=`
    <div style="width:100%;max-width:520px;margin:0 auto;background:var(--bg1);
      border-radius:20px 20px 0 0;padding:20px 16px 32px;max-height:90vh;overflow-y:auto">
      <div style="width:36px;height:4px;background:var(--bd);border-radius:2px;margin:0 auto 14px"></div>
      <div style="font-size:15px;font-weight:700;color:var(--t0);margin-bottom:14px">新增書籍</div>

      <div style="display:flex;gap:12px;margin-bottom:12px">
        <div id="ab-cover-preview" onclick="document.getElementById('ab-cover-inp').click()"
          style="width:72px;height:96px;border-radius:6px;background:rgba(255,255,255,0.06);
          border:1.5px dashed rgba(255,255,255,0.2);cursor:pointer;flex-shrink:0;
          display:flex;flex-direction:column;align-items:center;justify-content:center;
          gap:4px;font-size:10px;color:var(--t2)">
          <span style="font-size:22px">🖼</span>封面
        </div>
        <input type="file" id="ab-cover-inp" accept="image/*" style="display:none"
          onchange="previewBookCover(this)">
        <!-- 書背圖上傳 -->
        <div id="ab-spine-preview" onclick="document.getElementById('ab-spine-inp').click()"
          style="width:36px;height:96px;border-radius:4px;background:rgba(255,255,255,0.06);
          border:1.5px dashed rgba(255,255,255,0.2);cursor:pointer;flex-shrink:0;
          display:flex;flex-direction:column;align-items:center;justify-content:center;
          gap:2px;font-size:9px;color:var(--t2)">
          <span style="font-size:14px">📖</span>書背
        </div>
        <input type="file" id="ab-spine-inp" accept="image/*" style="display:none"
          onchange="_previewSpine(this)">
        <div style="flex:1;display:flex;flex-direction:column;gap:8px">
          <input id="ab-title" placeholder="書名 *" class="finput">
          <input id="ab-author" placeholder="作者" class="finput">
          <input id="ab-category" placeholder="分類" class="finput">
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:6px">
        <div>
          <div style="font-size:10px;color:var(--t2);margin-bottom:3px">厚度 mm</div>
          <input id="ab-thick" type="number" value="${_BOOK_DEFAULT_MM.thickMM}"
            min="5" max="100" class="finput" style="text-align:center">
        </div>
        <div>
          <div style="font-size:10px;color:var(--t2);margin-bottom:3px">高度 mm</div>
          <input id="ab-height" type="number" value="${_BOOK_DEFAULT_MM.heightMM}"
            min="100" max="300" class="finput" style="text-align:center">
        </div>
        <div>
          <div style="font-size:10px;color:var(--t2);margin-bottom:3px">寬度 mm</div>
          <input id="ab-width" type="number" value="${_BOOK_DEFAULT_MM.widthMM}"
            min="80" max="220" class="finput" style="text-align:center">
        </div>
      </div>
      <div style="font-size:10px;color:var(--t2);margin-bottom:12px">
        輸入實際書本尺寸（mm）。預設為 A5 平裝書（210×148mm，厚20mm）
      </div>

      <button onclick="_booksBatchPick()" class="ab-batch">📚 一次匯入多本<small>可多選檔案，自動帶入書名、作者、封面；之後再到書籍資訊修改</small></button>
      <label style="font-size:11px;color:var(--t2);display:flex;align-items:center;
        gap:8px;margin-bottom:16px">
        <button onclick="document.getElementById('ab-file-inp').click()"
          style="background:rgba(255,255,255,0.07);border:1px solid var(--bd);color:var(--t1);
          padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer">選擇檔案</button>
        <span id="ab-file-lbl" style="color:var(--t2);flex:1;white-space:nowrap;
          overflow:hidden;text-overflow:ellipsis">尚未選擇（可空）</span>
        <input type="file" id="ab-file-inp" accept=".pdf,.epub,.txt,.mobi,.azw3,.azw,.fb2,.fbz,.cbz" style="display:none"
          onchange="_abFileChosen(this)">
      </label>

      <div style="display:flex;gap:8px">
        <button onclick="document.getElementById('add-book-ov').remove()"
          style="flex:1;padding:12px;background:rgba(255,255,255,0.06);border:1px solid var(--bd);
          color:var(--t1);border-radius:10px;cursor:pointer;font-size:13px">取消</button>
        <button onclick="saveNewBook()"
          style="flex:2;padding:12px;background:rgba(37,98,200,0.85);color:#fff;
          border:none;border-radius:10px;cursor:pointer;font-size:14px;font-weight:700">儲存</button>
      </div>
    </div>`;
  ov.onclick=e=>{if(e.target===ov) ov.remove();};
  document.body.appendChild(ov);
}

// v4.59：選了電子書檔 → 從檔案讀書名、作者、封面（欄位空白才填，自己打的不蓋掉）
async function _abFileChosen(inp){
  const f = inp.files[0];
  const lbl = document.getElementById('ab-file-lbl');
  if(lbl) lbl.textContent = f?.name || '尚未選擇';
  window._abAutoCover = null;
  if(!f || typeof rdBookInfo !== 'function') return;
  const ext = f.name.split('.').pop().toLowerCase();
  if(!rdSupports(ext)) return;
  if(lbl) lbl.textContent = f.name + '（讀取書名、封面…）';
  try{
    const info = await rdBookInfo(f, ext);
    if(inp.files[0] !== f) return;
    const t = document.getElementById('ab-title'), a = document.getElementById('ab-author');
    const tt = info?.title || f.name.replace(/\.[^.]+$/, '');   // PDF 用檔名
    if(tt && t && !t.value.trim()) t.value = tt;
    if(info?.author && a && !a.value.trim()) a.value = info.author;
    if(info?.cover && !document.getElementById('ab-cover-inp')?.files[0]){
      window._abAutoCover = info.cover;
      const prev = document.getElementById('ab-cover-preview');
      if(prev){ const u = URL.createObjectURL(info.cover); prev.innerHTML = `<img src="${u}" style="width:100%;height:100%;object-fit:cover;border-radius:4px" onload="URL.revokeObjectURL(this.src)">`; }
    }
  }catch(_){}
  if(lbl && inp.files[0] === f) lbl.textContent = f.name;
}

function previewBookCover(inp){
  if(!inp.files[0]) return;
  const reader=new FileReader();
  reader.onload=e=>{
    const p=document.getElementById('ab-cover-preview');
    if(p){
      p.innerHTML=`<img src="${e.target.result}"
        style="width:100%;height:100%;object-fit:cover;border-radius:6px">`;
      p.style.border='none';
    }
  };
  reader.readAsDataURL(inp.files[0]);
}

async function saveNewBook(){
  const title=document.getElementById('ab-title')?.value.trim();
  if(!title){toast('請填寫書名');return;}

  const thickMM  = parseInt(document.getElementById('ab-thick')?.value)  || _BOOK_DEFAULT_MM.thickMM;
  const heightMM = parseInt(document.getElementById('ab-height')?.value) || _BOOK_DEFAULT_MM.heightMM;
  const widthMM  = parseInt(document.getElementById('ab-width')?.value)  || _BOOK_DEFAULT_MM.widthMM;
  const coverInp = document.getElementById('ab-cover-inp');
  const fileInp  = document.getElementById('ab-file-inp');

  let coverThumb=null, spineThumb=null;
  const spineInp = document.getElementById('ab-spine-inp');
  if(!coverInp?.files[0] && window._abAutoCover && typeof rdMakeThumbs === 'function'){
    // v4.59：沒傳封面 → 用電子書檔裡的封面（PDF 用第一頁）
    try{ ({ coverThumb, spineThumb } = (await rdMakeThumbs(window._abAutoCover, { widthMM, heightMM, thickMM })) || {}); }catch(_){}
  }
  if(coverInp?.files[0]){
    const pxW=mmToPx(widthMM), pxH=mmToPx(heightMM), pxS=mmToPx(thickMM);
    coverThumb = await _compressImage(coverInp.files[0], 200, Math.round(200*pxH/pxW));
    // 書背圖：優先用上傳的書背圖，否則從封面裁切左側
    const spineTargetW = Math.round(pxS * SPINE_SCALE * 2);
    const spineTargetH = Math.round(pxH * 2);
    if(spineInp?.files[0]){
      // 有上傳書背圖：cover 模式填滿（置中裁切，不留空白）
      spineThumb = await _compressSpineCover(spineInp.files[0], spineTargetW, spineTargetH);
    } else {
      // 沒傳書背圖：封面 cover 填滿 + 模糊 + 半透明遮罩（書名作者由 _mkSpine DOM 疊加）
      spineThumb = await _makeBlurredSpineFromCover(coverInp.files[0], spineTargetW, spineTargetH);
    }
  }

  const book={
    title, author:document.getElementById('ab-author')?.value.trim()||'',
    category:document.getElementById('ab-category')?.value.trim()||'',
    fileType: fileInp?.files[0]?.name.split('.').pop().toLowerCase()||'',
    fileSize: fileInp?.files[0]?.size||0,
    hasSpineImg: !!(spineInp?.files[0]),  // 有上傳書背圖（true）vs 模糊封面（false）
    blob:     fileInp?.files[0]||null,
    coverThumb, spineThumb,
    ...(coverThumb ? { coverTried:1 } : {}),
    thickMM, heightMM, widthMM,
    tags:[], favorite:false, lastRead:null, lastPage:0,
    createdAt:Date.now(),
  };
  try{
    await dp('ebooks',book);
    window._abAutoCover = null;
    toast('已新增：'+title);
    document.getElementById('add-book-ov')?.remove();
    renderBooks();
  }catch(e){logError('saveNewBook',e);toast('儲存失敗：'+e.message);}
}

function _previewSpine(inp){
  if(!inp.files[0]) return;
  const reader=new FileReader();
  reader.onload=e=>{
    const prev=document.getElementById('ab-spine-preview');
    if(prev) prev.innerHTML=`<img src="${e.target.result}"
      style="width:100%;height:100%;object-fit:cover;border-radius:4px">`;
  };
  reader.readAsDataURL(inp.files[0]);
}

// 書背圖壓縮：強制拉伸填滿書背（不維持比例，完整填滿 targetW×targetH）
// 用於有上傳書背圖的情況
// ════════════════════════════════════════════════════════════
// 【新增書籍：封面/書背圖壓縮】
// ════════════════════════════════════════════════════════════
function _compressSpineCover(file, targetW, targetH){
  return new Promise(resolve=>{
    const reader = new FileReader();
    reader.onload = e=>{
      const img = new Image();
      img.onload = ()=>{
        const canvas = document.createElement('canvas');
        canvas.width  = targetW;
        canvas.height = targetH;
        // 強制拉伸：直接用 targetW×targetH 繪製，不維持比例
        canvas.getContext('2d').drawImage(img, 0, 0, targetW, targetH);
        canvas.toBlob(blob => resolve(blob), 'image/jpeg', 0.85);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// 從封面圖生成模糊書背（用於無書背圖時）
// 做法：封面 cover 填滿書背，多次縮放疊加產生強烈模糊，保持原始亮度
// 書名由 _mkSpine DOM 疊加在模糊圖上
function _makeBlurredSpineFromCover(file, targetW, targetH){
  return new Promise(resolve=>{
    const reader = new FileReader();
    reader.onload = e=>{
      const img = new Image();
      img.onload = ()=>{
        // 步驟1：先把封面 cover 填滿縮到 targetW x targetH（正確尺寸的基準圖）
        const step1 = document.createElement('canvas');
        step1.width  = targetW;
        step1.height = targetH;
        const scaleX = targetW / img.width;
        const scaleY = targetH / img.height;
        const scale  = Math.max(scaleX, scaleY);
        const drawW  = img.width  * scale;
        const drawH  = img.height * scale;
        const offX   = (targetW - drawW) / 2;
        const offY   = (targetH - drawH) / 2;
        step1.getContext('2d').drawImage(img, offX, offY, drawW, drawH);

        // 步驟2：縮到極小尺寸（1/8），再放大回來，產生強烈模糊
        // 用 imageSmoothingEnabled=false 讓像素化更明顯，
        // 再次縮放時自動平滑化 → 色塊清楚但細節消失
        // 多次縮放疊加：8→4→2→1（每次縮半，累積模糊效果）
        const factors = [8, 4, 2, 1];
        let current = step1;
        for(const f of factors){
          const tmp = document.createElement('canvas');
          tmp.width  = Math.max(1, Math.round(targetW / f));
          tmp.height = Math.max(1, Math.round(targetH / f));
          const tc = tmp.getContext('2d');
          tc.imageSmoothingEnabled = true;
          tc.imageSmoothingQuality = 'low';
          tc.drawImage(current, 0, 0, tmp.width, tmp.height);
          current = tmp;
        }
        const tiny = current;

        // 最終：放大回原尺寸，'high' 平滑化讓邊緣柔和
        const final = document.createElement('canvas');
        final.width  = targetW;
        final.height = targetH;
        const fCtx = final.getContext('2d');
        fCtx.imageSmoothingEnabled = true;
        fCtx.imageSmoothingQuality = 'high';
        fCtx.drawImage(tiny, 0, 0, targetW, targetH);

        final.toBlob(blob => resolve(blob), 'image/jpeg', 0.82);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function _compressImage(file,maxW,maxH){
  return new Promise(resolve=>{
    const reader=new FileReader();
    reader.onload=e=>{
      const img=new Image();
      img.onload=()=>{
        const canvas=document.createElement('canvas');
        let w=img.width,h=img.height;
        const scale=Math.min(maxW/w,maxH/h,1);
        canvas.width=Math.round(w*scale);
        canvas.height=Math.round(h*scale);
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        // Blob 比 base64 少 33% 空間
        canvas.toBlob(blob=>resolve(blob),'image/jpeg',0.82);
      };
      img.src=e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ════════════════════════════════════════════════════════════
// 書籍詳情視窗
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【書籍詳情與編輯】
// ════════════════════════════════════════════════════════════
async function openBookDetail(id){
  const book=await dg('ebooks',id);
  if(!book){toast('找不到書籍');return;}

  const ov=document.createElement('div');
  ov.id='book-detail-ov';
  ov.className='book-ov-sheet z600';
  const ext=(book.fileType||'').toUpperCase();
  // coverThumb 可能是 Blob（新版）或 base64 字串（舊版）
  const coverSrc = book.coverThumb instanceof Blob
    ? URL.createObjectURL(book.coverThumb)
    : (book.coverThumb || '');
  const detailPanel = document.createElement('div');
  detailPanel.className='book-detail-panel';
  // 封面圖：用 DOM 操作，避免 blob URL 在 template literal 裡斷裂
  const coverEl = coverSrc
    ? (() => {
        const img = document.createElement('img');
        img.src = coverSrc;
        img.className='book-detail-cover';
        if(book.coverThumb instanceof Blob){
          img.onload=()=>URL.revokeObjectURL(coverSrc);
        }
        return img.outerHTML;
      })()
    : '<div style="width:60px;height:80px;border-radius:4px;background:rgba(255,255,255,0.06);display:flex;align-items:center;justify-content:center;font-size:24px;flex-shrink:0">📚</div>';

  detailPanel.innerHTML=`
    <div style="width:36px;height:4px;background:var(--bd);border-radius:2px;margin:0 auto 14px"></div>
    <div style="display:flex;gap:14px;margin-bottom:16px">
      ${coverEl}
        <div style="flex:1;min-width:0">
          <div style="font-size:15px;font-weight:700;color:var(--t0);margin-bottom:4px">
            ${esc(book.title||'未命名')}</div>
          ${book.author?`<div style="font-size:12px;color:var(--t2);margin-bottom:4px">✍ ${esc(book.author)}</div>`:''}
          <div style="font-size:11px;color:var(--t2)">
            ${ext||'—'} · ${_fmtSize(book.fileSize||0)||'—'}
          </div>
          ${_bookPct(book) || book.annos?.length || book.marks?.length || book.readSec ? `<div class="book-det-stat">
            ${_bookPct(book) ? `<div class="shelf-hero-prog"><i style="width:${_bookPct(book)}%"></i></div><span>已讀 ${_bookPct(book)}%</span>` : ''}
            ${book.readSec ? `<span>⏱ 讀了 ${typeof _rdFmtSec === 'function' ? _rdFmtSec(book.readSec) : Math.round(book.readSec / 60) + ' 分鐘'}</span>` : ''}
            ${book.annos?.length ? `<span>✎ ${book.annos.length} 則重點</span>` : ''}${book.marks?.length ? `<span>🔖 ${book.marks.length} 個書籤</span>` : ''}</div>` : ''}
          <button onclick="_openBookEdit(${id})"
            style="margin-top:8px;padding:4px 10px;font-size:11px;
            background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);
            color:var(--t2);border-radius:8px;cursor:pointer">
            ✏ 編輯資訊
          </button>
        </div>
      </div>
      <!-- 收藏按鈕 -->
      <button id="book-det-fav" onclick="_detailToggleBookFav(${id},this)"
        style="width:100%;padding:10px;margin-bottom:8px;
          background:${book.favorite?'rgba(236,72,153,0.12)':'rgba(255,255,255,0.05)'};
          border:1px solid ${book.favorite?'rgba(236,72,153,0.3)':'rgba(255,255,255,0.1)'};
          color:${book.favorite?'#ec4899':'rgba(255,255,255,0.5)'};
          border-radius:10px;cursor:pointer;font-size:13px;font-weight:600;
          display:flex;align-items:center;justify-content:center;gap:8px">
        ${book.favorite?'♥ 已收藏':'♡ 加入收藏'}
      </button>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${book.blob
          ?`<button onclick="openBookReader(${id});document.getElementById('book-detail-ov').remove()"
              style="flex:2;padding:11px;background:rgba(37,98,200,0.85);color:#fff;
              border:none;border-radius:10px;cursor:pointer;font-size:13px;font-weight:700">
              📖 ${_bookPct(book) ? '接著讀（' + _bookPct(book) + '%）' : '閱讀'}</button>
            <button onclick="downloadBook(${id})"
              style="flex:1;padding:11px;background:rgba(255,255,255,0.08);border:1px solid var(--bd);
              color:var(--t1);border-radius:10px;cursor:pointer;font-size:13px">⬇</button>`
          :`<button onclick="_attachBookFile(${id})"
              style="flex:2;padding:11px;background:rgba(255,180,60,0.2);border:1px solid rgba(255,180,60,0.3);
              color:rgba(255,200,100,0.9);border-radius:10px;cursor:pointer;font-size:13px">
              📎 附加檔案以閱讀</button>`}
        <button onclick="confirmDeleteBook(${id})"
          style="flex:1;padding:11px;background:rgba(200,50,50,0.7);color:#fff;
          border:none;border-radius:10px;cursor:pointer;font-size:13px">🗑</button>
        <button onclick="document.getElementById('book-detail-ov').remove()"
          style="width:100%;padding:10px;background:rgba(255,255,255,0.04);border:1px solid var(--bd);
          color:var(--t2);border-radius:10px;cursor:pointer;font-size:12px">關閉</button>
      </div>
    </div>`;
  ov.onclick=e=>{if(e.target===ov) ov.remove();};
  ov.appendChild(detailPanel);
  document.body.appendChild(ov);
  await updateEbookProgress(id, book.lastPage||0);
}

// 補充附加檔案（書本無 blob 時）
// 書籍資訊編輯視窗
async function _openBookEdit(id){
  const book = await dg('ebooks', id);
  if(!book) return;
  document.getElementById('book-detail-ov')?.remove();

  const ov = document.createElement('div');
  ov.id = 'book-edit-ov';
  ov.className='book-ov-sheet z610';
  ov.innerHTML=`
    <div style="width:100%;max-width:520px;margin:0 auto;background:var(--bg1);
      border-radius:20px 20px 0 0;padding:20px 16px 32px">
      <div style="width:36px;height:4px;background:var(--bd);border-radius:2px;margin:0 auto 16px"></div>
      <div style="font-size:15px;font-weight:700;color:var(--t0);margin-bottom:16px">編輯書籍資訊</div>

      <div style="margin-bottom:10px">
        <div style="font-size:11px;color:var(--t2);margin-bottom:4px">書名</div>
        <input id="bedit-title" class="finput" value="${esc(book.title||'')}"
          style="width:100%;box-sizing:border-box">
      </div>
      <div style="margin-bottom:10px">
        <div style="font-size:11px;color:var(--t2);margin-bottom:4px">作者</div>
        <input id="bedit-author" class="finput" value="${esc(book.author||'')}"
          style="width:100%;box-sizing:border-box">
      </div>
      <div style="margin-bottom:10px">
        <div style="font-size:11px;color:var(--t2);margin-bottom:4px">分類</div>
        <input id="bedit-category" class="finput" value="${esc(book.category||'')}"
          style="width:100%;box-sizing:border-box">
      </div>
      <div style="margin-bottom:10px">
        <div style="font-size:11px;color:var(--t2);margin-bottom:4px">標籤（逗號分隔）</div>
        <input id="bedit-tags" class="finput" value="${esc((book.tags||[]).join(','))}"
          style="width:100%;box-sizing:border-box">
      </div>
      <div style="font-size:11px;color:var(--t2);margin-bottom:6px">書本尺寸（mm）</div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:16px">
        <div>
          <div style="font-size:10px;color:var(--t2);margin-bottom:3px">厚度</div>
          <input id="bedit-thick" type="number" class="finput" min="5" max="100"
            value="${book.thickMM||20}" style="text-align:center;box-sizing:border-box;width:100%">
        </div>
        <div>
          <div style="font-size:10px;color:var(--t2);margin-bottom:3px">高度</div>
          <input id="bedit-height" type="number" class="finput" min="100" max="300"
            value="${book.heightMM||210}" style="text-align:center;box-sizing:border-box;width:100%">
        </div>
        <div>
          <div style="font-size:10px;color:var(--t2);margin-bottom:3px">寬度</div>
          <input id="bedit-width" type="number" class="finput" min="80" max="220"
            value="${book.widthMM||148}" style="text-align:center;box-sizing:border-box;width:100%">
        </div>
      </div>

      <div style="display:flex;gap:8px">
        <button onclick="document.getElementById('book-edit-ov').remove();openBookDetail(${id})"
          style="flex:1;padding:11px;background:rgba(255,255,255,0.06);
          border:1px solid var(--bd);color:var(--t1);border-radius:10px;cursor:pointer;font-size:13px">
          取消
        </button>
        <button onclick="_saveBookEdit(${id})"
          style="flex:2;padding:11px;background:rgba(37,98,200,0.85);
          color:#fff;border:none;border-radius:10px;cursor:pointer;font-size:13px;font-weight:700">
          儲存
        </button>
      </div>
    </div>`;
  ov.onclick=e=>{if(e.target===ov){ov.remove();openBookDetail(id);}};
  document.body.appendChild(ov);
}

async function _saveBookEdit(id){
  const book = await dg('ebooks', id);
  if(!book) return;
  const title    = document.getElementById('bedit-title')?.value.trim();
  const author   = document.getElementById('bedit-author')?.value.trim();
  const category = document.getElementById('bedit-category')?.value.trim();
  const tagsRaw  = document.getElementById('bedit-tags')?.value.trim();
  const tags = tagsRaw ? tagsRaw.split(',').map(t=>t.trim()).filter(Boolean) : [];

  const thickMM  = parseInt(document.getElementById('bedit-thick')?.value)  || 20;
  const heightMM = parseInt(document.getElementById('bedit-height')?.value) || 210;
  const widthMM  = parseInt(document.getElementById('bedit-width')?.value)  || 148;

  if(!title){ toast('書名不能為空'); return; }
  book.title    = title;
  book.author   = author;
  book.category = category;
  book.tags     = tags;
  book.thickMM  = thickMM;
  book.heightMM = heightMM;
  book.widthMM  = widthMM;
  await dp('ebooks', book);

  // 同步更新 allBooks 快取
  const idx = _B.allBooks.findIndex(b=>b.id===id);
  if(idx>=0) Object.assign(_B.allBooks[idx], {title, author, category, tags, thickMM, heightMM, widthMM});

  toast('書籍資訊已更新');
  document.getElementById('book-edit-ov')?.remove();
  openBookDetail(id);
  _renderBooksPage();
}

// 書籍資訊視窗收藏切換
async function _detailToggleBookFav(id, btn){
  try{
    const book = await dg('ebooks', id); if(!book) return;
    book.favorite = !book.favorite;
    await dp('ebooks', book);
    const idx = _B.allBooks.findIndex(b=>b.id===id);
    if(idx>=0) _B.allBooks[idx].favorite = book.favorite;
    btn.innerHTML = book.favorite ? '♥ 已收藏' : '♡ 加入收藏';
    btn.style.background = book.favorite ? 'rgba(236,72,153,0.12)' : 'rgba(255,255,255,0.05)';
    btn.style.borderColor = book.favorite ? 'rgba(236,72,153,0.3)' : 'rgba(255,255,255,0.1)';
    btn.style.color = book.favorite ? '#ec4899' : 'rgba(255,255,255,0.5)';
    toast(book.favorite ? '已加入收藏' : '已移除收藏');
    // 若目前在收藏模式，重新渲染讓書架同步
    if(_B.filter==='fav') _renderBooksPage();
  }catch(e){ logError('_detailToggleBookFav',e); }
}

async function _attachBookFile(id){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.pdf,.epub,.txt,.mobi,.azw3,.azw,.fb2,.fbz,.cbz';
  inp.onchange = async e=>{
    const file = e.target.files[0]; if(!file) return;
    try{
      const book = await dg('ebooks', id); if(!book) return;
      book.blob = file;
      book.fileType = file.name.split('.').pop().toLowerCase();
      book.fileSize = file.size;
      await dp('ebooks', book);
      // 更新快取
      const idx = _B.allBooks.findIndex(b=>b.id===id);
      if(idx>=0){ _B.allBooks[idx].fileType=book.fileType; _B.allBooks[idx].fileSize=book.fileSize; }
      toast('已附加檔案，可以開始閱讀');
      document.getElementById('book-detail-ov')?.remove();
      openBookDetail(id);
    }catch(err){ logError('_attachBookFile',err); toast('附加失敗'); }
  };
  inp.click();
}

async function downloadBook(id){
  const book=await dg('ebooks',id);
  if(!book?.blob){toast('這本書沒有檔案本體（可能是備份缺檔），請在書籍詳情按「📎 附加檔案以閱讀」');return;}
  dl(book.blob, (book.title||'book')+'.'+(book.fileType||'pdf'));   // v4.57 共用下載（App 版存到手機「下載／Y.C.」）
}

// 快速收藏切換（只更新按鈕外觀，不重渲染整頁）
async function _quickToggleBookFav(id, btn){
  try{
    const book=await dg('ebooks',id); if(!book) return;
    book.favorite=!book.favorite; await dp('ebooks',book);
    const idx=_B.allBooks.findIndex(b=>b.id===id);
    if(idx>=0) _B.allBooks[idx].favorite=book.favorite;
    // 更新按鈕外觀
    if(btn){
      btn.textContent=book.favorite?'♥':'♡';
      btn.classList.toggle('on', book.favorite);
    }
    // 若目前在收藏模式，重渲染
    if(_B.filter==='fav') _renderBooksPage();
  }catch(e){logError('_quickToggleBookFav',e);}
}

async function confirmDeleteBook(id){
  if(!await askConfirm('刪除書籍','確定刪除這本書？此操作無法復原。','刪除')) return;
  await dd('ebooks',id);
  _B.allBooks=_B.allBooks.filter(b=>b.id!==id);
  _renderBooksPage(); toast('已刪除');
  document.getElementById('book-detail-ov')?.remove();
  document.getElementById('book-cover-ov')?.remove();
}

function _fmtSize(bytes){
  if(!bytes) return '';
  if(bytes<1048576) return (bytes/1024).toFixed(1)+'KB';
  return (bytes/1048576).toFixed(1)+'MB';
}

// ════════════════════════════════════════════════════════════
// 電子書閱讀器
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【電子書閱讀器：開啟】
// ════════════════════════════════════════════════════════════
async function openBookReader(id, legacy){
  const book = await dg('ebooks', id);
  if(!book?.blob){toast('這本書沒有檔案本體（可能是備份缺檔），請在書籍詳情按「📎 附加檔案以閱讀」');return;}
  // v4.59.0：EPUB、PDF、MOBI、AZW3、FB2、CBZ 改用新閱讀器（js/reader.js，foliate-js 引擎）；
  //   新閱讀器打不開的 EPUB 才退回下面舊的 epub.js 閱讀器（legacy）
  if(!legacy && typeof rdOpen === 'function' && rdSupports(book.fileType)) return rdOpen(book);

  const url = URL.createObjectURL(book.blob);
  const ext  = (book.fileType||'').toLowerCase();

  const ov = document.createElement('div');
  ov.id = 'book-reader-ov';
  ov.className = 'book-ov-full';
  ov.dataset.bookId = id;   // 返回鍵呼叫 closeBookReader() 不帶參數，靠這個找回書號存閱讀位置



  // 頂部列
  ov.innerHTML = `
    <div class="reader-topbar" id="reader-topbar">
      <button class="vpc-btn vpc-sm" onclick="closeBookReader(${id})"
        style="color:rgba(255,255,255,0.75)" title="返回">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>
      </button>
      <div class="reader-title">${esc(book.title||'閱讀中')}</div>
      ${ext==='epub' ? `<button class="vpc-btn vpc-sm" onclick="_toggleEpubToc()"
        title="目錄" style="font-size:17px;color:rgba(255,255,255,0.7)">☰</button>` : ''}
      <button class="vpc-btn vpc-sm" id="tts-epub-btn"
        onclick="ttsReadEpub()"
        title="朗讀本頁（點擊再次可停止）"
        style="font-size:18px;color:rgba(255,255,255,0.6)">🔊</button>
      <button class="vpc-btn vpc-sm" onclick="_toggleReaderUI()"
        style="font-size:15px;font-weight:600;color:rgba(255,255,255,0.75)">Aa</button>
    </div>
    <div id="reader-body" style="flex:1;overflow:hidden;position:relative;background:#111">
      ${ext==='pdf'
        ? `<iframe id="reader-iframe" src="${url}#toolbar=0&navpanes=0"
            style="width:100%;height:100%;border:none;background:#111"></iframe>`
        : ext==='epub'
        ? `<div id="reader-epub-wrap"
            style="width:100%;height:100%;position:relative;overscroll-behavior:none;
            background:var(--reader-bg,#111);display:flex;flex-direction:column">
            <!-- epub.js 渲染區 -->
            <div id="epub-viewer"
              style="flex:1;overflow:hidden;position:relative;
              height:0;min-height:0"></div>
            <!-- 左右翻頁觸控區（底部留 23px 給進度列與頁碼列，否則會蓋住點不到） -->
            <div id="epub-prev-zone"
              style="position:absolute;left:0;top:0;width:30%;bottom:23px;
              z-index:5;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent"
              onclick="_epubPrev()"></div>
            <div id="epub-next-zone"
              style="position:absolute;right:0;top:0;width:30%;bottom:23px;
              z-index:5;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent"
              onclick="_epubNext()"></div>
            <!-- 中央點擊區：顯示/隱藏頂部工具列（Kindle 式）-->
            <div id="epub-center-zone"
              style="position:absolute;left:30%;top:0;width:40%;bottom:23px;
              z-index:4;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent"
              onclick="_toggleReaderBars()"></div>
            <!-- 底部進度列 -->
            <div id="epub-progress-bar"
              style="height:2px;background:rgba(255,255,255,0.1);position:relative;flex-shrink:0">
              <div id="epub-progress-fill"
                style="height:100%;background:var(--acc);width:0%;transition:width .3s"></div>
            </div>
            <!-- 頁碼提示 -->
            <div id="epub-page-info" onclick="_toggleEpubLog()"
              style="text-align:center;font-size:11px;color:rgba(255,255,255,0.3);
              height:21px;line-height:21px;flex-shrink:0;font-variant-numeric:tabular-nums">
            </div>
            <!-- 翻頁診斷：點頁碼列開關，跳頁時截圖回報用 -->
            <pre id="epub-log" class="hide"
              style="position:absolute;left:8px;right:8px;bottom:26px;z-index:9;margin:0;
              max-height:45%;overflow:auto;padding:8px;border-radius:8px;
              background:rgba(0,0,0,0.88);color:#9fd0ff;font-size:10px;line-height:1.5;
              white-space:pre-wrap"></pre>
            <!-- 章節目錄側欄 -->
            <div id="epub-toc-overlay" class="epub-toc-overlay hide" onclick="_toggleEpubToc()">
              <div id="epub-toc-panel" class="epub-toc-panel" onclick="event.stopPropagation()">
                <div class="epub-toc-head">目錄</div>
                <div id="epub-toc-list" class="epub-toc-list"></div>
              </div>
            </div>
          </div>`
        : ext==='txt'
        ? `<div id="reader-txt"
            style="width:100%;height:100%;overflow-y:auto;
            background:var(--reader-bg,#111);color:var(--reader-fg,#e8e8e8);
            font-size:var(--reader-fs,17px);line-height:1.8;
            padding:20px 20px 60px;box-sizing:border-box;white-space:pre-wrap;
            font-family:Georgia,serif;max-width:680px;margin:0 auto"></div>`
        : `<div style="display:flex;align-items:center;justify-content:center;
            height:100%;flex-direction:column;gap:12px;color:rgba(255,255,255,0.5)">
            <div style="font-size:48px">📄</div>
            <div>此格式暫不支援直接閱讀</div>
            <button onclick="downloadBook(${id})"
              style="padding:10px 24px;background:rgba(37,98,200,0.85);color:#fff;
              border:none;border-radius:10px;cursor:pointer;font-size:14px">⬇ 下載後閱讀</button>
          </div>`}
    </div>
    <!-- 閱讀設定面板 -->
    <div id="reader-settings" class="hide" style="position:absolute;top:52px;right:0;
      background:rgba(20,20,28,0.97);border-radius:0 0 0 12px;
      padding:14px 16px;z-index:10;min-width:180px;
      border-left:1px solid rgba(255,255,255,0.08);
      border-bottom:1px solid rgba(255,255,255,0.08)">
      <div style="font-size:11px;color:rgba(255,255,255,0.4);
        margin-bottom:10px;letter-spacing:.06em">閱讀設定</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <button onclick="_readerFontSize(-2)"
          style="width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,0.08);
          border:none;color:#fff;font-size:14px;cursor:pointer">A-</button>
        <div id="reader-fs-lbl" style="flex:1;text-align:center;font-size:13px;color:#fff">17px</div>
        <button onclick="_readerFontSize(2)"
          style="width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,0.08);
          border:none;color:#fff;font-size:16px;cursor:pointer">A+</button>
      </div>
      <div style="display:flex;gap:6px">
        <button onclick="_readerTheme('dark')"
          style="flex:1;padding:6px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);
          background:#111;color:#e8e8e8;font-size:11px;cursor:pointer">深色</button>
        <button onclick="_readerTheme('sepia')"
          style="flex:1;padding:6px;border-radius:8px;border:1px solid rgba(255,255,255,0.1);
          background:#2d2416;color:#d4b896;font-size:11px;cursor:pointer">護眼</button>
        <button onclick="_readerTheme('light')"
          style="flex:1;padding:6px;border-radius:8px;border:1px solid rgba(0,0,0,0.1);
          background:#f5f5f0;color:#222;font-size:11px;cursor:pointer">白色</button>
      </div>
    </div>`;

  document.body.appendChild(ov);
  ov._objectUrl = url;
  // 所有格式（txt / pdf / epub）都標記閱讀中：返回鍵靠它判斷要先關閱讀器。
  //   原本只有 epub 初始化完才加，txt、pdf 按返回會切換底下的頁面，閱讀器卻還蓋在上面
  document.documentElement.classList.add('reader-active');


  // 載入文字內容（txt / epub 純文字模式）
  if(ext==='txt'){
    const reader = new FileReader();
    reader.onload = e=>{
      const el=document.getElementById('reader-txt');
      if(el) el.textContent=e.target.result;
    };
    reader.readAsText(book.blob,'UTF-8');
  } else if(ext==='epub'){
    // epub.js 初始化（傳 lastCfi 還原閱讀位置，非 txt 用的 lastPage）
    _initEpubReader(url, book.lastCfi||null, book.id);
  }

  // 恢復閱讀位置（txt：scrollTop 數字；epub：由 _initEpubReader 處理）
  if(ext==='txt' && book.lastPage>0){
    setTimeout(()=>{
      const el=document.getElementById('reader-txt');
      if(el) el.scrollTop = book.lastPage;
    },300);
  }
}

// ════════════════════════════════════════════════════════════
// epub.js 閱讀器
// ════════════════════════════════════════════════════════════

// ════════════════════════════════════════════════════════════
// 【電子書閱讀器：epub.js 初始化】
// ════════════════════════════════════════════════════════════
async function _initEpubReader(url, savedCfi, bookId){
  // 確認 epub.js 已載入
  if(typeof ePub === 'undefined'){
    const el=document.getElementById('epub-viewer');
    if(el) el.innerHTML=`<div style="padding:30px;text-align:center;color:rgba(255,255,255,0.4)">
      epub.js 載入失敗，請確認網路連線後重試。<br><br>
      <button onclick="ycReload()" style="padding:8px 20px;background:rgba(37,98,200,0.8);
      color:#fff;border:none;border-radius:8px;cursor:pointer">重新載入</button></div>`;
    return;
  }

  try{
    // epub.js 對 blob:// URL 支援不穩定，改用 ArrayBuffer 方式
    const resp = await fetch(url);
    const buf  = await resp.arrayBuffer();
    const book = ePub(buf);
    window._epubBook = book;
    _epubTocLoaded = false;  // 新書重置目錄載入旗標
    _epubAnchor = null; _epubNavBusy = 0; _epubPreloaded = '';   // 新書重置位置守門員與預載旗標
    _epubTurning = false; _epubQueued = 0; _epubLog = [];            // 新書重置翻頁佇列與診斷紀錄

    // 取得容器實際尺寸（epub.js 需要明確像素值）
    // ★ 原本用「視窗高 - 120」估算，實測比容器真正的高度少 58px，
    //   等於每頁底部固定空一段、每頁少放兩三行。改量容器本身（量不到才退回估算）。
    const viewerEl = document.getElementById('epub-viewer');
    const viewerH = viewerEl?.clientHeight || (window.innerHeight - 120);
    const viewerW = viewerEl?.clientWidth  || window.innerWidth;
    // epub.js paginated 需精確寬度：容器寬有時多一像素造成截字
    // 減去 2px 確保 column 完整顯示在容器內
    // 自動偵測裝置（layout.js 已設定 _epubDeviceSpread）
    const _spread = window._epubDeviceSpread || 'none';
    const rendition = book.renderTo('epub-viewer', {
      width:  viewerW - 2,
      height: Math.max(400, viewerH),
      spread: _spread,
      flow:   'paginated',
      allowScriptedContent: false,
    });
    window._epubRendition = rendition;

    // ── 專業閱讀器的兩個基本功：版面一次算準、算準後不要自己亂動 ──────
    // ①圖片、表格一律縮進版面內。超出寬度會讓分欄寬度算錯，之後每次重排都可能位移。
    rendition.hooks.content.register(contents => {
      try{
        contents.addStylesheetRules({
          'img, svg, video': { 'max-width': '100%', 'max-height': '100%', 'height': 'auto' },
          'table, pre':      { 'max-width': '100%' },
          // 朗讀中的段落標示（電子紙也看得清楚：底色＋左側粗線）
          '.tts-reading-hl': { 'background': 'rgba(255,210,0,0.28) !important',
                               'box-shadow': 'inset 3px 0 0 currentColor', 'border-radius': '2px' },
        });
      }catch(e){}
    });
    // ②epub.js 在「內容尺寸變動」時會自動捲動補償（counter）：它原本是換章時用來
    //   對齊畫面的，但圖片載入完、內容慢慢排完都會再觸發一次，補償量卻是用舊尺寸算的，
    //   畫面就莫名其妙跳掉幾頁；換章剛完成時它還會把剛翻的那一頁推回去（按了沒反應）。
    //   換章已改成自己定位，不需要它，整個停用。
    try{
      const _mgr = rendition.manager;
      _mgr.counter = delta => _epubLogAdd('✋ 擋下補償捲動 ' + JSON.stringify(delta));
    }catch(e){}

    // 設定主題（深色預設）
    // 依裝置 DPR 和螢幕尺寸自動調整基礎字體
    const _dpr    = window.devicePixelRatio || 1;
    const _sw     = window.screen.width;
    const _sh     = window.screen.height;
    // 物理解析度（實際像素）
    const _physW  = _sw * _dpr;
    const _physH  = _sh * _dpr;
    // 判斷：FHD+(>1080px 物理寬) → 較大字體
    const _isHighRes = _physW >= 1080 || _physH >= 1920;
    const _baseFontSize = (_dpr >= 2.5 && _isHighRes) ? 19  // S24+(2340×1080,DPR≈2.8)
                        : _dpr >= 2.5                 ? 18  // 高 DPR 但較小螢幕
                        : _dpr >= 1.5                 ? 17  // BOOX / 一般平板
                        :                               15; // 低 DPI

    rendition.themes.register('dark', {
      'body': {
        'background': '#111 !important',
        'color': '#e8e8e8 !important',
        'font-family': "'Noto Serif TC', 'Noto Serif SC', Georgia, serif !important",
        'font-size': _baseFontSize+'px',   // 不加 !important：否則會壓過 themes.fontSize()（epub.js 的字級調整不帶 important），使用者放大縮小將完全無效
        'line-height': '1.85 !important',
        'padding': '0 !important',    // paginated 模式不能設水平 padding（會被 overflow:hidden 裁切）
        'margin': '0 !important',
      },
      'p': { 'text-indent': '2em', 'margin': '0.5em 0' },
      'h1,h2,h3,h4': { 'color': '#fff !important', 'margin': '1em 0 0.5em' },
      'a': { 'color': '#6ea8fe !important' },
    });
    rendition.themes.register('sepia', {
      'body': {
        'background': '#2d2416 !important',
        'color': '#d4b896 !important',
        'font-family': "'Noto Serif TC', Georgia, serif !important",
        'font-size': '17px',
        'line-height': '1.85 !important',
        'padding': '0 !important',
        'margin': '0 !important',
      },
      'p': { 'text-indent': '2em', 'margin': '0.5em 0' },
    });
    rendition.themes.register('light', {
      'body': {
        'background': '#f5f5f0 !important',
        'color': '#222 !important',
        'font-family': "'Noto Serif TC', Georgia, serif !important",
        'font-size': '17px',
        'line-height': '1.85 !important',
        'padding': '0 !important',
        'margin': '0 !important',
      },
      'p': { 'text-indent': '2em', 'margin': '0.5em 0' },
    });
    rendition.themes.select('dark');

    // ── 字級狀態同步 ────────────────────────────────────────────
    // 主題實際套用的字級是依裝置算出的 _baseFontSize，
    // 但 _readerFontSz 預設寫死 17，兩者不一致會導致：
    // 標籤顯示 17px、實際卻是 19px，按「+」變成 18px 反而字變小。
    // 這裡把狀態與標籤都校正成真正生效的值；若使用者先前調整過則沿用。
    const _themeFontSz = _baseFontSize;
    try{
      const saved = parseInt(await getSetting('reader_font_size', 0), 10);
      _readerFontSz = (saved >= 12 && saved <= 28) ? saved : _themeFontSz;
    }catch(e){ _readerFontSz = _themeFontSz; }
    const _fsLbl = document.getElementById('reader-fs-lbl');
    if(_fsLbl) _fsLbl.textContent = _readerFontSz + 'px';
    // 沿用先前設定時，主題預設值需被覆蓋（themes.fontSize 為 inline，優先於樣式表）
    if(_readerFontSz !== _themeFontSz) rendition.themes.fontSize(_readerFontSz + 'px');

    // 建立章節對照表（供進度列顯示章節名，背景進行不阻塞）
    _epubChapterMap = null;
    _buildEpubChapterMap(book);

    // 註冊 relocated（加旗標：還原位置期間不存檔，避免覆蓋 savedCfi）
    let _restoringPos = true;
    rendition.on('resized', ()=> _epubLogAdd('⟳ epub.js 重新排版'));
    rendition.on('relocated', loc=>{
      _updateEpubProgress(book, loc);
      _epubGuard(loc?.start?.cfi);
      _epubPreloadPrev();
      if(_restoringPos) return;  // 還原期間不存，避免把好的 CFI 覆蓋成開頭
      if(_fsReflowing) return;   // 調字級重排中，位置是暫時的，別存
      if(loc?.start?.cfi && bookId) _saveEpubCfiThrottled(bookId, loc.start.cfi);
    });

    // 顯示（CFI 本身含章節定位資訊，不需等 locations 生成即可跳轉）
    if(savedCfi && typeof savedCfi === 'string' && savedCfi.startsWith('epubcfi')){
      await _epubGoto(savedCfi);   // 停在上次那一頁，而不是該段文字的起始頁
    } else {
      await rendition.display();
    }

    // display 完成後，延遲開放存檔（確保 display 引發的 relocated 已結束，不會覆蓋）
    setTimeout(()=>{ _restoringPos = false; }, 400);

    // 背景生成位置索引（僅供百分比進度用，不阻塞開書速度）
    book.locations.generate(1024).then(()=>{
      const loc = rendition.currentLocation();
      if(loc) _updateEpubProgress(book, loc);
    }).catch(()=>{});

    // 閱讀模式：直接在 overlay 上設 class（不改 html[data-reading]，避免影響 epub.js 寬度計算）
    document.documentElement.classList.add('reader-active');

    // 實體翻頁鍵：Boox 側鍵、藍牙翻頁器、鍵盤方向鍵都會送出這些鍵。
    // 沒有接管的話，瀏覽器會用它們捲動外層頁面，畫面就會位移錯亂。
    document.removeEventListener('keydown', _epubKeyNav);   // 先移除，避免重開書掛成兩個
    document.addEventListener('keydown', _epubKeyNav);

    // 觸控滑動翻頁
    // ★ 原本掛在 epub.js 的內容（iframe 內）上，但翻頁觸控區整片蓋在它上面，
    //   事件根本傳不進去，等於沒有作用。改掛在觸控區所在的容器上。
    //   滑動之後緊接著會有一次 click，由 _epubTurn 的 250ms 防連點擋掉，不會翻兩頁。
    //   ★ 目錄、診斷記錄也在這個容器裡：在裡面上下捲動時不能被當成翻頁，
    //     只認起點不在面板內、且水平位移大於垂直位移的滑動。
    const wrap = document.getElementById('reader-epub-wrap');
    if(wrap){
      wrap.addEventListener('touchstart', e=>{
        const t = e.touches[0];
        _epubTouchStart = e.target.closest('#epub-toc-overlay, #epub-log') ? null : { x: t.clientX, y: t.clientY };
      }, {passive:true});
      wrap.addEventListener('touchend', e=>{
        if(!_epubTouchStart) return;
        const t  = e.changedTouches[0];
        const dx = t.clientX - _epubTouchStart.x, dy = t.clientY - _epubTouchStart.y;
        _epubTouchStart = null;
        if(Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
        _epubTurn(dx > 0 ? -1 : 1);
      }, {passive:true});
    }

  }catch(err){
    logError('_initEpubReader', err);
    const el=document.getElementById('epub-viewer');
    if(el) el.innerHTML=`<div style="padding:30px;text-align:center;color:rgba(255,255,255,0.4)">
      epub 載入失敗（${esc(err.message||'未知錯誤')}）<br><br>
      可能原因：epub 格式不標準或檔案損壞。</div>`;
  }
}

let _epubTouchStart = null;

// ── 翻頁診斷 ─────────────────────────────────────────────────
// 點底部頁碼列即可開關。記錄最近 24 筆位置變動與其原因，跳頁時截圖就能看出是誰動的。
let _epubLog = [];
function _epubLogAdd(t){
  _epubLog.push(new Date().toTimeString().slice(3,8) + ' ' + t);
  if(_epubLog.length > 24) _epubLog.shift();
  const el = document.getElementById('epub-log');
  if(el && !el.classList.contains('hide')) el.textContent = _epubLog.join('\n');
}
function _toggleEpubLog(){
  const el = document.getElementById('epub-log');
  if(!el) return;
  el.classList.toggle('hide');
  el.textContent = _epubLog.length ? _epubLog.join('\n') : '（尚無紀錄，翻幾頁後再看）';
}

// 實體按鍵翻頁（閱讀器開著時才作用）
function _epubKeyNav(e){
  if(!window._epubRendition || !document.getElementById('book-reader-ov')) return;
  // ★ 閱讀器上層若開了有輸入框的視窗，空白鍵、方向鍵要留給打字與移動游標
  const t = e.target;
  if(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const k = e.key;
  if(k === 'ArrowRight' || k === 'PageDown' || k === ' '){ e.preventDefault(); _epubTurn(1); }
  else if(k === 'ArrowLeft' || k === 'PageUp')           { e.preventDefault(); _epubTurn(-1); }
}

// 即時儲存 epub 閱讀位置（節流：最多每 1.5 秒寫一次 DB）
let _saveCfiTimer = null;
let _pendingCfi = null;
function _saveEpubCfiThrottled(bookId, cfi){
  _pendingCfi = cfi;
  if(_saveCfiTimer) return;  // 已有排程，等它執行
  _saveCfiTimer = setTimeout(async ()=>{
    _saveCfiTimer = null;
    const cfiToSave = _pendingCfi;
    _pendingCfi = null;
    try{
      const book = await dg('ebooks', bookId);
      if(book){
        book.lastCfi  = cfiToSave;
        book.lastRead = Date.now();
        await dp('ebooks', book);
        const idx = _B.allBooks.findIndex(b=>b.id===bookId);
        if(idx>=0){ _B.allBooks[idx].lastCfi=cfiToSave; _B.allBooks[idx].lastRead=book.lastRead; }
      }
    }catch(_){}
  }, 1500);
}

// 建立章節對照表（href→label），供進度列顯示目前章節名
// ════════════════════════════════════════════════════════════
// 【電子書閱讀器：章節對照與進度顯示】
// ════════════════════════════════════════════════════════════
async function _buildEpubChapterMap(book){
  try{
    const nav = await book.loaded.navigation;
    const toc = nav?.toc || [];
    const map = {};
    const walk = items => items.forEach(it=>{
      if(it.href){
        const key = it.href.split('#')[0];  // 去掉錨點，只留檔名
        if(!map[key]) map[key] = it.label?.trim() || '';
      }
      if(it.subitems?.length) walk(it.subitems);
    });
    walk(toc);
    _epubChapterMap = map;
  }catch(e){ _epubChapterMap = {}; }
}

// 由目前位置的 href 找出章節名
function _chapterNameFromLoc(loc){
  if(!_epubChapterMap || !loc?.start?.href) return '';
  const href = loc.start.href.split('#')[0];
  // 直接命中
  if(_epubChapterMap[href]) return _epubChapterMap[href];
  // 部分比對（href 結尾相符，處理路徑前綴差異）
  for(const key in _epubChapterMap){
    if(href.endsWith(key) || key.endsWith(href)) return _epubChapterMap[key];
  }
  return '';
}

function _updateEpubProgress(book, loc){
  if(!loc) return;
  try{
    const chapter = _chapterNameFromLoc(loc);
    const result = book.locations.percentageFromCfi(loc.start.cfi);
    const applyPct = pct => {
      if(typeof pct !== 'number' || isNaN(pct)) return;
      const fill=document.getElementById('epub-progress-fill');
      if(fill) fill.style.width=(pct*100).toFixed(1)+'%';
      const info=document.getElementById('epub-page-info');
      if(info){
        const pctTxt = `${Math.round(pct*100)}%`;
        // 有章節名則顯示「章節 · X%」，否則只顯示 X%
        info.textContent = chapter ? `${chapter} · ${pctTxt}` : pctTxt;
      }
    };
    if(result && typeof result.then === 'function') result.then(applyPct).catch(()=>{});
    else applyPct(result);
  }catch(e){}
}

// 翻頁：電子紙重繪慢，同一次操作若被重複觸發（點擊與滑動同時成立、
// 觸控板重複回報）就會一次翻兩頁。250ms 內只認第一次。
let _epubTurnAt = 0;

// ── 閱讀位置守門員 ────────────────────────────────────────────
// 只有「使用者的操作」可以改變位置：翻頁、點目錄、調字級、開書還原。
// 其他來源造成的位置變動（圖片載入完成後重排、內容尺寸變動、系統改變視窗大小…）
// 一律拉回原位——這是「讀著讀著突然跳頁」的根本解法：不必逐一找出每種觸發原因，
// 只要不是使用者按的，就不算數。
let _epubAnchor  = null;   // 使用者現在應該在的位置
let _epubNavBusy = 0;      // >0：正在執行使用者的操作，期間的位置變動都接受
let _epubFixAt   = 0;      // 上次拉回的時間（避免來回拉扯）

// 目前頁碼（診斷用）：用自己算的頁碼，與翻頁判斷一致
function _epubPg(){
  const d = window._epubRendition?.currentLocation()?.start;
  const g = _epubGeom();
  return d ? ((d.href || '').split('/').pop() + ' ' + (g ? (g.idx + 1) + '/' + g.count : '?')) : '?';
}
function _epubNavStart(){ _epubNavBusy++; }
function _epubNavEnd(ms){ setTimeout(()=>{ _epubNavBusy = Math.max(0, _epubNavBusy - 1); }, ms || 600); }

// relocated 時呼叫：判斷這次位置變動要接受還是拉回
function _epubGuard(cfi){
  if(!cfi) return;
  if(_epubNavBusy > 0 || !_epubAnchor){ _epubAnchor = cfi; _epubLogAdd('  → 到 ' + _epubPg()); return; }
  if(cfi === _epubAnchor) return;
  _epubLogAdd('⚠ 位置自己變了 → ' + _epubPg());
  if(Date.now() - _epubFixAt < 1500){ _epubLogAdd('  （剛拉過，這次不拉）'); return; }
  _epubFixAt = Date.now();
  _epubLogAdd('  ↩ 拉回原位');
  const back = _epubAnchor;
  _epubNavStart();
  // 錨點不要硬設成 back：display 會停在「包含 back 的那一頁」，頁首位置與 back 不一定相同，
  // 硬設會讓之後每次位置回報都被當成「自己變了」而反覆拉扯。交給操作視窗內的 relocated 設定。
  Promise.resolve(_epubGoto(back)).catch(()=>{}).then(()=> _epubNavEnd());
}

let _epubTurning = false;   // 翻頁進行中
let _epubQueued  = 0;       // 進行中又按了：記下最後一次的方向，做完再翻
function _epubTurn(dir){
  const rd = window._epubRendition;
  if(!rd) return;
  const now = Date.now();
  if(now - _epubTurnAt < 250) return;   // 電子紙重繪慢，同一次操作被重複觸發會翻兩頁
  _epubTurnAt = now;
  _epubLogAdd(dir > 0 ? '你按了 下一頁' : '你按了 上一頁');
  // ★ 上一次翻頁還沒完成（例如慢裝置正在換章）就再開一個，兩個會同時改捲動位置而跳頁
  if(_epubTurning){ _epubQueued = dir; _epubLogAdd('  （上一頁還在處理，完成後接著翻）'); return; }
  _epubTurning = true;
  _epubNavStart();
  _epubPage(dir).catch(()=>{}).then(()=>{
    _epubNavEnd(dir > 0 ? 600 : 1500);
    _epubTurning = false;
    if(_epubQueued){ const q = _epubQueued; _epubQueued = 0; _epubTurnAt = 0; _epubTurn(q); }
  });
}

// 翻一頁
// ★ epub.js 判斷「這一章還有沒有下一頁」是用
//     scrollLeft + 容器寬 + 每頁寬 <= 總寬
//   容器寬與每頁寬只要差幾個像素（分欄間距、邊框、裝置四捨五入），就會提早判定到章尾，
//   於是「跳過該章最後一頁直接換章」；往回翻同理，會在章首空按一次，
//   換章後又停在上一章的第一頁（等於倒退整章）。
//   改成用 epub.js 自己算出來的頁碼：章內還有頁就自己捲一頁，真的到章界才換章。
async function _epubPage(dir){
  const rd = window._epubRendition;
  const st = rd && rd.currentLocation() && rd.currentLocation().start;
  let g = _epubGeom();
  if(!g || !st) return dir > 0 ? rd.next() : rd.prev();

  // ① 章節內翻頁：用自己算的頁碼（四捨五入），不用 epub.js 的 displayed.page
  // ★ 實測使用者裝置：捲動位置會有 1 像素誤差（1145／1146），epub.js 算頁碼是
  //   「位置÷頁寬、無條件捨去」，1145÷382＝2.997 → 少算一頁：明明在最後一頁卻說 3/4，
  //   程式以為後面還有一頁去捲，捲不動＝按了沒反應。改用四捨五入就不受誤差影響。
  // 已在本章最後一頁、要往後翻時，先確認內容已撐開（換章剛完成時寬度會晚一步）
  if(dir > 0 && g.idx >= g.count - 1){ await _epubReady(); g = _epubGeom() || g; }
  const to = g.idx + dir;
  if(to >= 0 && to < g.count){
    g.mgr.scrollTo(to * g.d, 0, true);      // 捲到該頁的絕對位置，不累積誤差
    _epubLogAdd('  頁 ' + (g.idx + 1) + '→' + (to + 1) + '/' + g.count
      + '｜捲 ' + Math.round(g.el.scrollLeft) + '｜寬' + g.el.scrollWidth + '｜頁寬' + g.d);
    await rd.reportLocation();              // 更新位置並發出 relocated
    return;
  }

  // ② 到章界：自己換章
  // ★ 不用 epub.js 的 next()/prev() 換章。它的作法是把相鄰章節「接」在目前章節前後，
  //   再靠捲動補償對齊；補償量在版面還沒排完時就算好，於是落點飄移（跳頁）。
  //   專業閱讀器（Boox、Kindle）是「一章排好才顯示，章與章之間直接切換」，
  //   這裡改用同樣作法：直接顯示目標章，再定位到該章的第一頁或最後一頁。
  const bk  = window._epubBook;
  const sec = bk && bk.spine && bk.spine.get(st.href);
  const tgt = sec && (dir > 0 ? sec.next() : sec.prev());
  if(!tgt){                                    // 整本書的頭或尾
    _epubLogAdd(dir > 0 ? '  （已是最後一頁）' : '  （已是第一頁）');
    return;
  }

  const view = document.getElementById('epub-viewer');
  if(view) view.style.opacity = '0';           // 排好才顯示，不讓使用者看到中途版面
  try{
    await rd.display(tgt.href);
    await _epubReady();                        // 內容撐開到完整頁數才算換好
    if(dir < 0) await _epubToSectionEnd();     // 往回換章要停在該章最後一頁
  }catch(e){
    _epubLogAdd('  （換章失敗，改用內建翻頁）');
    try{ await (dir > 0 ? rd.next() : rd.prev()); }catch(e2){}
  }finally{
    if(view) view.style.opacity = '';
  }
}

// 定位到目前章節的最後一頁（往回換章用；呼叫前已用 _epubReady 等內容撐開）
async function _epubToSectionEnd(){
  const g = _epubGeom();
  if(!g || g.count <= 1) return;
  g.mgr.scrollTo((g.count - 1) * g.d, 0, true);
  _epubLogAdd('  到本章最後一頁 ' + g.count + '/' + g.count);
  await g.rd.reportLocation();
}

// 目前章節的幾何資訊：每頁寬、總頁數、目前第幾頁（0 起算）
// 頁碼用「位置÷頁寬、四捨五入」，裝置捲動位置有 1 像素誤差也算得準。
function _epubGeom(){
  const rd  = window._epubRendition;
  const mgr = rd && rd.manager;
  const el  = mgr && mgr.container;
  const d   = mgr && mgr.layout && mgr.layout.delta;
  if(!el || !d) return null;
  const count = Math.max(1, Math.round(el.scrollWidth / d));
  const idx   = Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / d)));
  return { rd, mgr, el, d, count, idx };
}

// ── 給朗讀用：翻到本章第 p 頁（0 起算）──────────────────────
// 包在操作視窗內，守門員才不會把朗讀自動翻頁當成「位置自己變了」拉回去。
async function _epubShowPage(p){
  const g = _epubGeom();
  if(!g || p === g.idx || p < 0 || p >= g.count) return;
  _epubNavStart();
  g.mgr.scrollTo(p * g.d, 0, true);
  await g.rd.reportLocation();
  _epubNavEnd();
}

// ── 給朗讀用：換到下一章第 1 頁；已是最後一章回傳 false ──────
async function _epubNextSection(){
  const rd = window._epubRendition, bk = window._epubBook;
  const st = rd && rd.currentLocation() && rd.currentLocation().start;
  const nx = st && bk && bk.spine.get(st.href)?.next();
  if(!nx) return false;
  _epubNavStart();
  try{ await rd.display(nx.href); await _epubReady(); }
  finally{ _epubNavEnd(); }
  return true;
}

// 段落元素在本章的第幾頁（0 起算）；預設看段落起點，end＝true 看段落結尾
function _epubPageOfEl(el, end){
  const g  = _epubGeom();
  const rs = el && el.getClientRects && el.getClientRects();
  const r  = rs && rs[end ? rs.length - 1 : 0];
  if(!g || !r) return -1;
  return Math.max(0, Math.min(g.count - 1, Math.floor((end ? r.right - 2 : r.left + 2) / g.d)));
}

// 等章節內容撐開到 epub.js 算出的總頁數寬度。
// ★ 章節剛顯示時，epub.js 已經算好總頁數，但內容（圖片、字型）還在載入，實際寬度
//   會晚一點才長到那麼寬；這段時間內翻頁會捲不過去（按了沒反應），
//   算最後一頁也會被卡在倒數第二頁。實測慢裝置要 0.1～0.5 秒，最多等 2 秒。
async function _epubReady(){
  const rd  = window._epubRendition;
  const mgr = rd && rd.manager;
  const el  = mgr && mgr.container;
  const d   = mgr && mgr.layout && mgr.layout.delta;
  if(!el || !d) return;
  const t0 = Date.now();
  let tot = 1;
  while(Date.now() - t0 < 2000){
    await _epubFrame();
    tot = rd.currentLocation()?.start?.displayed?.total || 1;
    if(el.scrollWidth >= (tot - 0.5) * d){     // 容許半頁誤差（epub.js 總頁數可能多算一頁）
      _epubLogAdd('  內容撐開 ' + tot + ' 頁，等了 ' + (Date.now() - t0) + 'ms');
      return;
    }
  }
  _epubLogAdd('  （等內容撐開逾時：寬' + el.scrollWidth + '，應有 ' + tot + '×' + d + '）');
}

// 預先把上一章載進來：讀到章首附近時先備好，往回換章就不必等抓檔與解析。
let _epubPreloaded = '';
function _epubPreloadPrev(){
  try{
    const rd = window._epubRendition, bk = window._epubBook;
    const st = rd && rd.currentLocation() && rd.currentLocation().start;
    const g  = _epubGeom();
    if(!st || !bk || (g && g.idx > 1)) return;          // 只在章首前兩頁預載
    const sec = bk.spine.get(st.href);
    const prev = sec && sec.prev();
    if(!prev || _epubPreloaded === prev.href) return;
    _epubPreloaded = prev.href;
    prev.load(bk.load.bind(bk)).catch(()=>{});
  }catch(e){}
}

// 定位到指定位置（CFI）
// ★ display(CFI) 只保證「該段文字所在的那一頁」：若那一段是從前一頁開始接下來的，
//   就會停在前一頁，跨章節時更可能差好幾頁——看起來就是位置跑掉、需要重翻。
//   定位後再比對，若目標還在後面就往後補翻，確定目標真的在畫面上。
async function _epubGoto(cfi){
  const rd = window._epubRendition;
  if(!rd || !cfi) return;
  _epubNavStart();
  try{
    await rd.display(cfi);
    await _epubFrame();
    const cmp = new ePub.CFI();
    for(let i = 0; i < 30; i++){
      const end = rd.currentLocation()?.end?.cfi;
      if(!end || cmp.compare(end, cfi) >= 0) break;   // 目標已在這一頁內
      await rd.next();
      await _epubFrame();   // ★ 頁碼要等下一個畫面影格才更新，沒等會讀到舊的而多翻
    }
  }catch(e){}
  _epubNavEnd();            // 錨點由操作視窗內的 relocated 自動設為最終位置
}

// 等 epub.js 更新完位置：它的 reportLocation() 排在下一個畫面影格才寫入，
// 等兩個影格確保 currentLocation() 讀到的是新值。
function _epubFrame(){
  return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}
function _epubNext(){ _epubTurn(1); }
function _epubPrev(){ _epubTurn(-1); }

let _readerFontSz = 17;
// 調整字級會讓 epub.js 重新分頁，閱讀位置會跑掉 → 記住位置、重排後回到原處
let _fsRestoreTimer = null;   // 連按 +/- 的防抖計時器
let _fsAnchorCfi    = null;   // 這一輪調整前的位置（只在第一次按時記錄）
let _fsReflowing    = false;  // 重排中：此期間不要把中途位置存成書籤

function _toggleReaderUI(){
  const settings=document.getElementById('reader-settings');
  if(settings) settings.classList.toggle('hide');
}

// 中央點擊：顯示/隱藏頂部工具列（Kindle 式沉浸閱讀）
function _toggleReaderBars(){
  const topbar = document.getElementById('reader-topbar');
  if(topbar) topbar.classList.toggle('reader-bar-hidden');
  // 點中央時若設定面板開著，一併收起
  const settings=document.getElementById('reader-settings');
  if(settings && !settings.classList.contains('hide')) settings.classList.add('hide');
  haptic('light');
}

// 章節目錄：切換側欄顯示，首次開啟時載入 TOC
async function _toggleEpubToc(){
  const ov = document.getElementById('epub-toc-overlay');
  if(!ov) return;
  const willShow = ov.classList.contains('hide');
  ov.classList.toggle('hide');
  haptic('light');
  if(willShow && !_epubTocLoaded) await _loadEpubToc();
}

async function _loadEpubToc(){
  const listEl = document.getElementById('epub-toc-list');
  const book = window._epubBook;
  if(!listEl || !book) return;
  listEl.innerHTML = '<div style="padding:14px;color:rgba(255,255,255,0.4);font-size:13px">載入中…</div>';
  try{
    const nav = await book.loaded.navigation;
    const toc = nav?.toc || [];
    if(!toc.length){
      listEl.innerHTML = '<div style="padding:14px;color:rgba(255,255,255,0.4);font-size:13px">此書沒有目錄資訊</div>';
      return;
    }
    // 攤平目錄（含子章節，子項縮排）
    const rows = [];
    const walk = (items, depth)=>{
      items.forEach(it=>{
        rows.push({ label: it.label?.trim()||'(未命名)', href: it.href, depth });
        if(it.subitems?.length) walk(it.subitems, depth+1);
      });
    };
    walk(toc, 0);
    listEl.innerHTML = rows.map(r=>
      `<button class="epub-toc-item" style="padding-left:${12 + r.depth*16}px"
        onclick="_epubGotoChapter('${(r.href||'').replace(/'/g,"\\'")}')">${esc(r.label)}</button>`
    ).join('');
    _epubTocLoaded = true;
  }catch(e){
    listEl.innerHTML = '<div style="padding:14px;color:rgba(255,255,255,0.4);font-size:13px">目錄載入失敗</div>';
  }
}

async function _epubGotoChapter(href){
  const rendition = window._epubRendition;
  if(!rendition || !href) return;
  _epubNavStart();
  try{
    await rendition.display(href);
    _toggleEpubToc();  // 跳轉後關閉側欄
  }catch(e){ toast('章節跳轉失敗'); }
  finally{ _epubNavEnd(); }   // ★ 失敗也要結束操作視窗，否則守門員會永遠停擺
}

function _readerFontSize(delta){
  _readerFontSz = Math.max(12, Math.min(28, _readerFontSz+delta));
  const lbl=document.getElementById('reader-fs-lbl');
  if(lbl) lbl.textContent=_readerFontSz+'px';
  document.getElementById('reader-txt')?.style.setProperty('font-size',_readerFontSz+'px');
  // epub.js 字體調整
  if(window._epubRendition){
    const rd = window._epubRendition;
    // 只在這一輪的「第一次按」記錄位置；連按時沿用同一個錨點，
    // 否則會拿到已經被重排推移過的位置，等於記錯地方。
    if(!_fsRestoreTimer){
      try{ _fsAnchorCfi = rd.currentLocation()?.start?.cfi || null; }catch(e){ _fsAnchorCfi = null; }
    }
    rd.themes.fontSize(_readerFontSz+'px');
    // 重排需要時間，連按時只在最後一次之後還原一次
    clearTimeout(_fsRestoreTimer);
    _fsRestoreTimer = setTimeout(async ()=>{
      _fsRestoreTimer = null;
      const cfi = _fsAnchorCfi;
      if(!cfi) return;
      _fsReflowing = true;
      // ★ 電子紙等較慢的裝置，260ms 後可能還在重排，這時定位會落在重排途中的版面
      //   （使用者看到的就是位置跑掉）。隔一段時間再定位一次；已經正確時不會移動。
      try{
        await _epubGoto(cfi);
        await new Promise(r => setTimeout(r, 400));
        await _epubGoto(cfi);   // 慢的裝置此時可能才排完版，再定位一次；已正確則不會移動
      }catch(e){}
      setTimeout(()=>{ _fsReflowing = false; _fsAnchorCfi = null; }, 300);
    }, 260);
  }
  // 記住設定，下次開書沿用
  setSetting('reader_font_size', _readerFontSz).catch(()=>{});
}

function _readerTheme(theme){
  const themes={
    dark:  {bg:'#111',fg:'#e8e8e8'},
    sepia: {bg:'#2d2416',fg:'#d4b896'},
    light: {bg:'#f5f5f0',fg:'#222'},
  };
  const t=themes[theme]||themes.dark;
  const ov=document.getElementById('book-reader-ov');
  if(!ov) return;
  ov.style.background=t.bg;
  const txt=document.getElementById('reader-txt');
  if(txt){txt.style.background=t.bg;txt.style.color=t.fg;}
  // epub.js 主題切換
  if(window._epubRendition){
    const epubTheme = (theme==='light')?'light':(theme==='sepia')?'sepia':'dark';
    window._epubRendition.themes.select(epubTheme);
    // epub-viewer 容器背景
    const viewer = document.getElementById('epub-viewer');
    if(viewer){ viewer.style.background=t.bg; }
    // iframe 背景強制設定（epub.js themes.select 有延遲，需直接操作 iframe DOM）
    const applyIframeTheme = ()=>{
      try{
        const iframes = viewer?.querySelectorAll('iframe');
        iframes?.forEach(iframe=>{
          const doc = iframe.contentDocument || iframe.contentWindow?.document;
          if(doc?.body){
            doc.body.style.cssText += `;background:${t.bg}!important;color:${t.fg}!important`;
          }
          if(doc?.documentElement){
            doc.documentElement.style.cssText += `;background:${t.bg}!important`;
          }
        });
      }catch(e){}
    };
    applyIframeTheme();
    // 延遲再執行一次（epub.js 渲染後可能覆蓋）
    setTimeout(applyIframeTheme, 200);
    setTimeout(applyIframeTheme, 800);
    try{
    }catch(e){}
    // 重新 apply 一次確保生效
    setTimeout(()=>{
      try{
        const iframe = document.querySelector('#epub-viewer iframe');
        if(iframe?.contentDocument?.body){
          iframe.contentDocument.body.style.background=t.bg;
          iframe.contentDocument.body.style.color=t.fg;
        }
      }catch(e){}
    }, 100);
  }
}

// 新閱讀器打不開的 EPUB：改用舊的 epub.js 閱讀器
function _initEpubLegacy(rec){ return openBookReader(rec.id, true); }

async function closeBookReader(id){
  const ov=document.getElementById('book-reader-ov');
  if(!ov) return;
  if(ov.classList.contains('rd')){                       // v4.59 新閱讀器：返回鍵先關選單與面板
    if(id == null && typeof rdBack === 'function' && rdBack()) return;
    return rdClose();
  }
  if(id == null) id = Number(ov.dataset.bookId);
  // 儲存閱讀位置
  try{
    const txt=document.getElementById('reader-txt');
    const book=await dg('ebooks',id);
    if(book){
      book.lastRead=Date.now();
      if(txt){
        book.lastPage=txt.scrollTop;  // txt: scrollTop
      } else if(window._epubRendition){
        // epub: CFI 字串（存在 lastCfi 欄位）
        const loc=window._epubRendition.currentLocation();
        if(loc?.start?.cfi) book.lastCfi=loc.start.cfi;
      }
      await dp('ebooks',book);
      const idx=_B.allBooks.findIndex(b=>b.id===id);
      if(idx>=0){ _B.allBooks[idx].lastRead=book.lastRead; }
    }
  }catch(_){}
  document.removeEventListener('keydown', _epubKeyNav);
  // 清理 epub 實例
  if(window._epubBook){
    try{ window._epubBook.destroy(); }catch(_){}
    window._epubBook=null;
    window._epubRendition=null;
  }
  if(ov._objectUrl) URL.revokeObjectURL(ov._objectUrl);
  ov.remove();
  document.documentElement.classList.remove('reader-active');
  // 關閉閱讀器時停止朗讀
  if(typeof _ttsStop === 'function') _ttsStop();
}

// ════════════════════════════════════════════════════════════
// 書庫批量刪除
// ════════════════════════════════════════════════════════════
// ── 書庫排序模式 ─────────────────────────────────────────
// sortOrder：儲存在 DB settings（key='booksOrder'），記憶體鏡像 _B.bookOrder
function _getSortedBooks(books){
  try{
    const order = _B.bookOrder || [];
    if(!order.length) return books;
    const map = new Map(books.map(b=>[b.id, b]));
    const sorted = order.map(id=>map.get(id)).filter(Boolean);
    const rest   = books.filter(b=>!order.includes(b.id));
    return [...sorted, ...rest];
  }catch(e){ return books; }
}
function _saveBooksOrder(books){
  const order = books.map(b=>b.id);
  _B.bookOrder = order;                          // 同步更新記憶體
  setSetting('booksOrder', order).catch(()=>{}); // 持久化到 DB
}

let _sortMode = false;
function toggleBooksSort(btn){
  _sortMode = !_sortMode;
  btn.textContent = _sortMode ? '完成' : '排序';
  btn.style.color = _sortMode ? 'var(--grn)' : 'var(--acc)';
  // 批量刪除在排序模式下禁用
  const bulkBtn = document.getElementById('books-bulk-btn');
  if(bulkBtn) bulkBtn.disabled = _sortMode;
  _renderBooksPage();
}

// 排序模式下的拖拉邏輯（只在書架模式下運作）
function _enableDragSort(shelfEl, books){
  let dragId = null, dragEl = null;

  // touch 拖拉：記錄起始元素
  let touchStartEl = null;

  shelfEl.querySelectorAll('.book-spine').forEach(el=>{
    el.setAttribute('draggable','true');
    el.style.cursor = 'grab';

    // ── Desktop: HTML5 drag ──
    el.addEventListener('dragstart', e=>{
      dragId = parseInt(el.dataset.bid);
      dragEl = el;
      el.style.opacity = '0.4';
      e.dataTransfer.effectAllowed = 'move';
    });
    el.addEventListener('dragend', ()=>{
      el.style.opacity = '';
      dragEl = null;
    });
    el.addEventListener('dragover', e=>{
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    el.addEventListener('drop', e=>{
      e.preventDefault();
      const targetId = parseInt(el.dataset.bid);
      if(dragId === targetId || !dragId) return;
      _doSwap(dragId, targetId, books);
    });

    // ── Mobile: touch events ──
    el.addEventListener('touchstart', e=>{
      touchStartEl = el;
      dragId = parseInt(el.dataset.bid);
      el.style.opacity = '0.5';
      el.style.transform = 'scale(1.05)';
    }, {passive:true});

    el.addEventListener('touchend', e=>{
      const touch = e.changedTouches[0];
      const target = document.elementFromPoint(touch.clientX, touch.clientY);
      const targetSpine = target?.closest('.book-spine');
      if(touchStartEl) {
        touchStartEl.style.opacity = '';
        touchStartEl.style.transform = '';
      }
      if(targetSpine && targetSpine !== touchStartEl){
        const targetId = parseInt(targetSpine.dataset.bid);
        if(dragId && targetId && dragId !== targetId){
          _doSwap(dragId, targetId, books);
        }
      }
      touchStartEl = null;
      dragId = null;
    }, {passive:true});
    el.addEventListener('drop', e=>{
      e.preventDefault();
      const targetId = parseInt(el.dataset.bid);
      if(dragId === targetId || !dragId) return;
      _doSwap(dragId, targetId, books);
    });
  });
}

function _doSwap(dragId, targetId, books){
  const dragIdx   = books.findIndex(b=>b.id===dragId);
  const targetIdx = books.findIndex(b=>b.id===targetId);
  if(dragIdx<0||targetIdx<0) return;
  const [moved] = books.splice(dragIdx, 1);
  books.splice(targetIdx, 0, moved);
  _saveBooksOrder(books);
  _B.allBooks = _getSortedBooks(_B.allBooks);
  _renderBooksPage();
}

function toggleBooksBulk(btn){
  _B.bulkMode = !_B.bulkMode;
  _B.bulkSelected = new Set();
  btn.textContent = _B.bulkMode ? '取消' : '批量刪除';
  btn.style.color  = _B.bulkMode ? 'var(--acc)' : 'var(--red)';
  _renderBooksPage();
}

function _toggleBookSelect(id, el){
  if(_B.bulkSelected.has(id)) _B.bulkSelected.delete(id);
  else _B.bulkSelected.add(id);
  el.style.outline = _B.bulkSelected.has(id)
    ? '3px solid var(--acc)' : 'none';
  // 更新確認按鈕計數
  const confirmBtn=document.getElementById('books-bulk-confirm');
  if(confirmBtn) confirmBtn.textContent=`刪除 ${_B.bulkSelected.size} 本`;
}

async function _executeBooksDelete(){
  if(!_B.bulkSelected.size){toast('請先勾選書本');return;}
  if(!await askConfirm('刪除書籍',`確定刪除 ${_B.bulkSelected.size} 本書？此操作無法復原。`,'刪除')) return;
  const ids=[..._B.bulkSelected];
  for(const id of ids){
    await dd('ebooks',id);
    _B.allBooks=_B.allBooks.filter(b=>b.id!==id);
  }
  toast(`已刪除 ${ids.length} 本`);
  _B.bulkMode=false; _B.bulkSelected=new Set();
  const btn=document.getElementById('books-bulk-btn');
  if(btn){btn.textContent='批量刪除';btn.style.color='var(--red)';}
  _renderBooksPage();
}
