// ══ english.js — 英語學習庫（第一階段）═══════════════════════
// 依賴：db.js(da/dp/dg/dd), utils.js(esc/toast)
// 功能：三種上傳(貼文字/PDF抽取/圖片OCR) + 閱讀 + TTS逐句高亮朗讀
// TTS：預設用瀏覽器內建 speechSynthesis（離線免費）；有設定 Azure Key 時可改用微軟語音（與電子書同一套）
//
// 設計：一篇材料 = { title, sourceType, sentences:[...], createdAt }
//   句子是學習的最小單位，逐句朗讀、逐句高亮、之後逐句跟讀。
//
// 公開 API 見檔尾 window.English

(function(){
'use strict';

let _curMaterial = null;   // 目前開啟的材料
let _ttsIdx = -1;          // 目前朗讀到第幾句
let _ttsPlaying = false;
// 朗讀世代序號：每次啟動新句子就 +1。
//   speechSynthesis.cancel() 會讓「當前正在唸的 utterance」觸發 onend/onerror，
//   而那兩個回呼寫的是「若仍在播放就唸下一句」。因此調整語速或點選其他句子時的
//   cancel()，會被誤判成「這句唸完了」而自動前進 —— 連續操作就一路衝到最後結束。
//   關鍵：cancel() 觸發回呼是「非同步」的，用時序旗標（設 true → cancel → 設回 false）
//   無法攔截，因為回呼往往在旗標已還原之後才執行。改用世代序號比對即與時序無關：
//   回呼執行時若序號已被新的朗讀取代，就代表自己是被取代的舊句，直接放棄前進。
let _ttsSeq = 0;
let _ttsRate = 0.9;        // 語速（英語學習稍慢）
let _engVoice = 'system';  // 'system'＝系統語音；'azure:<聲音名>'＝微軟語音
let _ttsAudio = null;      // 微軟語音播放中的 <audio>
let _ttsPre   = null;      // 預抓的下一句 { key, promise }
let _azureWarned = false;  // 微軟語音失敗的提示只跳一次
const ENG_AZURE_VOICES = [
  { id:'azure:en-US-JennyNeural', name:'Azure Jenny（女）' },
  { id:'azure:en-US-GuyNeural',   name:'Azure Guy（男）' },
];

// ════════ 句子切分 ════════
// 把整段英文切成句子陣列（學習的最小單位）
function _splitSentences(text){
  if(!text) return [];
  // 正規化空白、保留段落
  const norm = text.replace(/\r\n/g,'\n').replace(/[ \t]+/g,' ').trim();
  const out = [];
  // 先依段落（雙換行）分，段內再依句末標點切
  norm.split(/\n\s*\n/).forEach(para=>{
    const p = para.trim();
    if(!p) return;
    // 句末標點：. ! ? （可接引號、括號）後面是空白或結尾才切；保留標點。
    //   ★ 原本用 match() 抓片段，抓不到的文字會被直接丟掉（如「It was 3.5 km」的「It was 3.」整段消失），
    //     改成逐一掃描切點，切點之間的文字一定保留。
    //   不切：縮寫（Mr. Dr. e.g. U.S.）、單一大寫字母縮寫（J. Smith）、句點後接小寫字（多半是縮寫）
    const re = /[.!?]+["'\u201D\u2019)\]]*(?=\s|$)/g;
    let start = 0, m;
    while((m = re.exec(p))){
      const end = m.index + m[0].length;
      const chunk = p.slice(start, end);
      if(/^\.+["'\u201D\u2019)\]]*$/.test(m[0])){
        const next = p.slice(end).trimStart()[0] || '';
        if(/[a-z]/.test(next)) continue;   // 句點／刪節號後接小寫：句子還沒結束
        if(/^\.["'\u201D\u2019)\]]*$/.test(m[0]) && _ENG_ABBR.test(chunk.replace(/["'\u201D\u2019)\]]+$/, ''))) continue;
      }
      const t = chunk.trim();
      if(t) out.push(t);
      start = end;
    }
    const rest = p.slice(start).trim();
    if(rest) out.push(rest);
  });
  return out;
}
const _ENG_ABBR = /(?:^|[\s("'])(?:Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Mt|vs|etc|No|Vol|Fig|Inc|Ltd|Co|Corp|Gen|Gov|Sen|Rep|Capt|Lt|Col|Sgt|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|e\.g|i\.e|a\.m|p\.m|U\.S|U\.K|[A-Z])\.$/;

// ════════ 列表頁渲染 ════════
// ════════════════════════════════════════════════════════════
// 【英語庫：清單載入與渲染】
// ════════════════════════════════════════════════════════════
async function renderEnglish(){
  const el = document.getElementById('eng-list');
  if(!el) return;
  showSkeleton('eng-list', 4);  // 載入前先顯示骨架屏
  let mats = [];
  try{ mats = await da('englishMaterials'); }catch(e){ logError('renderEnglish',e); }
  mats.sort((a,b)=>(b.lastRead||b.createdAt||0)-(a.lastRead||a.createdAt||0));

  if(!mats.length){
    el.innerHTML = `<div style="text-align:center;padding:48px 20px;color:var(--t2)">
      <div style="font-size:44px;margin-bottom:12px">📖</div>
      <div style="font-size:15px;font-weight:600;color:var(--t1);margin-bottom:6px">尚無英語材料</div>
      <div style="font-size:12px;line-height:1.8">點右上角 ＋ 上傳第一篇英文<br>支援貼上文字、PDF、拍照/圖片</div>
    </div>`;
    return;
  }

  el.innerHTML = mats.map(m=>{
    const cnt = (m.sentences||[]).length;
    const icon = m.sourceType==='pdf' ? '📄' : m.sourceType==='ocr' ? '📷' : '📝';
    const date = m.createdAt ? new Date(m.createdAt).toLocaleDateString('zh-TW') : '';
    const hasAudio = (m.audioRead instanceof Blob) || (m.audioDetail instanceof Blob);
    const audioTag = hasAudio ? ' · 🎵' : '';
    return `<div class="eng-card" data-id="${m.id}">
      <div class="eng-card-icon">${icon}</div>
      <div class="eng-card-body">
        <div class="eng-card-title">${esc(m.title||'未命名')}</div>
        <div class="eng-card-meta">${cnt} 句 · ${esc(date)}${audioTag}</div>
      </div>
      <button class="eng-card-del" data-del="${m.id}" title="刪除">×</button>
    </div>`;
  }).join('');
}

// 列表事件委派（卡片開啟 / 刪除）
function _initEngListDelegation(){
  const el = document.getElementById('eng-list');
  if(!el || el._engBound) return;
  el._engBound = true;
  el.addEventListener('click', e=>{
    const del = e.target.closest('[data-del]');
    if(del){
      e.stopPropagation();
      _delMaterial(+del.dataset.del);
      return;
    }
    const card = e.target.closest('.eng-card[data-id]');
    if(card) openMaterial(+card.dataset.id);
  });
}

async function _delMaterial(id){
  cfm('刪除材料','確定刪除這篇英語材料？單字本記錄會保留。', async()=>{
    try{ await dd('englishMaterials', id); renderEnglish(); toast('已刪除'); }
    catch(e){ logError('_delMaterial',e); }
  });
}

// ════════ 上傳：選擇來源 ════════
// ════════════════════════════════════════════════════════════
// 【英語庫：上傳（文字/PDF/OCR）】
// ════════════════════════════════════════════════════════════
function openEngUpload(){
  const ov = document.createElement('div');
  ov.id = 'eng-upload-ov';
  ov.className = 'ov-sheet-c z400';
  ov.innerHTML = `<div class="eng-sheet">
    <div class="eng-sheet-bar"></div>
    <div class="eng-sheet-title">上傳英語材料</div>
    <div class="eng-up-opts">
      <button class="eng-up-opt" data-src="text"><span class="eu-ic">📝</span><span class="eu-tx"><b>貼上文字</b><small>直接貼英文段落</small></span></button>
      <button class="eng-up-opt" data-src="pdf"><span class="eu-ic">📄</span><span class="eu-tx"><b>PDF 檔案</b><small>自動抽取文字</small></span></button>
      <button class="eng-up-opt" data-src="ocrcam"><span class="eu-ic">📷</span><span class="eu-tx"><b>拍照</b><small>OCR 辨識文字（較慢）</small></span></button>
      <button class="eng-up-opt" data-src="ocr"><span class="eu-ic">🖼</span><span class="eu-tx"><b>相簿圖片</b><small>OCR 辨識文字（較慢）</small></span></button>
    </div>
    <button class="eng-sheet-cancel" data-cancel>取消</button>
  </div>`;
  ov.addEventListener('click', e=>{
    if(e.target===ov || e.target.closest('[data-cancel]')){ ov.remove(); return; }
    const opt = e.target.closest('[data-src]');
    if(opt){ ov.remove(); _startUpload(opt.dataset.src); }
  });
  document.body.appendChild(ov);
}

function _startUpload(src){
  if(src==='text') _uploadText();
  else if(src==='pdf') _uploadPDF();
  else if(src==='ocr' || src==='ocrcam') _uploadOCR(src==='ocrcam');
}

// ── 貼上文字 ──
function _uploadText(){
  const ov = document.createElement('div');
  ov.id = 'eng-text-ov';
  ov.className = 'ov-sheet-c z400';
  ov.innerHTML = `<div class="eng-sheet">
    <div class="eng-sheet-bar"></div>
    <div class="eng-sheet-title">貼上英文</div>
    <input id="eng-txt-title" class="eng-input" placeholder="標題（例：CNN 新聞 0614）">
    <textarea id="eng-txt-body" class="eng-textarea" placeholder="在此貼上英文段落..."></textarea>
    <div class="eng-sheet-btns">
      <button class="btn bg" data-cancel style="flex:1">取消</button>
      <button class="btn bp" data-save style="flex:2">建立材料</button>
    </div>
  </div>`;
  ov.addEventListener('click', e=>{
    if(e.target===ov || e.target.closest('[data-cancel]')){ ov.remove(); return; }
    if(e.target.closest('[data-save]')){
      const title = (document.getElementById('eng-txt-title').value||'').trim() || '未命名材料';
      const body  = (document.getElementById('eng-txt-body').value||'').trim();
      if(!body){ toast('請貼上英文內容'); return; }
      _saveMaterial(title, 'text', body);
      ov.remove();
    }
  });
  document.body.appendChild(ov);
  setTimeout(()=>document.getElementById('eng-txt-body')?.focus(), 200);
}

// ── PDF 抽取文字 ──
function _uploadPDF(){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.pdf,application/pdf';
  inp.onchange = async ()=>{
    const file = inp.files[0]; if(!file) return;
    toast('讀取 PDF 中…');
    try{
      const lib = await _ensurePdfLib();
      const buf = await file.arrayBuffer();
      const pdf = await lib.getDocument({data:buf}).promise;
      let text = '';
      for(let i=1; i<=pdf.numPages; i++){
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        // 依 y 座標重組行，避免文字錯亂
        text += content.items.map(it=>it.str).join(' ') + '\n\n';
      }
      if(!text.trim()){ toast('PDF 無可抽取文字（可能是掃描圖檔，請用拍照/圖片 OCR）'); return; }
      _saveMaterial(file.name.replace(/\.pdf$/i,''), 'pdf', text);
    }catch(e){ logError('_uploadPDF',e); toast('PDF 讀取失敗：'+e.message); }
  };
  inp.click();
}

// ── 圖片 OCR ──
function _uploadOCR(cam){
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; if(cam) inp.capture = 'environment';   // v5.1.3 📷 直接開相機
  inp.onchange = async ()=>{
    const file = inp.files[0]; if(!file) return;
    const prog = _ocrProgress();
    try{
      const Tess = await _ensureTesseract();
      const { data } = await Tess.recognize(file, 'eng', {
        logger: m=>{ if(m.status==='recognizing text') prog.set(Math.round(m.progress*100)); }
      });
      prog.close();
      const text = (data.text||'').trim();
      if(!text){ toast('未辨識到文字，請換清晰的圖片'); return; }
      _saveMaterial(file.name.replace(/\.[^.]+$/,'')||'拍照材料', 'ocr', text);
    }catch(e){ prog.close(); logError('_uploadOCR',e); toast('OCR 失敗：'+e.message); }
  };
  inp.click();
}

function _ocrProgress(){
  const ov = document.createElement('div');
  ov.className = 'ov-center';
  ov.innerHTML = `<div style="background:var(--bg1);border-radius:14px;padding:24px 32px;text-align:center;min-width:200px">
    <div style="font-size:13px;color:var(--t1);margin-bottom:10px">OCR 辨識中…</div>
    <div style="font-size:24px;font-weight:700;color:var(--acc)"><span id="ocr-pct">0</span>%</div>
    <div style="font-size:11px;color:var(--t2);margin-top:8px">首次使用需下載辨識引擎</div>
  </div>`;
  document.body.appendChild(ov);
  return {
    set:(p)=>{ const el=document.getElementById('ocr-pct'); if(el) el.textContent=p; },
    close:()=>ov.remove()
  };
}

// ── 儲存材料 ──
async function _saveMaterial(title, sourceType, rawText){
  const sentences = _splitSentences(rawText);
  if(!sentences.length){ toast('內容無法切分為句子'); return; }
  try{
    await dp('englishMaterials', {
      title, sourceType, sentences,
      createdAt: Date.now(), lastRead: Date.now()
    });
    toast(`已建立「${title}」（${sentences.length} 句）✓`);
    renderEnglish();
  }catch(e){ logError('_saveMaterial',e); toast('儲存失敗：'+e.message); }
}

// ════════ 閱讀器 ════════
// ════════════════════════════════════════════════════════════
// 【英語閱讀器：開啟材料】
// ════════════════════════════════════════════════════════════
async function openMaterial(id){
  try{
    const m = await dg('englishMaterials', id);
    if(!m){ toast('材料不存在'); return; }
    _curMaterial = m;
    m.lastRead = Date.now();
    dp('englishMaterials', m).catch(()=>{});

    const ov = document.getElementById('eng-reader');
    const titleEl = document.getElementById('eng-reader-title');
    const bodyEl = document.getElementById('eng-reader-body');
    if(!ov || !bodyEl) return;
    if(titleEl) titleEl.textContent = m.title||'';

    // 逐句渲染：每句一個可點擊段落 + 跟讀按鈕
    // 跟讀用 Azure（MediaRecorder 錄音），故檢測錄音能力，非 SpeechRecognition
    const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
    bodyEl.innerHTML = (m.sentences||[]).map((s,i)=>`
      <div class="eng-sent-wrap">
        <p class="eng-sent" data-si="${i}">${esc(s)}</p>
        ${canRecord ? `<div class="eng-repeat-row" data-ri="${i}">
          <button class="eng-repeat-btn" onclick="startRepeat(this,${i})" title="跟讀此句">🎙</button>
        </div>` : ''}
      </div>`
    ).join('');
    ov.style.display = 'flex';
    _stopTTS();
    _setupAudio(m);  // 載入該材料的朗讀/詳解音檔
    _initEngVoiceSel();
    window._engCurId = m.id;
    window.vocabMarkReader?.().catch(()=>{});   // v4.89 單字本裡的字加底色；選取單字可加入
  }catch(e){ logError('openMaterial',e); }
}

function closeMaterial(){
  _stopTTS();
  _stopRecording();
  _teardownAudio();  // 釋放音檔 objectURL，避免記憶體洩漏
  const ov = document.getElementById('eng-reader');
  if(ov) ov.style.display = 'none';
  _curMaterial = null;
  window._engCurId = 0;
  document.getElementById('vb-selbar')?.remove();
}

// ════════ TTS 逐句高亮朗讀 ════════
// ════════════════════════════════════════════════════════════
// 【英語閱讀器：TTS 朗讀與高亮】
// ════════════════════════════════════════════════════════════
function toggleEngTTS(){
  if(_ttsPlaying){ _pauseTTS(); }
  else{ _playTTS(); }
}

function _playTTS(){
  if(!_curMaterial) return;
  if(!('speechSynthesis' in window) && !_engVoice.startsWith('azure:')){ toast('此裝置不支援語音朗讀'); return; }
  // 微軟語音暫停中 → 從暫停處接著播，不重新合成（省字數也不會從句首重唸）
  if(_ttsAudio && _ttsAudio.paused && _ttsIdx >= 0){
    _ttsPlaying = true;
    _updateTTSBtn();
    _ttsAudio.play().catch(()=>{});
    return;
  }
  // 從目前句或第一句開始
  if(_ttsIdx < 0) _ttsIdx = 0;
  _ttsPlaying = true;
  _updateTTSBtn();
  _speakSentence(_ttsIdx);
}

function _speakSentence(idx){
  const sents = _curMaterial?.sentences || [];
  if(idx >= sents.length){ _stopTTS(); toast('朗讀完成 ✓'); return; }
  _ttsIdx = idx;
  _highlightSentence(idx);

  // 取得本次朗讀的世代序號；之後若又啟動新句子，這個序號就不再是最新的
  const mySeq = ++_ttsSeq;
  const advance = ()=>{
    if(mySeq !== _ttsSeq) return;   // 已被新的朗讀取代（調語速／換聲音／點別句／停止）→ 不前進
    if(_ttsPlaying) _speakSentence(idx+1);
  };
  _silenceTTS();                    // 停掉上一句（系統語音與微軟語音都要停）
  if(_engVoice.startsWith('azure:')) _speakAzureSent(idx, mySeq, advance);
  else _speakSystemSent(sents[idx], advance);
}

// 系統語音唸一句
function _speakSystemSent(text, advance){
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = _ttsRate;
  const voices = speechSynthesis.getVoices();
  const enVoice = voices.find(v=>/en[-_]US/i.test(v.lang)) || voices.find(v=>/^en/i.test(v.lang));
  if(enVoice) u.voice = enVoice;
  u.onend   = advance;
  u.onerror = advance;
  speechSynthesis.speak(u);
}

// 微軟語音唸一句（與電子書同一套 Azure 引擎）
async function _speakAzureSent(idx, mySeq, advance){
  const sents = _curMaterial?.sentences || [];
  const voice = _engVoice.slice(6);
  const b64 = await _engAzureAudio(idx, voice);
  if(mySeq !== _ttsSeq) return;               // 等待合成期間被取代
  if(!b64){                                    // 合成失敗 → 這句改用系統語音，不中斷朗讀
    if(!_azureWarned){ toast('微軟語音暫時無法使用，改用系統語音'); _azureWarned = true; }
    if(_ttsPlaying) _speakSystemSent(sents[idx], advance);
    return;
  }
  const a = new Audio('data:audio/mp3;base64,' + b64);
  _ttsAudio = a;
  let done = false;                            // onended／onerror 只結算一次，避免跳句
  const fin = ()=>{ if(done) return; done = true; if(_ttsAudio === a) _ttsAudio = null; advance(); };
  a.onended = fin;
  a.onerror = fin;
  _engPrefetch(idx + 1, voice);                // 先合成下一句，句間不停頓
  if(!_ttsPlaying) return;                     // 合成期間按了暫停：先備好，按播放再唸
  a.play().catch(()=>{                         // 自動播放被擋：這句改用系統語音
    if(done || mySeq !== _ttsSeq) return;
    done = true;
    if(_ttsAudio === a) _ttsAudio = null;
    _speakSystemSent(sents[idx], advance);
  });
}

// 取某一句的微軟語音：有預抓就用預抓的（聲音、語速都要相同才算數）
function _engAzureAudio(idx, voice){
  const key = idx + '|' + voice + '|' + _ttsRate;
  if(_ttsPre && _ttsPre.key === key){ const p = _ttsPre.promise; _ttsPre = null; return p; }
  const text = (_curMaterial?.sentences || [])[idx];
  return (text && window.ttsAzureAudio) ? window.ttsAzureAudio(text, voice, _ttsRate) : Promise.resolve(null);
}
function _engPrefetch(idx, voice){
  const text = (_curMaterial?.sentences || [])[idx];
  if(!text || !window.ttsAzureAudio) return;
  const key = idx + '|' + voice + '|' + _ttsRate;
  if(_ttsPre && _ttsPre.key === key) return;
  _ttsPre = { key, promise: window.ttsAzureAudio(text, voice, _ttsRate) };
}

// 停掉正在唸的句子（系統語音＋微軟語音）
function _silenceTTS(){
  try{ speechSynthesis.cancel(); }catch(e){}
  if(_ttsAudio){ try{ _ttsAudio.pause(); }catch(e){} _ttsAudio = null; }
}

// 聲音選單：有設定 Azure Key 才顯示（與電子書相同規則）
async function _initEngVoiceSel(){
  const sel = document.getElementById('eng-voice-sel');
  if(!sel) return;
  const key   = await getSetting('tts_azure_key','').catch(()=>'');
  const saved = await getSetting('eng_voice','system').catch(()=>'system');
  if(!key){ sel.style.display = 'none'; _engVoice = 'system'; return; }
  sel.innerHTML = '<option value="system">系統語音</option>'
    + ENG_AZURE_VOICES.map(v=>`<option value="${v.id}">${v.name}</option>`).join('');
  _engVoice = ENG_AZURE_VOICES.some(v=>v.id===saved) ? saved : 'system';
  sel.value = _engVoice;
  sel.style.display = '';
}

function setEngVoice(v){
  _engVoice = v;
  _azureWarned = false;
  setSetting('eng_voice', v).catch(()=>{});
  _restartSentence();
}

// 換聲音／語速：正在唸 → 從目前這句重唸；暫停中 → 丟掉已合成的舊音訊（含合成中的），
//   按播放時才用新設定重新合成，不會接著播舊聲音
function _restartSentence(){
  if(_ttsPlaying) _speakSentence(_ttsIdx);
  else { _ttsSeq++; _silenceTTS(); }
}

function _highlightSentence(idx){
  const body = document.getElementById('eng-reader-body');
  if(!body) return;
  body.querySelectorAll('.eng-sent.reading').forEach(el=>el.classList.remove('reading'));
  const cur = body.querySelector(`.eng-sent[data-si="${idx}"]`);
  if(cur){
    cur.classList.add('reading');
    cur.scrollIntoView({behavior:scrollMode(), block:'center'});
  }
}

function _pauseTTS(){
  _ttsPlaying = false;
  if(_ttsAudio) _ttsAudio.pause();            // 微軟語音：停在原處，按播放從這裡接著唸
  else speechSynthesis.cancel();
  _updateTTSBtn();
}

function _stopTTS(){
  _ttsPlaying = false;
  _ttsIdx = -1;
  _ttsSeq++;                                  // 讓等待中的合成結果作廢
  _silenceTTS();
  _ttsPre = null;
  const body = document.getElementById('eng-reader-body');
  if(body) body.querySelectorAll('.eng-sent.reading').forEach(el=>el.classList.remove('reading'));
  _updateTTSBtn();
}

function _updateTTSBtn(){
  const btn = document.getElementById('eng-tts-btn');
  if(btn) btn.textContent = _ttsPlaying ? '⏸ 暫停' : '▶ 朗讀';
}

function setEngRate(r){
  _ttsRate = r;
  const lbl = document.getElementById('eng-rate-lbl');
  if(lbl) lbl.textContent = r.toFixed(1)+'×';
  // _speakSentence 會遞增世代序號並自行停掉舊句，舊句的 onend 因序號不符而失效，不會誤前進
  _restartSentence();
}

// 語速增減（按鈕用，含 0.5~1.5 邊界）
function engRateStep(delta){
  let r = Math.round((_ttsRate + delta)*10)/10;
  r = Math.max(0.5, Math.min(1.5, r));
  setEngRate(r);
}

// ════════ 音檔播放（朗讀 mp3 / 詳解 mp3）════════
// 音檔以 Blob 存在材料物件的 audioRead / audioDetail 欄位（IndexedDB 原生支援 Blob，離線可播）
const _engAudio = { read:null, detail:null };  // Audio 物件
let _engAudioUrls = { read:null, detail:null }; // objectURL（用後釋放）

// 開啟閱讀器時，載入該材料的音檔
// ════════════════════════════════════════════════════════════
// 【英語閱讀器：音檔對照播放】
// ════════════════════════════════════════════════════════════
function _setupAudio(material){
  _teardownAudio();
  const bar = document.getElementById('eng-audio-bar');
  let any = false;
  ['read','detail'].forEach(kind=>{
    const blob = kind==='read' ? material.audioRead : material.audioDetail;
    const row = document.getElementById('eng-audio-'+kind);
    if(blob instanceof Blob){
      const url = URL.createObjectURL(blob);
      _engAudioUrls[kind] = url;
      const audio = new Audio(url);
      audio.preload = 'metadata';
      audio.ontimeupdate = ()=>_updateAudioUI(kind);
      audio.onended = ()=>{ _updateAudioPlayBtn(kind,false); };
      audio.onloadedmetadata = ()=>_updateAudioUI(kind);
      _engAudio[kind] = audio;
      if(row) row.style.display = 'flex';
      any = true;
    } else {
      if(row) row.style.display = 'none';
    }
  });
  if(bar) bar.style.display = any ? 'block' : 'none';
}

function _teardownAudio(){
  ['read','detail'].forEach(kind=>{
    if(_engAudio[kind]){ try{ _engAudio[kind].pause(); }catch(e){} _engAudio[kind]=null; }
    if(_engAudioUrls[kind]){ URL.revokeObjectURL(_engAudioUrls[kind]); _engAudioUrls[kind]=null; }
  });
}

function toggleEngAudio(kind){
  const audio = _engAudio[kind];
  if(!audio) return;
  // 播一個時暫停另一個 + 暫停 TTS
  if(audio.paused){
    _pauseTTS();
    const other = kind==='read' ? 'detail' : 'read';
    if(_engAudio[other] && !_engAudio[other].paused){ _engAudio[other].pause(); _updateAudioPlayBtn(other,false); }
    audio.play().catch(e=>toast('播放失敗：'+e.message));
    _updateAudioPlayBtn(kind,true);
  } else {
    audio.pause();
    _updateAudioPlayBtn(kind,false);
  }
}

function engAudioSeek(kind, val){
  const audio = _engAudio[kind];
  if(!audio || !audio.duration) return;
  audio.currentTime = (val/100)*audio.duration;
}

function _updateAudioUI(kind){
  const audio = _engAudio[kind];
  if(!audio) return;
  const seek = document.getElementById('eng-au-seek-'+kind);
  const time = document.getElementById('eng-au-time-'+kind);
  if(audio.duration){
    if(seek) seek.value = (audio.currentTime/audio.duration)*100;
    if(time) time.textContent = _fmtTime(audio.currentTime)+' / '+_fmtTime(audio.duration);
  }
}

function _updateAudioPlayBtn(kind, playing){
  const btn = document.querySelector('.eng-au-play[data-au="'+kind+'"]');
  if(btn) btn.textContent = playing ? '⏸' : '▶';
}

function _fmtTime(sec){
  if(!isFinite(sec)) return '0:00';
  const m = Math.floor(sec/60), s = Math.floor(sec%60);
  return m+':'+String(s).padStart(2,'0');
}

// ── 音檔管理面板（上傳/移除）──
function openEngAudioMgr(){
  if(!_curMaterial){ toast('請先開啟材料'); return; }
  const m = _curMaterial;
  const ov = document.createElement('div');
  ov.id = 'eng-audio-mgr';
  ov.className = 'ov-sheet-c z420';
  const row = (kind,label,icon)=>{
    const has = (kind==='read'?m.audioRead:m.audioDetail) instanceof Blob;
    return `<div class="eng-aum-row">
      <span class="eng-aum-label">${icon} ${label}</span>
      ${has
        ? `<span class="eng-aum-has">已附加</span><button class="eng-aum-btn del" data-del="${kind}">移除</button>`
        : `<button class="eng-aum-btn" data-add="${kind}">上傳 MP3</button>`}
    </div>`;
  };
  ov.innerHTML = `<div class="eng-sheet">
    <div class="eng-sheet-bar"></div>
    <div class="eng-sheet-title">管理音檔</div>
    <div style="font-size:12px;color:var(--t2);margin-bottom:14px">每篇可附「朗讀」與「詳解」兩個音檔，離線儲存可播放。</div>
    ${row('read','朗讀音檔','📖')}
    ${row('detail','詳解音檔','💡')}
    <button class="eng-sheet-cancel" data-cancel>關閉</button>
  </div>`;
  ov.addEventListener('click', e=>{
    if(e.target===ov || e.target.closest('[data-cancel]')){ ov.remove(); return; }
    const add = e.target.closest('[data-add]');
    if(add){ _pickAudio(add.dataset.add, ov); return; }
    const del = e.target.closest('[data-del]');
    if(del){ _removeAudio(del.dataset.del, ov); return; }
  });
  document.body.appendChild(ov);
}

function _pickAudio(kind, ov){
  const inp = document.createElement('input');
  inp.type='file'; inp.accept='audio/*,.mp3';
  inp.onchange = async ()=>{
    const file = inp.files[0]; if(!file) return;
    try{
      const m = await dg('englishMaterials', _curMaterial.id);
      if(kind==='read') m.audioRead = file; else m.audioDetail = file;
      await dp('englishMaterials', m);
      _curMaterial = m;
      toast('音檔已附加 ✓');
      if(ov) ov.remove();
      _setupAudio(m);  // 重新載入音檔列
    }catch(e){ logError('_pickAudio',e); toast('附加失敗：'+e.message); }
  };
  inp.click();
}

async function _removeAudio(kind, ov){
  try{
    const m = await dg('englishMaterials', _curMaterial.id);
    if(kind==='read') delete m.audioRead; else delete m.audioDetail;
    await dp('englishMaterials', m);
    _curMaterial = m;
    toast('已移除音檔');
    if(ov) ov.remove();
    _setupAudio(m);
  }catch(e){ logError('_removeAudio',e); }
}

// 點句子 → 從該句開始朗讀
function _initReaderDelegation(){
  const body = document.getElementById('eng-reader-body');
  if(!body || body._engBound) return;
  body._engBound = true;
  body.addEventListener('click', e=>{
    const sent = e.target.closest('.eng-sent[data-si]');
    if(sent){
      _ttsIdx = +sent.dataset.si;
      _ttsPlaying = true;
      _updateTTSBtn();
      _speakSentence(_ttsIdx);
    }
  });
}

// ════════ 跟讀糾正（Azure Pronunciation Assessment）════════
// 流程：取得 Azure Token → MediaRecorder 錄音（webm/mp4）
//       → POST 到 Azure Speech REST API（含 Pronunciation Assessment 參數）
//       → 解析 NBest[0].Words[] 逐字顯示發音分數
// 依賴：getSetting('tts_azure_key') 已在 settings.js 存入 IndexedDB

const _AZ_REGION  = 'eastasia';
const _AZ_LANG    = 'en-US';
let   _azPAToken  = null;   // { token, expiry }
let   _mediaRec   = null;   // 目前的 MediaRecorder
let   _recChunks  = [];
let   _recStartTs = 0;      // 錄音起始時間（判斷是否太短）

// ── 前端流量管制（避免觸發 Azure 429）────────────────────────
let   _paLastTs    = -3000; // 上次評估完成時間（初值負，確保第一次不被擋）
let   _paReqTimes  = [];    // 最近請求時間戳（滾動視窗限速用）
let   _paCooldownUntil = 0; // 冷卻截止時間（429 後或正常間隔）
const _PA_GAP_MS   = 3000;  // 兩次評估最小間隔（3 秒）
const _PA_WINDOW_MS= 60000; // 限速視窗（60 秒）
const _PA_MAX_IN_WINDOW = 15; // 視窗內最多請求數（Azure F0 約 20/分，留 buffer）

// 檢查是否可發起評估；可則回 {ok:true}，否則回 {ok:false, wait:剩餘秒數, reason}
// ════════════════════════════════════════════════════════════
// 【發音評估：速率限制】
// ════════════════════════════════════════════════════════════
function _paCanRequest(){
  const now = Date.now();
  // 1. 冷卻中（含 429 後）
  if(now < _paCooldownUntil){
    return { ok:false, wait:Math.ceil((_paCooldownUntil-now)/1000), reason:'cooldown' };
  }
  // 2. 距上次太近
  if(now - _paLastTs < _PA_GAP_MS){
    return { ok:false, wait:Math.ceil((_PA_GAP_MS-(now-_paLastTs))/1000), reason:'gap' };
  }
  // 3. 滾動視窗內請求過多
  _paReqTimes = _paReqTimes.filter(t => now - t < _PA_WINDOW_MS);
  if(_paReqTimes.length >= _PA_MAX_IN_WINDOW){
    const oldest = _paReqTimes[0];
    return { ok:false, wait:Math.ceil((_PA_WINDOW_MS-(now-oldest))/1000), reason:'window' };
  }
  return { ok:true };
}

// 429 後的倒數提示：每秒更新 toast 顯示剩餘秒數
let _cooldownTimer = null;
function _startCooldownToast(secs){
  if(_cooldownTimer){ clearInterval(_cooldownTimer); }
  let left = secs;
  toast(`Azure 請求太頻繁，請等 ${left} 秒…`, 1100);
  _cooldownTimer = setInterval(()=>{
    left--;
    if(left > 0){
      toast(`Azure 請求太頻繁，請等 ${left} 秒…`, 1100);
    } else {
      clearInterval(_cooldownTimer);
      _cooldownTimer = null;
      toast('現在可以繼續跟讀了 ✓', 1800);
    }
  }, 1000);
}

// ── 取得 Azure 授權 Token（10 分鐘有效，自動快取）──────────
async function _getAzToken(){
  const now = Date.now();
  if(_azPAToken && _azPAToken.expiry > now + 30000) return _azPAToken.token;
  const key = await getSetting('tts_azure_key','').catch(()=>'');
  if(!key) throw new Error('請先在「設定」填入 Azure Key');
  const res = await fetch(
    `https://${_AZ_REGION}.api.cognitive.microsoft.com/sts/v1.0/issueToken`,
    { method:'POST', headers:{ 'Ocp-Apim-Subscription-Key': key } }
  );
  if(!res.ok) throw new Error(`Token 取得失敗（HTTP ${res.status}）`);
  const token = await res.text();
  _azPAToken = { token, expiry: now + 9 * 60 * 1000 };
  return token;
}

// ── 停止目前錄音（若有）──────────────────────────────────────
function _stopRecording(){
  if(_mediaRec && _mediaRec.state !== 'inactive') _mediaRec.stop();
  _mediaRec = null;
}

// ── 主入口：點 🎙 按鈕 ────────────────────────────────────────
// 重試這句：定位該句的 🎙 按鈕並重新開始跟讀
function retryRepeat(idx){
  const btn = document.querySelector(`.eng-repeat-row[data-ri="${idx}"] .eng-repeat-btn`);
  if(btn) startRepeat(btn, idx);
}

// ════════════════════════════════════════════════════════════
// 【發音評估：錄音與跟讀】
// ════════════════════════════════════════════════════════════
async function startRepeat(btn, idx){
  // 若正在錄音 → 停止
  if(_mediaRec && _mediaRec.state === 'recording'){
    _stopRecording();
    return;
  }

  const sents = _curMaterial?.sentences || [];
  const original = sents[idx];
  if(!original) return;

  // 前端流量管制：擋下過於頻繁的請求，避免觸發 Azure 429
  const gate = _paCanRequest();
  if(!gate.ok){
    const msg = gate.reason==='cooldown' ? `請稍候 ${gate.wait} 秒再跟讀`
              : gate.reason==='window'   ? `跟讀太頻繁，請休息 ${gate.wait} 秒`
              : `請等 ${gate.wait} 秒再念下一句`;
    toast(msg);
    return;
  }

  // 暫停 TTS 避免干擾麥克風
  if(_ttsPlaying){ _pauseTTS(); }

  // 先確認有 Azure Key（避免錄完才報錯）
  const key = await getSetting('tts_azure_key','').catch(()=>'');
  if(!key){
    toast('請先在「設定」填入 Azure Key 才能使用跟讀糾正');
    return;
  }

  // 取得麥克風權限
  let stream;
  try{
    stream = await navigator.mediaDevices.getUserMedia({ audio:true });
  }catch(e){
    toast('無法開啟麥克風：' + (e.message||e));
    return;
  }

  // 按鈕：錄音中狀態
  const origTxt = btn.textContent;
  btn.textContent = '⏹';
  btn.classList.add('eng-repeat-btn-rec');
  btn.title = '點擊停止錄音';

  _recChunks = [];
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm'
    : 'audio/mp4';
  const rec = new MediaRecorder(stream, { mimeType });
  _mediaRec = rec;

  rec.ondataavailable = e=>{ if(e.data.size>0) _recChunks.push(e.data); };
  rec.onstop = async ()=>{
    stream.getTracks().forEach(t=>t.stop());
    // 還原按鈕
    btn.textContent = origTxt;
    btn.classList.remove('eng-repeat-btn-rec');
    btn.title = '跟讀此句';
    _mediaRec = null;

    const dur = Date.now() - _recStartTs;
    if(dur < 800){ toast('錄音太短，請按住到念完再放開'); _recChunks=[]; return; }
    if(!_recChunks.length){ toast('未收到錄音資料，請重念'); return; }
    const webmBlob = new Blob(_recChunks, { type: mimeType });
    _recChunks = [];
    // 轉成 Azure 最穩定的 WAV(16kHz 單聲道 PCM)再送，解決 webm 空辨識
    _showRepeatLoading(idx);
    let wavBlob;
    try{
      wavBlob = await _webmToWav(webmBlob);
    }catch(e){
      console.error('[AzurePA] WAV 轉換失敗', e);
      _clearRepeatResult(idx);
      toast('音訊處理失敗，請重念');
      return;
    }
    await _assessPronunciation(idx, original, wavBlob, 'audio/wav');
  };

  _recStartTs = Date.now();
  rec.start(100);  // 每 100ms 產生一次資料片段，確保短句也能完整收集
  // 最長 15 秒自動停止
  setTimeout(()=>{ if(rec.state==='recording') rec.stop(); }, 15000);
}

// ── webm/opus → WAV(16kHz 單聲道 PCM 16-bit)──────────────────
// Azure REST 對 WAV PCM 支援最穩定，避免 webm 容器解不出語音(空辨識)
async function _webmToWav(blob){
  const arrayBuf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  const decoded = await ctx.decodeAudioData(arrayBuf);
  ctx.close();

  // 降到 16kHz 單聲道
  const targetRate = 16000;
  const srcCh0 = decoded.getChannelData(0);
  const ratio = decoded.sampleRate / targetRate;
  const outLen = Math.floor(srcCh0.length / ratio);
  const pcm = new Float32Array(outLen);
  for(let i=0; i<outLen; i++){
    pcm[i] = srcCh0[Math.floor(i * ratio)];
  }

  // Float32 → Int16
  const int16 = new Int16Array(outLen);
  for(let i=0; i<outLen; i++){
    const s = Math.max(-1, Math.min(1, pcm[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }

  // 組 WAV header
  const dataSize = int16.length * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const dv = new DataView(buf);
  const wr = (off, str)=>{ for(let i=0;i<str.length;i++) dv.setUint8(off+i, str.charCodeAt(i)); };
  wr(0,'RIFF'); dv.setUint32(4, 36+dataSize, true); wr(8,'WAVE');
  wr(12,'fmt '); dv.setUint32(16,16,true); dv.setUint16(20,1,true);
  dv.setUint16(22,1,true); dv.setUint32(24,targetRate,true);
  dv.setUint32(28,targetRate*2,true); dv.setUint16(32,2,true); dv.setUint16(34,16,true);
  wr(36,'data'); dv.setUint32(40,dataSize,true);
  for(let i=0;i<int16.length;i++) dv.setInt16(44+i*2, int16[i], true);

  return new Blob([buf], { type:'audio/wav' });
}

// ── 送 Azure Pronunciation Assessment REST ────────────────────
// ════════════════════════════════════════════════════════════
// 【發音評估：Azure 評分】
// ════════════════════════════════════════════════════════════
async function _assessPronunciation(idx, original, audioBlob, mimeType){
  _showRepeatLoading(idx);

  let token;
  try{ token = await _getAzToken(); }
  catch(e){ toast(e.message); _clearRepeatResult(idx); return; }

  // Pronunciation Assessment 參數（JSON → base64，UTF-8 乾淨編碼）
  const paObj = {
    ReferenceText:  original,
    GradingSystem:  'HundredMark',
    Granularity:    'Phoneme',
    Dimension:      'Comprehensive',
    EnableMiscue:   true,
  };
  // 用 TextEncoder 產生標準 UTF-8 base64（Azure 要求；舊的 unescape 寫法在某些情況會被拒）
  const paJson  = JSON.stringify(paObj);
  const paBytes = new TextEncoder().encode(paJson);
  let paBin = '';
  paBytes.forEach(b => paBin += String.fromCharCode(b));
  const paHeader = btoa(paBin);

  const url = `https://${_AZ_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1`
    + `?language=${_AZ_LANG}&format=detailed`;

  // Azure REST 音訊格式宣告
  let contentType;
  if(mimeType.includes('wav'))       contentType = 'audio/wav; codecs=audio/pcm; samplerate=16000';
  else if(mimeType.includes('webm')) contentType = 'audio/webm; codecs=opus';
  else if(mimeType.includes('ogg'))  contentType = 'audio/ogg; codecs=opus';
  else if(mimeType.includes('mp4'))  contentType = 'audio/mp4';
  else                               contentType = mimeType;

  let result;
  _paReqTimes.push(Date.now());  // 記錄請求時間（滾動視窗限速）
  try{
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization':           `Bearer ${token}`,
        'Content-Type':            contentType,
        'Pronunciation-Assessment': paHeader,
        'Accept':                  'application/json',
      },
      body: audioBlob,
    });
    if(!res.ok){
      const txt = await res.text().catch(()=>'');
      if(res.status === 429){
        // Azure 速率限制：進入 30 秒冷卻 + 友善倒數提示
        _paCooldownUntil = Date.now() + 30000;
        _clearRepeatResult(idx);
        _startCooldownToast(30);
        console.warn('[AzurePA] 429 限流，冷卻 30 秒');
        return;
      }
      throw new Error(`Azure HTTP ${res.status}：${txt.slice(0,120)}`);
    }
    result = await res.json();
  }catch(e){
    _clearRepeatResult(idx);
    toast('評估失敗：' + e.message);
    console.error('[AzurePA]', e);
    return;
  }

  _clearRepeatResult(idx);

  // 先檢查辨識狀態：沒聽到語音時明確提示，而非顯示 0 分誤導
  const status = result?.RecognitionStatus;
  console.log('[AzurePA] 辨識結果:', { status, hasNBest:!!result?.NBest?.length, raw:result });
  if(status && status !== 'Success'){
    const msg = status === 'InitialSilenceTimeout' ? '沒偵測到聲音，請靠近麥克風後重念'
              : status === 'NoMatch' ? '聽不清楚，請大聲清晰地重念一次'
              : status === 'BabbleTimeout' ? '背景太吵，請在安靜環境重念'
              : `辨識未成功（${status}）`;
    toast(msg);
    return;
  }
  if(!result?.NBest?.length){
    toast('沒收到發音資料，請重念一次');
    return;
  }

  _paLastTs = Date.now();  // 評估完成，更新間隔基準
  _showPAResult(idx, original, result);
}

function _showRepeatLoading(idx){
  _clearRepeatResult(idx);
  const body = document.getElementById('eng-reader-body');
  if(!body) return;
  const div = document.createElement('div');
  div.className = 'eng-repeat-res';
  div.dataset.ri = idx;
  div.innerHTML = '<span style="color:var(--t2)">⏳ Azure 評估中…</span>';
  _insertAfterSent(body, idx, div);
}
function _clearRepeatResult(idx){
  document.getElementById('eng-reader-body')
    ?.querySelectorAll(`.eng-repeat-res[data-ri="${idx}"]`)
    .forEach(el=>el.remove());
}
function _insertAfterSent(body, idx, el){
  const anchor = body.querySelector(`.eng-repeat-row[data-ri="${idx}"]`)
               || body.querySelector(`.eng-sent[data-si="${idx}"]`);
  if(anchor?.nextSibling) anchor.parentNode.insertBefore(el, anchor.nextSibling);
  else if(anchor) anchor.after(el);
}

// ── 解析並顯示結果 ────────────────────────────────────────────
// ════════════════════════════════════════════════════════════
// 【發音評估：結果顯示】
// ════════════════════════════════════════════════════════════
function _showPAResult(idx, original, result){
  const body = document.getElementById('eng-reader-body');
  if(!body) return;

  const nb    = result?.NBest?.[0];
  // 分數位置因 Azure 版本而異：優先讀 PronunciationAssessment 物件，
  // 若該物件為空（此帳號的回傳），分數直接攤平在 NBest[0] 頂層
  const pa    = nb?.PronunciationAssessment || {};
  const src   = (pa.AccuracyScore != null) ? pa : (nb || {});

  const accScore   = Math.round(src.AccuracyScore     ?? 0);
  const fluScore   = Math.round(src.FluencyScore      ?? 0);
  const compScore  = Math.round(src.CompletenessScore ?? 0);
  const totalScore = Math.round(src.PronScore ?? ((accScore + fluScore + compScore) / 3));

  const words = nb?.Words || [];

  // 若分數全 0 但有辨識文字 → 真的沒評估，印出結構供診斷
  if(accScore===0 && fluScore===0 && compScore===0 && words.length){
    console.warn('[AzurePA] 分數全0，NBest[0]：', nb);
    toast('發音評估未回傳分數，請看 Console 診斷');
  }

  const scoreColor = s => s>=90 ? 'var(--grn,#4caf7d)' : s>=70 ? 'var(--org,#f5a623)' : 'var(--red,#e05c57)';

  const wordsHtml = words.map(w=>{
    // 每字分數同樣優先讀 PronunciationAssessment，否則讀 word 頂層
    const wpa = w.PronunciationAssessment || {};
    const ws  = Math.round((wpa.AccuracyScore ?? w.AccuracyScore) ?? 0);
    const err = (wpa.ErrorType ?? w.ErrorType) ?? 'None';
    const badge = err==='Omission'  ? '<sup class="eng-pa-err">漏</sup>'
                : err==='Insertion' ? '<sup class="eng-pa-err">多</sup>' : '';
    return `<span class="eng-pa-word" style="color:${scoreColor(ws)}" title="準確度 ${ws}%">`
         + `${esc(w.Word)}${badge}</span>`;
  }).join(' ');

  const div = document.createElement('div');
  div.className = 'eng-repeat-res';
  div.dataset.ri = idx;
  div.innerHTML = `
    <div class="eng-pa-scores">
      <div class="eng-pa-score-item">
        <span class="eng-pa-score-val" style="color:${scoreColor(accScore)}">${accScore}</span>
        <span class="eng-pa-score-lbl">準確度</span>
      </div>
      <div class="eng-pa-score-item">
        <span class="eng-pa-score-val" style="color:${scoreColor(fluScore)}">${fluScore}</span>
        <span class="eng-pa-score-lbl">流暢度</span>
      </div>
      <div class="eng-pa-score-item">
        <span class="eng-pa-score-val" style="color:${scoreColor(compScore)}">${compScore}</span>
        <span class="eng-pa-score-lbl">完整度</span>
      </div>
      <div class="eng-pa-score-item eng-pa-score-total">
        <span class="eng-pa-score-val" style="color:${scoreColor(totalScore)}">${totalScore}</span>
        <span class="eng-pa-score-lbl">綜合</span>
      </div>
    </div>
    <div class="eng-pa-words">${wordsHtml || '<span style="color:var(--t2)">（未偵測到語音）</span>'}</div>
    <div id="eng-pa-hist-${idx}" class="eng-pa-hist"></div>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px">
      <span style="font-size:10px;color:var(--t2)">辨識：${esc(nb?.Display || nb?.Lexical || '—')}</span>
      <button class="eng-pa-retry" onclick="retryRepeat(${idx})" title="重試這句">🔄 重試</button>
    </div>`;

  _insertAfterSent(body, idx, div);
  div.scrollIntoView({ behavior:scrollMode(), block:'nearest' });
  // 記錄練習歷史並顯示趨勢（不阻塞畫面）
  _recordPAHistory(idx, totalScore);
}

// 記錄某句的跟讀練習歷史（存進 material），並更新趨勢顯示
// ════════════════════════════════════════════════════════════
// 【發音評估：練習歷史與趨勢】
// ════════════════════════════════════════════════════════════
async function _recordPAHistory(idx, score){
  try{
    if(!_curMaterial?.id) return;
    const m = await dg('englishMaterials', _curMaterial.id);
    if(!m) return;
    if(!m.paHistory) m.paHistory = {};
    const key = String(idx);
    if(!m.paHistory[key]) m.paHistory[key] = [];
    m.paHistory[key].push({ s: score, t: Date.now() });
    // 每句最多保留最近 20 筆，避免無限增長
    if(m.paHistory[key].length > 20) m.paHistory[key] = m.paHistory[key].slice(-20);
    await dp('englishMaterials', m);
    _renderPAHistory(idx, m.paHistory[key]);
  }catch(e){ logError('_recordPAHistory', e); }
}

// 顯示某句的練習次數、最佳分、最近趨勢
function _renderPAHistory(idx, hist){
  const el = document.getElementById(`eng-pa-hist-${idx}`);
  if(!el || !hist?.length) return;
  const times = hist.length;
  const best = Math.max(...hist.map(h=>h.s));
  // 最近 8 次的迷你趨勢（▁▂▃▄▅▆▇█ 依分數高低）
  const bars = '▁▂▃▄▅▆▇█';
  const recent = hist.slice(-8);
  const spark = recent.map(h=>{
    const lv = Math.min(7, Math.max(0, Math.round(h.s/100*7)));
    return bars[lv];
  }).join('');
  // 與前一次比較的箭頭
  let trend = '';
  if(hist.length >= 2){
    const diff = hist[hist.length-1].s - hist[hist.length-2].s;
    trend = diff > 0 ? `<span class="eng-pa-up">▲${diff}</span>`
          : diff < 0 ? `<span class="eng-pa-down">▼${Math.abs(diff)}</span>`
          : `<span class="eng-pa-flat">＝</span>`;
  }
  el.innerHTML = `<span class="eng-pa-hist-spark">${spark}</span>`
    + `<span class="eng-pa-hist-stat">練習 ${times} 次 · 最佳 ${best}</span>`
    + trend;
}


let _pdfLib = null;
// ════════════════════════════════════════════════════════════
// 【工具：外部函式庫載入】
// ════════════════════════════════════════════════════════════
async function _ensurePdfLib(){
  if(_pdfLib) return _pdfLib;
  await _loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  _pdfLib = lib;
  return lib;
}
let _tess = null;
async function _ensureTesseract(){
  if(_tess) return _tess;
  await _loadScript('https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.0.4/tesseract.min.js');
  _tess = window.Tesseract;
  return _tess;
}
function _loadScript(src){
  return new Promise((resolve,reject)=>{
    if([...document.scripts].some(s=>s.src===src)){ resolve(); return; }
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = ()=>reject(new Error('載入失敗：'+src));
    document.head.appendChild(s);
  });
}

// ════════ 初始化委派 ════════
function _initEnglish(){
  _initEngListDelegation();
  _initReaderDelegation();
}
// ════════ 公開 API ════════
// ★ 排在初始化之前：初始化若拋錯會中斷 IIFE，導致整個模組的函式
//   都掛不上 window，畫面上所有 onclick 變成 "xxx is not defined"。
const English = {
  renderEnglish, openEngUpload, openMaterial, closeMaterial,
  toggleEngTTS, setEngRate, engRateStep, setEngVoice,
  openEngAudioMgr, toggleEngAudio, engAudioSeek,
  startRepeat, retryRepeat,
  splitEngSentences: _splitSentences,   // 考試英文重點（engexam.js）把閱讀題組轉成教材時用
};
window.English = English;
Object.assign(window, English);

// 初始化（包 try/catch：失敗不影響已匯出的 API）
const _safeInitEnglish = ()=>{ try{ _initEnglish(); }catch(e){ logError('_initEnglish', e); } };
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', _safeInitEnglish);
else _safeInitEnglish();

})();
