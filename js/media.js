// ══ media.js — 影音庫（黑膠播放器 + 海報牆）══════════════════
// 依賴：db.js（_db, dp, dd, dg, logError）
// 頁面：pg-media
// ════════════════════════════════════════════════════════════

// ── 狀態 ────────────────────────────────────────────────────
const _M = {
  filter:     'all',
  kw:         '',
  page:       0,
  PAGE:       20,
  allMedia:   [],
  expandMode:   null,
  expandPage:   0,    // 展開列表分頁（每頁 10 筆）
  EXPAND_PAGE:  10,
  bulkMode:     false,
  bulkSelected: new Set(),
  loopMode:   false,  // 單曲循環
  shuffleMode:false,  // 隨機播放
  // 正在播放
  nowId:    null,
  nowType:  null,   // 'audio' | 'video'
  playlist: [],     // 當前播放列表（同類型排序）
  playIdx:  0,
};

// 音頻播放器實例（全域唯一）
let _audioEl = null;
let _sleepTimer = null;   // 睡眠定時器

// ════════════════════════════════════════════════════════════
// 【v4.78 App 版：影音庫音樂改用原生播放器（YcPlayer，Media3）】
//   像 Spotify：通知列、鎖定畫面有歌名、封面、播放／暫停、上一首／下一首；
//   待播清單放在原生端，關螢幕（網頁暫停）照樣接下一首；睡眠定時也在原生端計時。
//   檔案：音樂存在 App 資料庫（IndexedDB），原生播放器讀不到 → 第一次播時複製一份到 App 暫存區
//   （cache/ycmedia；超過 600MB 從最久沒播的刪，下次播再複製）。播放畫面、按鈕都照原本的，
//   只是 _audioEl 換成下面的 _mnShim()（同樣的 currentTime／play／pause…）。瀏覽器版照舊用 <audio>
// ════════════════════════════════════════════════════════════
const _MN = { on:false, gen:0, items:[], idx:0, pos:0, dur:0, rate:1, playing:false, stamp:0, lis:false,
  metaSent:false, shim:null, pending:null, adopt:null, noSeek:false, tick:0, saved:0 };
const _MN_CHUNK = 768 * 1024;   // 3 的倍數：base64 分段接起來不會錯位
function _mnP(){
  const C = window.Capacitor;
  return (C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.YcPlayer && C.Plugins.YcFolder) ? C.Plugins.YcPlayer : null;
}
const _mnB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
// 把 Blob 存成原生端的檔案（已經有、大小一樣就不再複製）→ file:// 網址
const _mnWriting = {};
function _mnFile(name, blob){
  const p = (_mnWriting[name] || Promise.resolve()).catch(() => {}).then(() => _mnFileNow(name, blob));
  _mnWriting[name] = p;
  p.finally(() => { if(_mnWriting[name] === p) delete _mnWriting[name]; }).catch(() => {});
  return p;
}
async function _mnFileNow(name, blob){
  const P = _mnP(), F = window.Capacitor.Plugins.YcFolder;
  const r = await P.mediaFile({ name });
  if(r.size && r.size === blob.size) return r.uri;
  const id = (await F.writeOpen({ uri:r.part })).id;
  try{ for(let p = 0; p < blob.size; p += _MN_CHUNK) await F.writeChunk({ id, b64:await _mnB64(blob.slice(p, p + _MN_CHUNK)) }); }
  finally{ await F.writeClose({ id }); }
  await P.mediaCommit({ name });
  return r.uri;
}
function _mnExt(m){ return (String(m.fileType || (m.mimeType || '').split('/')[1] || 'bin').replace(/[^A-Za-z0-9]/g, '').slice(0, 5) || 'bin').toLowerCase(); }
async function _mnItem(full){
  const url = await _mnFile('m' + full.id + '.' + _mnExt(full), full.blob);
  let art = '';
  try{
    const t = full.thumbnail;
    if(t instanceof Blob) art = await _mnFile('m' + full.id + '_t.jpg', t);
    else if(typeof t === 'string' && t.startsWith('data:')) art = await _mnFile('m' + full.id + '_t.jpg', await (await fetch(t)).blob());
    else if(typeof t === 'string' && /^https?:/.test(t)) art = t;
  }catch(_){}
  return { mid:String(full.id), url, art, title:full.title || '未命名', artist:full.ytChannel || full.category || 'Y.C. 影音庫', ytId:full.ytSrc || '' };
}
// 待播順序：目前這首之後的 → 繞回前面的（隨機播放就打散）；只放有檔案的音樂（YouTube 連結那種不放）
function _mnOrder(id){
  const L = _M.playlist.filter(m => m.type === 'audio' && !m.ytId).map(m => m.id), i = L.indexOf(id);
  let rest = i < 0 ? L.filter(x => x !== id) : [...L.slice(i + 1), ...L.slice(0, i)];
  if(_M.shuffleMode) rest = rest.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return rest;
}
// 背景把後面 30 首也備好（複製檔案），備好一首就加進原生端的待播清單
async function _mnFill(gen, id){
  const P = _mnP();
  for(const nid of _mnOrder(id).slice(0, 30)){
    if(gen !== _MN.gen) return;
    try{
      const m = await dg('leisuremedia', nid);
      if(!m || m.ytId || !m.blob || m.type !== 'audio') continue;
      const x = await _mnItem(m);
      if(gen !== _MN.gen) return;
      _MN.items.push(x);
      await P.setQueue({ items:_MN.items });
    }catch(e){ logError('_mnFill', e); }
  }
  if(gen !== _MN.gen) return;
  const keep = _MN.items.flatMap(x => [x.url, x.art]).filter(u => u && u.startsWith('file:')).map(u => decodeURIComponent(u.split('/').pop()));
  P.mediaSweep({ keep, maxMB:600 }).catch(() => {});
}
async function _mnStart(full, start){
  const P = _mnP(), gen = ++_MN.gen;
  _mnListen();
  // YouTube 正在用原生播放器：先停掉（同時只播一個）
  try{ if(typeof _YT !== 'undefined' && _YT.npOpen){ document.getElementById('yt-player-ov')?.remove(); await ytStopBg(); } }catch(_){}
  let it;
  try{ it = await _mnItem(full); }
  catch(e){ logError('_mnStart', e); toast('準備音樂檔失敗：' + (e.message || e)); _MN.playing = false; _setPlayIcon(false); _stopVinylSpin(); return; }
  if(gen !== _MN.gen || !_MN.on) return;
  Object.assign(_MN, { items:[it], idx:0, pos:start || 0, dur:full.duration || 0, rate:1, playing:true, stamp:Date.now(), metaSent:false });
  try{
    await P.open({ items:[it], index:0, start:start || 0, rate:1, loop:!!_M.loopMode, autoplay:false, rect:{ visible:false },
      ...(typeof _ytSbNative === 'function' ? _ytSbNative() : {}), ...(window._ypNative?.() || {}) });
  }catch(e){ toast('播放器開啟失敗：' + (e.message || e)); return; }
  clearInterval(_MN.tick);
  _MN.tick = setInterval(() => { if(_MN.on && _MN.playing && _MN.shim && _audioEl === _MN.shim) _MN.shim.ontimeupdate?.(); }, 250);   // 畫面開著時歌詞、進度條順一點
  _mnFill(gen, full.id);
}
function _mnSavePos(id, pos){
  if(id == null){ id = _M.nowId; pos = Math.floor(_MN.shim ? _MN.shim.currentTime : _MN.pos); }
  if(!id) return;
  if(_MN.dur && pos > _MN.dur - 5) pos = 0;   // 快聽完的：下次從頭
  dg('leisuremedia', id).then(m => { if(m){ m.lastPos = pos; return dp('leisuremedia', m); } }).catch(() => {});
}
function _mnListen(){
  if(_MN.lis) return;
  _MN.lis = true;
  const P = _mnP();
  P.addListener('state', s => {
    if(!_MN.on || !s.mid) return;
    _MN.pos = s.pos; _MN.dur = s.dur || _MN.dur; _MN.playing = s.playing; _MN.stamp = Date.now(); _MN.idx = s.index;
    // 原生端自己換到下一首（播完、通知列按下一首）：換播放畫面，不重新播
    if(String(_M.nowId) !== s.mid){
      if(_MN.adopt === +s.mid) return;   // 正在換
      if(_M.nowId) _mnSavePos(_M.nowId, 0);   // 上一首播完或跳過了：下次從頭
      _MN.adopt = +s.mid; _MN.dur = s.dur || 0; _MN.metaSent = false;
      if(_MN.rate !== 1){ _MN.rate = 1; P.control({ cmd:'rate', rate:1 }); }   // 新的一首從 1 倍速（跟畫面上的速度鈕一致）
      playAudio(+s.mid);
      return;
    }
    const a = _MN.shim; if(!a || _audioEl !== a) return;
    if(s.dur > 0 && !_MN.metaSent){ _MN.metaSent = true; a.onloadedmetadata?.(); }
    a.ontimeupdate?.();
    _setPlayIcon(s.playing);
    if(s.playing) _startVinylSpin(); else _stopVinylSpin();
    if(s.ended){ _MN.playing = false; a.onended?.(); }
    if(s.playing && Date.now() - _MN.saved > 15000){ _MN.saved = Date.now(); _mnSavePos(); }
  });
  P.addListener('error', e => {
    if(!_MN.on || !e.mid) return;
    const more = _MN.idx < _MN.items.length - 1;
    toast(e.message + (more ? '，跳到下一首' : ''));
    if(more) P.control({ cmd:'next' });
  });
  P.addListener('sleep', () => {
    if(!_MN.on) return;
    _MN.playing = false; _setPlayIcon(false); _stopVinylSpin();
    const b = document.getElementById('vp-sleep-btn'), l = document.getElementById('vp-sleep-lbl');
    if(b){ b.dataset.min = '0'; b.style.color = 'rgba(255,255,255,0.35)'; }
    if(l) l.textContent = '定時';
  });
}
// 跟 <audio> 一樣用法的替身：播放畫面的程式不用改
function _mnShim(){
  const P = _mnP();
  const a = {
    get currentTime(){ return _MN.pending ? _MN.pending.start : _MN.pos + (_MN.playing ? (Date.now() - _MN.stamp) / 1000 * _MN.rate : 0); },
    set currentTime(v){
      v = Math.max(0, +v || 0);
      if(_MN.pending){ _MN.pending.start = v; return; }
      if(_MN.noSeek) return;
      _MN.pos = v; _MN.stamp = Date.now(); P.control({ cmd:'seek', pos:v });
    },
    get duration(){ return _MN.dur || NaN; },
    get paused(){ return _MN.pending ? false : !_MN.playing; },
    get playbackRate(){ return _MN.rate; },
    set playbackRate(r){ _MN.pos = a.currentTime; _MN.stamp = Date.now(); _MN.rate = +r || 1; P.control({ cmd:'rate', rate:_MN.rate }); },
    src:'',
    play(){
      if(_MN.pending){ const p = _MN.pending; _MN.pending = null; return _mnStart(p.full, p.start); }
      _MN.stamp = Date.now(); _MN.playing = true;
      return P.control({ cmd:'play' }).then(() => {});
    },
    pause(){
      if(_MN.pending){ _MN.pending = null; return; }
      _MN.pos = a.currentTime; _MN.playing = false;
      P.control({ cmd:'pause' }).catch(() => {});
    },
    getAttribute(){ return null; }, addEventListener(){}, removeEventListener(){},
    ontimeupdate:null, onloadedmetadata:null, onended:null,
  };
  return a;
}
// 關掉播放畫面：停掉原生播放器（通知列一起收掉）
function _mnStop(){
  if(!_MN.on) return;
  _MN.on = false; _MN.gen++; _MN.pending = null; _MN.playing = false; _MN.adopt = null;
  clearInterval(_MN.tick);
  try{ _mnP().stop(); }catch(_){}
}
// 刪掉影音時，暫存區的檔案也刪
function _mnDrop(ids){
  const P = _mnP(); if(!P || !ids.length) return;
  P.mediaSweep({ drop:ids.flatMap(id => ['m' + id + '.', 'm' + id + '_t']) }).catch(() => {});
}

// ════════════════════════════════════════════════════════════
// 頁面渲染入口
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【影音庫：清單載入與渲染】
// ════════════════════════════════════════════════════════════
async function renderMedia(){
  try{
    showSkeleton('media-list', 5);  // 載入前先顯示骨架屏
    _M.page     = 0;
    _M.allMedia = await _getMediaMetaList();
    await _mlGet();
    _renderMediaPage();
  }catch(e){ logError('renderMedia',e); }
}

// 批量填充影音縮圖（渲染後非同步填入）
async function _fillMediaThumbs(container){
  const els = (container||document).querySelectorAll('[data-mid]');
  for(const el of els){
    const id = parseInt(el.dataset.mid);
    if(!id || !el.isConnected) continue;
    const raw = await _getMediaThumb(id);
    if(!raw || !el.isConnected) continue;
    const src = (raw instanceof Blob) ? URL.createObjectURL(raw) : raw;
    // 影片展開卡 poster：保留播放圖示/時長 badge，只替換無封面佔位、插入背景縮圖
    if(el.dataset.vthumb){
      // 避免重複插入；圖載入成功才拿掉🎬佔位（YouTube 縮圖是網址，離線時載不到就保留佔位）
      if(!el.querySelector('img.mvc-thumb-img')){
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.className = 'mvc-thumb-img';
        img.onload = ()=>{ el.querySelector('.mvc-no-poster')?.remove(); if(raw instanceof Blob) URL.revokeObjectURL(src); };
        img.onerror = ()=> img.remove();
        img.src = src;
        el.insertBefore(img, el.firstChild);
      }
      continue;
    }
    // 音頻列唱盤 mar-vinyl：替換黑膠佔位為圓形縮圖
    if(el.dataset.athumb){
      if(!el.querySelector('img.mar-thumb-img')){
        const inner = el.querySelector('.mar-vinyl-inner');
        if(inner) inner.remove();
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.className = 'mar-thumb-img';
        if(raw instanceof Blob){ img.onload = ()=> URL.revokeObjectURL(src); }
        img.onerror = ()=> img.remove();
        img.src = src;
        el.appendChild(img);
      }
      continue;
    }
    // 音頻橫向卡 / 其他：原邏輯（清空後放圓形/方形縮圖）
    const isAudio = el.classList.contains('audio');
    const durEl = el.querySelector('.media-hcard-dur');
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.className = 'media-thumb-img'+(isAudio?' audio':'');
    img.loading = 'eager';   // 這張圖載入成功才放進畫面；lazy 的圖不在畫面上永遠不會載入
    const badge = el.querySelector('.yt-badge');
    // 載入成功才換掉佔位（YouTube 縮圖是網址，離線時載不到就保留原本的🎬／唱盤）
    img.onload = ()=>{
      if(raw instanceof Blob) URL.revokeObjectURL(src);
      if(!el.isConnected) return;
      el.innerHTML=''; el.appendChild(img);
      if(durEl) el.appendChild(durEl);
      if(badge) el.appendChild(badge);
    };
    img.src = src;
  }
}

async function _getMediaMetaList(){
  const all = await _db.leisuremedia.toArray();
  // blob（大檔）和 thumbnail（縮圖）都排除
  // 縮圖透過 _getMediaThumb(id) 按需讀取
  return all.map(({blob:_b, thumbnail:_th, ...meta}) => meta);
}

// 按需讀取單筆縮圖
async function _getMediaThumb(id){
  try{
    const row = await _db.leisuremedia.get(id);
    return row?.thumbnail || null;
  }catch(e){ return null; }
}

function _filteredMedia(){
  const kw = _M.kw.toLowerCase();
  let list = _M.allMedia;
  if(_M.filter==='recent') list=[...list].filter(m=>m.lastPlay).sort((a,b)=>(b.lastPlay||0)-(a.lastPlay||0));
  else if(_M.filter==='fav')   list=list.filter(m=>m.favorite);
  else if(_M.filter==='video') list=list.filter(m=>m.type==='video');
  else if(_M.filter==='audio') list=list.filter(m=>m.type==='audio');
  if(kw) list=list.filter(m=>
    (m.title||'').toLowerCase().includes(kw)||
    (m.category||'').toLowerCase().includes(kw)||
    (m.ytChannel||'').toLowerCase().includes(kw)||
    (m.note||'').toLowerCase().includes(kw)||
    (m.tags||[]).join(' ').toLowerCase().includes(kw)
  );
  return list;
}

// ════════════════════════════════════════════════════════════
// 主頁渲染（首頁 = 四個橫向捲動區塊）
// 「更多」= 全螢幕純列表
// ════════════════════════════════════════════════════════════
function _renderMediaPage(){
  const el  = document.getElementById('media-list');
  const cnt = document.getElementById('media-count');
  if(!el) return;

  const all = _M.allMedia;
  if(cnt) cnt.textContent='';  // 首頁不顯示總計

  // 判斷目前是「更多」展開模式還是首頁模式
  if(_M.expandMode){
    _renderExpandMode(el);
    return;
  }

  // ── 首頁模式：確保清除展開模式殘留按鈕，還原標題 ──
  document.getElementById('expand-back-btn')?.remove();
  document.getElementById('expand-bulk-btn')?.remove();
  const _hdTitle = document.getElementById('media-hd-title');
  if(_hdTitle && _hdTitle.textContent !== '影音庫') _hdTitle.textContent = '影音庫';
  el.innerHTML='';

  // v4.53 YouTube 入口：App 內搜尋、貼網址播放
  const ytBar=document.createElement('button');
  ytBar.className='yt-entry';
  ytBar.onclick=()=>openYtSearch();
  ytBar.innerHTML='<span class="yt-logo">▶</span><span>搜尋 YouTube、貼網址播放</span><span class="yt-entry-go">›</span>';
  el.appendChild(ytBar);

  if(!all.length){
    el.insertAdjacentHTML('beforeend',`<div class="empty"><span class="ic">🎬</span><span>尚無影音：點右上角＋加入自己的影音檔，或從 YouTube 收進來</span></div>`);
    return;
  }

  // 最近播放（前10筆，依 lastPlay 排序，影片+音頻都包含）
  const recent = [...all].filter(m=>m.lastPlay)
    .sort((a,b)=>(b.lastPlay||0)-(a.lastPlay||0)).slice(0,10);

  // 收藏
  const favs = all.filter(m=>m.favorite);

  // 影片
  const videos = [...all].filter(m=>m.type==='video')
    .sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));

  // 音頻
  const audios = [...all].filter(m=>m.type==='audio')
    .sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));

  // YouTube（收進影音庫的）
  const yts = [...all].filter(m=>m.ytId).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));

  if(recent.length) el.appendChild(_mkHScrollSection('最近播放','recent',recent, false));
  el.appendChild(_mkListSection());   // v4.89 我的播放清單
  const top = all.filter(m=>(m.playCount||0)>=2).sort((a,b)=>(b.playCount||0)-(a.playCount||0)).slice(0,10);
  if(top.length>=3) el.appendChild(_mkHScrollSection('最常播放','top',top, false));
  el.appendChild(_mkHScrollSection('收藏','fav',favs));  // 無收藏也顯示（空狀態）
  if(videos.length) el.appendChild(_mkHScrollSection('影片','video',videos,true,true));
  if(audios.length) el.appendChild(_mkHScrollSection('音頻','audio',audios));
  if(yts.length) el.appendChild(_mkHScrollSection('YouTube','yt',yts));
  setTimeout(()=>_fillMediaThumbs(el), 0);
}

// ── 橫向捲動 section ──────────────────────────────────────
// ════════════════════════════════════════════════════════════
// 【影音庫：首頁橫向捲動卡片】
// ════════════════════════════════════════════════════════════
// ── v4.89 自訂播放清單（settings media_lists：[{id,name,ids}]，跟著備份）──
//   從清單裡播音樂：連播順序＝清單順序（playAudio 用 _mlItems）。刪除影音時清單裡找不到的自動略過。
let _mlCache = null;
async function _mlGet(){ return _mlCache || (_mlCache = (await getSetting('media_lists', [])) || []); }
async function _mlSave(L){ _mlCache = L; await setSetting('media_lists', L); }
function _mlItems(){
  const t = String(_M.expandMode || ''); if(!t.startsWith('pl:')) return null;
  const pl = (_mlCache || []).find(p => p.id === t.slice(3)); if(!pl) return [];
  const by = new Map(_M.allMedia.map(m => [m.id, m]));
  return pl.ids.map(id => by.get(id)).filter(Boolean);
}
function _mkListSection(){
  const wrap = document.createElement('div');
  wrap.className = 'media-sec-wrap';
  const L = _mlCache || [], by = new Set(_M.allMedia.map(m => m.id));
  wrap.innerHTML = `<div class="media-sec-hd-row"><div class="media-sec-hd-big">我的清單</div><button class="media-sec-more" onclick="mediaListNew()">＋ 新清單</button></div>`
    + (L.length ? `<div class="media-hscroll-row">${L.map(p => `<div class="media-pl-card" onclick="_openExpandMode('pl:${esc(p.id)}')">
        <div class="media-pl-ic">🎶</div><div class="media-pl-n">${esc(p.name)}</div><div class="media-pl-c">${p.ids.filter(i => by.has(i)).length} 首</div></div>`).join('')}</div>`
      : '<div class="media-empty-sec">把常聽的歌組成清單（讀書、運動…）：歌曲旁的 🎶 加入</div>');
  return wrap;
}
async function mediaListNew(addId){
  const name = (await askInput('新增播放清單', '清單名稱', '', { okText:'建立', placeholder:'讀書背景音樂' }) || '').trim();
  if(!name) return;
  const L = [...await _mlGet(), { id:Date.now().toString(36), name, ids:addId ? [addId] : [] }];
  await _mlSave(L);
  toast(addId ? '已建立「' + name + '」並加入' : '已建立「' + name + '」');
  if(addId) mediaAddToList(addId); else _renderMediaPage();
}
async function mediaAddToList(id){
  const L = await _mlGet(), m = _M.allMedia.find(x => x.id === id);
  _ldSheet('ml-add', '🎶 加到播放清單', `<div class="lp-note" style="margin-bottom:6px">${esc(m?.title || '')}</div>`
    + L.map(p => `<label class="ld-row"><input type="checkbox" ${p.ids.includes(id) ? 'checked' : ''} onchange="_mlToggle('${esc(p.id)}',${id},this.checked)">
      <span class="ld-tx"><b>${esc(p.name)}</b><small>${p.ids.length} 首</small></span></label>`).join('')
    + `<button class="btn bg bw" style="margin-top:10px" onclick="document.getElementById('ml-add').remove();mediaListNew(${id})">＋ 新清單</button>`);
}
async function _mlToggle(pid, id, on){
  const L = await _mlGet(), p = L.find(x => x.id === pid); if(!p) return;
  p.ids = on ? (p.ids.includes(id) ? p.ids : [...p.ids, id]) : p.ids.filter(x => x !== id);
  await _mlSave(L);
  toast(on ? '已加入「' + p.name + '」' : '已從「' + p.name + '」移除');
  if(_M.expandMode === 'pl:' + pid) _renderMediaPage();
}
async function mediaListMenu(pid){
  const L = await _mlGet(), p = L.find(x => x.id === pid); if(!p) return;
  _ldSheet('ml-menu', '🎶 ' + esc(p.name), `<div class="ld-row" onclick="document.getElementById('ml-menu').remove();_mlRename('${esc(pid)}')"><span class="ld-ic">✏️</span><span class="ld-tx"><b>改名稱</b></span></div>
    <div class="ld-row" onclick="document.getElementById('ml-menu').remove();_mlDel('${esc(pid)}')"><span class="ld-ic">🗑</span><span class="ld-tx"><b>刪除清單</b><small>只刪清單，歌曲、影片本身不會刪</small></span></div>
    <div class="lp-note" style="margin-top:6px">要移出某一首：按那首旁邊的 🎶 取消勾選。</div>`);
}
async function _mlRename(pid){
  const L = await _mlGet(), p = L.find(x => x.id === pid); if(!p) return;
  const n = (await askInput('改清單名稱', '', p.name, { okText:'確定' }) || '').trim();
  if(!n) return; p.name = n; await _mlSave(L); _renderMediaPage();
}
async function _mlDel(pid){
  const L = await _mlGet(), p = L.find(x => x.id === pid); if(!p) return;
  if(!await askConfirm('刪除清單', '刪除「' + p.name + '」？歌曲、影片本身不會刪。', '刪除')) return;
  await _mlSave(L.filter(x => x.id !== pid));
  _closeExpandMode();
}
function mediaListPlay(){
  const it = _mlItems() || [], a = it.find(m => m.type === 'audio');
  if(a) playAudio(a.id); else if(it[0]) playVideo(it[0].id); else toast('清單是空的');
}

function _mkHScrollSection(title, type, items, showMore=true, featured=false){
  // 外層 wrap 負責底部分隔線
  const wrap = document.createElement('div');
  wrap.className = 'media-sec-wrap';

  const hd = document.createElement('div');
  hd.className='media-sec-hd-row';
  hd.innerHTML=`
    <div class="media-sec-hd-big">${title}</div>
    ${showMore ? `<button class="media-sec-more" onclick="_openExpandMode('${type}')">更多 ›</button>` : ''}`;
  wrap.appendChild(hd);

  if(!items.length){
    const empty = document.createElement('div');
    empty.className='media-empty-sec';
    empty.textContent = title==='收藏' ? '尚未收藏任何影音' : '尚無內容';
    wrap.appendChild(empty);
    return wrap;
  }

  const preview = items.slice(0,5);
  const row = document.createElement('div');
  row.className='media-hscroll-row';
  preview.forEach((m, i)=>{
    if(m.type==='audio'){
      row.appendChild(_mkAudioCard(m));
    } else if(featured && i===0){
      row.appendChild(_mkVideoThumbCard(m, true));   // 第1張大卡
    } else {
      row.appendChild(_mkVideoThumbCard(m, false));
    }
  });
  wrap.appendChild(row);
  return wrap;
}

// 音頻卡片（橫向捲動用：黑膠唱片縮圖 + 名稱）
// v4.77 主畫面的封面卡片：長按（或滑鼠右鍵）開「編輯名稱、分類」；長按後放開不會播放
function _lpEdit(div, id, play){
  let t = null, x0 = 0, y0 = 0, fired = false;
  const go = () => { if(fired) return; fired = true; clearTimeout(t); try{ navigator.vibrate?.(15); }catch(e){} editMediaInfo(id); };
  div.addEventListener('pointerdown', e => { fired = false; x0 = e.clientX; y0 = e.clientY; clearTimeout(t); t = setTimeout(go, 550); });
  div.addEventListener('pointermove', e => { if(Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 10) clearTimeout(t); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => div.addEventListener(ev, () => clearTimeout(t)));
  div.addEventListener('contextmenu', e => { e.preventDefault(); go(); });
  div.onclick = () => { if(fired){ fired = false; return; } play(id); };
  div.title = '點一下播放，長按改名稱、分類';
}
function _mkAudioCard(m){
  const div=document.createElement('div');
  div.className='media-hcard';
  _lpEdit(div, m.id, playAudio);
  div.innerHTML=`
    <div class="media-hcard-thumb audio" data-mid="${m.id}">
      <div class="media-hcard-vinyl"></div>
      ${m.ytId?'<div class="yt-badge sm">▶</div>':''}
    </div>
    <div class="media-hcard-name">${esc(m.title||'未命名')}</div>`;
  return div;
}

// 影片縮圖卡片（橫向捲動用）
function _mkVideoThumbCard(m, isFeatured=false){
  const div=document.createElement('div');
  div.className = isFeatured ? 'media-hcard media-hcard-featured' : 'media-hcard';
  _lpEdit(div, m.id, playVideo);
  const dur=m.duration?_fmtDur(m.duration):'';
  div.innerHTML=`
    <div class="${isFeatured?'media-hcard-thumb video featured':'media-hcard-thumb video'}" data-mid="${m.id}">
      <div class="media-hcard-nothumb">🎬</div>
      ${dur?`<div class="media-hcard-dur">${dur}</div>`:''}
      ${m.ytId?'<div class="yt-badge">▶ YouTube</div>':''}
    </div>
    <div class="media-hcard-name">${esc(m.title||'未命名')}</div>`;
  return div;
}

// ── 「更多」展開模式：全螢幕縱向列表 ──────────────────────
// ════════════════════════════════════════════════════════════
// 【影音庫：展開列表與分頁】
// ════════════════════════════════════════════════════════════
function _openExpandMode(type){
  _M.expandMode = type;
  _M.expandPage = 0;  // 進入展開模式回到第一頁
  _renderMediaPage();
}

// 通用分頁列：‹ 頁碼 ›，當前頁高亮，智慧省略中間頁碼
function _mkPagerBar(current, total, scope){
  const bar = document.createElement('div');
  bar.className = 'pager-bar';
  const go = p => {
    if(scope==='expand'){
      _M.expandPage = p;
      _renderMediaPage();  // 走正確流程，重建 header（返回鍵/搜尋）+ 內容
      const el = document.getElementById('media-list');
      if(el) el.scrollTo({top:0,behavior:'smooth'});
    }
  };
  const pages = [];
  const win = 1;
  for(let i=0;i<total;i++){
    if(i===0 || i===total-1 || (i>=current-win && i<=current+win)) pages.push(i);
    else if(pages[pages.length-1] !== '...') pages.push('...');
  }
  const prev = document.createElement('button');
  prev.className = 'pager-btn pager-nav';
  prev.textContent = '\u2039';
  prev.disabled = current===0;
  prev.onclick = ()=>go(current-1);
  bar.appendChild(prev);
  pages.forEach(p=>{
    if(p==='...'){
      const dots = document.createElement('span');
      dots.className = 'pager-dots'; dots.textContent = '\u2026';
      bar.appendChild(dots);
    } else {
      const btn = document.createElement('button');
      btn.className = 'pager-btn'+(p===current?' active':'');
      btn.textContent = p+1;
      btn.onclick = ()=>go(p);
      bar.appendChild(btn);
    }
  });
  const next = document.createElement('button');
  next.className = 'pager-btn pager-nav';
  next.textContent = '\u203a';
  next.disabled = current===total-1;
  next.onclick = ()=>go(current+1);
  bar.appendChild(next);
  return bar;
}

function _renderExpandMode(el){
  const type = _M.expandMode;
  let items = [..._M.allMedia];
  let title = '';

  if(type==='recent'){
    items=items.filter(m=>m.lastPlay).sort((a,b)=>(b.lastPlay||0)-(a.lastPlay||0)).slice(0,10);
    title='最近播放';
  } else if(type==='fav'){
    items=items.filter(m=>m.favorite);
    title='收藏';
  } else if(type==='video'){
    items=items.filter(m=>m.type==='video').sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
    title='影片';
  } else if(type==='audio'){
    items=items.filter(m=>m.type==='audio').sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
    title='音頻';
  } else if(type==='yt'){
    items=items.filter(m=>m.ytId).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
    title='YouTube';
  } else if(type==='search'){
    title=`搜尋「${_M.kw}」`;
  } else if(type==='top'){
    items=items.filter(m=>(m.playCount||0)>=2).sort((a,b)=>(b.playCount||0)-(a.playCount||0)).slice(0,30);
    title='最常播放';
  } else if(String(type).startsWith('pl:')){
    items=_mlItems();
    title='🎶 '+(((_mlCache||[]).find(p=>p.id===type.slice(3))||{}).name||'清單');
  }
  const isPl = String(type).startsWith('pl:');
  // 套用搜尋關鍵字（所有模式）
  if(_M.kw){
    const kw=_M.kw.toLowerCase();
    items=items.filter(m=>
      (m.title||'').toLowerCase().includes(kw)||
      (m.category||'').toLowerCase().includes(kw)||
      (m.ytChannel||'').toLowerCase().includes(kw)||
      (m.note||'').toLowerCase().includes(kw)||
      (m.tags||[]).join(' ').toLowerCase().includes(kw)
    );
  }

  el.innerHTML='';

  const isFavMode = (type==='fav');
  const isSearchMode = (type==='search');

  // 展開模式：操作固定的 hd 三區容器
  const hdLeft  = document.getElementById('media-hd-left');
  const hdTitle = document.getElementById('media-hd-title');
  const hdRight = document.getElementById('media-hd-right');
  if(hdLeft && hdTitle && hdRight){
    // 清除舊的返回和批量按鈕
    document.getElementById('expand-back-btn')?.remove();
    document.getElementById('expand-bulk-btn')?.remove();
    // 左側：返回按鈕
    const backBtn = document.createElement('button');
    backBtn.id='expand-back-btn';
    backBtn.className='hd-btn bg';
    backBtn.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
    backBtn.onclick=()=>_closeExpandMode();
    hdLeft.appendChild(backBtn);
    // 中間：標題改為主旨
    hdTitle.textContent = title;
    // 右側：批量刪除（新增按鈕前面）
    if(isPl){   // 清單：⋯（改名、刪除），不給批量刪除（會刪到影音本身）
      const mb = document.createElement('button');
      mb.id='expand-bulk-btn'; mb.className='hd-btn bg'; mb.textContent='⋯'; mb.setAttribute('aria-label','清單選單');
      mb.onclick=()=>mediaListMenu(type.slice(3));
      hdRight.insertBefore(mb, hdRight.firstChild);
    }
    else if(!isSearchMode){
      const bulkBtn = document.createElement('button');
      bulkBtn.id='expand-bulk-btn';
      bulkBtn.className='hd-btn red';
      // fav 模式：移除收藏圖示（愛心劃叉）；一般模式：垃圾桶
      bulkBtn.innerHTML=isFavMode
        ?'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/><line x1="4" y1="4" x2="20" y2="20"/></svg>'
        :'<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
      bulkBtn.onclick=()=>_toggleBulkMode();
      // 插在新增按鈕前面
      const addBtn = hdRight.querySelector('.hd-btn.blue');
      if(isFavMode && addBtn) addBtn.style.display = 'none';  // fav 模式不需要新增
      if(addBtn) hdRight.insertBefore(bulkBtn, addBtn);
      else hdRight.appendChild(bulkBtn);
    }
  }

  // 類別標籤（影片和音頻模式下才顯示）
  if(type==='video'||type==='audio'||type==='yt'){
    const cats=[...new Set(items.map(m=>m.category||'').filter(Boolean))];
    if(cats.length>0){
      const catRow=document.createElement('div');
      catRow.className='media-expand-cats';
      catRow.innerHTML=`
        <button class="mec-chip on" onclick="_setExpandCat(this,'')">全部</button>
        ${cats.map(c=>`<button class="mec-chip" onclick="_setExpandCat(this,'${escJs(c)}')">${esc(c)}</button>`).join('')}`;
      el.appendChild(catRow);
    }
  }

  // 計數
  const cntDiv=document.createElement('div');
  cntDiv.className='media-count';
  cntDiv.textContent=`共 ${items.length} 筆`;
  el.appendChild(cntDiv);
  // 搜尋時：本機找不到想要的，可以直接拿同一個關鍵字搜 YouTube
  if(isSearchMode && _M.kw){
    const b=document.createElement('button');
    b.className='yt-entry';
    b.onclick=()=>openYtSearch(_M.kw);
    b.innerHTML=`<span class="yt-logo">▶</span><span>在 YouTube 搜尋「${esc(_M.kw)}」</span><span class="yt-entry-go">›</span>`;
    el.appendChild(b);
  }

  // v4.89 清單：全部播放＋依清單順序列出（音樂一列一首、影片卡片），不分頁
  if(isPl){
    const pb=document.createElement('button');
    pb.className='btn bp bw'; pb.style.margin='4px 12px 8px'; pb.style.width='calc(100% - 24px)';
    pb.textContent='▶ 全部播放'; pb.onclick=mediaListPlay;
    if(items.length) el.appendChild(pb);
    const au=items.filter(m=>m.type==='audio'), vi=items.filter(m=>m.type!=='audio');
    if(au.length){ const l=document.createElement('div'); l.className='media-audio-list'; au.forEach((m,i)=>l.appendChild(_mkAudioRow(m,i))); el.appendChild(l); }
    if(vi.length){ const g=document.createElement('div'); g.className='media-video-grid'; vi.forEach(m=>g.appendChild(_mkVideoCard(m))); el.appendChild(g); }
    if(!items.length) el.insertAdjacentHTML('beforeend','<div class="media-empty-sec">清單是空的：歌曲旁的 🎶、影片選單的「加到播放清單」可以加入</div>');
    setTimeout(()=>_fillMediaThumbs(el), 0);
    return;
  }

  // ── 分頁：每頁 10 筆 ──
  const totalPages = Math.max(1, Math.ceil(items.length / _M.EXPAND_PAGE));
  if(_M.expandPage >= totalPages) _M.expandPage = totalPages - 1;
  if(_M.expandPage < 0) _M.expandPage = 0;
  const pageStart = _M.expandPage * _M.EXPAND_PAGE;
  const pageItems = items.slice(pageStart, pageStart + _M.EXPAND_PAGE);

  // 列表
  const list=document.createElement('div');
  list.id='expand-list';

  if(type==='audio'){
    list.className='media-audio-list';
    pageItems.forEach((m,i)=>{
      const row = _mkAudioRow(m,i);
      if(_M.bulkMode){
        const cb=document.createElement('input');
        cb.type='checkbox'; cb.id=`bulk-cb-${m.id}`;
        cb.className='media-bulk-cb';
        cb.checked=_M.bulkSelected.has(m.id);
        cb.onchange=()=>_toggleBulkSelect(m.id);
        row.insertBefore(cb, row.firstChild);
        // 批量模式：攔截整列點擊→切換勾選，並阻止內部 playAudio 觸發
        row.classList.add('bulk-selecting');
        row.addEventListener('click', (e)=>{
          // 點到 checkbox 本身則交給它的 onchange 處理，不重複切換
          if(e.target.tagName==='INPUT') return;
          e.preventDefault();
          e.stopPropagation();
          _toggleBulkSelect(m.id);
        }, true);  // capture：在內部 onclick 之前攔截
      }
      list.appendChild(row);
    });
  } else {
    list.className='media-video-grid';
    pageItems.forEach(m=>{
      const card=_mkVideoCard(m);
      if(_M.bulkMode){
        card.style.position='relative';
        const cb=document.createElement('input');
        cb.type='checkbox'; cb.id=`bulk-cb-${m.id}`;
        cb.className='media-bulk-cb-card';
        cb.checked=_M.bulkSelected.has(m.id);
        cb.onchange=e=>{e.stopPropagation();_toggleBulkSelect(m.id);};
        card.appendChild(cb);
        // 批量模式：攔截卡片點擊→切換勾選，並阻止內部 playVideo 觸發
        card.classList.add('bulk-selecting');
        card.addEventListener('click', (e)=>{
          if(e.target.tagName==='INPUT') return;
          e.preventDefault();
          e.stopPropagation();
          _toggleBulkSelect(m.id);
        }, true);
      }
      list.appendChild(card);
    });
  }
  el.appendChild(list);
  // 填充縮圖（音頻圓形/影片方形，按需讀取）
  setTimeout(()=>_fillMediaThumbs(list), 0);

  // ── 底部分頁列（多於一頁才顯示）──
  if(totalPages > 1){
    el.appendChild(_mkPagerBar(_M.expandPage, totalPages, 'expand'));
  }
  if(_M.bulkMode){
    const bar=document.createElement('div');
    bar.className='media-bulk-bar';
    bar.innerHTML=`
      <button onclick="_toggleBulkMode()" class="media-bulk-cancel">取消</button>
      <button id="bulk-confirm-btn" onclick="_executeBulk()" class="media-bulk-confirm"
        style="background:${_M.expandMode==='fav'?'rgba(37,98,200,0.85)':'rgba(200,50,50,0.8)'}">
        ${_M.expandMode==='fav'?'移除收藏 (0)':'刪除 (0)'}
      </button>`;
    el.appendChild(bar);
  }
}

function _closeExpandMode(){
  document.getElementById('expand-back-btn')?.remove();
  document.getElementById('expand-bulk-btn')?.remove();
  // 還原新增按鈕（fav 模式可能被隱藏）
  const addBtn = document.querySelector('#media-hd-right .hd-btn.blue');
  if(addBtn) addBtn.style.display = '';
  const hdTitle = document.getElementById('media-hd-title');
  if(hdTitle) hdTitle.textContent = '影音庫';
  _M.expandMode = null;
  _M.bulkMode = false;
  _M.bulkSelected = new Set();
  _renderMediaPage();
}

// 批量模式切換
// ════════════════════════════════════════════════════════════
// 【影音庫：批量選取與刪除】
// ════════════════════════════════════════════════════════════
function _toggleBulkMode(){
  _M.bulkMode = !_M.bulkMode;
  _M.bulkSelected = new Set();
  // 重新渲染展開模式（加勾選框）
  const el = document.getElementById('media-list');
  if(el) _renderExpandMode(el);
  // 更新批量按鈕文字
  const bulkBtn = document.getElementById('expand-bulk-btn');
  if(bulkBtn) bulkBtn.style.color = _M.bulkMode ? 'rgba(255,255,255,0.5)' : '';
}

// 勾選切換
function _toggleBulkSelect(id){
  if(_M.bulkSelected.has(id)) _M.bulkSelected.delete(id);
  else _M.bulkSelected.add(id);
  const selected = _M.bulkSelected.has(id);
  // 更新勾選狀態 UI
  const cb = document.getElementById(`bulk-cb-${id}`);
  if(cb) cb.checked = selected;
  // 更新該列/卡片的選中高亮
  const row = document.getElementById(`arow-${id}`) || cb?.closest('.bulk-selecting');
  if(row) row.classList.toggle('bulk-selected', selected);
  // 更新確認按鈕
  const confirmBtn = document.getElementById('bulk-confirm-btn');
  if(confirmBtn) confirmBtn.textContent =
    _M.expandMode==='fav'
      ? `移除收藏 (${_M.bulkSelected.size})`
      : `刪除 (${_M.bulkSelected.size})`;
}

// 批量執行
async function _executeBulk(){
  if(!_M.bulkSelected.size){ toast('請先勾選項目'); return; }
  const ids = [..._M.bulkSelected];
  const isFav = _M.expandMode==='fav';
  if(isFav){
    // 批量移除收藏
    for(const id of ids){
      const m = await dg('leisuremedia', id);
      if(m){ m.favorite=false; await dp('leisuremedia', m); }
      const idx=_M.allMedia.findIndex(x=>x.id===id);
      if(idx>=0) _M.allMedia[idx].favorite=false;
    }
    toast(`已移除 ${ids.length} 項收藏`);
  } else {
    if(!await askConfirm('刪除影音', `確定刪除 ${ids.length} 項？此操作無法復原。`, '刪除')) return;
    for(const id of ids){
      await dd('leisuremedia', id);
      _M.allMedia = _M.allMedia.filter(x=>x.id!==id);
    }
    _mnDrop(ids);
    toast(`已刪除 ${ids.length} 項`);
  }
  _M.bulkMode=false; _M.bulkSelected=new Set();
  const el=document.getElementById('media-list');
  if(el) _renderExpandMode(el);
}



// 類別篩選（展開模式內）
function _setExpandCat(btn, cat){
  document.querySelectorAll('.mec-chip').forEach(c=>c.classList.remove('on'));
  btn.classList.add('on');
  const type=_M.expandMode;
  let items=[..._M.allMedia];
  if(type==='video') items=items.filter(m=>m.type==='video');
  else if(type==='yt') items=items.filter(m=>m.ytId);
  else items=items.filter(m=>m.type==='audio');
  if(cat) items=items.filter(m=>(m.category||'')===cat);
  items.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));

  const list=document.getElementById('expand-list');
  if(!list) return;
  list.innerHTML='';
  if(type==='audio'){
    items.forEach((m,i)=>list.appendChild(_mkAudioRow(m,i)));
  } else {
    items.forEach(m=>list.appendChild(_mkVideoCard(m)));
  }
  setTimeout(()=>_fillMediaThumbs(list), 0);
}

// _mkVideoSection 已整合至 _mkHScrollSection

// ════════════════════════════════════════════════════════════
// 【影音庫：展開列表卡片（影片/音頻列）】
// ════════════════════════════════════════════════════════════
function _mkVideoCard(m){
  const div=document.createElement('div');
  div.className='media-vcard';
  const dur=m.duration?_fmtDur(m.duration):'';
  div.innerHTML=`
    <div class="mvc-poster" data-mid="${m.id}" data-vthumb="1" onclick="playVideo(${m.id})">
      <div class="mvc-no-poster">🎬</div>
      ${dur?`<div class="mvc-dur-badge">${dur}</div>`:''}
      <div class="mvc-play-icon">▶</div>
      ${m.ytId?'<div class="yt-badge">▶ YouTube</div>':''}
    </div>
    <div class="mvc-meta-row">
      <div class="mvc-title-txt" onclick="playVideo(${m.id})">${esc(m.title||'未命名')}</div>
      <button class="mv-fav-btn${m.favorite?' on':''}"
        onclick="toggleMediaFav(${m.id},this)">${m.favorite?'★':'☆'}</button>
    </div>
    <div class="mvc-cat">${esc(m.category||'')}${m.ytId&&m.lastPos>5?(m.category?' · ':'')+'看到 '+_fmtDur(m.lastPos):''} <button class="yt-edit-mini" onclick="event.stopPropagation();editMediaInfo(${m.id})" aria-label="編輯名稱、分類">✎</button><button class="yt-edit-mini" onclick="event.stopPropagation();mediaAddToList(${m.id})" aria-label="加到播放清單">🎶</button></div>`;
  return div;
}

// ════════════════════════════════════════════════════════════
// 音頻黑膠列表區塊
// ════════════════════════════════════════════════════════════
// _mkAudioSection 已整合至 _mkHScrollSection

function _mkAudioRow(m,i){
  const div=document.createElement('div');
  div.className='media-arow';
  div.id=`arow-${m.id}`;
  const dur=m.duration?_fmtDur(m.duration):'';
  const isPlaying=_M.nowId===m.id && _audioEl && !_audioEl.paused;
  div.innerHTML=`
    <div class="mar-vinyl${isPlaying?' spinning':''}" data-mid="${m.id}" data-athumb="1" onclick="playAudio(${m.id})">
      <div class="mar-vinyl-inner"></div>
    </div>
    <div class="mar-info" onclick="playAudio(${m.id})">
      <div class="mar-title${isPlaying?' playing':''}">${esc(m.title||'未命名')}</div>
      <div class="mar-meta">${m.ytId?'▶ YouTube · ':''}${esc(m.category||'')}${dur?' · '+dur:''}${m.lastPos>5&&m.ytId?' · 看到 '+_fmtDur(m.lastPos):''}</div>
    </div>
    <div class="mar-actions">
      ${dur?`<span class="mar-dur">${dur}</span>`:''}
      <button class="mv-fav-btn${m.favorite?' on':''}"
        onclick="toggleMediaFav(${m.id},this)">${m.favorite?'★':'☆'}</button>
      <button class="mar-more" onclick="mediaAddToList(${m.id})" title="加到播放清單" aria-label="加到播放清單">🎶</button>
      <button class="mar-more" onclick="${m.ytId?`ytEditItem(${m.id})`:`openMediaDetail(${m.id})`}">⋯</button>
    </div>`;
  return div;
}

// ════════════════════════════════════════════════════════════
// 音頻播放器（黑膠模式）
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【音頻播放器（黑膠唱片）】
// ════════════════════════════════════════════════════════════
async function playAudio(id){
  let meta=_M.allMedia.find(m=>m.id===id);
  if(!meta) return;

  // 建立播放列表（同頁面所有音頻，按顯示順序）
  const audioList=(_mlItems() || _filteredMedia()).filter(m=>m.type==='audio');   // v4.89 從清單播：照清單順序
  _M.playlist=audioList;
  _M.playIdx =audioList.findIndex(m=>m.id===id);
  _M.nowId   =id;
  _M.nowType ='audio';

  // 讀取 Blob
  const full=await dg('leisuremedia',id);
  if(full?.ytId){ ytPlayItem(full); return; }   // v4.53 YouTube 項目：用官方播放器播（youtube.js）
  if(full?.blob && !await _blobOk(full.blob)){ _blobBad(id); return; }
  if(!full?.blob){
    // 無附加檔案：如果是自動播放（播放列表）就跳下一首，手動點擊才開詳情
    if(_M.playlist.length > 1){
      _vpNext();
    } else {
      openMediaDetail(id);
      toast('此音頻無附加檔案，可在詳情中刪除');
    }
    return;
  }

  // v4.78 App 版：原生播放器（_MN）。原生端自己換到這首（_MN.adopt）：只換畫面，不重播
  const native = !!_mnP();
  const adopt = native && _MN.on && _MN.adopt === id;
  _MN.adopt = null;
  // 停掉舊播放器
  if(!adopt && _audioEl){_audioEl.pause();_audioEl.src='';}
  _clearVinyl();
  if(native){
    _MN.on = true;
    if(!adopt){ _MN.gen++; _MN.pending = { full, start:0 }; }   // _showVinylPlayer 設好起點、按下播放才真的開
    _MN.noSeek = adopt;
  }

  const url=native ? '' : URL.createObjectURL(full.blob);

  // 顯示黑膠播放器
  // thumbnail 可能是 Blob（新）或 base64 字串（舊），統一轉為可顯示的 URL
  if(full.thumbnail instanceof Blob){
    meta = {...meta, thumbnail: URL.createObjectURL(full.thumbnail)};
    meta._thumbIsBlob = true;  // 標記需要 revoke
  } else if(full.thumbnail){
    meta = {...meta, thumbnail: full.thumbnail};
  }
  _showVinylPlayer(meta, url, full);
  _MN.noSeek = false;
  if(adopt){ _setPlayIcon(_MN.playing); if(_MN.playing) _startVinylSpin(); else _stopVinylSpin(); }
  if(!native && full.ytSrc && typeof ytSbAttach==='function') ytSbAttach(_audioEl, full.ytSrc);   // v4.56 自動跳過業配（SponsorBlock）；App 版在原生端跳

  // 更新播放記錄
  full.lastPlay=Date.now();
  full.playCount=(full.playCount||0)+1;
  await dp('leisuremedia',full);
  const idx=_M.allMedia.findIndex(m=>m.id===id);
  if(idx>=0) _M.allMedia[idx].lastPlay=full.lastPlay;

  // 更新列表高亮
  _updateAudioRowHighlight(id);
  _showMiniBar(meta.title,'audio');
}

function _showVinylPlayer(meta, url, full){
  document.getElementById('vinyl-player-ov')?.remove();

  const ov=document.createElement('div');
  ov.id='vinyl-player-ov';
  ov.className='media-ov-fullplayer';

  const lastPos=full.lastPos||0;

  const isFav = meta.favorite || false;
  const ICO = {
    down:'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    list:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',
    more:'<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    lyr:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h10M4 11h10M4 16h6"/><circle cx="18" cy="16" r="2.5"/><path d="M20.5 16V5l-3 1"/></svg>',
  };
  ov.innerHTML=`
    <div class="vp-bg" id="vp-bg"></div>
    <!-- ── 頂部列（Spotify 式：收起｜正在播放・分類｜清單、更多）── -->
    <div class="vp-topbar">
      <button class="vp-back" onclick="closeVinylPlayer()" aria-label="收起">${ICO.down}</button>
      <div class="vp-top-mid">
        <div class="vp-mode-lbl">正在播放</div>
        <div class="vp-top-sub">${esc(meta.category||'影音庫')}・${_M.playlist.length>1 ? (_M.playIdx+1)+'／'+_M.playlist.length : '單曲'}</div>
      </div>
      <div style="display:flex;align-items:center;gap:4px">
        <button class="vp-more" onclick="openVpPlaylist()" title="播放列表" aria-label="播放列表">${ICO.list}</button>
        <button class="vp-more" onclick="_openAudioMenu(${meta.id})" aria-label="更多">${ICO.more}</button>
      </div>
    </div>

    <div class="vp-scroll" id="vp-scroll">
    <div class="vp-main">
    <!-- ── 唱片台：唱盤圖 + 唱針圖 + 封面裁圓 ── -->
    <div class="vp-vinyl-wrap" id="vp-vinyl-wrap">
      <img class="vp-tonearm-img" id="vp-tonearm-img" src="icons/tonearm.png" alt="">
      <div class="vp-plate">
       <div class="vp-disc" id="vp-record">
        <div class="vp-record-cover" id="vp-cover-ring" onclick="_openCoverCrop(${meta.id})">
          ${meta.thumbnail
            ? `<img id="vp-cover-img" src="${meta.thumbnail}"
                style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;
                transform:scale(var(--cover-scale,1)) translate(var(--cover-x,0),var(--cover-y,0))">`
            : `<div class="vp-cover-empty">＋封面</div>`}
        </div>
        <i class="vp-spindle"></i>
       </div>
       <i class="vp-sheen"></i>
      </div>
    </div>

    <!-- ── 曲目資訊列 ── -->
    <div class="vp-info">
      <div class="vp-info-text" style="flex:1;min-width:0">
        <div class="vp-title">${esc(meta.title||'未命名')}</div>
        <div class="vp-artist">${esc(full.ytChannel||meta.category||'Y.C. 影音庫')}</div>
      </div>
      <button class="vp-fav-btn${isFav?' on':''}" id="vp-fav-btn"
        onclick="_vpToggleFav(${meta.id},this)" style="flex-shrink:0;margin-right:4px">
        <svg width="24" height="24" viewBox="0 0 24 24"
          fill="${isFav?'#ec4899':'none'}"
          stroke="${isFav?'#ec4899':'rgba(255,255,255,0.55)'}" stroke-width="2">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/>
        </svg>
      </button>
    </div>

    <!-- ── 進度條 ── -->
    <div class="vp-progress-wrap">
      <input type="range" id="vp-seek" class="vp-seek"
        value="0" min="0" max="100" step="0.1"
        oninput="_vpSeek(this.value)" style="width:100%">
      <div class="vp-times"><span id="vp-cur">0:00</span><span id="vp-dur">0:00</span></div>
    </div>

    <!-- ── 控制列（Spotify 排法）：隨機｜⏮｜⏯｜⏭｜循環 ── -->
    <div class="vp-controls">
      <button id="vp-shuffle-btn" class="vpc-btn vpc-sm" onclick="_vpToggleShuffle(this)" style="color:rgba(255,255,255,0.35)" aria-label="隨機">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/></svg>
      </button>
      <button class="vpc-btn vpc-side" onclick="_vpPrev()" aria-label="上一首">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><polygon points="19 20 9 12 19 4 19 20"/><line x1="5" y1="19" x2="5" y2="5" stroke="currentColor" stroke-width="2"/></svg>
      </button>
      <button class="vpc-btn vpc-main" id="vp-play-btn" onclick="_vpToggle()" aria-label="播放／暫停">
        <svg id="vp-play-icon" width="26" height="26" viewBox="0 0 24 24" fill="white"><polygon points="5 3 19 12 5 21 5 3"/></svg>
      </button>
      <button class="vpc-btn vpc-side" onclick="_vpNext()" aria-label="下一首">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19" stroke="currentColor" stroke-width="2"/></svg>
      </button>
      <button id="vp-loop-btn" class="vpc-btn vpc-sm" onclick="_vpToggleLoop(this)" style="color:rgba(255,255,255,0.35)" aria-label="循環">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
      </button>
    </div>

    <!-- ── 次要列：倍速｜定時｜歌詞｜清單 ── -->
    <div class="vp-sub">
      <button class="vp-chip vpt-speed-btn" onclick="_vpCycleSpeed(this)"><span style="color:rgba(255,255,255,0.6)">1.0×</span></button>
      <button class="vp-chip" onclick="_vpSleepTimer(this)" id="vp-sleep-btn" style="color:rgba(255,255,255,0.6)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <span id="vp-sleep-lbl">定時</span>
      </button>
      <button class="vp-chip" id="vp-lyr-chip" onclick="_vpLyrJump()">${ICO.lyr}<span>歌詞</span></button>
      <button class="vp-chip" onclick="openVpPlaylist()">${ICO.list}<span>清單</span></button>
    </div>

    <!-- 播放列表容器（在控制列下方展開）-->
    <div id="vp-playlist-wrap"
      style="overflow:hidden;flex-shrink:0;max-height:0;
             transition:max-height .3s cubic-bezier(.4,0,.2,1)"></div>
    </div>

    <!-- ── 往下滑：歌詞卡、接下來播放（Spotify 式）── -->
    <div class="vp-cards">
      <div class="vp-lyr-card" id="vp-lyr-card"></div>
      <div class="vp-next-card" id="vp-next-card"></div>
    </div>
    </div>

    <audio id="vp-audio" src="${url}" style="display:none"></audio>`;

  document.body.appendChild(ov);

  _audioEl = _MN.on ? (_MN.shim = _mnShim()) : document.getElementById('vp-audio');
  if(lastPos>3) _audioEl.currentTime=lastPos;
  ov._urls=[];
  _vpLyrInit(full);
  _vpNextRender(ov);
  _vpTint(meta.thumbnail);

  // 事件綁定
  _audioEl.ontimeupdate=_vpTimeUpdate;
  _audioEl.onloadedmetadata=()=>{
    document.getElementById('vp-dur').textContent=_fmtDurSec(_audioEl.duration);
    document.getElementById('vp-seek').max=_audioEl.duration;
    // 更新 MediaSession duration
    if('mediaSession' in navigator && _audioEl.duration){
      try{ navigator.mediaSession.setPositionState({duration:_audioEl.duration,position:_audioEl.currentTime||0}); }catch(_){}
    }
  };
  _audioEl.onended=()=>{
    // 播放列表只有1首時，停在最後不跳 miniBar
    if(_M.playlist.length>1){
      _vpNext();
    } else {
      _setPlayIcon(false);
      _stopVinylSpin();
    }
  };
  if(_MN.on && !_MN.pending){   // 原生端換首：已經在播，不用再按播放
    if(_MN.dur){ _MN.metaSent = true; _audioEl.onloadedmetadata(); }
    return;
  }
  _audioEl.play().then(()=>{
    _setPlayIcon(true);
    _startVinylSpin();
    if(!_MN.on) _setupMediaSession(meta);   // App 版的通知列由原生端顯示
  }).catch(()=>{});
}

// MediaSession API：通知列 / 鎖屏 控制
function _setupMediaSession(meta){
  if(!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title:  meta.title  || '未命名',
    artist: meta.category || 'Y.C. 影音庫',
    album:  'Y.C. All-in-one',
    artwork: meta.thumbnail ? [{src:meta.thumbnail,sizes:'192x192',type:'image/jpeg'}] : [],
  });
  navigator.mediaSession.setActionHandler('play',         ()=>{ if(_audioEl){_audioEl.play();_startVinylSpin();document.getElementById('vp-play-btn').textContent='⏸';} });
  navigator.mediaSession.setActionHandler('pause',        ()=>{ if(_audioEl){_audioEl.pause();_stopVinylSpin();document.getElementById('vp-play-btn').textContent='▶';} });
  navigator.mediaSession.setActionHandler('previoustrack',()=>_vpPrev());
  navigator.mediaSession.setActionHandler('nexttrack',    ()=>_vpNext());
  navigator.mediaSession.setActionHandler('seekto', e=>{ if(_audioEl && e.seekTime!=null) _audioEl.currentTime=e.seekTime; });
}

// 音頻三點選單（詳細資料 + 刪除）
function _openAudioMenu(id){
  document.getElementById('audio-menu-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'audio-menu-sheet';
  sheet.className = 'media-ov-sheet z700';
  sheet.onclick = e=>{ if(e.target===sheet) sheet.remove(); };
  dg('leisuremedia', id).then(m=>{
    if(!m) return;
    sheet.innerHTML = `
      <div style="width:100%;max-width:520px;margin:0 auto;
        background:#1a1a22;border-radius:20px 20px 0 0;padding:8px 0 32px">
        <div style="width:36px;height:4px;background:rgba(255,255,255,0.15);
          border-radius:2px;margin:10px auto 8px"></div>
        <div style="padding:10px 20px 14px;border-bottom:1px solid rgba(255,255,255,0.06)">
          <div style="font-size:15px;font-weight:700;color:#fff">${esc(m.title||'')}</div>
          <div style="font-size:11px;color:rgba(255,255,255,0.4);margin-top:3px">
            🎵 音頻 · ${m.category||'未分類'} · ${_fmtSize(m.fileSize||0)}
          </div>
        </div>
        <button onclick="document.getElementById('audio-menu-sheet').remove();editMediaInfo(${id})"
          style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
          color:#fff;font-size:14px;cursor:pointer;display:flex;align-items:center;gap:12px">
          <span>✏️</span>編輯名稱、分類
        </button>
        <button onclick="confirmDeleteMedia(${id});document.getElementById('audio-menu-sheet').remove()"
          style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
          color:#ff453a;font-size:14px;cursor:pointer;display:flex;align-items:center;gap:12px">
          <span>🗑</span>刪除
        </button>
        <button onclick="document.getElementById('audio-menu-sheet').remove()"
          style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
          color:rgba(255,255,255,0.5);font-size:14px;cursor:pointer">
          取消
        </button>
      </div>`;
    document.body.appendChild(sheet);
  });
}

// 封面裁剪（點擊封面區域開啟）
function _openCoverCrop(mediaId){
  // 如果已有縮圖，允許重新上傳封面
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async e => {
    const file = e.target.files[0]; if(!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      _showCoverCropUI(ev.target.result, mediaId);
    };
    reader.readAsDataURL(file);
  };
  inp.click();
}

function _showCoverCropUI(dataUrl, mediaId){
  const existing = document.getElementById('cover-crop-ui');
  if(existing) existing.remove();

  const ui = document.createElement('div');
  ui.id = 'cover-crop-ui';
  ui.className = 'media-ov-zoom';

  let scale = 1, tx = 0, ty = 0;

  ui.innerHTML = `
    <div style="font-size:14px;font-weight:700;color:#fff;margin-bottom:4px">調整封面位置</div>
    <div style="position:relative;width:220px;height:220px;border-radius:50%;
      overflow:hidden;border:2px solid rgba(255,255,255,0.3);flex-shrink:0">
      <img id="crop-preview" src="${dataUrl}"
        style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%)
          scale(${scale}) translate(${tx}px,${ty}px);
          width:100%;height:100%;object-fit:cover;touch-action:none">
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;width:240px">
      <div style="display:flex;align-items:center;gap:10px">
        <span style="font-size:11px;color:rgba(255,255,255,0.5);width:30px">縮放</span>
        <input type="range" id="crop-scale" min="0.5" max="3" step="0.05" value="1"
          style="flex:1;accent-color:#a855f7" oninput="_cropUpdate()">
      </div>
      <div style="display:flex;align-items:center;gap:10px">
        <span style="font-size:11px;color:rgba(255,255,255,0.5);width:30px">左右</span>
        <input type="range" id="crop-x" min="-100" max="100" step="1" value="0"
          style="flex:1;accent-color:#a855f7" oninput="_cropUpdate()">
      </div>
      <div style="display:flex;align-items:center;gap:10px">
        <span style="font-size:11px;color:rgba(255,255,255,0.5);width:30px">上下</span>
        <input type="range" id="crop-y" min="-100" max="100" step="1" value="0"
          style="flex:1;accent-color:#a855f7" oninput="_cropUpdate()">
      </div>
    </div>
    <div style="display:flex;gap:10px">
      <button onclick="document.getElementById('cover-crop-ui').remove()"
        style="padding:10px 24px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);
        color:#fff;border-radius:24px;font-size:13px;cursor:pointer">取消</button>
      <button onclick="_applyCoverCrop(${mediaId},'${dataUrl}')"
        style="padding:10px 28px;background:#a855f7;border:none;
        color:#fff;border-radius:24px;font-size:13px;font-weight:700;cursor:pointer">確定</button>
    </div>`;
  document.body.appendChild(ui);
}

function _cropUpdate(){
  const s = parseFloat(document.getElementById('crop-scale')?.value||1);
  const x = parseFloat(document.getElementById('crop-x')?.value||0);
  const y = parseFloat(document.getElementById('crop-y')?.value||0);
  const img = document.getElementById('crop-preview');
  if(img) img.style.transform =
    `translate(-50%,-50%) scale(${s}) translate(${x}px,${y}px)`;
}

async function _applyCoverCrop(mediaId, dataUrl){
  // 用 Canvas 裁出圓形封面縮圖
  const s = parseFloat(document.getElementById('crop-scale')?.value||1);
  const x = parseFloat(document.getElementById('crop-x')?.value||0);
  const y = parseFloat(document.getElementById('crop-y')?.value||0);

  const SIZE = 240; // 輸出尺寸（詳情頁顯示 120px 的 2x，清晰又省空間）
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');

  const img = new Image(); img.src = dataUrl;
  await new Promise(r=>{ img.onload=r; });

  // 裁剪：畫圓形遮罩
  ctx.beginPath();
  ctx.arc(SIZE/2, SIZE/2, SIZE/2, 0, Math.PI*2);
  ctx.clip();

  const drawW = img.width * s;
  const drawH = img.height * s;
  const drawX = (SIZE - drawW)/2 + x * s;
  const drawY = (SIZE - drawH)/2 + y * s;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  // 裁剪後改存 Blob（比 base64 少 33%）
  const thumb = await new Promise(res=>canvas.toBlob(b=>res(b),'image/jpeg',0.88));

  // 存回 DB
  try{
    const m = await dg('leisuremedia', mediaId);
    if(m){ m.thumbnail = thumb; await dp('leisuremedia', m);
      // 更新播放器封面（Blob 需要 createObjectURL）
      const coverEl = document.getElementById('vp-cover-img');
      if(coverEl){
        const url = (thumb instanceof Blob) ? URL.createObjectURL(thumb) : thumb;
        coverEl.onload = ()=>{ if(thumb instanceof Blob) URL.revokeObjectURL(url); };
        coverEl.src = url;
      }
      // 更新列表縮圖
      const idx = _M.allMedia.findIndex(x=>x.id===mediaId);
      if(idx>=0) _M.allMedia[idx].thumbnail = thumb;
    }
    toast('封面已更新');
  }catch(e){ logError('_applyCoverCrop',e); }
  document.getElementById('cover-crop-ui')?.remove();
}

// 收藏切換（黑膠播放器內）
async function _vpToggleFav(id, btn){
  try{
    const m = await dg('leisuremedia', id); if(!m) return;
    m.favorite = !m.favorite;
    await dp('leisuremedia', m);
    btn.className = m.favorite ? 'vp-fav-btn on' : 'vp-fav-btn';
    btn.textContent = m.favorite ? '♥' : '♡';
    const idx = _M.allMedia.findIndex(x=>x.id===id);
    if(idx>=0) _M.allMedia[idx].favorite = m.favorite;
  }catch(e){ logError('_vpToggleFav',e); }
}

// 黑膠旋轉
function _startVinylSpin(){
  document.getElementById('vp-record')?.classList.add('spinning');
  document.getElementById('vp-vinyl-wrap')?.classList.add('playing');   // 唱針放到唱片上
}
function _stopVinylSpin(){
  document.getElementById('vp-record')?.classList.remove('spinning');
  document.getElementById('vp-vinyl-wrap')?.classList.remove('playing');
}
function _clearVinyl(){
  _stopVinylSpin();
  if(_sleepTimer){clearTimeout(_sleepTimer);_sleepTimer=null;}
}

function closeVinylPlayer(){
  const ov=document.getElementById('vinyl-player-ov');
  if(!ov) return;
  // revoke 黑膠封面 blob URL（避免記憶體洩漏）
  const coverImg = document.getElementById('vp-cover-img');
  if(coverImg?.src?.startsWith('blob:')) URL.revokeObjectURL(coverImg.src);
  // 儲存播放位置
  if(_audioEl && _M.nowId){
    const pos=Math.floor(_audioEl.currentTime);
    dg('leisuremedia',_M.nowId).then(m=>{
      if(m){m.lastPos=pos;dp('leisuremedia',m);}
    }).catch(()=>{});
    _audioEl.pause();
    if(_audioEl.src) URL.revokeObjectURL(_audioEl.src);
  }
  _mnStop();
  _clearVinyl();
  (ov._urls||[]).forEach(u=>URL.revokeObjectURL(u));
  _VPL.cues=[]; _VPL.on=-1;
  ov.remove();
  _updateMiniBar();
}

// 進度相關
function _vpTimeUpdate(){
  if(!_audioEl) return;
  const cur=_audioEl.currentTime;
  const dur=_audioEl.duration||1;
  const seek=document.getElementById('vp-seek');
  if(seek && !seek.matches(':active')){
    seek.value=cur;
    // 更新已播放填色
    const pct=Math.round(cur/dur*1000)/10;
    seek.style.setProperty('--seek-pct', pct+'%');
  }
  const curEl=document.getElementById('vp-cur');
  if(curEl) curEl.textContent=_fmtDurSec(cur);
  _vpLyrTick(cur);
}
function _vpSeek(val){
  if(!_audioEl) return;
  _audioEl.currentTime=parseFloat(val);
  const pct=Math.round(parseFloat(val)/(_audioEl.duration||1)*1000)/10;
  const seek=document.getElementById('vp-seek');
  if(seek) seek.style.setProperty('--seek-pct', pct+'%');
}
function _vpToggle(){
  if(!_audioEl) return;
  if(_audioEl.paused){
    _audioEl.play();
    _setPlayIcon(true);
    _startVinylSpin();
  } else {
    _audioEl.pause();
    _setPlayIcon(false);
    _stopVinylSpin();
  }
}

function _setPlayIcon(playing){
  const icon = document.getElementById('vp-play-icon');
  if(!icon) return;
  if(playing){
    // 暫停圖示
    icon.innerHTML = '<rect x="6" y="4" width="4" height="16" fill="white"/><rect x="14" y="4" width="4" height="16" fill="white"/>';
  } else {
    // 播放圖示
    icon.innerHTML = '<polygon points="5 3 19 12 5 21 5 3" fill="white"/>';
  }
}
function _vpPrev(){
  if(_MN.on && !_M.shuffleMode && _MN.idx > 0){ _mnP().jump({ index:_MN.idx - 1, start:0 }); return; }
  if(_M.playlist.length<2) return;
  if(_M.shuffleMode){
    let prev;
    do { prev=Math.floor(Math.random()*_M.playlist.length); }
    while(_M.playlist.length>1 && prev===_M.playIdx);
    _M.playIdx=prev;
  } else {
    _M.playIdx=(_M.playIdx-1+_M.playlist.length)%_M.playlist.length;
  }
  playAudio(_M.playlist[_M.playIdx].id);
}
function _vpNext(){
  if(_MN.on && !_M.loopMode && _MN.idx < _MN.items.length - 1){ _mnP().control({ cmd:'next' }); return; }
  if(!_M.playlist.length) return;
  if(_M.playlist.length===1){ 
    // 只有一首：循環模式重播，否則停止
    if(_M.loopMode && _audioEl){ _audioEl.currentTime=0; _audioEl.play(); }
    return; 
  }
  if(_M.loopMode){
    // 單曲循環
    if(_audioEl){ _audioEl.currentTime=0; _audioEl.play(); }
    return;
  }
  if(_M.shuffleMode){
    // 隨機
    let next;
    do { next=Math.floor(Math.random()*_M.playlist.length); }
    while(_M.playlist.length>1 && next===_M.playIdx);
    _M.playIdx=next;
  } else {
    _M.playIdx=(_M.playIdx+1)%_M.playlist.length;
  }
  playAudio(_M.playlist[_M.playIdx].id);
}
// 循環模式切換
function _vpToggleLoop(btn){
  _M.loopMode = !_M.loopMode;
  if(_M.loopMode) _M.shuffleMode = false; // 互斥
  if(_MN.on) _mnP().control({ cmd:'loop', loop:_M.loopMode });
  btn.style.color = _M.loopMode ? '#fff' : 'rgba(255,255,255,0.35)';
  // 同步隨機按鈕
  const sh = document.getElementById('vp-shuffle-btn');
  if(sh) sh.style.color = 'rgba(255,255,255,0.35)';
}
// 隨機模式切換
function _vpToggleShuffle(btn){
  _M.shuffleMode = !_M.shuffleMode;
  if(_M.shuffleMode) _M.loopMode = false;
  if(_MN.on && _MN.items[_MN.idx]){   // 原生端的待播清單照新的順序重排
    const P = _mnP(), cur = _MN.items[_MN.idx], gen = ++_MN.gen;
    _MN.items = [cur]; _MN.idx = 0;
    P.control({ cmd:'loop', loop:false });
    P.setQueue({ items:_MN.items, index:0 }).then(() => _mnFill(gen, +cur.mid)).catch(() => {});
  }
  btn.style.color = _M.shuffleMode ? '#fff' : 'rgba(255,255,255,0.35)';
  const lp = document.getElementById('vp-loop-btn');
  if(lp) lp.style.color = 'rgba(255,255,255,0.35)';
}

function _vpCycleSpeed(btn){
  if(!_audioEl) return;
  const speeds=[0.75,1,1.25,1.5,2];
  const cur=_audioEl.playbackRate;
  const nxt=speeds[(speeds.indexOf(cur)+1)%speeds.length];
  _audioEl.playbackRate=nxt;
  const sp = btn.querySelector('span') || btn;
  sp.textContent = nxt+'×';
  sp.style.color = nxt!==1 ? '#ffffff' : 'rgba(255,255,255,0.6)';
}
function _vpSleepTimer(btn){
  const opts=[15,30,60,0];
  const cur=parseInt(btn.dataset.min||'0');
  const nxt=opts[(opts.indexOf(cur)+1)%opts.length];
  btn.dataset.min=nxt;
  if(_sleepTimer){clearTimeout(_sleepTimer);_sleepTimer=null;}
  const lbl = document.getElementById('vp-sleep-lbl');
  if(_MN.on){   // App 版在原生端計時（關螢幕也準）
    _mnP().control({ cmd:'sleep', ms:nxt * 60000 });
    if(lbl) lbl.textContent = nxt > 0 ? nxt + '分' : '定時';
    btn.style.color = nxt > 0 ? '#fff' : 'rgba(255,255,255,0.35)';
    return;
  }
  if(nxt>0){
    if(lbl){ lbl.textContent=nxt+'分'; }
    btn.style.color='#fff';
    _sleepTimer=setTimeout(()=>{
      if(_audioEl) _audioEl.pause();
      _stopVinylSpin();
      _setPlayIcon(false);
      if(lbl) lbl.textContent='定時';
      btn.style.color='rgba(255,255,255,0.35)';
      btn.dataset.min='0';
    },nxt*60000);
  } else {
    if(lbl) lbl.textContent='定時';
    btn.style.color='rgba(255,255,255,0.35)';
  }
}

// 播放列表彈窗
// ════════════════════════════════════════════════════════════
// 【音頻播放器：播放清單面板】
// ════════════════════════════════════════════════════════════
function openVpPlaylist(){
  const wrap = document.getElementById('vp-playlist-wrap');
  if(!wrap) return;
  const isOpen = wrap.style.maxHeight !== '0px' && wrap.style.maxHeight !== '';
  if(isOpen){ wrap.style.maxHeight='0'; setTimeout(()=>{ wrap.innerHTML=''; },300); return; }

  // 橫向捲動卡片列表（唱盤縮圖 + 名稱）
  const panel = document.createElement('div');
  panel.id = 'vp-playlist-panel';
  panel.className = 'vp-pl-panel';

  // 標題列
  const titleBar = document.createElement('div');
  titleBar.className = 'vp-pl-titlebar';
  const _listCategory = _M.playlist[0]?.category || '';
  titleBar.innerHTML = `
    <div class="vp-pl-title">
      ${_listCategory ? esc(_listCategory) : '播放清單'}
    </div>
    <div class="vp-pl-count">
      共 ${_M.playlist.length} 首
    </div>`;
  panel.appendChild(titleBar);

  // 橫向捲動列
  const row = document.createElement('div');
  row.className = 'vp-pl-row';

  _M.playlist.forEach((m, i)=>{
    const isActive = (i === _M.playIdx);
    const card = document.createElement('div');
    card.className = 'vp-pl-card'+(isActive?' active':'');
    card.onclick = ()=>playAudio(m.id);

    // 唱盤縮圖（小圓形）
    const thumb = document.createElement('div');
    thumb.dataset.pthumb = '1';  // 供非同步 thumbnail 填充識別
    thumb.className = 'vp-pl-thumb'+(isActive?' active':'');
    if(m.thumbnail){
      const img = document.createElement('img');
      img.src = m.thumbnail;
      img.className = 'media-thumb-img audio';
      thumb.appendChild(img);
    } else {
      // 無封面：顯示黑膠紋路圖案
      const inner = document.createElement('div');
      inner.className = 'vp-pl-vinyl';
      thumb.appendChild(inner);
    }
    // 正在播放指示
    if(isActive){
      const dot = document.createElement('div');
      dot.className = 'vp-pl-dot';
      thumb.appendChild(dot);
    }

    // 名稱
    const name = document.createElement('div');
    name.className = 'vp-pl-name'+(isActive?' active':'');
    name.textContent = m.title||'未命名';

    card.appendChild(thumb);
    card.appendChild(name);
    row.appendChild(card);
  });

  panel.appendChild(row);
  wrap.innerHTML = '';
  wrap.appendChild(panel);
  wrap.style.maxHeight = '200px';

  // 非同步填充播放清單的 thumbnail（_M.playlist 沒有 thumbnail 欄位，需按需讀取）
  _M.playlist.forEach((m, i)=>{
    _getMediaThumb(m.id).then(raw=>{
      if(!raw) return;
      const card = row.children[i];
      if(!card) return;
      const thumbDiv = card.querySelector('[data-pthumb]');
      if(!thumbDiv) return;
      const src = (raw instanceof Blob) ? URL.createObjectURL(raw) : raw;
      const img = document.createElement('img');
      img.className = 'media-thumb-img audio';
      if(raw instanceof Blob){ img.onload = ()=> URL.revokeObjectURL(src); }
      img.src = src;
      thumbDiv.innerHTML = '';
      thumbDiv.appendChild(img);
    }).catch(()=>{});
  });

  // 捲動到當前播放項目
  setTimeout(()=>{
    const cards = row.children;
    if(cards[_M.playIdx]){
      cards[_M.playIdx].scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'});
    }
  },50);
}

// ════════════════════════════════════════════════════════════
// 影片播放器
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【影片播放器】
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【v4.79 影片播放器】自己做的控制列（原本是瀏覽器內建的陽春控制列）
//   畫面：上面是影片，下面是名稱、收藏／編輯、「接著看」清單；按 ⛶ 或手機轉橫向＝全螢幕
//   操作：點一下顯示／收起控制列（播放中 3 秒自動收）；左右兩側點兩下倒退／快轉 10 秒（連點再加）；
//         長按畫面 2 倍速（放開恢復）；進度條可拖曳；速度、字幕、循環、子母畫面；
//         播完自動接下一部（同分類優先，可關）；看到哪裡會記住（最後 5 秒內關掉下次從頭）
// ════════════════════════════════════════════════════════════
const _VV = { id:0, el:null, url:'', hideT:0, tapT:0, lastTap:0, lastX:0, combo:0, fxT:0, holdT:0, holding:false,
  saved:0, fs:false, rates:[0.75, 1, 1.25, 1.5, 1.75, 2], rate:1, auto:true, next:[], endT:0, cc:-1, drag:false };
try{ _VV.auto = localStorage.getItem('vv_auto') !== '0'; }catch(_){}
const _VVI = {
  play:'<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6L19 12z" fill="currentColor"/></svg>',
  pause:'<svg viewBox="0 0 24 24"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z" fill="currentColor"/></svg>',
  replay:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  back:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5"/><text x="12.2" y="15.6" font-size="7.2" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">10</text></svg>',
  fwd:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5"/><path d="M20 4v4.5h-4.5"/><text x="11.8" y="15.6" font-size="7.2" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">10</text></svg>',
  down:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  more:'<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="19" r="1.9" fill="currentColor"/></svg>',
  fs:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  fsx:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  cc:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10.5 10.2a2.4 2.4 0 1 0 0 3.6M17 10.2a2.4 2.4 0 1 0 0 3.6" stroke-linecap="round"/></svg>',
  loop:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
  pip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="12" y="12" width="7" height="5" rx="1" fill="currentColor" stroke="none"/></svg>',
  next:'<svg viewBox="0 0 24 24"><path d="M6 5.5v13L15 12zM16.5 5.5h2.5v13h-2.5z" fill="currentColor"/></svg>',
};
const _vvT = s => { s = Math.max(0, Math.floor(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? h + ':' + String(m).padStart(2, '0') + ':' + x : m + ':' + x; };
// 接著看：同分類的排前面，再來其他影片（都照影音庫的順序、從目前這部的下一部繞回來）
function _vvNextList(id){
  const all = (_M.allMedia || []).filter(m => m.type === 'video' && !m.ytId);
  const i = all.findIndex(m => m.id === id), cur = all[i];
  const order = i < 0 ? all : [...all.slice(i + 1), ...all.slice(0, i)];
  const cat = cur?.category || '';
  return [...order.filter(m => cat && m.category === cat), ...order.filter(m => !cat || m.category !== cat)];
}
// 關掉目前這部（存看到哪、釋放檔案）
async function _vvTeardown(keepFs){
  const v = _VV.el, id = _VV.id;
  clearTimeout(_VV.hideT); clearTimeout(_VV.tapT); clearTimeout(_VV.endT); clearTimeout(_VV.holdT); clearTimeout(_VV.fxT);
  _VV.el = null; _VV.id = 0;
  if(v){
    try{ v.pause(); }catch(_){}
    if(id) await _vvSavePos(id, v);
    if(_VV.url){ URL.revokeObjectURL(_VV.url); _VV.url = ''; }
    v.querySelectorAll('track').forEach(t => { try{ URL.revokeObjectURL(t.src); }catch(_){} });
    try{ if(document.pictureInPictureElement === v) await document.exitPictureInPicture(); }catch(_){}
  }
  const ov = document.getElementById('video-player-ov');
  if(ov){ if(ov._kd) document.removeEventListener('keydown', ov._kd, true); ov.remove(); }
  if(_VV.fs && !keepFs){   // 全螢幕中關掉：轉回直向（換下一部時保持全螢幕）
    _VV.fs = false;
    try{ const NP = window.Capacitor?.Plugins?.YcPlayer; if(window.Capacitor?.isNativePlatform?.() && NP?.setOrientation) NP.setOrientation({ mode:'auto' }).catch(()=>{}); else if(document.fullscreenElement) document.exitFullscreen?.().catch(()=>{}); }catch(_){}
  }
}
async function _vvSavePos(id, v){
  const d = v.duration, t = v.currentTime || 0;
  const pos = (d && d - t < 5) ? 0 : Math.floor(t);   // 最後 5 秒內＝看完了，下次從頭
  try{ const m = await dg('leisuremedia', id); if(m && m.lastPos !== pos){ m.lastPos = pos; await dp('leisuremedia', m); } }catch(_){}
  const x = (_M.allMedia || []).find(x => x.id === id); if(x) x.lastPos = pos;
}

async function playVideo(id){
  const full=await dg('leisuremedia',id);
  if(full?.ytId){ ytPlayItem(full); return; }   // v4.53 YouTube 項目：用官方播放器播（youtube.js）
  if(full?.blob && !await _blobOk(full.blob)){ _blobBad(id); return; }
  if(!full?.blob){
    openMediaDetail(id);
    toast('此影片無附加檔案，可在詳情中刪除');
    return;
  }
  const keepFs = _VV.fs;
  await _vvTeardown(keepFs);
  _VV.fs = false;
  try{ if(_audioEl && !_audioEl.paused) _audioEl.pause(); }catch(_){}   // 音樂在播：先暫停（同時只播一個）

  _M.nowId  =id;
  _M.nowType='video';

  const url = _VV.url = URL.createObjectURL(full.blob);
  const subs = full.subs || [];
  const ov=document.createElement('div');
  ov.id='video-player-ov';
  ov.className='media-ov-fullplayer video vv';
  ov.innerHTML=`
    <div class="vv-stage" id="vv-stage">
      <video id="video-el" playsinline preload="metadata" src="${url}"></video>
      <div class="vv-fx l" id="vv-fx-l"><i></i><span>10 秒</span></div>
      <div class="vv-fx r" id="vv-fx-r"><i></i><span>10 秒</span></div>
      <div class="vv-hold" id="vv-hold">2× <b>▸▸</b></div>
      <div class="vv-spin" id="vv-spin"></div>
      <div class="vv-ctl show" id="vv-ctl">
        <div class="vv-top">
          <button class="vv-ib" data-vv="close" aria-label="關閉">${_VVI.down}</button>
          <div class="vv-ttl">${esc(full.title||'影片')}</div>
          ${subs.length ? `<button class="vv-ib" data-vv="cc" id="vv-cc" aria-label="字幕">${_VVI.cc}</button>` : ''}
          <button class="vv-ib" data-vv="more" aria-label="更多">${_VVI.more}</button>
        </div>
        <div class="vv-mid">
          <button class="vv-ib md" data-vv="b10" aria-label="倒退 10 秒">${_VVI.back}</button>
          <button class="vv-ib big" data-vv="play" id="vv-play" aria-label="播放／暫停">${_VVI.play}</button>
          <button class="vv-ib md" data-vv="f10" aria-label="快轉 10 秒">${_VVI.fwd}</button>
        </div>
        <div class="vv-bot">
          <div class="vv-row">
            <span class="vv-time"><b id="vv-cur">0:00</b> / <span id="vv-dur">${full.duration ? _vvT(full.duration) : '--:--'}</span></span>
            <span class="vv-sp"></span>
            <button class="vv-tb" data-vv="rate" id="vv-rate" aria-label="播放速度">1×</button>
            <button class="vv-ib sm${_M.loopMode ? ' on' : ''}" data-vv="loop" id="vv-loop" aria-label="循環播放">${_VVI.loop}</button>
            ${document.pictureInPictureEnabled ? `<button class="vv-ib sm" data-vv="pip" aria-label="子母畫面">${_VVI.pip}</button>` : ''}
            <button class="vv-ib sm" data-vv="fs" id="vv-fsb" aria-label="全螢幕">${_VVI.fs}</button>
          </div>
          <div class="vv-bar" id="vv-bar"><div class="vv-track"><i class="vv-buf" id="vv-buf"></i><i class="vv-played" id="vv-played"></i></div><i class="vv-knob" id="vv-knob"></i><span class="vv-tip" id="vv-tip"></span></div>
        </div>
      </div>
      <div class="vv-end" id="vv-end" hidden></div>
    </div>
    <div class="vv-info">
      <div class="vv-h1">${esc(full.title||'未命名')}</div>
      <div class="vv-meta">${[full.category ? esc(full.category) : '', full.fileSize ? _fmtSize(full.fileSize) : '', '看過 ' + ((full.playCount || 0) + 1) + ' 次'].filter(Boolean).join(' · ')}</div>
      <div class="vv-acts">
        <button class="vv-chip${full.favorite ? ' on' : ''}" data-vv="fav" id="vv-fav">${full.favorite ? '♥ 已收藏' : '♡ 收藏'}</button>
        <button class="vv-chip" data-vv="edit">✏️ 編輯</button>
        <button class="vv-chip${_VV.auto ? ' on' : ''}" data-vv="auto" id="vv-auto">${_VVI.next} 自動播下一部</button>
        <button class="vv-chip" data-vv="del">🗑 刪除</button>
      </div>
      <div class="vv-lh">接著看</div>
      <div class="vv-list" id="vv-list"></div>
    </div>`;
  document.body.appendChild(ov);

  const v = _VV.el = document.getElementById('video-el');
  _VV.id = id; _VV.rate = 1; _VV.cc = -1; _VV.combo = 0; _VV.saved = Date.now();
  v.loop = !!_M.loopMode;
  // v4.55 從 YouTube 下載時一併存的字幕（第一個預設顯示）
  subs.forEach((sb,i)=>{ try{
    const tr=document.createElement('track');
    tr.kind='subtitles'; tr.label=sb.label||sb.lang||'字幕'; tr.srclang=String(sb.lang||'').split('-')[0]||'und';
    tr.src=URL.createObjectURL(new Blob([sb.vtt||''],{type:'text/vtt'}));
    if(i===0) tr.default=true;
    v.appendChild(tr);
  }catch(e){} });
  if(subs.length){ _VV.cc = 0; setTimeout(_vvCcSync, 0); }
  if(full.lastPos>3){ v.currentTime=full.lastPos; toast('從 ' + _vvT(full.lastPos) + ' 繼續播放'); }
  if(full.ytSrc && typeof ytSbAttach==='function') ytSbAttach(v, full.ytSrc);   // v4.56 自動跳過業配（SponsorBlock）
  _vvBind(ov, v);
  _vvRenderList(id);
  if(keepFs) _vvFull(true);
  v.play().catch(()=>{ _vvShow(true); });

  // 更新播放記錄
  full.lastPlay=Date.now();
  full.playCount=(full.playCount||0)+1;
  await dp('leisuremedia',full);

  _showMiniBar(full.title,'video');
}

function _vvRenderList(id){
  const box = document.getElementById('vv-list'); if(!box) return;
  _VV.next = _vvNextList(id);
  if(!_VV.next.length){ box.innerHTML = '<div class="vv-empty">影音庫裡沒有其他影片</div>'; return; }
  box.innerHTML = _VV.next.slice(0, 30).map(m => `
    <div class="vv-it" data-vvid="${m.id}">
      <div class="vv-th" data-mid="${m.id}" data-vthumb="1"><div class="mvc-no-poster">🎬</div>${m.duration ? `<span class="vv-thd">${_vvT(m.duration)}</span>` : ''}
        ${m.lastPos > 5 && m.duration ? `<span class="vv-thp" style="width:${Math.min(100, m.lastPos / m.duration * 100)}%"></span>` : ''}</div>
      <div class="vv-itx"><div class="vv-itt">${esc(m.title || '未命名')}</div><div class="vv-itc">${esc(m.category || '')}</div></div>
    </div>`).join('');
  _fillMediaThumbs(box);
}

function _vvShow(on){
  const c = document.getElementById('vv-ctl'); if(!c) return;
  c.classList.toggle('show', on);
  clearTimeout(_VV.hideT);
  if(on && _VV.el && !_VV.el.paused && !_VV.drag) _VV.hideT = setTimeout(() => _vvShow(false), 3000);
}
function _vvSeek(d){
  const v = _VV.el; if(!v) return;
  v.currentTime = Math.max(0, Math.min((v.duration || 1e9) - 0.2, v.currentTime + d));
}
function _vvFx(side, n){
  const fx = document.getElementById('vv-fx-' + side); if(!fx) return;
  fx.querySelector('span').textContent = n + ' 秒';
  fx.classList.remove('on'); void fx.offsetWidth; fx.classList.add('on');
  clearTimeout(_VV.fxT); _VV.fxT = setTimeout(() => { fx.classList.remove('on'); _VV.combo = 0; }, 650);
}
function _vvToggle(){
  const v = _VV.el; if(!v) return;
  if(v.paused || v.ended){ document.getElementById('vv-end').hidden = true; clearTimeout(_VV.endT); v.play().catch(()=>{}); }
  else v.pause();
}
function _vvCcSync(){
  const v = _VV.el; if(!v) return;
  [...v.textTracks].forEach((t, i) => { t.mode = i === _VV.cc ? 'showing' : 'disabled'; });
  const b = document.getElementById('vv-cc'); if(b) b.classList.toggle('on', _VV.cc >= 0);
}
function _vvFull(on){
  const ov = document.getElementById('video-player-ov'); if(!ov) return;
  if(on === undefined) on = !_VV.fs;
  _VV.fs = on;
  ov.classList.toggle('vv-fs', on);
  const b = document.getElementById('vv-fsb'); if(b) b.innerHTML = on ? _VVI.fsx : _VVI.fs;
  const NP = window.Capacitor?.Plugins?.YcPlayer;
  if(window.Capacitor?.isNativePlatform?.() && NP?.setOrientation){
    NP.setOrientation({ mode:on ? 'landscape' : 'auto' }).catch(()=>{});
  }else{
    try{
      if(on && !document.fullscreenElement) ov.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(()=>{})).catch(()=>{});
      else if(!on && document.fullscreenElement) document.exitFullscreen?.().catch(()=>{});
    }catch(_){}
  }
  _vvShow(true);
}
function _vvEnded(){
  const v = _VV.el; if(!v || v.loop) return;
  _vvShow(true);
  const nx = _VV.auto && _VV.next[0];
  const box = document.getElementById('vv-end'); if(!box) return;
  if(!nx){ document.getElementById('vv-play').innerHTML = _VVI.replay; return; }
  let n = 5;
  const draw = () => { box.innerHTML = `<div class="vv-endc"><div class="vv-endl">${n} 秒後播下一部</div><div class="vv-endt">${esc(nx.title || '未命名')}</div>
    <div class="vv-endb"><button class="vv-chip" data-vv="endno">取消</button><button class="vv-chip on" data-vv="endgo">現在播</button></div></div>`; };
  draw(); box.hidden = false;
  clearTimeout(_VV.endT);
  const tick = () => { if(!_VV.el || _VV.el !== v) return; if(--n <= 0){ playVideo(nx.id); return; } const l = box.querySelector('.vv-endl'); if(l) l.textContent = n + ' 秒後播下一部'; _VV.endT = setTimeout(tick, 1000); };
  _VV.endT = setTimeout(tick, 1000);
}
function _vvBind(ov, v){
  const $ = id => document.getElementById(id);
  const stage = $('vv-stage'), bar = $('vv-bar');
  const upd = () => {
    if(_VV.drag) return;
    const d = v.duration || 0, t = v.currentTime || 0;
    $('vv-cur').textContent = _vvT(t);
    if(d && isFinite(d)) $('vv-dur').textContent = _vvT(d);
    const p = d ? t / d * 100 : 0;
    $('vv-played').style.width = p + '%'; $('vv-knob').style.left = p + '%';
    try{ const b = v.buffered; if(b.length && d) $('vv-buf').style.width = (b.end(b.length - 1) / d * 100) + '%'; }catch(_){}
    if(!v.paused && Date.now() - _VV.saved > 10000){ _VV.saved = Date.now(); _vvSavePos(_VV.id, v); }
  };
  v.addEventListener('timeupdate', upd);
  v.addEventListener('loadedmetadata', upd);
  v.addEventListener('progress', upd);
  const endOff = () => { clearTimeout(_VV.endT); $('vv-end').hidden = true; };   // 倒數接下一部時又播放、拖進度：取消倒數
  v.addEventListener('play', () => { $('vv-play').innerHTML = _VVI.pause; endOff(); _vvShow(true); });
  v.addEventListener('seeking', () => { if(!v.ended) endOff(); });
  v.addEventListener('pause', () => { $('vv-play').innerHTML = _VVI.play; _vvShow(true); if(_VV.id) _vvSavePos(_VV.id, v); });
  v.addEventListener('waiting', () => $('vv-spin').classList.add('on'));
  ['playing', 'canplay', 'seeked'].forEach(n => v.addEventListener(n, () => $('vv-spin').classList.remove('on')));
  v.addEventListener('ended', _vvEnded);
  v.addEventListener('error', () => toast('這個影片檔無法播放（格式不支援或檔案損壞）'));

  // 按鈕
  ov.addEventListener('click', e => {
    const b = e.target.closest('[data-vv]');
    if(b){
      e.stopPropagation();
      const a = b.dataset.vv;
      if(a === 'close') closeVideoPlayer();
      else if(a === 'more') _openVideoMenu(_VV.id, b);
      else if(a === 'play') _vvToggle();
      else if(a === 'b10'){ _vvSeek(-10); _vvShow(true); }
      else if(a === 'f10'){ _vvSeek(10); _vvShow(true); }
      else if(a === 'rate'){
        const i = _VV.rates.indexOf(_VV.rate);
        _VV.rate = _VV.rates[(i + 1) % _VV.rates.length]; v.playbackRate = _VV.rate;
        b.textContent = _VV.rate + '×'; b.classList.toggle('on', _VV.rate !== 1); _vvShow(true);
      }
      else if(a === 'loop'){ _M.loopMode = v.loop = !v.loop; if(v.loop) _M.shuffleMode = false; b.classList.toggle('on', v.loop); toast(v.loop ? '循環播放這部' : '關閉循環'); _vvShow(true); }
      else if(a === 'cc'){
        const n = v.textTracks.length; _VV.cc = _VV.cc + 1 >= n ? -1 : _VV.cc + 1; _vvCcSync();
        toast(_VV.cc < 0 ? '關閉字幕' : '字幕：' + (v.textTracks[_VV.cc].label || '字幕')); _vvShow(true);
      }
      else if(a === 'pip'){ v.requestPictureInPicture?.().catch(e2 => toast('無法開子母畫面：' + e2.message)); }
      else if(a === 'fs') _vvFull();
      else if(a === 'fav') _vvFav(b);
      else if(a === 'edit') editMediaInfo(_VV.id);
      else if(a === 'del') confirmDeleteMedia(_VV.id);
      else if(a === 'auto'){
        _VV.auto = !_VV.auto; try{ localStorage.setItem('vv_auto', _VV.auto ? '1' : '0'); }catch(_){}
        b.classList.toggle('on', _VV.auto); toast(_VV.auto ? '播完自動播下一部' : '播完就停');
      }
      else if(a === 'endno'){ clearTimeout(_VV.endT); $('vv-end').hidden = true; $('vv-play').innerHTML = _VVI.replay; }
      else if(a === 'endgo'){ clearTimeout(_VV.endT); _VV.next[0] && playVideo(_VV.next[0].id); }
      return;
    }
    const it = e.target.closest('[data-vvid]');
    if(it) playVideo(+it.dataset.vvid);
  });

  // 畫面：點一下顯示／收起；左右點兩下倒退／快轉（連點再加 10 秒）；長按 2 倍速
  const onCtl = t => t.closest('button, .vv-bar, .vv-end');
  stage.addEventListener('pointerdown', e => {
    if(onCtl(e.target)) return;
    clearTimeout(_VV.holdT);
    _VV.holdT = setTimeout(() => {
      if(!_VV.el || v.paused) return;
      _VV.holding = true; v.playbackRate = 2; $('vv-hold').classList.add('on'); _vvShow(false);
      try{ navigator.vibrate?.(12); }catch(_){}
    }, 500);
  });
  const endHold = () => {
    clearTimeout(_VV.holdT);
    if(_VV.holding){ _VV.holding = false; v.playbackRate = _VV.rate; $('vv-hold').classList.remove('on'); return true; }
    return false;
  };
  ['pointercancel', 'pointerleave'].forEach(n => stage.addEventListener(n, endHold));
  stage.addEventListener('contextmenu', e => e.preventDefault());
  stage.addEventListener('pointerup', e => {
    if(endHold() || onCtl(e.target)) return;
    const r = stage.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
    const side = x < 0.35 ? 'l' : x > 0.65 ? 'r' : '';
    const now = Date.now(), dbl = now - _VV.lastTap < 320 && Math.abs(e.clientX - _VV.lastX) < 80;
    // 剛快轉過、還在連點：每點一下再加 10 秒
    if(side && _VV.combo && now - _VV.lastTap < 650){
      _VV.lastTap = now; _VV.combo += 10; _vvSeek(side === 'l' ? -10 : 10); _vvFx(side, _VV.combo); return;
    }
    if(dbl){
      clearTimeout(_VV.tapT); _VV.lastTap = 0;
      if(side){ _VV.combo = 10; _VV.lastTap = now; _vvSeek(side === 'l' ? -10 : 10); _vvFx(side, 10); _vvShow(false); }
      else _vvFull();
      return;
    }
    _VV.lastTap = now; _VV.lastX = e.clientX;
    clearTimeout(_VV.tapT);
    _VV.tapT = setTimeout(() => { const c = $('vv-ctl'); _vvShow(!c.classList.contains('show')); }, 280);
  });

  // 進度條：可拖曳，拖的時候顯示時間
  const ratio = e => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const prev = p => {
    const d = v.duration || 0;
    $('vv-played').style.width = p * 100 + '%'; $('vv-knob').style.left = p * 100 + '%';
    const tip = $('vv-tip'); tip.textContent = _vvT(p * d); tip.style.left = p * 100 + '%';
    $('vv-cur').textContent = _vvT(p * d);
  };
  bar.addEventListener('pointerdown', e => {
    e.stopPropagation(); _VV.drag = true; bar.classList.add('drag'); clearTimeout(_VV.hideT);
    try{ bar.setPointerCapture(e.pointerId); }catch(_){}
    prev(ratio(e));
  });
  bar.addEventListener('pointermove', e => { if(_VV.drag) prev(ratio(e)); });
  const dragEnd = e => {
    if(!_VV.drag) return;
    _VV.drag = false; bar.classList.remove('drag');
    const d = v.duration || 0; if(d) v.currentTime = Math.min(d - 0.2, ratio(e) * d);
    _vvShow(true);
  };
  bar.addEventListener('pointerup', dragEnd);
  bar.addEventListener('pointercancel', dragEnd);

  // 電腦鍵盤：空白／K 播放暫停、←→／J L 倒退快轉、F 全螢幕、M 靜音
  ov._kd = e => {
    if(!_VV.el || !document.getElementById('video-player-ov')) return;
    const t = e.target, tag = (t && t.tagName) || '';
    if(/INPUT|TEXTAREA|SELECT/.test(tag) || t?.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
    if(document.querySelector('.media-ov-sheet')) return;
    const k = e.key; let done = true;
    if(k === ' ' || k === 'k' || k === 'K') _vvToggle();
    else if(k === 'ArrowLeft' || k === 'j' || k === 'J'){ _vvSeek(-10); _vvFx('l', 10); }
    else if(k === 'ArrowRight' || k === 'l' || k === 'L'){ _vvSeek(10); _vvFx('r', 10); }
    else if(k === 'f' || k === 'F') _vvFull();
    else if(k === 'm' || k === 'M'){ v.muted = !v.muted; toast(v.muted ? '靜音' : '取消靜音'); }
    else if(k === 'Escape' && _VV.fs) _vvFull(false);
    else done = false;
    if(done){ e.preventDefault(); e.stopPropagation(); }
  };
  document.addEventListener('keydown', ov._kd, true);
  ov.addEventListener('pointermove', e => { if(e.pointerType === 'mouse' && !_VV.drag) _vvShow(true); });
}
async function _vvFav(b){
  try{
    const m = await dg('leisuremedia', _VV.id); if(!m) return;
    m.favorite = !m.favorite; await dp('leisuremedia', m);
    const x = (_M.allMedia || []).find(x => x.id === m.id); if(x) x.favorite = m.favorite;
    b.classList.toggle('on', m.favorite); b.textContent = m.favorite ? '♥ 已收藏' : '♡ 收藏';
    toast(m.favorite ? '已加入收藏' : '已取消收藏');
  }catch(e){ logError('_vvFav', e); }
}

// 影片右上三點選單
async function _openVideoMenu(id, btn){
  document.getElementById('video-menu-sheet')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'video-menu-sheet';
  sheet.className = 'media-ov-sheet z700';
  sheet.onclick = e=>{ if(e.target===sheet) sheet.remove(); };
  // 先讀取資料再顯示
  const _m = await dg('leisuremedia', id);
  const _favTxt = _m?.favorite ? '已收藏' : '收藏';
  const _favClr = _m?.favorite ? '#ec4899' : 'rgba(255,255,255,0.7)';
  sheet.innerHTML = `
    <div style="width:100%;max-width:520px;margin:0 auto;
      background:var(--bg1);border-radius:20px 20px 0 0;padding:8px 0 32px">
      <div style="width:36px;height:4px;background:var(--bd);border-radius:2px;margin:10px auto 14px"></div>
      <!-- 詳細資料（精簡一行）-->
      <div style="padding:10px 20px 14px;border-bottom:1px solid rgba(255,255,255,0.06)">
        <div style="font-size:15px;font-weight:700;color:var(--t0);margin-bottom:4px">
          ${esc(_m?.title||'未命名')}
        </div>
        <div style="font-size:11px;color:var(--t2)">
          🎬 影片${_m?.category?' · '+esc(_m.category):''}${_m?.fileSize?' · '+_fmtSize(_m.fileSize):''}
        </div>
      </div>
      <!-- 操作按鈕 -->
      <button id="vvp-menu-fav-btn" onclick="_vvpToggleFavMenu(${id},this)"
        style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
        color:${_favClr};font-size:14px;cursor:pointer;display:flex;align-items:center;gap:12px">
        <span id="vvp-menu-fav-icon" style="font-size:18px">${_m?.favorite?'♥':'♡'}</span>
        <span id="vvp-menu-fav-lbl">${_favTxt}</span>
      </button>
      <button onclick="document.getElementById('video-menu-sheet').remove();mediaAddToList(${id})"
        style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
        color:var(--t0);font-size:14px;cursor:pointer;display:flex;align-items:center;gap:12px">
        <span style="font-size:18px">🎶</span>加到播放清單
      </button>
      <div style="height:1px;background:rgba(255,255,255,0.06);margin:4px 0"></div>
        <button onclick="document.getElementById('video-menu-sheet').remove();editMediaInfo(${id})"
          style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
          color:var(--t0);font-size:14px;cursor:pointer;display:flex;align-items:center;gap:12px">
          <span>✏️</span>編輯名稱、分類
        </button>
      <button onclick="confirmDeleteMedia(${id});document.getElementById('video-menu-sheet').remove()"
        style="width:100%;padding:14px 20px;text-align:left;background:none;border:none;
        color:var(--red);font-size:14px;cursor:pointer;display:flex;align-items:center;gap:12px">
        <span style="font-size:18px">🗑</span>刪除
      </button>
    </div>`;
  document.body.appendChild(sheet);
}

async function _vvpToggleFavMenu(id, btn){
  try{
    const m = await dg('leisuremedia', id); if(!m) return;
    m.favorite = !m.favorite;
    await dp('leisuremedia', m);
    const icon = document.getElementById('vvp-menu-fav-icon');
    const lbl  = document.getElementById('vvp-menu-fav-lbl');
    const favBtn = document.getElementById('vvp-menu-fav-btn');
    if(icon) icon.textContent = m.favorite ? '♥' : '♡';
    if(lbl)  lbl.textContent  = m.favorite ? '已收藏' : '收藏';
    if(favBtn) favBtn.style.color = m.favorite ? '#ec4899' : 'rgba(255,255,255,0.7)';
    const chip = document.getElementById('vv-fav');
    if(chip && _VV.id === id){ chip.classList.toggle('on', m.favorite); chip.textContent = m.favorite ? '♥ 已收藏' : '♡ 收藏'; }
    const idx = _M.allMedia.findIndex(x=>x.id===id);
    if(idx>=0) _M.allMedia[idx].favorite = m.favorite;
    toast(m.favorite ? '已加入收藏' : '已取消收藏');
  }catch(e){ logError('_vvpToggleFavMenu',e); }
}

async function closeVideoPlayer(){
  if(_VV.fs){ _vvFull(false); return; }   // 全螢幕中按返回：先退出全螢幕
  await _vvTeardown();
  _updateMiniBar();
}
// 瀏覽器自己退出全螢幕（Esc、手勢）時同步按鈕
document.addEventListener('fullscreenchange', () => { if(!document.fullscreenElement && _VV.fs && !window.Capacitor?.isNativePlatform?.()) _vvFull(false); });

// ════════════════════════════════════════════════════════════
// 【迷你播放列】（底部常駐）
// ════════════════════════════════════════════════════════════
function _showMiniBar(title, type){
  let bar=document.getElementById('media-mini-bar');
  if(!bar){
    bar=document.createElement('div');
    bar.id='media-mini-bar';
    // 插在 pg-media 的 page 底部之上
    document.getElementById('pg-media').appendChild(bar);
  }
  bar.className='media-mini-bar';
  const icon=type==='audio'?'🎵':'🎬';
  bar.innerHTML=`
    <div class="${type==='audio'?'mmb-vinyl':'mmb-thumb'}"
      onclick="${type==='audio'?`document.getElementById('vinyl-player-ov')?.remove();playAudio(${_M.nowId})`:`playVideo(${_M.nowId})`}">
      ${icon}
    </div>
    <div class="mmb-info"
      onclick="${type==='audio'?`document.getElementById('vinyl-player-ov')?.remove();playAudio(${_M.nowId})`:`playVideo(${_M.nowId})`}">
      <div class="mmb-title">${esc(title||'')}</div>
      <div class="mmb-status">正在播放</div>
    </div>
    ${type==='audio'?`
    <button class="mmb-btn" onclick="_vpToggle()" title="播放/暫停">⏯</button>
    <button class="mmb-btn" onclick="_vpNext()" title="下一首">⏭</button>`
    :''}
    <button class="mmb-btn" onclick="${type==='audio'?'closeVinylPlayer()':'closeVideoPlayer()'}">✕</button>`;
}

function _updateMiniBar(){
  const bar=document.getElementById('media-mini-bar');
  if(bar) bar.remove();
  _M.nowId=null; _M.nowType=null;
}

function _updateAudioRowHighlight(id){
  // 清除舊高亮
  document.querySelectorAll('.media-arow').forEach(r=>{
    r.querySelector('.mar-title')?.classList.remove('playing');
    r.querySelector('.mar-vinyl')?.classList.remove('spinning');
  });
  const row=document.getElementById(`arow-${id}`);
  if(row){
    row.querySelector('.mar-title')?.classList.add('playing');
    row.querySelector('.mar-vinyl')?.classList.add('spinning');
  }
}

// ════════════════════════════════════════════════════════════
// 新增影音（上傳表單）
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【新增影音：上傳表單】
// ════════════════════════════════════════════════════════════
function openAddMedia(){
  const ov=document.createElement('div');
  ov.id='add-media-ov';
  ov.className='media-ov-sheet z500';
  ov.innerHTML=`
    <div style="width:100%;max-width:520px;margin:0 auto;background:var(--bg1);
      border-radius:20px 20px 0 0;padding:20px 16px 32px;max-height:90vh;overflow-y:auto">
      <div style="width:36px;height:4px;background:var(--bd);border-radius:2px;margin:0 auto 14px"></div>
      <div style="font-size:15px;font-weight:700;color:var(--t0);margin-bottom:14px">新增影音</div>

      <div style="display:flex;gap:12px;margin-bottom:12px">
        <div id="am-thumb-preview" onclick="document.getElementById('am-thumb-inp').click()"
          style="width:72px;height:72px;border-radius:10px;background:rgba(255,255,255,0.06);
          border:1.5px dashed rgba(255,255,255,0.2);cursor:pointer;flex-shrink:0;
          display:flex;flex-direction:column;align-items:center;justify-content:center;
          font-size:10px;color:var(--t2);gap:4px">
          <span style="font-size:22px">🖼</span>縮圖
        </div>
        <input type="file" id="am-thumb-inp" accept="image/*" style="display:none"
          onchange="previewMediaThumb(this)">
        <div style="flex:1;display:flex;flex-direction:column;gap:8px">
          <input id="am-title" placeholder="標題 *" class="finput">
          <input id="am-category" placeholder="分類（如：法律課程）" class="finput">
        </div>
      </div>

      <div style="margin-bottom:12px">
        <div style="font-size:11px;color:var(--t2);margin-bottom:5px">類型</div>
        <div style="display:flex;gap:8px">
          <button id="am-type-video" onclick="setAmType('video',this)"
            style="flex:1;padding:8px;border-radius:8px;border:1.5px solid var(--acc);
            background:rgba(110,168,254,0.15);color:var(--acc);font-size:13px;cursor:pointer">🎬 影片</button>
          <button id="am-type-audio" onclick="setAmType('audio',this)"
            style="flex:1;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);
            background:rgba(255,255,255,0.04);color:var(--t2);font-size:13px;cursor:pointer">🎵 音頻</button>
        </div>
      </div>

      <label style="font-size:11px;color:var(--t2);display:flex;align-items:center;
        gap:8px;margin-bottom:16px">
        <button onclick="document.getElementById('am-file-inp').click()"
          style="background:rgba(255,255,255,0.07);border:1px solid var(--bd);color:var(--t1);
          padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer">選擇檔案</button>
        <span id="am-file-lbl" style="color:var(--t2);flex:1;white-space:nowrap;
          overflow:hidden;text-overflow:ellipsis">尚未選擇（可空）</span>
        <input type="file" id="am-file-inp" accept="video/*,audio/*" style="display:none"
          onchange="am_onFileChange(this)">
      </label>

      <div id="am-compress-box" style="margin-bottom:16px">
        <div style="font-size:11px;color:var(--t2);margin-bottom:5px">儲存方式</div>
        <div style="display:flex;gap:8px">
          <button id="am-comp-none" onclick="setAmCompress(false,this)"
            style="flex:1;padding:8px;border-radius:8px;border:1.5px solid var(--acc);
            background:rgba(110,168,254,0.15);color:var(--acc);font-size:12px;cursor:pointer">
            原檔（音質最佳）</button>
          <button id="am-comp-on" onclick="setAmCompress(true,this)"
            style="flex:1;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);
            background:rgba(255,255,255,0.04);color:var(--t2);font-size:12px;cursor:pointer">
            壓縮（省空間）</button>
        </div>
        <div style="font-size:10px;color:var(--t2);margin-top:5px;line-height:1.5">
          壓縮會降低取樣率與聲道（適合人聲、課程錄音；音樂建議用原檔）。若壓縮後反而變大，將自動保留原檔。
        </div>
      </div>

      <div style="display:flex;gap:8px">
        <button onclick="document.getElementById('add-media-ov').remove()"
          style="flex:1;padding:12px;background:rgba(255,255,255,0.06);border:1px solid var(--bd);
          color:var(--t1);border-radius:10px;cursor:pointer;font-size:13px">取消</button>
        <button onclick="saveNewMedia()"
          style="flex:2;padding:12px;background:rgba(37,98,200,0.85);color:#fff;
          border:none;border-radius:10px;cursor:pointer;font-size:14px;font-weight:700">儲存</button>
      </div>
    </div>`;
  ov.onclick=e=>{if(e.target===ov) ov.remove();};
  document.body.appendChild(ov);
  // 預設選影片
  window._amType='video';
  window._amCompress=false;  // 預設原檔
  // 預設影片，壓縮框先隱藏
  const _cbox=document.getElementById('am-compress-box');
  if(_cbox) _cbox.style.display='none';
}

function setAmCompress(on, btn){
  window._amCompress=on;
  const map={ 'am-comp-none':!on, 'am-comp-on':on };
  for(const id in map){
    const b=document.getElementById(id);
    if(!b) continue;
    const active=map[id];
    b.style.borderColor=active?'var(--acc)':'rgba(255,255,255,0.12)';
    b.style.background=active?'rgba(110,168,254,0.15)':'rgba(255,255,255,0.04)';
    b.style.color=active?'var(--acc)':'var(--t2)';
    b.style.borderWidth=active?'1.5px':'1px';
  }
}

function setAmType(type, btn){
  window._amType=type;
  ['video','audio'].forEach(t=>{
    const b=document.getElementById(`am-type-${t}`);
    if(!b) return;
    const on=t===type;
    b.style.borderColor=on?'var(--acc)':'rgba(255,255,255,0.12)';
    b.style.background=on?'rgba(110,168,254,0.15)':'rgba(255,255,255,0.04)';
    b.style.color=on?'var(--acc)':'var(--t2)';
  });
  // 壓縮選項僅音頻顯示（影片壓縮瀏覽器端不可靠，隱藏）
  const cbox=document.getElementById('am-compress-box');
  if(cbox) cbox.style.display = type==='audio' ? 'block' : 'none';
}

function previewMediaThumb(inp){
  if(!inp.files[0]) return;
  const reader=new FileReader();
  reader.onload=e=>{
    const p=document.getElementById('am-thumb-preview');
    if(p){
      p.innerHTML=`<img src="${e.target.result}"
        style="width:100%;height:100%;object-fit:cover;border-radius:10px">`;
      p.style.border='none';
    }
  };
  reader.readAsDataURL(inp.files[0]);
}

function am_onFileChange(inp){
  const f=inp.files[0];
  if(!f) return;
  const lbl=document.getElementById('am-file-lbl');
  if(lbl) lbl.textContent=f.name;
  // 自動判斷類型
  const type=f.type.startsWith('video/')?'video':'audio';
  setAmType(type,document.getElementById(`am-type-${type}`));
}

async function saveNewMedia(){
  const title=document.getElementById('am-title')?.value.trim();
  if(!title){toast('請填寫標題');return;}
  const thumbInp=document.getElementById('am-thumb-inp');
  const fileInp =document.getElementById('am-file-inp');
  let thumbnail=null;
  if(thumbInp?.files[0]){
    thumbnail=await _compressMediaThumb(thumbInp.files[0]);
  }
  let blob = fileInp?.files[0]||null;
  let fileSize = blob?.size||0;
  // 音頻 + 選擇壓縮：降取樣率/單聲道重新編碼（只在確實變小時採用）
  if(blob && window._amType==='audio' && window._amCompress){
    try{
      toast('壓縮中…');
      const compressed = await _compressAudio(blob);
      if(compressed && compressed.size < blob.size){
        blob = compressed; fileSize = compressed.size;
        toast('壓縮完成，已省空間');
      } else {
        toast('壓縮後未變小，保留原檔');
      }
    }catch(e){ logError('_compressAudio',e); toast('壓縮失敗，保留原檔'); }
  }
  const media={
    title,
    type:     window._amType||'video',
    category: document.getElementById('am-category')?.value.trim()||'',
    fileType: fileInp?.files[0]?.name.split('.').pop().toLowerCase()||'',
    fileSize: fileSize,
    blob:     blob,
    thumbnail,
    duration: null,
    tags:     [],
    favorite: false,
    lastPlay: null,
    lastPos:  0,
    playCount:0,
    createdAt:Date.now(),
  };
  try{
    await dp('leisuremedia',media);
    toast('已新增：'+title);
    document.getElementById('add-media-ov')?.remove();
    renderMedia();
  }catch(e){logError('saveNewMedia',e);toast('儲存失敗：'+e.message);}
}

// 音訊壓縮：Web Audio 解碼 → 降取樣率(22050)+單聲道 → 編成 WAV
// 適合語音；瀏覽器原生不支援 MP3 編碼，故用 WAV（靠降規格省空間）
// ════════════════════════════════════════════════════════════
// 【新增影音：音訊壓縮（WebAudio→WAV）】
// ════════════════════════════════════════════════════════════
async function _compressAudio(file){
  const arrayBuf = await file.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const tmpCtx = new AC();
  const decoded = await tmpCtx.decodeAudioData(arrayBuf.slice(0));
  tmpCtx.close();
  const targetRate = 22050;        // 降取樣率（語音足夠）
  const targetCh   = 1;            // 單聲道
  const duration   = decoded.duration;
  const frames     = Math.ceil(duration * targetRate);
  if(!frames || frames < 1) throw new Error('音檔長度為 0，無法壓縮');
  const offline = new OfflineAudioContext(targetCh, frames, targetRate);
  const srcNode = offline.createBufferSource();
  srcNode.buffer = decoded;
  srcNode.connect(offline.destination);
  srcNode.start(0);
  const rendered = await offline.startRendering();
  return _audioBufferToWavBlob(rendered);
}

// AudioBuffer → WAV Blob（16-bit PCM）
function _audioBufferToWavBlob(buffer){
  const numCh = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numCh * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const wStr=(off,s)=>{ for(let i=0;i<s.length;i++) view.setUint8(off+i, s.charCodeAt(i)); };
  wStr(0,'RIFF'); view.setUint32(4, 36+dataSize, true); wStr(8,'WAVE');
  wStr(12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true);
  view.setUint16(22,numCh,true); view.setUint32(24,sampleRate,true);
  view.setUint32(28,sampleRate*blockAlign,true); view.setUint16(32,blockAlign,true);
  view.setUint16(34,16,true); wStr(36,'data'); view.setUint32(40,dataSize,true);
  // 交錯寫入 16-bit PCM
  let offset=44;
  const chans=[];
  for(let c=0;c<numCh;c++) chans.push(buffer.getChannelData(c));
  for(let i=0;i<numFrames;i++){
    for(let c=0;c<numCh;c++){
      let s=Math.max(-1,Math.min(1,chans[c][i]));
      view.setInt16(offset, s<0 ? s*0x8000 : s*0x7FFF, true);
      offset+=2;
    }
  }
  return new Blob([ab], {type:'audio/wav'});
}

function _compressMediaThumb(file){
  return new Promise(resolve=>{
    const reader=new FileReader();
    reader.onload=e=>{
      const img=new Image();
      img.onload=()=>{
        const canvas=document.createElement('canvas');
        const maxW=240,maxH=240;  // 詳情頁顯示 120px，存 2x 供高解析螢幕清晰
        let w=img.width,h=img.height;
        const scale=Math.min(maxW/w,maxH/h,1);
        canvas.width=Math.round(w*scale);
        canvas.height=Math.round(h*scale);
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        // Blob 比 base64 少 33% 空間
        canvas.toBlob(blob=>resolve(blob),'image/jpeg',0.8);
      };
      img.src=e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ════════════════════════════════════════════════════════════
// 影音詳情 / 下載 / 收藏 / 刪除
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【影音詳情頁】
// ════════════════════════════════════════════════════════════
async function openMediaDetail(id){
  const m=await dg('leisuremedia',id);
  if(!m){toast('找不到');return;}
  document.getElementById('media-detail-ov')?.remove();
  // 縮圖按需讀取（與列表同機制）：可能是 Blob（新）或 base64（舊）
  const rawThumb = await _getMediaThumb(id);
  let thumbUrl='';
  if(rawThumb instanceof Blob) thumbUrl=URL.createObjectURL(rawThumb);
  else if(typeof rawThumb==='string') thumbUrl=rawThumb;
  const isAudio=m.type!=='video';
  // 有縮圖顯示圖；無縮圖：音頻顯示黑膠唱片圈+音符、影片顯示 🎬
  const thumbHtml=thumbUrl
    ? `<img src="${thumbUrl}" alt="" class="media-detail-thumb${isAudio?' audio':''}">`
    : isAudio
      ? `<div class="media-detail-thumb audio vinyl">🎵</div>`
      : `<div class="media-detail-thumb placeholder">🎬</div>`;
  const ov=document.createElement('div');
  ov.id='media-detail-ov';
  ov.className='media-ov-sheet z700-d';
  ov.innerHTML=`
    <div class="media-detail-panel">
      <div class="media-detail-handle"></div>
      <div class="media-detail-thumb-wrap">${thumbHtml}</div>
      <!-- 詳細資料 -->
      <div style="padding:0 20px 16px">
        <div style="font-size:16px;font-weight:700;color:var(--t0);margin-bottom:8px;text-align:center">
          ${esc(m.title||'未命名')}
        </div>
        <div style="font-size:12px;color:var(--t2);line-height:2">
          <div>${m.type==='video'?'🎬 影片':'🎵 音頻'}</div>
          ${m.category?`<div>分類：${esc(m.category)}</div>`:''}
          ${m.fileSize?`<div>大小：${_fmtSize(m.fileSize)}</div>`:''}
          <div>新增：${m.createdAt?new Date(m.createdAt).toLocaleDateString('zh-TW'):'-'}</div>
          ${m.lastPlay?`<div>上次播放：${new Date(m.lastPlay).toLocaleDateString('zh-TW')}</div>`:''}
          ${m.playCount?`<div>播放次數：${m.playCount}</div>`:''}
        </div>
      </div>
      <div style="height:1px;background:rgba(255,255,255,0.06);margin:0 0 8px"></div>
      <button onclick="document.getElementById('media-detail-ov').remove();editMediaInfo(${id})"
        style="display:flex;align-items:center;justify-content:center;gap:8px;
        width:100%;padding:12px 20px;background:none;border:none;
        color:var(--acc);font-size:14px;font-weight:700;cursor:pointer">✏️ 編輯名稱、分類</button>
      <button onclick="document.getElementById('media-detail-ov').remove()"
        style="display:flex;align-items:center;justify-content:center;gap:8px;
        width:100%;padding:12px 20px;background:none;border:none;
        color:var(--t2);font-size:14px;cursor:pointer">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg> 關閉
      </button>
    </div>`;
  ov.onclick=e=>{if(e.target===ov)ov.remove();};
  document.body.appendChild(ov);
}

// v4.77 編輯名稱、分類：下載的、自己加進來的檔案都能改（只存 YouTube 連結的那種用原本的編輯畫面，多了筆記、放在影片／音樂）
async function editMediaInfo(id){
  const m = await dg('leisuremedia', id); if(!m){ toast('找不到'); return; }
  if(m.ytId && !m.blob && typeof ytEditItem === 'function') return ytEditItem(id);
  document.getElementById('media-edit-ov')?.remove();
  const cats = [...new Set((_M.allMedia || []).map(x => x.category).filter(Boolean))];
  const ov = document.createElement('div');
  ov.id = 'media-edit-ov';
  ov.className = 'media-ov-sheet z700-d';
  ov.innerHTML = `
    <div class="yt-sheet yt-edit">
      <div class="yt-sheet-hd"><div class="yt-sheet-title">編輯</div>
        <button class="yt-x" onclick="document.getElementById('media-edit-ov').remove()" aria-label="關閉">✕</button></div>
      <label class="yt-lb">名稱</label>
      <input id="mde-title" class="finput" value="${esc(m.title || '')}">
      <label class="yt-lb">分類（同分類會依序連續播放，可當播放清單）</label>
      <input id="mde-cat" class="finput" list="mde-cats" value="${esc(m.category || '')}" placeholder="例：英文聽力、讀書音樂">
      <datalist id="mde-cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <div class="yt-edit-btns"><button class="yt-btn pri" onclick="_saveMediaInfo(${id})">儲存</button></div>
    </div>`;
  ov.onclick = e => { if(e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
  setTimeout(() => document.getElementById('mde-title')?.focus(), 50);
}
async function _saveMediaInfo(id){
  const title = document.getElementById('mde-title')?.value.trim(), category = document.getElementById('mde-cat')?.value.trim() || '';
  if(!title){ toast('請填寫名稱'); return; }
  try{
    const m = await dg('leisuremedia', id); if(!m){ toast('找不到'); return; }
    m.title = title; m.category = category;
    await dp('leisuremedia', m);
    const x = (_M.allMedia || []).find(x => x.id === id);
    if(x){ x.title = title; x.category = category; }
    document.getElementById('media-edit-ov')?.remove();
    _renderMediaPage();
    toast('已更新');
  }catch(e){ logError('_saveMediaInfo', e); toast('儲存失敗：' + e.message); }
}

async function _detailToggleFav(id, btn){
  try{
    const m = await dg('leisuremedia',id); if(!m) return;
    m.favorite = !m.favorite;
    await dp('leisuremedia', m);
    btn.textContent = m.favorite ? '♥ 已收藏' : '♡ 收藏';
    btn.style.color = m.favorite ? '#ec4899' : 'rgba(255,255,255,0.7)';
    const idx = _M.allMedia.findIndex(x=>x.id===id);
    if(idx>=0) _M.allMedia[idx].favorite = m.favorite;
    toast(m.favorite ? '已加入收藏' : '已取消收藏');
  }catch(e){ logError('_detailToggleFav',e); }
}

async function toggleMediaFav(id,btn){
  try{
    const m=await dg('leisuremedia',id);if(!m)return;
    m.favorite=!m.favorite;await dp('leisuremedia',m);
    btn.className=`mv-fav-btn${m.favorite?' on':''}`;
    btn.textContent=m.favorite?'★':'☆';
    const idx=_M.allMedia.findIndex(x=>x.id===id);
    if(idx>=0) _M.allMedia[idx].favorite=m.favorite;
  }catch(e){logError('toggleMediaFav',e);}
}

async function confirmDeleteMedia(id){
  if(!await askConfirm('刪除影音', '確定刪除？此操作無法復原。', '刪除')) return;
  await dd('leisuremedia',id);
  _mnDrop([id]);
  if(_VV.id===id) await _vvTeardown();   // v4.79 正在看的影片被刪：關掉播放器
  _M.allMedia=_M.allMedia.filter(m=>m.id!==id);
  _renderMediaPage();toast('已刪除');
  document.getElementById('media-detail-ov')?.remove();
}

// ════════════════════════════════════════════════════════════
// 篩選 / 搜尋觸發
// ════════════════════════════════════════════════════════════

// 點「更多」切換篩選；已在該篩選則切回全部（toggle）
function searchMedia(){
  _M.kw=(document.getElementById('media-si')?.value||'').trim();
  _M.page=0;
  _M.expandPage=0;  // 搜尋變動回到第一頁
  if(_M.kw){
    // 有關鍵字：進入搜尋展開模式
    _M.expandMode='search';
  } else if(_M.expandMode==='search'){
    // 清空搜尋：回首頁
    _M.expandMode=null;
  }
  _renderMediaPage();
}

// ════════════════════════════════════════════════════════════
// 工具
// ════════════════════════════════════════════════════════════
// ════════════════════════════════════════════════════════════
// 【工具函式（時長/大小格式化）】
// ════════════════════════════════════════════════════════════
function _fmtDur(sec){
  if(!sec) return '';
  const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=Math.floor(sec%60);
  return h?`${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${m}:${String(s).padStart(2,'0')}`;
}
// ════════════════════════════════════════════════════════════
// 【黑膠播放器：同步歌詞、接下來播放、依封面配色】v4.58
//   歌詞（存在這首的 lyrics 欄位，離線也看得到）：
//     ① 下載時一起存的同步歌詞（LRCLIB）或字幕 ② 影片字幕（subs）
//     ③ 都沒有時，有網路會自動找一次並存起來；也可按「找歌詞」自己改關鍵字
// ════════════════════════════════════════════════════════════
const _VPL = { cues:[], on:-1, id:null, src:'', name:'', plain:'', off:0, align:false };   // off：歌詞時間位移（秒，正＝歌詞往後延），每首存在 lyricsOff
function _vpLyrFromFull(full){
  if(full.lyrics && (full.lyrics.cues?.length || full.lyrics.plain)) return full.lyrics;
  const sb = (full.subs||[])[0];
  if(sb && sb.vtt && typeof _ytSubParse==='function'){
    const cues = _ytSubParse(sb.vtt, 'vtt');
    if(cues.length) return { src:'subs', name:sb.label||sb.lang||'字幕', cues, plain:'' };
  }
  return null;
}
function _vpLyrInit(full){
  _VPL.id = full.id; _VPL.on = -1; _VPL.off = +full.lyricsOff || 0; _VPL.align = false;
  const L = _vpLyrFromFull(full);
  Object.assign(_VPL, L ? { cues:L.cues||[], src:L.src||'', name:L.name||'', plain:L.plain||'' } : { cues:[], src:'', name:'', plain:'' });
  _vpLyrRender();
  // 沒有歌詞、有網路、開著「自動找歌詞」、這首還沒找過 → 背景找一次
  if(!L && navigator.onLine && !full.lyricsTried && typeof _ytLyrOn==='function' && _ytLyrOn()) _vpLyrFetch(full.id, null, true);
}
function _vpLyrRender(){
  const card = document.getElementById('vp-lyr-card'); if(!card) return;
  const chip = document.getElementById('vp-lyr-chip');
  if(chip) chip.classList.toggle('on', !!(_VPL.cues.length || _VPL.plain));
  const full = card.classList.contains('full');
  const hd = `<div class="vp-lyr-hd"><b>歌詞</b><span>${_VPL.src==='lrclib' ? (_VPL.cues.length ? '同步歌詞' : '歌詞（沒有時間軸）') : _VPL.src==='subs' ? '字幕：' + esc(_VPL.name) : ''}</span>
    <button onclick="_vpLyrSearch()">找歌詞</button>${_VPL.cues.length ? `<button onclick="_vpLyrFull()">${full ? '收起' : '全螢幕'}</button>` : ''}</div>`;
  // v4.77.2 歌詞時間對不上（MV 前面多了開場、版本不同）：整份往前／往後調，或按「對準」再點正在唱的那一句
  const offTxt = _VPL.off ? (_VPL.off > 0 ? '歌詞延後 ' : '歌詞提早 ') + Math.abs(_VPL.off).toFixed(1) + ' 秒' : '時間沒調';
  const offBar = _VPL.cues.length ? `<div class="vp-lyr-off"><button onclick="_vpLyrOff(-0.5)" aria-label="歌詞提早 0.5 秒">−0.5</button><span id="vp-lyr-offt">${offTxt}</span><button onclick="_vpLyrOff(0.5)" aria-label="歌詞延後 0.5 秒">＋0.5</button>` +
    `<button class="${_VPL.align ? 'on' : ''}" onclick="_vpLyrAlign()">${_VPL.align ? '點正在唱的那句' : '⏱ 對準'}</button>${_VPL.off ? '<button onclick="_vpLyrOff(0)">歸零</button>' : ''}</div>` : '';
  if(_VPL.cues.length){
    card.innerHTML = hd + offBar + `<div class="vp-lyr-body${_VPL.align ? ' align' : ''}" id="vp-lyr-body">${_VPL.cues.map((c,i)=>`<p data-i="${i}" onclick="_vpLyrSeek(${i})">${esc(c.t)}</p>`).join('')}</div>`;
    _VPL.on = -1; if(_audioEl) _vpLyrTick(_audioEl.currentTime);
  } else if(_VPL.plain){
    card.innerHTML = hd + `<div class="vp-lyr-tip">這份歌詞沒有時間軸，沒辦法跟著唱。按「找歌詞」換一份（有同步的會優先）。</div><div class="vp-lyr-body plain">${esc(_VPL.plain).replace(/\n/g,'<br>')}</div>`;
  } else {
    card.innerHTML = hd + `<div class="vp-lyr-empty">${navigator.onLine ? '這首還沒有歌詞。按「找歌詞」從 LRCLIB 歌詞庫找，找到會存起來，之後離線也看得到。' : '這首還沒有歌詞；連上網路後可以按「找歌詞」。'}</div>`;
  }
}
function _vpLyrTick(t){
  if(!_VPL.cues.length) return;
  let k = -1;
  for(let i=0;i<_VPL.cues.length;i++){ if(_VPL.cues[i].s + _VPL.off <= t + 0.15) k = i; else break; }
  if(k === _VPL.on) return;
  _VPL.on = k;
  const body = document.getElementById('vp-lyr-body'); if(!body) return;
  body.querySelectorAll('p.on').forEach(p=>p.classList.remove('on'));
  const p = k >= 0 ? body.querySelector(`p[data-i="${k}"]`) : null;
  if(p){ p.classList.add('on'); body.scrollTo({ top: p.offsetTop - body.clientHeight/2 + p.clientHeight/2, behavior:'smooth' }); }
}
function _vpLyrSeek(i){
  const c = _VPL.cues[i];
  if(c && _audioEl && _VPL.align){   // 對準：這一句＝現在
    _VPL.align = false;
    _vpLyrOff(Math.round((_audioEl.currentTime - c.s) * 10) / 10, true);
    return;
  }
  if(c && _audioEl){ _audioEl.currentTime = Math.max(0, c.s + _VPL.off); if(_audioEl.paused){ _audioEl.play(); _setPlayIcon(true); _startVinylSpin(); } }
}
// 歌詞時間位移：d＝加減秒數（0＝歸零）；abs＝直接設成 d
let _vpLyrOffT = null;
function _vpLyrOff(d, abs){
  _VPL.off = abs ? d : d === 0 ? 0 : Math.round((_VPL.off + d) * 10) / 10;
  _VPL.on = -1;
  _vpLyrRender();
  toast(_VPL.off ? (_VPL.off > 0 ? '歌詞延後 ' : '歌詞提早 ') + Math.abs(_VPL.off).toFixed(1) + ' 秒（這首會記住）' : '歌詞時間歸零');
  const id = _VPL.id, off = _VPL.off;
  clearTimeout(_vpLyrOffT);
  _vpLyrOffT = setTimeout(async () => {
    try{ const full = await dg('leisuremedia', id); if(!full) return; full.lyricsOff = off; await dp('leisuremedia', full); }catch(e){ logError('_vpLyrOff', e); }
  }, 600);
}
function _vpLyrAlign(){
  _VPL.align = !_VPL.align;
  _vpLyrRender();
  if(_VPL.align) toast('聽到哪一句，就點那一句歌詞');
}
function _vpLyrFull(){
  const card = document.getElementById('vp-lyr-card'); if(!card) return;
  card.classList.toggle('full');
  _vpLyrRender();
}
function _vpLyrJump(){
  const card = document.getElementById('vp-lyr-card'), sc = document.getElementById('vp-scroll');
  if(card && sc) sc.scrollTo({ top: card.offsetTop - 12, behavior:'smooth' });
}
async function _vpLyrSearch(){
  const full = await dg('leisuremedia', _VPL.id); if(!full) return;
  const g = typeof _ytSongGuess==='function' ? _ytSongGuess({ title:full.title, ytChannel:full.ytChannel }) : { q:full.title };
  const q = await askInput('找歌詞（LRCLIB 歌詞庫）', '歌名、歌手（可自己修改）', (g.artist && g.track ? g.track + ' ' + g.artist : g.q) || full.title || '');
  if(q == null) return;
  toast('找歌詞中…');
  _vpLyrFetch(full.id, String(q).trim(), false);
}
// 找歌詞並存進這首（q 空白＝用標題、頻道自動猜歌名）
async function _vpLyrFetch(id, q, quiet){
  try{
    const full = await dg('leisuremedia', id); if(!full) return;
    const L = await ytLyricsFor({ title:full.title, ytChannel:full.ytChannel, duration:full.duration || (_audioEl && _audioEl.duration) || 0, ytId:full.ytSrc }, q || null);
    full.lyricsTried = Date.now();
    if(L){ full.lyrics = L; full.lyricsOff = 0; }
    await dp('leisuremedia', full);
    if(_VPL.id !== id) return;
    if(!L){ if(!quiet) toast('歌詞庫找不到，可以改關鍵字再找'); return; }
    Object.assign(_VPL, { cues:L.cues||[], src:L.src, name:L.name||'', plain:L.plain||'', off:0, align:false });
    _vpLyrRender();
    if(!quiet) toast('已載入歌詞，離線也看得到');
  }catch(e){ if(!quiet) toast('歌詞讀取失敗：' + (e.message||e)); }
}
// 接下來播放（目前這首之後的 5 首）
function _vpNextRender(ov){
  const box = document.getElementById('vp-next-card'); if(!box) return;
  const pl = _M.playlist || [], n = pl.length;
  if(n < 2){ box.innerHTML = ''; box.hidden = true; return; }
  const rows = [];
  for(let k=1;k<=Math.min(5,n-1);k++){
    const m = pl[(_M.playIdx + k) % n]; if(!m) continue;
    let src = '';
    if(m.thumbnail instanceof Blob){ src = URL.createObjectURL(m.thumbnail); ov._urls.push(src); }
    else if(typeof m.thumbnail === 'string' && /^(data:image\/|blob:|https:)/.test(m.thumbnail)) src = m.thumbnail;
    rows.push(`<div class="vp-next-row" onclick="playAudio(${+m.id})">
      <div class="vp-next-th" data-mid="${+m.id}"${src ? '' : ' data-lazy="1"'}>${src ? `<img src="${esc(src)}" alt="">` : '♪'}</div>
      <div class="vp-next-tx"><b>${esc(m.title||'未命名')}</b><small>${esc(m.ytChannel||m.category||'')}</small></div></div>`);
  }
  box.hidden = false;
  box.innerHTML = `<div class="vp-lyr-hd"><b>接下來播放</b><span>共 ${n} 首</span></div>` + rows.join('');
  // 列表資料沒帶封面的，從資料庫讀出來補上
  box.querySelectorAll('.vp-next-th[data-lazy]').forEach(async el => {
    try{
      const f = await dg('leisuremedia', +el.dataset.mid); const t = f && f.thumbnail; if(!t) return;
      const u = t instanceof Blob ? URL.createObjectURL(t) : (typeof t === 'string' && /^(data:image\/|blob:|https:)/.test(t) ? t : '');
      if(!u) return;
      if(t instanceof Blob) ov._urls.push(u);
      const img = new Image(); img.alt = ''; img.src = u; el.textContent = ''; el.appendChild(img);
    }catch(_){}
  });
}
// 依封面顏色染背景（加權平均色、拉到中等亮度，白字看得清楚）
function _vpTint(src){
  if(!src) return;
  const img = new Image();
  img.onload = () => {
    try{
      const c = document.createElement('canvas'); c.width = c.height = 12;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, 12, 12);
      const d = x.getImageData(0, 0, 12, 12).data; let r=0, g=0, b=0, n=0;
      for(let i=0;i<d.length;i+=4){
        const mx = Math.max(d[i],d[i+1],d[i+2]), mn = Math.min(d[i],d[i+1],d[i+2]), w = 1 + (mx-mn)/40;   // 鮮豔的顏色權重高
        r += d[i]*w; g += d[i+1]*w; b += d[i+2]*w; n += w;
      }
      r/=n; g/=n; b/=n;
      const k = 140 / Math.max(r, g, b, 1);
      const col = `rgb(${Math.round(Math.min(255,r*k))},${Math.round(Math.min(255,g*k))},${Math.round(Math.min(255,b*k))})`;
      document.getElementById('vinyl-player-ov')?.style.setProperty('--vp-c', col);
    }catch(_){}
  };
  img.src = src;
}

function _fmtDurSec(sec){
  if(!sec||isNaN(sec)) return '0:00';
  const m=Math.floor(sec/60),s=Math.floor(sec%60);
  return `${m}:${String(s).padStart(2,'0')}`;
}
// _fmtSize 已於 books.js 定義（共用），此處不重複定義

// v4.54 檔案讀得到嗎：手機在檔案剛存進去時斷電、App 被強制關閉，檔案可能沒寫完，
//   這時讀它會一直卡住（播放器轉圈不動）。先讀開頭 2 個位元組，3 秒內讀不到就當壞掉
async function _blobOk(b){
  try{ return await Promise.race([b.slice(0, 2).arrayBuffer().then(() => true), new Promise(r => setTimeout(() => r(false), 3000))]); }
  catch(e){ return false; }
}
function _blobBad(id){
  openMediaDetail(id);
  toast('這個檔案讀不到（可能存檔時 App 被關掉或手機斷電），請刪除後重新下載或重新加入');
}
