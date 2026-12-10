// ════════════════════════════════════════════════════════════
// 【AI】Gemini 共用（v4.99）：金鑰、呼叫、照片縮圖、設定畫面，以及答題、單字本、計畫表的 AI 輔助
//   金鑰存 settings 'gemini_api_key'（還原時不蓋掉本機的，見 settings.js _CONN_KEYS）
//   原則：AI 只補充、填表，存之前一定給你看、讓你改；官方答案、原本的詳解、題庫一律不改
//   參考：Notosaurus（拍講義 → AI 擬卡 → 你修改後才加入）、Gullak（一句話記帳由 LLM 解析）
// ════════════════════════════════════════════════════════════
const _AI_KEY = 'gemini_api_key';
const _AI_MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest'];   // 前一個忙線（503）或找不到就換下一個
async function aiHasKey(){ return !!String(await getSetting(_AI_KEY, '') || '').trim(); }

// schema 有給：回傳 JSON；沒給：回傳文字
async function aiCall(parts, schema){
  const key = String(await getSetting(_AI_KEY, '') || '').trim();
  if(!key){ aiSettings(); throw new Error('請先填 Gemini 金鑰'); }
  if(!navigator.onLine) throw new Error('沒有網路，請稍後再試');
  const body = JSON.stringify({ contents:[{ parts }], generationConfig:Object.assign({ temperature:0 },
    schema ? { responseMimeType:'application/json', responseSchema:schema } : {}) });
  let err;
  for(const m of _AI_MODELS) for(let n = 0; n < 2; n++){
    let r, j;
    if(n) await new Promise(ok => setTimeout(ok, 2000));
    try{
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`,
        { method:'POST', headers:{ 'Content-Type':'application/json', 'x-goog-api-key':key }, body, signal:AbortSignal.timeout?.(60000) });
      j = await r.json().catch(() => ({}));
    }catch(e){ throw new Error(e.name === 'TimeoutError' ? 'AI 太久沒回應，請再試一次' : '連不上 AI 服務，請檢查網路'); }
    if(r.status === 404){ err = new Error('找不到模型'); break; }
    if(r.status === 503 || r.status === 500){ err = new Error('Google 的 AI 現在太忙（' + r.status + '），請過幾分鐘再試'); continue; }
    if(!r.ok) throw new Error(/API key|API_KEY|PERMISSION/i.test(j.error?.message || '') || r.status === 403 ? '金鑰無效或沒有權限' :
      r.status === 429 ? '今天的免費額度用完了，請稍後再試' : 'AI 服務錯誤 ' + r.status);
    const t = j.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
    if(!t) throw new Error('AI 沒有回答，請再試一次');
    if(!schema) return t.trim();
    try{ return JSON.parse(t); }catch(e){ throw new Error('AI 回答的格式不對，請再試一次'); }
  }
  throw err;
}
// 照片縮到長邊 max px 的 JPEG（夠讀字，傳得快）→ { b64, url }
function aiImg(file, max = 1600, q = 0.85){
  return new Promise((ok, no) => {
    const u = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      const url = c.toDataURL('image/jpeg', q); ok({ url, b64:url.split(',')[1] });
    };
    img.onerror = () => { URL.revokeObjectURL(u); no(new Error('讀不到這張照片')); };
    img.src = u;
  });
}
const aiPic = b64 => ({ inline_data:{ mime_type:'image/jpeg', data:b64 } });
// 選照片：📷 直接開相機（capture）或 🖼 相簿；App 外殼沒標 capture 只會開相簿
function aiPick(){
  return new Promise(ok => {
    const ov = document.createElement('div'); ov.className = 'ov-sheet-c z400';
    ov.innerHTML = `<div class="eng-sheet"><div class="eng-sheet-bar"></div><div class="eng-up-opts">
      <label class="eng-up-opt"><span class="eu-ic">📷</span><span class="eu-tx"><b>拍照</b></span><input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="eng-up-opt"><span class="eu-ic">🖼</span><span class="eu-tx"><b>從相簿選</b></span><input type="file" accept="image/*" hidden></label></div>
      <button class="eng-sheet-cancel" data-cancel>取消</button></div>`;
    const done = f => { ov.remove(); ok(f || null); };
    ov.onclick = e => { if(e.target === ov || e.target.closest('[data-cancel]')) done(); };
    ov.querySelectorAll('input').forEach(i => i.onchange = () => done(i.files[0]));
    document.body.appendChild(ov);
  });
}
const aiBusy = (btn, on, txt) => { if(btn){ btn.disabled = on; if(txt) btn.textContent = txt; } };
const aiTxt = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^#+\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ').replace(/\n/g, '<br>');

// ── 設定 ─────────────────────────────────────────────────
//   extra：記帳那邊多放的設定（整理名稱、保留收據照片）
async function aiSettings(extra){
  const has = await aiHasKey();
  _ldSheet('ai-set', '🤖 AI 輔助', `
    <label class="ld-lbl">Gemini 金鑰</label>
    <input id="ai-key" type="password" class="plan-ed-input" placeholder="${has ? '已設定（要換才填）' : '貼上金鑰'}" autocomplete="off">
    <div class="gc-dim">到 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> 用 Google 帳號免費申請。金鑰只存在這台裝置和你的雲端備份。<br>
      用到的地方：記帳拍收據／一句話記帳／月摘要、答題 AI 解說與申論批改、拍筆記出題、單字本補意思、計畫表一句話排行程。
      AI 只幫忙填、補充說明，存之前都會讓你確認；官方答案和題庫不會被改。</div>
    <div class="plan-ed-actions">${has ? '<button class="plan-ed-del" onclick="_aiKeySave(true)">清除金鑰</button>' : ''}<button class="plan-ed-save" onclick="_aiKeySave()">儲存</button></div>
    ${extra || ''}`);
}
async function _aiKeySave(clear){
  const v = clear ? '' : document.getElementById('ai-key').value.trim();
  if(!clear && !v){ toast('請貼上金鑰'); return; }
  await setSetting(_AI_KEY, v);
  toast(clear ? '金鑰已清除' : '金鑰已儲存 ✓');
  document.getElementById('ai-set')?.remove();
}

// ── 答題：AI 解說（選擇題）、AI 批改（申論題）────────────────
//   官方答案為準；條文從法規資料庫找（題目的關聯法條＋題幹裡寫到的），給 AI 對照，避免亂編條號
async function _aiLaws(qu, n = 4){
  const refs = (typeof qLawRefs === 'function' ? qLawRefs(qu) : []).map(r => r.ref).slice(0, n);
  if(!refs.length) return '';
  const laws = await da('laws');
  return refs.map(ref => {
    const l = _lawMatch(ref, laws).matched[0];
    return l && l.content && !l.content.startsWith('data:') ? `【${l.lawName} ${l.article || ''}】${l.content.slice(0, 700)}` : '';
  }).filter(Boolean).join('\n');
}
const _aiQText = qu => (qu.groupStem ? '【題組】' + qu.groupStem.replace(/§\w+§/g, '') + '\n' : '') + qu.stem;
const _AI_QC = new Map();   // 同一題同一個選法，這次開 App 內不重問
async function aiQBtns(qu){
  const el = document.getElementById('qai'); if(!el) return;
  el.innerHTML = ''; el.style.display = 'none';
  if(!await aiHasKey() || S.quiz.q[S.quiz.idx] !== qu) return;
  el.style.display = 'block';
  if(qu.type === 'mc'){
    if(!qu.answer) return (el.style.display = 'none');
    el.innerHTML = `<button class="ai-qbtn" onclick="aiExplain(this)">🤖 AI 解說${(S.quiz._sel || {})[qu.id] && (S.quiz._ok || {})[qu.id] === false ? '：為什麼選錯' : ''}</button><div class="ai-qout"></div>`;
  } else el.innerHTML = `<div class="ai-qrow"><button class="ai-qbtn" onclick="aiGrade(this)">🤖 AI 批改打的答案</button>
    <button class="ai-qbtn" onclick="aiGrade(this,1)">📷 拍手寫答案批改</button></div><div class="ai-qout"></div>`;
}
async function aiExplain(btn){
  const qu = S.quiz.q[S.quiz.idx], out = btn.nextElementSibling, sel = (S.quiz._sel || {})[qu.id] || '', k = qu.id + '|' + sel;
  try{
    aiBusy(btn, true, '⏳ AI 解說中…');
    let t = _AI_QC.get(k);
    if(!t){
      const opts = Object.entries(qu.options || {}).map(([o, v]) => `(${o}) ${v}`).join('\n');
      const alt = _altKeys(qu);
      t = await aiCall([{ text:`你是台灣警察特考的解題老師。請用繁體中文解說這題選擇題。
規則：一律以「官方答案」為準，不可改判或說官方答案錯；有爭議只能寫「此題可能有爭議，請查官方釋疑」。條號只能用下面提供的條文或你非常確定的，不確定就不寫條號。不要重複題目。300 字以內。
格式：
✅ 正解理由：…
${sel && (S.quiz._ok || {})[qu.id] === false ? '❌ 你選的 (' + sel.split('').join(')(') + ') 錯在哪：…\n' : ''}💡 記憶重點：…（一兩句）

題目：${_aiQText(qu)}
${opts}
官方答案：(${qu.answer.split('').join(')(')})${alt.length ? '（也接受：' + alt.join('、') + '）' : ''}${qu.answerFree ? '（官方一律給分）' : ''}
${sel ? '考生選：(' + sel.split('').join(')(') + ')' : ''}
${qu.note ? '原本的詳解（可參考，以官方答案為準）：' + qu.note.slice(0, 1500) : ''}
${await _aiLaws(qu)}` }]);
      _AI_QC.set(k, t);
    }
    if(S.quiz.q[S.quiz.idx] !== qu) return;
    out.innerHTML = `<div class="ai-qtx">${aiTxt(_mapNote(t, qu))}</div><small>AI 補充說明，僅供參考；以官方答案與原本的詳解為準。</small>`;
    btn.remove();
  }catch(e){ toast(e.message || String(e), 3500); aiBusy(btn, false, '🤖 AI 解說'); }
}
async function aiGrade(btn, photo){
  const qu = S.quiz.q[S.quiz.idx], out = btn.closest('#qai').querySelector('.ai-qout');
  let ans = (document.getElementById('qes-input')?.value || '').trim(), pic = null;
  if(photo){ const f = await aiPick(); if(!f) return; pic = (await aiImg(f, 2000).catch(e => toast(e.message)))?.b64; if(!pic) return; }
  else if(ans.length < 10){ toast('先在上面的框打你的答案，或用「拍手寫答案」'); return; }
  const btns = btn.parentElement.querySelectorAll('button');
  try{
    btns.forEach(b => b.disabled = true); btn.textContent = '⏳ 批改中…';
    const r = await aiCall([{ text:`你是台灣警察特考申論題閱卷老師。依參考答案與條文批改考生答案，繁體中文。
規則：只依題目、參考答案、提供的條文判斷；條號不確定就不寫。每點一句話，具體指出缺了哪個爭點、要件、條文或結論。
完成度：0–100，代表涵蓋參考答案重點的程度（不是正式分數）。${pic ? '考生答案在照片裡（手寫），先讀出內容再批改；讀不清楚的地方在 advice 說明。' : ''}

題目：${_aiQText(qu)}
參考答案：${String(qu.answerEs || qu.answer || '（無）').slice(0, 4000)}
${(qu.mustKeywords || []).length ? '關鍵概念：' + qu.mustKeywords.join('、') : ''}
${await _aiLaws(qu)}
${pic ? '' : '考生答案：' + ans.slice(0, 4000)}` }].concat(pic ? [aiPic(pic)] : []), {
      type:'OBJECT', properties:{ score:{ type:'INTEGER' }, good:{ type:'ARRAY', items:{ type:'STRING' } }, missing:{ type:'ARRAY', items:{ type:'STRING' } },
        wrong:{ type:'ARRAY', items:{ type:'STRING' } }, advice:{ type:'STRING' } }, required:['score', 'good', 'missing', 'wrong', 'advice'] });
    if(S.quiz.q[S.quiz.idx] !== qu) return;
    const li = (t, a) => a && a.length ? `<div class="ai-gh">${t}</div><ul>${a.map(x => '<li>' + esc(x) + '</li>').join('')}</ul>` : '';
    out.innerHTML = `<div class="ai-qtx"><div class="ai-score">完成度 <b>${Math.max(0, Math.min(100, r.score | 0))}</b>%</div>
      ${li('✅ 寫到的', r.good)}${li('⚠ 漏掉的', r.missing)}${li('❌ 寫錯的', r.wrong)}${r.advice ? '<div class="ai-gh">💡 建議</div>' + aiTxt(r.advice) : ''}</div>
      <small>AI 批改僅供參考，不是正式評分。</small>`;
  }catch(e){ toast(e.message || String(e), 3500); }
  finally{ btns.forEach(b => b.disabled = false); btn.textContent = photo ? '📷 拍手寫答案批改' : '🤖 AI 批改打的答案'; }
}

// ── 拍筆記或講義出題：AI 擬題 → 你勾選、改科目 → 加入題庫（考試別「筆記出題」，不混進官方考古題）──
async function aiNotesQ(){
  if(!await aiHasKey()){ aiSettings(); return; }
  const f = await aiPick(); if(!f) return;
  toast('⏳ AI 讀筆記、出題中…', 15000);
  let L;
  try{
    L = await aiCall([{ text:`這是讀書筆記、講義或課本的照片（台灣警察特考）。只根據照片裡寫的內容，出 5 題四選一單選題，繁體中文。
規則：不可加入照片沒有的知識；答案必須能在照片內容找到依據；錯誤選項要像真的、但依照片內容明確是錯的；note 寫正解理由（引用照片內容），law 寫題目相關的法規條號（照片有寫才填，沒有留空）；subject 寫最可能的科目（例：刑法、警察法規、行政法、憲法）。照片看不出內容就回空陣列。` },
      aiPic((await aiImg(f, 2000)).b64)], { type:'ARRAY', items:{ type:'OBJECT', properties:{ stem:{ type:'STRING' },
        A:{ type:'STRING' }, B:{ type:'STRING' }, C:{ type:'STRING' }, D:{ type:'STRING' }, answer:{ type:'STRING', enum:['A', 'B', 'C', 'D'] },
        note:{ type:'STRING' }, law:{ type:'STRING' }, subject:{ type:'STRING' } }, required:['stem', 'A', 'B', 'C', 'D', 'answer', 'note', 'law', 'subject'] } });
  }catch(e){ toast(e.message || String(e), 3500); return; }
  L = (Array.isArray(L) ? L : []).filter(q => q.stem && q.A && q.B && q.C && q.D && 'ABCD'.includes(q.answer));
  if(!L.length){ toast('照片看不出可以出題的內容，請拍清楚一點'); return; }
  const subs = (await getSubjectList('mc')).map(x => x.name), sub0 = L[0].subject || '';
  const ov = _ldSheet('ai-nq', '📷 筆記出題', `<div class="gc-dim">勾選要的題目再加入題庫（考試別「筆記出題」，不會混進官方考古題）。加入後可在題庫編輯。</div>
    <label class="ld-lbl">科目</label><input class="plan-ed-input" id="ai-nq-sub" list="ai-nq-subs" value="${esc(sub0)}"><datalist id="ai-nq-subs">${subs.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    ${L.map((q, i) => `<label class="ai-nq"><input type="checkbox" checked data-i="${i}"><div><b>${i + 1}. ${esc(q.stem)}</b>
      ${'ABCD'.split('').map(k => `<div class="${k === q.answer ? 'ok' : ''}">(${k}) ${esc(q[k])}</div>`).join('')}<small>${esc(q.note)}${q.law ? '｜' + esc(q.law) : ''}</small></div></label>`).join('')}
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_aiNotesSave()">加入題庫</button></div>`, true);
  ov._L = L;
}
async function _aiNotesSave(){
  const ov = document.getElementById('ai-nq'); if(!ov) return;
  const sub = document.getElementById('ai-nq-sub').value.trim();
  if(!sub){ toast('請填科目'); return; }
  const pick = [...ov.querySelectorAll('input[data-i]:checked')].map(b => ov._L[b.dataset.i]);
  if(!pick.length){ toast('沒有勾選'); return; }
  const n0 = (await da('questions')).filter(q => q.exam === '筆記出題' && q.subject === sub).length, now = Date.now();
  for(const [i, q] of pick.entries()){
    const d = { type:'mc', stem:q.stem.trim(), options:{ A:q.A, B:q.B, C:q.C, D:q.D }, answer:q.answer, answerEs:'', subject:sub, year:'', exam:'筆記出題',
      num:String(n0 + i + 1), note:(q.note || '').trim() + '\n（AI 依筆記照片出題）', hlColor:'', isNumberQ:false, groupStem:'', groupId:'', groupOrder:0,
      relatedLaws:q.law ? q.law.split(/[,，、]/).map(s => ({ ref:s.trim() })).filter(r => r.ref) : [], starred:false, createdAt:now + i,
      reviewLevel:0, nextReview:now, lastReview:null, wrongCount:0, correctStreak:0, difficultyScore:5 };
    d.searchBlob = (d.stem + ' ' + sub + ' 筆記出題 ' + d.num).toLowerCase();
    await dp('questions', d);
  }
  ov.remove();
  toast(`已加入 ${pick.length} 題（考試別「筆記出題」・${sub}）`, 3500);
  window.renderHome?.();
}

// ── 單字本：AI 查意思、詞性、例句 ─────────────────────────
async function aiVocab(w){
  return aiCall([{ text:`英文單字或片語：「${w}」。給台灣警察特考考生用：meaning 寫詞性和最常用的繁體中文意思（例：(n.) 搜索票；令狀），警察、法律相關的意思優先；example 寫一句簡短的英文例句（警察或法律情境優先）。` }],
    { type:'OBJECT', properties:{ meaning:{ type:'STRING' }, example:{ type:'STRING' } }, required:['meaning', 'example'] });
}

// ── 計畫表：一句話排行程 ─────────────────────────────────
async function aiPlanLine(btn){
  const inp = document.getElementById('ai-pl'), s = (inp?.value || '').trim(); if(!s) return;
  const t0 = today(), wd = '日一二三四五六'[new Date().getDay()];
  try{
    aiBusy(btn, true, '⏳');
    const r = await aiCall([{ text:`今天是 ${t0}（星期${wd}）。把這句話變成一個行程：「${s}」
date：哪一天（YYYY-MM-DD，「下週三」指下個星期的星期三）；start／end：HH:MM（沒說結束就開始後 1 小時；沒說時間就 allday 為 true）；
allday 跨好幾天時 to 填最後一天；remind：提前幾分鐘提醒，只能是 -1（不提醒）、0、5、10、15、30、60、1440，沒說就 -1；title 簡短；note 放地點、要帶的東西，沒有就空字串。` }],
      { type:'OBJECT', properties:{ title:{ type:'STRING' }, date:{ type:'STRING' }, start:{ type:'STRING' }, end:{ type:'STRING' }, allday:{ type:'BOOLEAN' },
        to:{ type:'STRING' }, remind:{ type:'INTEGER' }, note:{ type:'STRING' } }, required:['title', 'date', 'allday', 'remind'] });
    if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error('看不出是哪一天，請寫清楚日期');
    const hm = v => /^\d{1,2}:\d{2}$/.test(v || '') ? _hhmmToMin(v.padStart(5, '0')) : null;
    const st = hm(r.start);
    document.getElementById('plan-editor-ov')?.remove();
    await _openPlanEditor(r.date, null, st != null ? st : 540);
    const $ = id => document.getElementById(id);
    $('plan-ed-title').value = String(r.title || s).slice(0, 60);
    if(r.note) $('plan-ed-note').value = r.note.slice(0, 500);
    if(r.allday){ $('plan-ed-ad').checked = true; $('plan-ed-from').value = r.date; if(/^\d{4}-\d{2}-\d{2}$/.test(r.to || '') && r.to >= r.date) $('plan-ed-to').value = r.to; _planEdSync(); }
    else{ const en = hm(r.end); if(en != null && st != null && en > st) $('plan-ed-end').value = _minToHHMM(en); }
    if(_PLAN_REMIND.some(x => x[0] === r.remind)) $('plan-ed-remind').value = r.remind;
    toast('已填好，請確認後按儲存', 3000);
  }catch(e){ toast(e.message || String(e), 3500); aiBusy(btn, false, '✨'); }
}
