// ══ stats.js — 統計分析 + AI 弱點診斷 + 考題匯出（出題趨勢）══════════
// 依賴：db.js(getDangerLevel), utils.js(getWrong/today/dl/esc), data.js
// 公開 API：renderStats / clearWrongAts / buildAI / copyAI / dlAI / updateAIExport / exportAI

(function(){
'use strict';

let _dchart = null;

// 作答結果三態：true 答對、false 答錯、null 不計分（申論題、無標準答案）。
// ★ 過去用 !a.correct 判斷答錯，會把申論的 null 也算成錯，污染所有錯誤統計。
const _isWrong    = a => a.correct === false;
const _isAnswered = a => a.correct === true || a.correct === false;
const _pct = (n, d) => d ? Math.round(n / d * 100) : 0;
const _daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };

// 每題的作答彙總（一次掃過 attempts，避免 qs.find 巢狀迴圈）
function _attemptStats(ats){
  const m = new Map();
  for(const a of ats){
    if(!_isAnswered(a)) continue;
    let s = m.get(a.qid);
    if(!s){ s = { n:0, wrong:0 }; m.set(a.qid, s); }
    s.n++; if(_isWrong(a)) s.wrong++;
  }
  return m;
}

// 最近一個尚未到期的倒數（考試日）
async function _nextExam(){
  const cds = await da('countdowns').catch(() => []);
  const t = today();
  const up = (cds || []).filter(c => c.date && c.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
  if(!up) return null;
  const days = Math.ceil((new Date(up.date) - new Date(t)) / 86400000);
  return { name: up.name || '考試', date: up.date, days };
}

// ════════════════════════════════════════════════════════════
// 【統計頁渲染】
// ════════════════════════════════════════════════════════════
// 錯因分布：答錯後在題目下方點選的原因（attempts.wrongReason），每種附對策與「練這類題」
//   可練的題目＝目前標著這個錯因的題目（題目的 wrongWhy，以最後一次標記為準）
const _WHY_TIP = {
  '觀念不會':'回記憶庫讀那一章，再做「篇章練習」',
  '記錯數字或要件':'用「數字魔鬼」和記憶庫的數字口訣',
  '看錯題目':'作答前先圈出「不」「非」「錯誤」',
  '二選一猜錯':'比對兩個選項差在哪個要件',
  '粗心':'放慢，送出前再看一次題幹',
};
function _renderWhy(qs, ats){
  const box = document.getElementById('why-box');
  if(!box) return;
  const list = Object.keys(_WHY_TIP);
  const cnt = Object.fromEntries(list.map(w => [w, 0]));
  ats.forEach(a => { if(a.correct === false && cnt[a.wrongReason] !== undefined) cnt[a.wrongReason]++; });
  const total = list.reduce((s, w) => s + cnt[w], 0);
  if(!total){
    box.innerHTML = '<div style="font-size:12px;color:var(--t2);line-height:1.7">還沒有資料。選擇題答錯後，在解析上方點一下「這題錯在」的原因，這裡就會統計哪一種錯最多，並可以只練那一類的題目。</div>';
    return;
  }
  const max = Math.max(...list.map(w => cnt[w]));
  box.innerHTML = list.map(w => {
    const n = qs.filter(q => q.wrongWhy === w).length;
    return `<div class="why-row">
      <span class="why-name">${esc(w)}<span class="why-tip">${esc(_WHY_TIP[w])}</span></span>
      <span class="wl-bar"><i style="width:${max ? cnt[w] / max * 100 : 0}%;background:${cnt[w] === max ? 'var(--red)' : 'var(--org)'}"></i></span>
      <span class="why-n">${cnt[w]}</span>
      ${n ? `<button class="btn bg why-go" onclick="practiceWhy('${escJs(w)}')">▶ 練 ${n} 題</button>` : '<span></span>'}
    </div>`;
  }).join('') + '<div class="wl-hint">數字是標記次數。「練 N 題」是目前標著這個錯因的題目；重做答對後錯因仍保留，答錯時可以改標。</div>';
}
async function practiceWhy(w){  try{
  const pool = (await da('questions')).filter(q => q.wrongWhy === w);
  if(!pool.length){ toast('沒有標記這個錯因的題目'); return; }
  startQWithPool(shuffleUnits(pool).flat(), '🧭 ' + w);
  }catch(e){ logError('practiceWhy', e); }}

async function _renderWeakLaws(){
  const el = document.getElementById('weak-laws');
  if(!el || typeof lawWeakRank !== 'function') return;
  const list = await lawWeakRank(8, 2);
  el.innerHTML = list.length ? list.map(w => {
    const color = w.rate >= 80 ? 'var(--grn)' : w.rate >= 60 ? 'var(--org)' : 'var(--red)';
    return `<button class="wl-row" onclick="practiceLawQs('${escJs(w.lawName)}',${w.artNum})" title="練習這條的相關考題">
      <span class="wl-name">${esc(w.label)}</span>
      <span class="wl-bar"><i style="width:${w.rate}%;background:${color}"></i></span>
      <span class="wl-rate" style="color:${color}">${w.rate}%</span>
      <span class="wl-meta">${w.count} 題・${w.tries} 次 ›</span>
    </button>`;
  }).join('') + '<div class="wl-hint">點任一條直接練習相關考題。題目要有「關聯法條」或在題幹寫明條號（且資料庫有該法規）才會計入。</div>'
  : '<div style="font-size:12px;color:var(--t2);line-height:1.7">還沒有足夠資料。題目填上「關聯法條」（或題幹寫明「○○法第X條」）、每條作答 2 次以上，就會列出最常錯的法條。</div>';
}

// v4.89 複習預測（未來 7 天每天到期幾題）、各科熟練度、模擬考成績走勢
//   熟練＝FSRS 穩定度 7 天以上（沒有 FSRS 資料的用 reviewLevel 3 以上＝間隔 7 天以上）；學習中＝做過但還沒熟；沒做過＝從沒排程
function _mkSpark(hist){
  const h = (hist || []).filter(x => typeof x.score === 'number');
  if(h.length < 2) return '';
  const W = 300, H = 60, xs = i => 6 + i * (W - 12) / (h.length - 1), ys = v => H - 6 - v / 100 * (H - 12);
  return `<svg class="mk-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="模擬考分數走勢">
    <line x1="0" x2="${W}" y1="${ys(60)}" y2="${ys(60)}" class="mk-sp-60"/>
    <polyline points="${h.map((x, i) => xs(i) + ',' + ys(x.score)).join(' ')}"/>
    ${h.map((x, i) => `<circle cx="${xs(i)}" cy="${ys(x.score)}" r="2.5"><title>${esc(String(x.at || ''))} ${esc(String(x.score))} 分</title></circle>`).join('')}</svg>`;
}
async function _renderForecast(qs, ats){
  const el = document.getElementById('fc-box'); if(!el) return;
  const day = 86400000, t0 = new Date(); t0.setHours(23, 59, 59, 999);
  const mc = qs.filter(q => q.type === 'mc' && hasAnswerKey(q));
  const fc = Array.from({ length:7 }, (_, i) => mc.filter(q => (q.nextReview || 0) <= +t0 + i * day && (i === 0 || (q.nextReview || 0) > +t0 + (i - 1) * day)).length);
  const mx = Math.max(1, ...fc), wd = '日一二三四五六';
  const sub = {};
  mc.forEach(q => {
    const s = sub[q.subject || '未分類'] || (sub[q.subject || '未分類'] = { a:0, b:0, c:0 });
    if(q.reviewLevel == null) s.c++;
    else if(q.fsrs ? q.fsrs.stability >= 7 : q.reviewLevel >= 3) s.a++; else s.b++;
  });
  const [streak, hist] = await Promise.all([window.studyStreak ? studyStreak(ats) : 0, getSetting('mock_history', [])]);
  const cap = reviewCap(), left = reviewLeft(ats, fc[0]);
  el.innerHTML = `<div class="fc-meta">🔥 連續學習 <b>${streak}</b> 天${cap ? `・每日上限 ${cap} 題，今天還有 ${left} 題` : ''}</div>
    <div class="fc-bars">${fc.map((n, i) => { const d = new Date(+t0 + i * day);
      return `<div class="fc-d"><b>${n}</b><i style="height:${Math.round(n / mx * 56)}px"></i><span>${i ? (i === 1 ? '明天' : '週' + wd[d.getDay()]) : '今天'}</span></div>`; }).join('')}</div>
    <div class="wl-hint">每天到期的題數（今天含之前沒做完的）。某天特別多，可以提前做一些。</div>
    <div class="fc-sub-h"><span>各科熟練度</span><span class="fc-lg"><i class="a"></i>熟練 <i class="b"></i>學習中 <i class="c"></i>沒做過</span></div>
    ${Object.entries(sub).sort((x, y) => (x[1].a / (x[1].a + x[1].b + x[1].c)) - (y[1].a / (y[1].a + y[1].b + y[1].c))).map(([s, v]) => { const n = v.a + v.b + v.c;
      return `<div class="fc-sr"><span class="fc-sn" title="${esc(s)}">${esc(s)}</span><span class="fc-st"><i class="a" style="width:${v.a / n * 100}%"></i><i class="b" style="width:${v.b / n * 100}%"></i><i class="c" style="width:${v.c / n * 100}%"></i></span><span class="fc-sp">${Math.round(v.a / n * 100)}%</span></div>`; }).join('') || '<div class="wl-hint">還沒有選擇題</div>'}
    <div class="wl-hint">熟練＝記憶穩定度 7 天以上（大約一週後還記得）。</div>
    ${(hist || []).length ? `<div class="fc-sub-h"><span>模擬考成績（最近 ${hist.length} 次）</span><span>最近 <b>${esc(String(hist[hist.length - 1].score))}</b> 分</span></div>${_mkSpark(hist)}` : ''}`;
}

async function renderStats(){  try{
  window.lrStats?.(document.getElementById('lr-stats')).catch?.(e => logError('lrStats', e));   // v4.70 法規閱讀紀錄
  const [qs, ats] = await Promise.all([da('questions'), da('attempts')]);
  const qById = new Map(qs.map(q => [q.id, q]));
  const answered = ats.filter(_isAnswered);
  const correct = answered.filter(a => a.correct).length;
  document.getElementById('st-q').textContent = qs.length;
  document.getElementById('st-a').textContent = answered.length;
  document.getElementById('st-r').textContent = answered.length ? _pct(correct, answered.length) + '%' : '—';

  // 各科正確率 = 該科答對次數 ÷ 該科作答次數
  // ★ 原本除以「該科題數」，題庫越大正確率越低，與實際表現無關
  const subMap = {};
  for(const a of ats){
    const q = qById.get(a.qid); if(!q) continue;
    const s = q.subject || '未分類';
    const d = subMap[s] || (subMap[s] = { n:0, ok:0, time:0, tn:0 });
    if(_isAnswered(a)){ d.n++; if(a.correct) d.ok++; }
    if(a.responseTime){ d.time += a.responseTime; d.tn++; }
  }
  const bars = document.getElementById('subj-bars');
  const rows = Object.entries(subMap).filter(([, d]) => d.n);
  bars.innerHTML = rows.length ? rows
    .sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n)
    .map(([s, d]) => {
      const r = _pct(d.ok, d.n);
      const avgT = d.tn ? Math.round(d.time / d.tn / 1000) : 0;
      const color = r >= 80 ? 'var(--grn)' : r >= 60 ? 'var(--org)' : 'var(--red)';
      return `<div class="sr">
        <div class="sn" title="${esc(s)}">${esc(s)}</div>
        <div class="sbw"><div class="sbar" style="width:${r}%;background:${color}"></div></div>
        <div class="sp">${r}%</div>
        <div style="font-size:11px;color:var(--t2);width:40px;text-align:right">${avgT}s</div>
      </div>`;
    }).join('')
    : '<div style="font-size:12px;color:var(--t2)">尚無作答記錄</div>';

  // 弱點法條：題目的關聯法條＋題幹裡寫到的條號，彙整成「哪幾條最常錯」，點一下就練那條的題
  _renderWeakLaws().catch(e => logError('weakLaws', e));
  _renderForecast(qs, ats).catch(e => logError('forecast', e));
  try{ _renderWhy(qs, ats); }catch(e){ logError('renderWhy', e); }

  // 學習軌跡：最近 30 天，畫面顯示 7 天，左右滑動查看
  const totalDays = 30, visibleDays = 7;
  const labels = [], data = [];
  for(let i = totalDays - 1; i >= 0; i--){
    const ds = _daysAgo(i);
    labels.push(ds.slice(5));
    data.push(ats.filter(a => a.date === ds).length);
  }
  const ctx = document.getElementById('dchart');
  document.getElementById('dchart-note')?.classList.toggle('hide', data.slice(-visibleDays).some(n => n > 0));
  if(_dchart) _dchart.destroy();
  const chartWrap = ctx?.parentElement;
  if(chartWrap){
    chartWrap.style.overflowX = 'auto';
    chartWrap.style.overflowY = 'hidden';
    chartWrap.style.webkitOverflowScrolling = 'touch';
    chartWrap.style.scrollSnapType = 'x mandatory';
    setTimeout(() => { chartWrap.scrollLeft = chartWrap.scrollWidth; }, 100);
  }
  const barW = Math.round((chartWrap?.clientWidth || 320) / visibleDays);
  if(ctx){
    ctx.style.width = (barW * totalDays) + 'px';
    ctx.style.height = '110px';
    ctx.width = barW * totalDays;
    ctx.height = 110;
  }
  _dchart = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: '#58a6ff55', borderColor: '#58a6ff',
      borderWidth: 1, borderRadius: 4, barThickness: Math.max(18, barW - 8) }] },
    options: { animation: false, responsive: false, plugins: { legend: { display: false } },
      scales: {
        y: { beginAtZero: true, ticks: { color: '#8b949e', maxTicksLimit: 4 }, grid: { color: '#30363d' } },
        x: { ticks: { color: '#8b949e', maxRotation: 0 }, grid: { display: false } }
      } }
  });

  // 危險等級分佈
  const dangerMap = { '🔴':0, '🟠':0, '🟡':0, '🟢':0 };
  qs.forEach(q => { dangerMap[getDangerLevel(q, ats)]++; });
  document.getElementById('wrong-subs').innerHTML = Object.entries(dangerMap).map(([lv, cnt]) =>
    `<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">
      <span style="font-size:16px">${lv}</span>
      <div style="flex:1;background:var(--bg3);border-radius:3px;height:8px;overflow:hidden">
        <div style="height:8px;border-radius:3px;background:var(--acc);width:${qs.length ? cnt / qs.length * 100 : 0}%"></div>
      </div>
      <span style="font-size:12px;color:var(--t2)">${cnt} 題</span>
    </div>`).join('');

  // 高頻錯誤關鍵概念
  const kwMap = {};
  for(const a of ats){
    if(!_isWrong(a)) continue;
    (qById.get(a.qid)?.keywords || []).forEach(kw => { kwMap[kw] = (kwMap[kw] || 0) + 1; });
  }
  document.getElementById('kw-cloud').innerHTML =
    Object.entries(kwMap).sort((a, b) => b[1] - a[1]).slice(0, 20)
      .map(([kw, cnt]) => `<span class="tag" style="font-size:${Math.min(14, 10 + cnt)}px">${esc(kw)}(${cnt})</span>`).join('');

  _fillExportFilters(qs);
  }catch(e){ logError('renderStats', e); }}

async function clearWrongAts(){  try{
  const ats = await da('attempts');
  const wrong = ats.filter(_isWrong);
  if(!wrong.length){ toast('目前無錯誤記錄'); return; }
  if(!await askConfirm('清除錯誤記錄','確定刪除 ' + wrong.length + ' 筆錯誤作答記錄？\n正確作答記錄保留，此操作無法復原。','刪除')) return;
  for(const a of wrong) await dd('attempts', a.id);
  toast('已刪除 ' + wrong.length + ' 筆錯誤記錄 ✓');
  renderStats();
  }catch(e){ logError('clearWrongAts', e); }}

// 題目內容（給 AI 看的精簡格式；選項同一行以節省長度）
function _qText(q, maxStem){
  const stem = (q.stem || '').replace(/\s+/g, ' ').trim();
  const lines = [maxStem && stem.length > maxStem ? stem.slice(0, maxStem) + '…' : stem];
  const opts = Object.entries(q.options || {}).map(([k, v]) => `(${k})${String(v).replace(/\s+/g, ' ').trim()}`);
  if(q.type !== 'es' && opts.length) lines.push(opts.join(' '));
  return lines.join('\n');
}
function _qMeta(q, st){
  const parts = [];
  if(q.type === 'es'){
    const es = (q.answerEs || '').replace(/\s+/g, ' ').trim();
    if(es) parts.push('參考答案：' + (es.length > 300 ? es.slice(0, 300) + '…' : es));
  } else parts.push('答：' + (q.answer || '（未填）'));
  if((q.keywords || []).length) parts.push('概念：' + q.keywords.join('、'));
  const laws = (q.relatedLaws || []).map(r => r.ref || r.lawName).filter(Boolean);
  if(laws.length) parts.push('法條：' + laws.join('、'));
  if(st && st.wrong) parts.push(`我錯${st.wrong}次／作答${st.n}次`);
  return parts.join('｜');
}

// ════════════════════════════════════════════════════════════
// 【AI 弱點診斷】依作答紀錄產生報告，貼給 AI 取得個人化建議
// ════════════════════════════════════════════════════════════
async function buildAI(){  try{
  const [qs, ats] = await Promise.all([da('questions'), da('attempts')]);
  const answered = ats.filter(_isAnswered);
  if(!answered.length){ toast('尚無作答記錄，先練習一些題目再產生'); return; }
  const qById = new Map(qs.map(q => [q.id, q]));
  const qStat = _attemptStats(ats);
  const exam = await _nextExam();
  const d7 = _daysAgo(7);

  // 整體與近 7 天對比
  const recent = answered.filter(a => a.date >= d7), older = answered.filter(a => a.date < d7);
  const rateAll = _pct(answered.filter(a => a.correct).length, answered.length);
  const rate7 = _pct(recent.filter(a => a.correct).length, recent.length);
  const rateOld = _pct(older.filter(a => a.correct).length, older.length);
  const reviewDue = qs.filter(q => isReviewDue(q)).length;   // 與首頁、今日複習同一判斷
  const untouched = qs.filter(q => q.type === 'mc' && !qStat.has(q.id)).length;

  // 各科：作答、正確率、近 7 天正確率、平均秒數
  const sub = {};
  for(const a of answered){
    const q = qById.get(a.qid); if(!q) continue;
    const d = sub[q.subject || '未分類'] || (sub[q.subject || '未分類'] = { n:0, ok:0, rn:0, rok:0, t:0, tn:0 });
    d.n++; if(a.correct) d.ok++;
    if(a.date >= d7){ d.rn++; if(a.correct) d.rok++; }
    if(a.responseTime){ d.t += a.responseTime; d.tn++; }
  }
  const subRows = Object.entries(sub).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);

  // 關鍵概念與法條：錯誤次數＋錯誤率（至少作答 2 次才列，避免 1 次失手就上榜）
  const kw = {}, law = {};
  for(const a of answered){
    const q = qById.get(a.qid); if(!q) continue;
    const w = _isWrong(a) ? 1 : 0;
    (q.keywords || []).forEach(k => { const d = kw[k] || (kw[k] = { n:0, w:0 }); d.n++; d.w += w; });
    (q.relatedLaws || []).forEach(r => { const k = r.ref || r.lawName; if(!k) return;
      const d = law[k] || (law[k] = { n:0, w:0 }); d.n++; d.w += w; });
  }
  const topBy = (m, n) => Object.entries(m).filter(([, d]) => d.w && d.n >= 2)
    .sort((a, b) => b[1].w - a[1].w || b[1].w / b[1].n - a[1].w / a[1].n).slice(0, n);

  // 記憶斷層：近 7 天內，同一概念在 2 個以上不同日子答錯
  const gapDays = {};
  for(const a of recent){
    if(!_isWrong(a)) continue;
    (qById.get(a.qid)?.keywords || []).forEach(k => { (gapDays[k] || (gapDays[k] = new Set())).add(a.date); });
  }
  const gaps = Object.entries(gapDays).filter(([, s]) => s.size >= 2).sort((a, b) => b[1].size - a[1].size).slice(0, 8);

  // 危險題（附完整題目與答案，讓 AI 能逐題講解）
  const lvOrder = { '🔴':0, '🟠':1 };
  const danger = qs.filter(q => q.type === 'mc' && qStat.has(q.id))
    .map(q => ({ q, lv: getDangerLevel(q, ats) }))
    .filter(x => x.lv in lvOrder)
    .sort((a, b) => lvOrder[a.lv] - lvOrder[b.lv] || qStat.get(b.q.id).wrong - qStat.get(a.q.id).wrong)
    .slice(0, 12);

  // 不穩題：最近一次雖答對但作答超過 40 秒（多半是猜的或觀念模糊）
  const lastAt = new Map();
  for(const a of answered){
    const p = lastAt.get(a.qid);
    if(!p || a.date > p.date || (a.date === p.date && (a.id || 0) > (p.id || 0))) lastAt.set(a.qid, a);
  }
  const shaky = [...lastAt.values()].filter(a => a.correct && a.hesitationFlag)
    .map(a => qById.get(a.qid)).filter(q => q && q.type === 'mc').slice(0, 8);

  const L = [];
  L.push('# 警察特考 弱點診斷報告');
  L.push(`> 產生：${new Date().toLocaleString('zh-TW')}` + (exam ? `｜${exam.name}：${exam.date}（剩 ${exam.days} 天）` : ''));
  L.push('');
  L.push('## 整體');
  L.push(`- 題庫 ${qs.length} 題｜作答 ${answered.length} 次｜整體正確率 ${rateAll}%`);
  L.push(`- 近 7 天正確率 ${recent.length ? rate7 + '%' : '—'}（${recent.length} 次）；更早 ${older.length ? rateOld + '%' : '—'}（${older.length} 次）`);
  L.push(`- 待複習 ${reviewDue} 題｜從未作答的選擇題 ${untouched} 題`);
  L.push('');
  L.push('## 各科表現（由弱到強）');
  L.push('| 科目 | 作答 | 正確率 | 近7天 | 平均秒數 |');
  L.push('|---|---|---|---|---|');
  subRows.forEach(([s, d]) => L.push(`| ${s} | ${d.n} | ${_pct(d.ok, d.n)}% | ${d.rn ? _pct(d.rok, d.rn) + '%' : '—'} | ${d.tn ? Math.round(d.t / d.tn / 1000) : '—'} |`));
  const kwTop = topBy(kw, 12), lawTop = topBy(law, 8);
  if(kwTop.length){
    L.push('', '## 高頻錯誤概念（錯誤次數／作答次數）');
    kwTop.forEach(([k, d]) => L.push(`- ${k}：錯 ${d.w}／${d.n}（${_pct(d.w, d.n)}%）`));
  }
  if(lawTop.length){
    L.push('', '## 常錯法條');
    lawTop.forEach(([k, d]) => L.push(`- ${k}：錯 ${d.w}／${d.n}`));
  }
  if(gaps.length){
    L.push('', '## 記憶斷層（近 7 天在不同日子反覆答錯）');
    gaps.forEach(([k, s]) => L.push(`- ${k}（${s.size} 天）`));
  }
  if(danger.length){
    L.push('', '## 危險題（最近連錯或最後一次答錯）');
    danger.forEach(({ q, lv }, i) => {
      L.push('', `**${i + 1}. ${lv} ${q.year || ''}${q.exam ? ' ' + q.exam : ''} ${q.subject || ''} 第${q.num || '?'}題**`);
      L.push(_qText(q, 200));
      L.push(_qMeta(q, qStat.get(q.id)));
    });
  }
  if(shaky.length){
    L.push('', '## 不穩題（答對但猶豫超過 40 秒）');
    shaky.forEach(q => L.push(`- [${q.subject || ''}] ${(q.stem || '').replace(/\s+/g, ' ').slice(0, 60)}…｜答：${q.answer || ''}`));
  }
  L.push('', '---', '## 請你協助');
  L.push(`我是警察，正在準備${exam ? `「${exam.name}」（${exam.date}，剩 ${exam.days} 天）` : '升官等考試'}。請根據以上資料：`);
  L.push('1. 依嚴重程度排出我的前 5 個弱點，說明判斷依據（請看正確率與近 7 天的變化）');
  if(danger.length) L.push('2. 逐題講解「危險題」：正確觀念、錯誤選項錯在哪、易混淆的點（條列、精簡）');
  L.push(`3. ${exam ? `為剩下的 ${exam.days} 天` : '為接下來幾週'}排出每週複習重點，弱科優先，並保留考前總複習時間`);
  L.push('4. 高頻錯誤概念請整理成比較表或記憶口訣');
  if(shaky.length) L.push('5. 不穩題請提示快速判斷的關鍵字');

  S.aiMd = L.join('\n');
  document.getElementById('ai-md').textContent = S.aiMd;
  const out = document.getElementById('ai-out');
  out.classList.remove('hide');
  out.scrollIntoView({ behavior:scrollMode(), block: 'nearest' });
  toast('診斷報告已產生 ✓');
  }catch(e){ logError('buildAI', e); }}

async function _copy(text){
  try{ await navigator.clipboard.writeText(text); toast('已複製，貼到 ChatGPT／Claude 即可 ✓'); }
  catch(e){ toast('無法存取剪貼簿，請改用下載'); }
}
function copyAI(){ if(S.aiMd) _copy(S.aiMd); }
function dlAI(){ if(S.aiMd) dl(S.aiMd, '弱點診斷_' + today() + '.md', 'text/markdown'); }

// ════════════════════════════════════════════════════════════
// 【考題匯出】依條件篩選，連同分析指令給 AI 找出題趨勢
// ════════════════════════════════════════════════════════════
const _AX_SOFT_LIMIT = 120000;   // 超過約 12 萬字，AI 一次多半讀不完

function _fillExportFilters(qs){
  const sel = (id, opts, keepAll) => {
    const el = document.getElementById(id); if(!el) return;
    const cur = el.value;
    el.innerHTML = (keepAll ? `<option value="">${keepAll}</option>` : '')
      + opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
    if([...el.options].some(o => o.value === cur)) el.value = cur;
  };
  const uniq = f => [...new Set(qs.map(f).filter(Boolean))];
  const years = uniq(q => q.year).sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0));
  sel('ax-sub', uniq(q => q.subject).sort(), '全部科目');
  sel('ax-exam', uniq(q => q.exam).sort(), '全部考試別');
  sel('ax-y1', years, '最早');
  sel('ax-y2', years, '最新');
  updateAIExport();
}

async function _exportSet(){
  const [qs, ats] = await Promise.all([da('questions'), da('attempts')]);
  const v = id => document.getElementById(id)?.value || '';
  const f = { sub: v('ax-sub'), exam: v('ax-exam'), y1: v('ax-y1'), y2: v('ax-y2'),
              type: v('ax-type') || 'all', scope: v('ax-scope') || 'all' };
  const yn = y => parseInt(y) || 0;
  const wrong = f.scope === 'wrong' ? getWrong(qs, ats) : null;
  const list = qs.filter(q =>
    (!f.sub || q.subject === f.sub) &&
    (!f.exam || q.exam === f.exam) &&
    (!f.y1 || yn(q.year) >= yn(f.y1)) &&
    (!f.y2 || yn(q.year) <= yn(f.y2)) &&
    (f.type === 'all' || q.type === f.type) &&
    (f.scope !== 'wrong' || wrong.has(q.id)) &&
    (f.scope !== 'star' || q.starred))
    .sort((a, b) => yn(b.year) - yn(a.year) || (a.exam || '').localeCompare(b.exam || '')
      || (a.subject || '').localeCompare(b.subject || '') || (parseInt(a.num) || 0) - (parseInt(b.num) || 0));
  return { list, f, qStat: _attemptStats(ats) };
}

function _filterLabel(f){
  const y = f.y1 || f.y2 ? `${f.y1 || '最早'}–${f.y2 || '最新'}` : '全部';
  const type = { all:'全部', mc:'選擇題', es:'申論題' }[f.type];
  const scope = { all:'全部題目', wrong:'只含錯題', star:'只含收藏' }[f.scope];
  return `科目 ${f.sub || '全部'}｜年度 ${y}｜考試別 ${f.exam || '全部'}｜題型 ${type}｜${scope}`;
}

async function _exportMd({ list, f, qStat }){
  const exam = await _nextExam();
  const L = ['# 考題資料（供 AI 分析出題趨勢）',
    `> ${_filterLabel(f)}｜共 ${list.length} 題｜產生 ${today()}`, '',
    '## 請你分析',
    '1. 依年度統計各「關鍵概念」與「法條」出現次數，列出在 2 個以上年度重複出現的考點',
    '2. 比較近 3 年與更早年度：哪些考點變熱門、哪些變冷門',
    '3. 若含多個考試別，說明各考試別的出題偏好差異',
    '4. 依出題頻率排出最該準備的前 15 個考點，每個附一句重點',
    `5. 推測${exam ? `「${exam.name}」（${exam.date}）` : '下一次考試'}可能的出題方向`,
    '6. 題目後標「我錯 N 次」的是我的弱點，請特別指出「高頻又常錯」的考點',
    ''];
  let head = '', lastGroup = '';
  for(const q of list){
    const h = `## ${q.year || '未知年度'}｜${q.exam || '未分類'}｜${q.subject || '未分類'}`;
    if(h !== head){ L.push(h, ''); head = h; lastGroup = ''; }
    if(q.groupId && q.groupStem && q.groupId !== lastGroup){
      L.push('〔題組〕' + q.groupStem.replace(/\s+/g, ' ').trim(), '');
      lastGroup = q.groupId;
    }
    L.push(`**${q.num || '?'}.** ` + _qText(q), _qMeta(q, qStat.get(q.id)), '');
  }
  return L.join('\n');
}

function _exportJson({ list, f, qStat }){
  // 只留分析需要的欄位：排除手寫標註（base64，很大）、搜尋索引與複習排程等內部欄位
  return JSON.stringify({
    generatedAt: new Date().toISOString(), filters: _filterLabel(f), count: list.length,
    questions: list.map(q => ({
      year: q.year || '', exam: q.exam || '', subject: q.subject || '', num: q.num || '',
      type: q.type, stem: q.stem || '', groupStem: q.groupStem || undefined,
      options: q.type === 'es' ? undefined : q.options,
      answer: q.type === 'es' ? undefined : q.answer,
      answerEs: q.type === 'es' ? (q.answerEs || '') : undefined,
      keywords: q.keywords || [],
      relatedLaws: (q.relatedLaws || []).map(r => r.ref || r.lawName).filter(Boolean),
      myAttempts: qStat.get(q.id)?.n || 0, myWrong: qStat.get(q.id)?.wrong || 0,
    })),
  }, null, 2);
}

async function updateAIExport(){  try{
  const info = document.getElementById('ax-info'); if(!info) return;
  const set = await _exportSet();
  if(!set.list.length){ info.textContent = '沒有符合條件的題目'; info.classList.remove('warn'); return; }
  const len = (await _exportMd(set)).length;
  const big = len > _AX_SOFT_LIMIT;
  const size = len >= 10000 ? `約 ${(len / 10000).toFixed(1)} 萬字` : `約 ${len} 字`;
  info.textContent = `符合 ${set.list.length} 題・${size}`
    + (big ? '　內容偏長，AI 可能讀不完，建議縮小年度或科目' : '');
  info.classList.toggle('warn', big);
  }catch(e){ logError('updateAIExport', e); }}

async function exportAI(kind){  try{
  const set = await _exportSet();
  if(!set.list.length){ toast('沒有符合條件的題目'); return; }
  const tag = (set.f.sub || '全部科目') + '_' + today();
  if(kind === 'json') return dl(_exportJson(set), '考題_' + tag + '.json', 'application/json');
  const md = await _exportMd(set);
  if(kind === 'md') return dl(md, '考題_' + tag + '.md', 'text/markdown');
  _copy(md);
  }catch(e){ logError('exportAI', e); }}

// ════════ 公開 API ════════
const Stats = { _mkSpark, renderStats, practiceWhy, clearWrongAts, buildAI, copyAI, dlAI, updateAIExport, exportAI };
window.Stats = Stats;
Object.assign(window, Stats);

})();
