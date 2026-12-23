// ════════════════════════════════════════════════════════════
// 【計畫表（行事曆）】日／週／月檢視
// 資料存 settings（跟著雲端備份走）：
//   plan_YYYY-MM-DD = [{id,title,start,end,color,done,remind,note}]   單日事件（start/end＝當日分鐘數，9:30 = 570）
//   planrecur  = [{id,title,start,end,color,remind,note,freq,wd,from,until,skip:[],done:[]}]   重複事件（v4.80）
//                freq：daily 每天／weekdays 週一到五／weekly 每週（wd＝星期幾，0＝日）／monthly 每月（from 的那一號）
//   planallday = [{id,title,from,to,color,note}]   全天／跨日事件（v4.80；from、to 含）
// 過去日期唯讀，今日與未來可編輯。v4.80 起不再自動刪掉兩週前的計畫（月曆、搜尋要看得到）
// Google 日曆同步在 gcal.js；里程碑在 milestone.js
// ════════════════════════════════════════════════════════════

let _planOffset = 0;          // 0=今日，-1=昨日，+1=明日（週、月檢視：所在的週、月）
let _planView = (()=>{ try{ return localStorage.getItem('yc_plan_view') || 'day'; }catch(e){ return 'day'; } })();
let _planMonthSel = null;     // 月檢視選到的那一天
const _PLAN_START_H = 6;      // 時間軸起始（6:00）
const _PLAN_END_H   = 24;     // 時間軸結束（24:00）
const _PLAN_PXH     = 56;     // 每小時像素高度
const _PLAN_COLORS  = ['#6ea8fe','#4caf7d','#e0a020','#c87de0','#e05c8a'];
const _PLAN_WD = ['日','一','二','三','四','五','六'];
const _PLAN_REMIND = [[-1,'不提醒'],[0,'準時'],[5,'5 分鐘前'],[10,'10 分鐘前'],[15,'15 分鐘前'],[30,'30 分鐘前'],[60,'1 小時前'],[1440,'前一天']];

function _planDateKey(offset){
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return ymd(d);
}
function _planDate(key){ const [y,m,d] = key.split('-').map(Number); return new Date(y, m-1, d); }
function _planOffsetOf(key){ const t = new Date(); t.setHours(0,0,0,0); return Math.round((_planDate(key) - t) / 86400000); }
function _planAddDays(key, n){ const d = _planDate(key); d.setDate(d.getDate() + n); return ymd(d); }

function _planLabel(offset){
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const wd = _PLAN_WD[d.getDay()];
  const rel = offset === 0 ? '今日' : offset === -1 ? '昨日' : offset === 1 ? '明日' : '';
  return { md:`${d.getMonth()+1}/${d.getDate()}`, wd, rel, isToday: offset===0 };
}

async function _getPlanEvents(dateKey){
  try{
    const v = await getSetting('plan_' + dateKey);
    if(Array.isArray(v)) return v;
    return [];
  }catch(e){ return []; }
}

async function _savePlanEvents(dateKey, events){
  try{ await setSetting('plan_' + dateKey, events); }catch(e){ logError('savePlanEvents', e); }
  _planChanged();
}
async function _planList(key){ const v = await getSetting(key, []); return Array.isArray(v) ? v : []; }
async function _planSaveList(key, list){ await setSetting(key, list); _planChanged(); }
// 有改動：通知 Google 日曆同步（gcal.js，有開才會送）、重排手機系統提醒（sys-native.js，App 才有）
function _planChanged(){ if(typeof gcalSoon === 'function') gcalSoon(); window.ycSysSoon?.(); }

function _planEsc(s){
  return (s||'').replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
}

function _minToHHMM(m){
  const h = Math.floor(m/60), mm = m%60;
  return `${String(h).padStart(2,'0')}:${String(mm).padStart(2,'0')}`;
}

// 重複事件在這一天有沒有
function _planRecurOn(r, key){
  if(!r.from || key < r.from || (r.until && key > r.until) || (r.skip||[]).includes(key)) return false;
  const d = _planDate(key), wd = d.getDay();
  if(r.freq === 'daily') return true;
  if(r.freq === 'weekdays') return wd >= 1 && wd <= 5;
  if(r.freq === 'weekly') return (r.wd && r.wd.length ? r.wd : [_planDate(r.from).getDay()]).includes(wd);
  if(r.freq === 'monthly'){
    const want = _planDate(r.from).getDate();
    const last = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
    return d.getDate() === Math.min(want, last);   // 31 號的每月事件：小月放在最後一天
  }
  return false;
}
function _planRecurText(r){
  const f = r.freq === 'daily' ? '每天' : r.freq === 'weekdays' ? '週一到週五' : r.freq === 'monthly' ? '每月 ' + _planDate(r.from).getDate() + ' 號'
    : '每週' + (r.wd && r.wd.length ? r.wd : [_planDate(r.from).getDay()]).slice().sort().map(w=>_PLAN_WD[w]).join('、');
  return f + (r.until ? '，到 ' + r.until.slice(5).replace('-','/') : '');
}

// 一次讀齊（日、週、月檢視、搜尋、同步共用）
async function _planLoadAll(){
  const [recur, allday, ms] = await Promise.all([_planList('planrecur'), _planList('planallday'),
    typeof _getMilestones === 'function' ? _getMilestones() : []]);
  const gc = typeof gcalCached === 'function' ? await gcalCached() : [];
  return { recur, allday, ms:(ms||[]).filter(m=>m.start && m.end), gc };
}
// 某一天的全部事件：timed（時間軸）＋ allday（全天列）
async function _planDay(key, all){
  all = all || await _planLoadAll();
  const own = (await _getPlanEvents(key)).map(e => ({ ...e, kind:'one' }));
  const rec = all.recur.filter(r => _planRecurOn(r, key)).map(r => ({ id:'r_' + r.id, title:r.title, start:r.start, end:r.end,
    color:r.color, remind:r.remind, note:r.note, done:(r.done||[]).includes(key), kind:'recur', rr:r }));
  const gTimed = [], gAll = [];
  all.gc.forEach(g => {
    if(g.allDay){ if(g.start <= key && key <= (g.end || g.start)) gAll.push(g); return; }
    const s = new Date(g.start), e = new Date(g.end);
    const d0 = _planDate(key), d1 = new Date(d0.getTime() + 86400000);
    if(s < d1 && e > d0){
      const sm = s < d0 ? 0 : s.getHours()*60 + s.getMinutes();
      const em = e >= d1 ? 1440 : e.getHours()*60 + e.getMinutes();
      gTimed.push({ id:'g_' + g.gid, title:g.title, start:sm, end:Math.max(sm + 15, em), color:g.color || '#9aa0a6', kind:'g', g });
    }
  });
  const ad = all.allday.filter(a => a.from <= key && key <= (a.to || a.from)).map(a => ({ ...a, kind:'allday' }));
  const msOn = all.ms.map((m,i)=>({ ...m, _i:i })).filter(m => m.start <= key && key <= m.end);
  return { timed:[...own, ...rec, ...gTimed], allday:[...ad, ...gAll.map(g=>({ id:'g_'+g.gid, title:g.title, color:g.color||'#9aa0a6', kind:'g', g }))], ms:msOn };
}
const _MS_COLORS = ['#6ea8fe','#4caf7d','#e0a020','#c87de0','#e05c8a','#3fb8c4'];

// 計算事件重疊分欄（像 Google Calendar：重疊的事件並排）
function _layoutEvents(events){
  const sorted = [...events].sort((a,b)=> a.start - b.start || a.end - b.end);
  const columns = [];
  sorted.forEach(ev => {
    let placed = false;
    for(let i=0;i<columns.length;i++){
      if(ev.start >= columns[i]){ ev._col = i; columns[i] = ev.end; placed = true; break; }
    }
    if(!placed){ ev._col = columns.length; columns.push(ev.end); }
  });
  const totalCols = Math.max(1, columns.length);
  sorted.forEach(ev => { ev._totalCols = totalCols; });
  return sorted;
}

// ── 外框：日／週／月切換、前後翻、Google 同步鈕 ───────────────
function planSetView(v){
  _planView = v;
  try{ localStorage.setItem('yc_plan_view', v); }catch(e){}
  renderPlan();
}
function _planHeadHtml(title, rel, relCls){
  const seg = [['day','日'],['week','週'],['month','月']].map(([v,t]) =>
    `<button class="plan-seg-b${_planView===v?' on':''}" onclick="planSetView('${v}')">${t}</button>`).join('');
  const gs = typeof gcalBadge === 'function' ? gcalBadge() : '';
  return `<div class="plan-head">
      <div class="plan-seg">${seg}</div>
      <button class="plan-arw" onclick="planPrevDay()" aria-label="上一個">‹</button>
      <div class="plan-nav-center" onclick="planGoToday()" title="點此回今天">
        <span class="plan-nav-date">${title}</span>
        ${rel ? `<span class="plan-nav-rel ${relCls||''}">${rel}</span>` : ''}
      </div>
      <button class="plan-arw" onclick="planNextDay()" aria-label="下一個">›</button>
      ${gs}
    </div>`;
}

// 連點日／週／月、前後翻時會同時有好幾次重畫在跑：只讓最後一次寫畫面（慢的手機上舊的可能比新的晚完成）
let _planSeq = 0;
async function renderPlan(){
  const body = document.getElementById('plan-body');
  if(!body) return;
  if(typeof gcalAuto === 'function') gcalAuto();
  const seq = ++_planSeq;
  if(_planView === 'week') return _renderPlanWeek(body, seq);
  if(_planView === 'month') return _renderPlanMonth(body, seq);
  return _renderPlanDay(body, seq);
}

// ── 日檢視（時間軸）────────────────────────────────────────
async function _renderPlanDay(body, seq){
  const key = _planDateKey(_planOffset);
  const lbl = _planLabel(_planOffset);
  const day = await _planDay(key);
  const editable = _planOffset >= 0;
  const laid = _layoutEvents(day.timed.filter(e => e.end > _PLAN_START_H*60));
  const totalH = (_PLAN_END_H - _PLAN_START_H) * _PLAN_PXH;

  let hoursHtml = '';
  for(let h = _PLAN_START_H; h <= _PLAN_END_H; h++){
    const top = (h - _PLAN_START_H) * _PLAN_PXH;
    hoursHtml += `<div class="plan-hour-line" style="top:${top}px"><span class="plan-hour-lbl">${String(h).padStart(2,'0')}:00</span></div>`;
  }
  let eventsHtml = '';
  laid.forEach(ev => {
    const st = Math.max(ev.start, _PLAN_START_H*60);
    const top = (st/60 - _PLAN_START_H) * _PLAN_PXH;
    const height = Math.max(22, (ev.end - st)/60 * _PLAN_PXH - 3);
    const colW = 100 / ev._totalCols;
    const left = ev._col * colW;
    const color = ev.color || _PLAN_COLORS[0];
    const g = ev.kind === 'g';
    const tap = g ? `onclick="gcalShowEvent('${escJs(ev.g.gid)}')"` : (editable ? `onclick="openPlanEventEdit('${key}','${ev.id}')"` : '');
    const drag = editable && ev.kind === 'one' ? ` data-drag="${_planEsc(ev.id)}"` : '';   // v4.89 長按拖曳移動、拉下緣改結束時間
    eventsHtml += `<div class="plan-event${ev.done?' plan-event-done':''}${g?' plan-event-g':''}"${drag} style="
        top:${top}px; height:${height}px;
        left:calc(${left}% + 52px); width:calc(${colW}% - 56px);
        background:${color}22; border-left:3px solid ${color};" ${tap}>
      <div class="plan-event-time">${_minToHHMM(ev.start)}–${_minToHHMM(Math.min(ev.end,1440))}${ev.kind==='recur'?' ↻':''}${ev.remind>=0?' 🔔':''}${g?' · '+_planEsc(ev.g.calName||'Google'):''}</div>
      <div class="plan-event-title">${ev.done?'✓ ':''}${_planEsc(ev.title)}</div>${drag ? '<i class="plan-ev-rs" aria-hidden="true"></i>' : ''}
    </div>`;
  });
  let nowLine = '';
  if(lbl.isToday){
    const now = new Date();
    const nowMin = now.getHours()*60 + now.getMinutes();
    if(nowMin >= _PLAN_START_H*60 && nowMin <= _PLAN_END_H*60){
      const top = (nowMin/60 - _PLAN_START_H) * _PLAN_PXH;
      nowLine = `<div class="plan-now-line" style="top:${top}px"><span class="plan-now-dot"></span></div>`;
    }
  }
  const early = day.timed.filter(e => e.end <= _PLAN_START_H*60);   // 6 點以前結束的（時間軸從 6 點開始，放在上面一列）
  const chips = [
    ...day.ms.map(m => `<span class="plan-ad plan-ad-ms" style="--c:${_MS_COLORS[m._i % _MS_COLORS.length]}" onclick="switchPlanner('ms')">📍 ${_planEsc(m.name)}</span>`),
    ...day.allday.map(a => a.kind === 'g'
      ? `<span class="plan-ad plan-ad-g" style="--c:${a.color}" onclick="gcalShowEvent('${escJs(a.g.gid)}')">${_planEsc(a.title)}</span>`
      : `<span class="plan-ad" style="--c:${a.color||_PLAN_COLORS[0]}" onclick="openPlanEventEdit('${key}','a_${a.id}')">${_planEsc(a.title)}${a.to && a.to !== a.from ? ' <small>' + a.from.slice(5).replace('-','/') + '–' + a.to.slice(5).replace('-','/') + '</small>' : ''}</span>`),
    ...early.map(e => `<span class="plan-ad${e.g ? ' plan-ad-g' : ''}" style="--c:${e.color||_PLAN_COLORS[0]}" onclick="${e.g ? `gcalShowEvent('${escJs(e.g.gid)}')` : editable ? `openPlanEventEdit('${key}','${e.id}')` : ''}">${_minToHHMM(e.start)} ${_planEsc(e.title)}</span>`)
  ];

  if(seq !== _planSeq) return;
  body.innerHTML = _planHeadHtml(`${lbl.md}（${lbl.wd}）`, lbl.rel || '回今天', lbl.isToday ? 'today' : (lbl.rel ? '' : 'plan-nav-back'))
    + (chips.length ? `<div class="plan-adrow">${chips.join('')}</div>` : '')
    + `<div class="plan-timeline-wrap" id="plan-timeline-wrap">
      <div class="plan-timeline" style="height:${totalH}px" ${editable ? `onclick="planTimelineTap(event,'${key}')"` : ''}>
        ${hoursHtml}${eventsHtml}${nowLine}
      </div>
      ${day.timed.length===0 ? `<div class="plan-hint">${editable?'點時間軸新增事件　·　左右滑動換日':'這天沒有計畫　·　左右滑動換日'}</div>` : ''}
    </div>`;
  _bindPlanSwipe();
  if(editable) _bindPlanDrag(key);
  // 有現在時間線：捲到現在附近
  if(lbl.isToday && !body._scrolled){
    body._scrolled = true;
    const w = document.getElementById('plan-timeline-wrap'), n = new Date();
    if(w) w.scrollTop = Math.max(0, ((n.getHours() + n.getMinutes()/60) - _PLAN_START_H - 1.5) * _PLAN_PXH);
  }
}

// ── 週檢視（七天清單）────────────────────────────────────────
function _planWeekStart(offset){
  const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() + offset);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));   // 週一開始
  return ymd(d);
}
async function _renderPlanWeek(body, seq){
  const all = await _planLoadAll();
  const k0 = _planWeekStart(_planOffset), tk = today();
  const d0 = _planDate(k0), d6 = _planDate(_planAddDays(k0, 6));
  let html = '';
  for(let i = 0; i < 7; i++){
    const key = _planAddDays(k0, i), d = _planDate(key), day = await _planDay(key, all);
    const past = key < tk;
    const items = [
      ...day.ms.map(m => `<div class="plan-wk-it" onclick="switchPlanner('ms')"><i style="background:${_MS_COLORS[m._i % _MS_COLORS.length]}"></i><b>全天</b><span>📍 ${_planEsc(m.name)}</span></div>`),
      ...day.allday.map(a => `<div class="plan-wk-it" onclick="${a.kind==='g' ? `gcalShowEvent('${escJs(a.g.gid)}')` : `openPlanEventEdit('${key}','a_${a.id}')`}"><i style="background:${a.color||_PLAN_COLORS[0]}"></i><b>全天</b><span>${_planEsc(a.title)}</span></div>`),
      ...day.timed.sort((a,b)=>a.start-b.start).map(e => `<div class="plan-wk-it${e.done?' done':''}" onclick="${e.kind==='g' ? `gcalShowEvent('${escJs(e.g.gid)}')` : (past ? `planOpenDay('${key}')` : `openPlanEventEdit('${key}','${e.id}')`)}"><i style="background:${e.color||_PLAN_COLORS[0]}"></i><b>${_minToHHMM(e.start)}</b><span>${e.done?'✓ ':''}${_planEsc(e.title)}${e.kind==='recur'?' ↻':''}${e.kind==='g'?' <small>'+_planEsc(e.g.calName||'')+'</small>':''}</span></div>`)
    ];
    html += `<div class="plan-wk-day${key===tk?' today':''}${past?' past':''}">
      <div class="plan-wk-h" onclick="planOpenDay('${key}')"><span>${d.getMonth()+1}/${d.getDate()}</span><em>週${_PLAN_WD[d.getDay()]}</em>${key===tk?'<small>今日</small>':''}
        ${!past ? `<button class="plan-wk-add" onclick="event.stopPropagation();_openPlanEditor('${key}',null,540)" aria-label="新增">＋</button>` : ''}</div>
      ${items.join('') || '<div class="plan-wk-none">—</div>'}
    </div>`;
  }
  const isThis = k0 === _planWeekStart(0);
  if(seq !== _planSeq) return;
  body.innerHTML = _planHeadHtml(`${d0.getMonth()+1}/${d0.getDate()} – ${d6.getMonth()+1}/${d6.getDate()}`, isThis ? '本週' : '回本週', isThis ? 'today' : 'plan-nav-back')
    + `<div class="plan-wk" id="plan-timeline-wrap">${html}</div>`;
  _bindPlanSwipe();
}

// ── 月檢視（月曆格＋選到那天的清單）────────────────────────────
function _planMonthOf(offset){ const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() + offset); return new Date(d.getFullYear(), d.getMonth(), 1); }
async function _renderPlanMonth(body, seq){
  const all = await _planLoadAll();
  const m1 = _planMonthOf(_planOffset), tk = today();
  const mk = ymd(m1).slice(0,7);
  if(!_planMonthSel || _planMonthSel.slice(0,7) !== mk) _planMonthSel = tk.slice(0,7) === mk ? tk : ymd(m1);
  const start = new Date(m1); start.setDate(1 - ((m1.getDay() + 6) % 7));   // 週一開始
  const weeks = [];
  for(let w = 0; w < 6; w++){
    const row = [];
    for(let i = 0; i < 7; i++){ const d = new Date(start); d.setDate(start.getDate() + w*7 + i); row.push(ymd(d)); }
    if(w >= 4 && row[0].slice(0,7) !== mk) break;
    weeks.push(row);
  }
  let grid = '';
  for(const row of weeks){
    for(const key of row){
      const day = await _planDay(key, all);
      const d = _planDate(key), out = key.slice(0,7) !== mk;
      const list = [...day.allday, ...day.timed.sort((a,b)=>a.start-b.start)];
      const msC = day.ms.length ? _MS_COLORS[day.ms[0]._i % _MS_COLORS.length] : '';
      grid += `<div class="plan-mc${out?' out':''}${key===tk?' today':''}${key===_planMonthSel?' sel':''}" onclick="planMonthPick('${key}')">
        ${msC ? `<span class="plan-mc-ms" style="background:${msC}"></span>` : ''}
        <span class="plan-mc-d">${d.getDate()}</span>
        ${list.slice(0,3).map(e => `<span class="plan-mc-e${e.kind==='g'?' g':''}" style="--c:${e.color||_PLAN_COLORS[0]}">${_planEsc(e.title)}</span>`).join('')}
        ${list.length > 3 ? `<span class="plan-mc-more">+${list.length-3}</span>` : ''}
      </div>`;
    }
  }
  // 選到的那一天
  const sk = _planMonthSel, sday = await _planDay(sk, all), sd = _planDate(sk), past = sk < tk;
  const sItems = [
    ...sday.ms.map(m => `<div class="plan-wk-it" onclick="switchPlanner('ms')"><i style="background:${_MS_COLORS[m._i % _MS_COLORS.length]}"></i><b>全天</b><span>📍 ${_planEsc(m.name)}</span></div>`),
    ...sday.allday.map(a => `<div class="plan-wk-it" onclick="${a.kind==='g' ? `gcalShowEvent('${escJs(a.g.gid)}')` : `openPlanEventEdit('${sk}','a_${a.id}')`}"><i style="background:${a.color||_PLAN_COLORS[0]}"></i><b>全天</b><span>${_planEsc(a.title)}</span></div>`),
    ...sday.timed.sort((a,b)=>a.start-b.start).map(e => `<div class="plan-wk-it${e.done?' done':''}" onclick="${e.kind==='g' ? `gcalShowEvent('${escJs(e.g.gid)}')` : (past ? `planOpenDay('${sk}')` : `openPlanEventEdit('${sk}','${e.id}')`)}"><i style="background:${e.color||_PLAN_COLORS[0]}"></i><b>${_minToHHMM(e.start)}</b><span>${e.done?'✓ ':''}${_planEsc(e.title)}${e.kind==='recur'?' ↻':''}</span></div>`)
  ];
  const msLegend = all.ms.filter(m => m.start.slice(0,7) <= mk && m.end.slice(0,7) >= mk)
    .map(m => `<span class="plan-ms-lg"><i style="background:${_MS_COLORS[all.ms.indexOf(m) % _MS_COLORS.length]}"></i>${_planEsc(m.name)}</span>`).join('');
  const isThis = mk === tk.slice(0,7);
  if(seq !== _planSeq) return;
  body.innerHTML = _planHeadHtml(`${m1.getFullYear()} 年 ${m1.getMonth()+1} 月`, isThis ? '本月' : '回本月', isThis ? 'today' : 'plan-nav-back')
    + `<div id="plan-timeline-wrap">
      <div class="plan-mw">${['一','二','三','四','五','六','日'].map(w=>`<span>${w}</span>`).join('')}</div>
      <div class="plan-mg">${grid}</div>
      ${msLegend ? `<div class="plan-ms-lgs">${msLegend}</div>` : ''}
      <div class="plan-msel">
        <div class="plan-wk-h" onclick="planOpenDay('${sk}')"><span>${sd.getMonth()+1}/${sd.getDate()}</span><em>週${_PLAN_WD[sd.getDay()]}</em>${sk===tk?'<small>今日</small>':''}<small class="plan-wk-go">日檢視 ›</small>
          ${!past ? `<button class="plan-wk-add" onclick="event.stopPropagation();_openPlanEditor('${sk}',null,540)" aria-label="新增">＋</button>` : ''}</div>
        ${sItems.join('') || '<div class="plan-wk-none">這天沒有事件</div>'}
      </div>
    </div>`;
  _bindPlanSwipe();
}
function planMonthPick(key){
  if(_planMonthSel === key && key.slice(0,7) === ymd(_planMonthOf(_planOffset)).slice(0,7)){ planOpenDay(key); return; }   // 再點一次：開日檢視
  _planMonthSel = key;
  if(key.slice(0,7) !== ymd(_planMonthOf(_planOffset)).slice(0,7)) _planOffset = _planOffsetOf(key);
  renderPlan();
}
// 跳到某一天的日檢視（月曆、週、搜尋用）
function planOpenDay(key){
  _planOffset = _planOffsetOf(key);
  _planView = 'day';
  try{ localStorage.setItem('yc_plan_view', 'day'); }catch(e){}
  const b = document.getElementById('plan-body'); if(b) b._scrolled = false;
  if(typeof _plannerTab !== 'undefined' && _plannerTab !== 'plan' && typeof switchPlanner === 'function') switchPlanner('plan');
  else renderPlan();
}

// 左右滑動切換日／週／月
let _planTouchX = null, _planTouchY = null;
function _bindPlanSwipe(){
  const wrap = document.getElementById('plan-timeline-wrap');
  if(!wrap || wrap._swipeBound) return;
  wrap._swipeBound = true;
  wrap.addEventListener('touchstart', e=>{ _planTouchX = e.touches[0].clientX; _planTouchY = e.touches[0].clientY; }, {passive:true});
  wrap.addEventListener('touchend', e=>{
    if(_planTouchX === null) return;
    if(Date.now() - _planDragAt < 500){ _planTouchX = null; return; }   // 剛拖曳完不換日
    const dx = e.changedTouches[0].clientX - _planTouchX, dy = e.changedTouches[0].clientY - _planTouchY;
    if(Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.3){
      if(dx > 0) planPrevDay(); else planNextDay();
    }
    _planTouchX = null;
  }, {passive:true});
}

// v4.89 日檢視拖曳（只限單日事件；重複、Google 的照舊點開編輯）：長按 0.4 秒拖曳換時間，拉下緣改結束時間，以 15 分鐘為單位
let _planDragAt = 0;
function _bindPlanDrag(key){
  const tl = document.querySelector('#plan-timeline-wrap .plan-timeline');
  if(!tl || tl._dragBound) return;
  tl._dragBound = true;
  let st = null;
  tl.addEventListener('pointerdown', e => {
    const ev = e.target.closest('.plan-event[data-drag]'); if(!ev) return;
    const rs = !!e.target.closest('.plan-ev-rs');
    st = { ev, rs, y0:e.clientY, top0:ev.offsetTop, h0:ev.offsetHeight, id:ev.dataset.drag, on:false, d:0 };
    st.t = setTimeout(() => { if(!st) return; st.on = true; ev.classList.add('dragging'); try{ navigator.vibrate?.(15); }catch(_){} }, rs ? 150 : 400);
  });
  tl.addEventListener('touchmove', e => { if(st && st.on) e.preventDefault(); }, { passive:false });   // 拖曳時不捲動
  tl.addEventListener('pointermove', e => {
    if(!st) return;
    const dy = e.clientY - st.y0;
    if(!st.on){ if(Math.abs(dy) > 8){ clearTimeout(st.t); st = null; } return; }   // 還沒長按就移動＝捲動
    const q = _PLAN_PXH / 4; st.d = Math.round(dy / q) * q;
    if(st.rs) st.ev.style.height = Math.max(q, st.h0 + st.d) + 'px'; else st.ev.style.top = Math.max(0, st.top0 + st.d) + 'px';
  });
  const end = async () => {
    if(!st) return;
    clearTimeout(st.t); const s = st; st = null;
    if(!s.on) return;
    s.ev.classList.remove('dragging'); _planDragAt = Date.now();
    const dm = Math.round(s.d / _PLAN_PXH * 4) * 15;
    if(!dm) return;
    const L = await _getPlanEvents(key), x = L.find(v => v.id === s.id);
    if(x){
      if(s.rs) x.end = Math.min(1440, Math.max(x.start + 15, x.end + dm));
      else { const dur = x.end - x.start; x.start = Math.max(0, Math.min(1440 - dur, x.start + dm)); x.end = x.start + dur; }
      await _savePlanEvents(key, L);
      toast(x.title + '：' + _minToHHMM(x.start) + '–' + _minToHHMM(x.end));
    }
    renderPlan();
  };
  tl.addEventListener('pointerup', end);
  tl.addEventListener('pointercancel', end);
}

function _planStep(n){
  if(_planView === 'week') _planOffset += 7*n;
  else if(_planView === 'month'){
    const m = _planMonthOf(_planOffset); m.setMonth(m.getMonth() + n);
    _planOffset = _planOffsetOf(ymd(m));
    _planMonthSel = null;
  } else _planOffset += n;
  renderPlan();
}
function planPrevDay(){ _planStep(-1); }
function planNextDay(){ _planStep(1); }
function planGoToday(){ _planMonthSel = null; if(_planOffset!==0){ _planOffset=0; } renderPlan(); }

// 點時間軸空白處：以該位置的時間新增事件
function planTimelineTap(e, dateKey){
  if(e.target.closest('.plan-event') || Date.now() - _planDragAt < 500) return;
  const timeline = e.currentTarget;
  const rect = timeline.getBoundingClientRect();
  const y = e.clientY - rect.top;
  const minFromStart = Math.round(y / _PLAN_PXH * 60 / 15) * 15;
  const startMin = Math.min(23*60, _PLAN_START_H*60 + Math.max(0, minFromStart));
  _openPlanEditor(dateKey, null, startMin);
}

async function openPlanEventEdit(dateKey, eventId){
  if(Date.now() - _planDragAt < 500) return;   // 拖曳放開時不開編輯
  return _openPlanEditor(dateKey, eventId, null);
}

// ── 編輯彈窗：單日／重複／全天（跨日）都在這裡 ─────────────────
//   eventId：一般 id、'r_<id>'＝重複事件、'a_<id>'＝全天事件
async function _openPlanEditor(dateKey, eventId, defaultStart){
  let kind = 'one', ev = null, rr = null, ad = null;
  if(eventId && eventId.startsWith('r_')){
    rr = (await _planList('planrecur')).find(x => 'r_' + x.id === eventId);
    if(rr){ kind = 'recur'; ev = { ...rr, done:(rr.done||[]).includes(dateKey) }; }
  } else if(eventId && eventId.startsWith('a_')){
    ad = (await _planList('planallday')).find(x => 'a_' + x.id === eventId);
    if(ad){ kind = 'allday'; ev = { ...ad, start:540, end:600 }; }
  } else if(eventId){
    ev = (await _getPlanEvents(dateKey)).find(x=>x.id===eventId);
  }
  const isNew = !ev;
  if(isNew){
    const n = (await _getPlanEvents(dateKey)).length;
    const s0 = defaultStart != null ? defaultStart : 540;
    ev = { id:'e'+Date.now(), title:'', start:s0, end:Math.min(1440, s0+60), color:_PLAN_COLORS[n % _PLAN_COLORS.length], remind:-1, note:'' };
  }
  const freq = kind === 'recur' ? rr.freq : 'none';
  const wds = kind === 'recur' && rr.wd && rr.wd.length ? rr.wd : [_planDate(dateKey).getDay()];
  const from = kind === 'allday' ? ad.from : dateKey, to = kind === 'allday' ? (ad.to || ad.from) : dateKey;
  const remind = ev.remind == null ? -1 : ev.remind;

  const ov = document.createElement('div');
  ov.className = 'ov on';
  ov.id = 'plan-editor-ov';
  ov.onclick = (e)=>{ if(e.target===ov) ov.remove(); };
  ov.innerHTML = `
    <div class="sh plan-editor-sheet" onclick="event.stopPropagation()">
      <div class="shdl"></div>
      <div class="sht"><span>${isNew?'新增事件':'編輯事件'}<small class="plan-ed-day">${dateKey.slice(5).replace('-','/')}（${_PLAN_WD[_planDate(dateKey).getDay()]}）</small></span>
        <button class="shx" onclick="document.getElementById('plan-editor-ov').remove()">✕</button></div>
      <div style="padding:4px 18px 20px">
        ${isNew ? '<div id="ai-plbox"></div>' : ''}
        <label class="plan-ed-label">事件名稱</label>
        <input class="plan-ed-input" id="plan-ed-title" value="${_planEsc(ev.title)}" placeholder="例如：複習行政法" maxlength="60">
        <label class="plan-ed-allday"><input type="checkbox" id="plan-ed-ad" ${kind==='allday'?'checked':''} onchange="_planEdSync()"><span>全天／跨好幾天</span></label>
        <div class="plan-ed-row" id="plan-ed-times">
          <div style="flex:1"><label class="plan-ed-label">開始</label><input class="plan-ed-input" id="plan-ed-start" type="time" value="${_minToHHMM(ev.start)}"></div>
          <div style="flex:1"><label class="plan-ed-label">結束</label><input class="plan-ed-input" id="plan-ed-end" type="time" value="${ev.end>=1440?'23:59':_minToHHMM(ev.end)}"></div>
        </div>
        <div class="plan-ed-row" id="plan-ed-dates">
          <div style="flex:1"><label class="plan-ed-label">從</label><input class="plan-ed-input" id="plan-ed-from" type="date" value="${from}"></div>
          <div style="flex:1"><label class="plan-ed-label">到</label><input class="plan-ed-input" id="plan-ed-to" type="date" value="${to}"></div>
        </div>
        <div id="plan-ed-rpbox">
          <label class="plan-ed-label">重複</label>
          <select class="plan-ed-input" id="plan-ed-freq" onchange="_planEdSync()">
            ${[['none','不重複'],['daily','每天'],['weekdays','週一到週五'],['weekly','每週'],['monthly','每月（同一號）']].map(([v,t])=>`<option value="${v}"${v===freq?' selected':''}>${t}</option>`).join('')}
          </select>
          <div class="plan-ed-wds" id="plan-ed-wds">${[1,2,3,4,5,6,0].map(w=>`<button type="button" class="plan-ed-wd${wds.includes(w)?' on':''}" data-w="${w}" onclick="this.classList.toggle('on')">${_PLAN_WD[w]}</button>`).join('')}</div>
          <div id="plan-ed-untilbox"><label class="plan-ed-label">重複到（空白＝一直重複）</label><input class="plan-ed-input" id="plan-ed-until" type="date" value="${kind==='recur'?(rr.until||''):''}"></div>
          ${kind==='recur' ? `<div class="plan-ed-note-s">改這裡會改整個系列（${_planEsc(_planRecurText(rr))}）</div>` : ''}
        </div>
        <div id="plan-ed-rmbox">
          <label class="plan-ed-label">提醒</label>
          <select class="plan-ed-input" id="plan-ed-remind">${_PLAN_REMIND.map(([v,t])=>`<option value="${v}"${v===remind?' selected':''}>${t}</option>`).join('')}</select>
          <div class="plan-ed-note-s">${window.ycSysSoon ? '時間到手機會跳通知，App 關著也會' : 'App 開著時會跳通知'}；開了 Google 日曆同步，手機的 Google 日曆也會照時間提醒</div>
        </div>
        <label class="plan-ed-label">備註</label>
        <textarea class="plan-ed-input plan-ed-memo" id="plan-ed-note" rows="2" placeholder="地點、要帶的東西…" maxlength="500">${_planEsc(ev.note||'')}</textarea>
        <label class="plan-ed-label">顏色</label>
        <div class="plan-ed-colors" id="plan-ed-colors">
          ${_PLAN_COLORS.map(c=>`<button class="plan-ed-color${c===ev.color?' sel':''}" style="background:${c}" data-color="${c}" onclick="_planPickColor(this)"></button>`).join('')}
        </div>
        <label class="plan-ed-done" id="plan-ed-donebox">
          <input type="checkbox" id="plan-ed-done" ${ev.done?'checked':''}>
          <span>這天標記為已完成（可連動每日任務）</span>
        </label>
        <div class="plan-ed-actions">
          ${!isNew ? `<button class="plan-ed-del" onclick="_planDeleteEvent('${dateKey}','${eventId}')">刪除</button>` : ''}
          <button class="plan-ed-save" onclick="_planSaveEvent('${dateKey}','${eventId||ev.id}',${isNew})">儲存</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov._editColor = ev.color;
  _planEdSync();
  if(isNew) setTimeout(()=>document.getElementById('plan-ed-title')?.focus(), 80);
  // 🤖 一句話排行程（ai.js，有金鑰才出現）
  if(isNew && typeof aiHasKey === 'function' && await aiHasKey()){ const b = document.getElementById('ai-plbox');
    if(b) b.innerHTML = `<div class="ai-bar"><input id="ai-pl" placeholder="一句話排行程，例：下週三下午兩點體檢" enterkeyhint="go" onkeydown="event.key==='Enter'&&aiPlanLine(this.nextElementSibling)"><button onclick="aiPlanLine(this)" aria-label="AI 填入">✨</button></div>`; }
}
function _planEdSync(){
  const ad = document.getElementById('plan-ed-ad')?.checked;
  const f = document.getElementById('plan-ed-freq')?.value;
  const show = (id, on) => { const e = document.getElementById(id); if(e) e.style.display = on ? '' : 'none'; };
  show('plan-ed-times', !ad); show('plan-ed-dates', ad); show('plan-ed-rpbox', !ad); show('plan-ed-rmbox', !ad); show('plan-ed-donebox', !ad);
  show('plan-ed-wds', f === 'weekly'); show('plan-ed-untilbox', f && f !== 'none');
}

function _planPickColor(btn){
  document.querySelectorAll('#plan-ed-colors .plan-ed-color').forEach(b=>b.classList.remove('sel'));
  btn.classList.add('sel');
  document.getElementById('plan-editor-ov')._editColor = btn.dataset.color;
}

function _hhmmToMin(s){
  const [h,m] = (s||'0:0').split(':').map(Number);
  const v = h*60 + m;
  return v === 1439 ? 1440 : v;   // 23:59＝到午夜
}

// 從原本的種類拿掉（換種類時用）
async function _planRemoveOld(dateKey, eventId){
  if(!eventId) return;
  if(eventId.startsWith('r_')){ const L = await _planList('planrecur'); await _planSaveList('planrecur', L.filter(x=>'r_'+x.id!==eventId)); }
  else if(eventId.startsWith('a_')){ const L = await _planList('planallday'); await _planSaveList('planallday', L.filter(x=>'a_'+x.id!==eventId)); }
  else { const L = await _getPlanEvents(dateKey); await _savePlanEvents(dateKey, L.filter(x=>x.id!==eventId)); }
}

async function _planSaveEvent(dateKey, eventId, isNew){
  const title = document.getElementById('plan-ed-title').value.trim();
  if(!title){ toast('請輸入事件名稱'); return; }
  const color = document.getElementById('plan-editor-ov')._editColor || _PLAN_COLORS[0];
  const note = document.getElementById('plan-ed-note').value.trim();
  const oldKind = isNew ? '' : eventId.startsWith('r_') ? 'recur' : eventId.startsWith('a_') ? 'allday' : 'one';
  const rawId = isNew ? eventId : eventId.replace(/^[ra]_/, '');

  // 全天／跨日
  if(document.getElementById('plan-ed-ad').checked){
    const from = document.getElementById('plan-ed-from').value, to = document.getElementById('plan-ed-to').value || from;
    if(!from){ toast('請選開始日期'); return; }
    if(to < from){ toast('結束日期早於開始日期'); return; }
    const L = await _planList('planallday');
    const it = { id:rawId, title, from, to, color, note };
    if(oldKind === 'allday'){ const i = L.findIndex(x=>x.id===rawId); if(i >= 0) L[i] = it; else L.push(it); }
    else { if(!isNew) await _planRemoveOld(dateKey, eventId); L.push(it); }
    await _planSaveList('planallday', L);
    return _planEdDone();
  }

  const start = _hhmmToMin(document.getElementById('plan-ed-start').value);
  const end   = _hhmmToMin(document.getElementById('plan-ed-end').value);
  if(end <= start){ toast('結束時間需晚於開始'); return; }
  const isDone = document.getElementById('plan-ed-done')?.checked || false;
  const remind = +document.getElementById('plan-ed-remind').value;
  const freq = document.getElementById('plan-ed-freq').value;
  if(remind >= 0) _planAskNotify();

  if(freq !== 'none'){
    const wd = [...document.querySelectorAll('#plan-ed-wds .plan-ed-wd.on')].map(b=>+b.dataset.w);
    if(freq === 'weekly' && !wd.length){ toast('每週重複：請選星期幾'); return; }
    const until = document.getElementById('plan-ed-until').value || '';
    let L = await _planList('planrecur');
    let r = oldKind === 'recur' ? L.find(x=>x.id===rawId) : null;
    if(until && until < (r ? r.from : dateKey)){ toast('「重複到」早於開始的那天'); return; }
    if(!r){
      if(!isNew){ await _planRemoveOld(dateKey, eventId); L = await _planList('planrecur'); }
      r = { id:rawId, from:dateKey, skip:[], done:[] };
      L.push(r);
    }
    Object.assign(r, { title, start, end, color, remind, note, freq, wd: freq === 'weekly' ? wd : [], until });
    r.done = (r.done||[]).filter(k=>k!==dateKey).concat(isDone ? [dateKey] : []);
    await _planSaveList('planrecur', L);
    return _planEdDone();
  }

  // 單日
  if(oldKind && oldKind !== 'one') await _planRemoveOld(dateKey, eventId);
  const events = await _getPlanEvents(dateKey);
  const ev = events.find(x=>x.id===rawId);
  if(ev) Object.assign(ev, { title, start, end, color, done:isDone, remind, note });
  else events.push({ id:rawId, title, start, end, color, done:isDone, remind, note });
  await _savePlanEvents(dateKey, events);
  return _planEdDone();
}
function _planEdDone(){
  document.getElementById('plan-editor-ov')?.remove();
  renderPlan();
}

async function _planDeleteEvent(dateKey, eventId){
  if(eventId.startsWith('r_')){
    const L = await _planList('planrecur'), r = L.find(x=>'r_'+x.id===eventId);
    if(!r) return _planEdDone();
    const c = await _planChoose('刪除重複事件', `「${r.title}」${_planRecurText(r)}`,
      [['day', '只刪 ' + dateKey.slice(5).replace('-','/') + ' 這一天'], ['all', '刪掉整個系列', 'danger']]);
    if(!c) return;
    if(c === 'all') await _planSaveList('planrecur', L.filter(x=>x!==r));
    else { r.skip = [...new Set([...(r.skip||[]), dateKey])]; await _planSaveList('planrecur', L); }
    return _planEdDone();
  }
  await _planRemoveOld(dateKey, eventId);
  _planEdDone();
}

// 小選單：回傳選到的值，關掉＝null
function _planChoose(title, msg, opts){
  return new Promise(res => {
    const ov = document.createElement('div');
    ov.className = 'ov on'; ov.style.zIndex = 1200;
    const done = v => { ov.remove(); res(v); };
    ov.onclick = e => { if(e.target === ov) done(null); };
    ov.innerHTML = `<div class="sh plan-choose" onclick="event.stopPropagation()"><div class="shdl"></div>
      <div class="sht"><span>${_planEsc(title)}</span><button class="shx" data-v="">✕</button></div>
      <div style="padding:2px 18px 20px">${msg ? `<div class="plan-choose-msg">${_planEsc(msg)}</div>` : ''}
      ${opts.map(([v,t,tone]) => `<button class="plan-choose-b${tone?' '+tone:''}" data-v="${v}">${_planEsc(t)}</button>`).join('')}
      <button class="plan-choose-b ghost" data-v="">取消</button></div></div>`;
    ov.querySelectorAll('[data-v]').forEach(b => b.onclick = () => done(b.dataset.v || null));
    document.body.appendChild(ov);
  });
}

// v4.80：不再自動刪兩週前的計畫（月曆、搜尋看得到以前的；資料很小）

// 每日任務「完成計畫表事件」用：這一天的事件（含重複事件）
async function _planEventsFor(dateKey){
  const recur = await _planList('planrecur');
  return [...await _getPlanEvents(dateKey),
    ...recur.filter(r=>_planRecurOn(r, dateKey)).map(r=>({ id:'r_'+r.id, title:r.title, start:r.start, end:r.end, remind:r.remind, done:(r.done||[]).includes(dateKey) }))];
}

// ── 提醒：網頁版開著時到點跳通知（瀏覽器有允許的話用系統通知）；App 由系統排程（sys-native.js），通知被關掉才用這裡的提示 ──
function _planAskNotify(){
  if(window.ycAskNotify) return ycAskNotify();
  try{ if(window.Notification && Notification.permission === 'default') Notification.requestPermission(); }catch(e){}
}
async function _planRemindTick(){
  if(window.ycNotifyOk) return;
  try{
    const now = new Date(), tk = today(), nm = now.getHours()*60 + now.getMinutes();
    const tm = _planAddDays(tk, 1);
    const check = async (key, dayShift) => {
      for(const e of await _planEventsFor(key)){
        const rm = e.remind != null ? e.remind : -1;
        if(rm < 0 || e.done) continue;
        const at = e.start + dayShift*1440 - rm;   // 相對今天 0 點的分鐘
        if(nm < at || nm > at + 10) continue;
        const k = 'yc_rem_' + key + '_' + e.id + '_' + e.start + '_' + rm;
        try{ if(localStorage.getItem(k)) continue; localStorage.setItem(k, '1'); }catch(_){ continue; }
        const msg = (rm === 0 ? '現在' : rm >= 1440 ? '明天 ' + _minToHHMM(e.start) : rm + ' 分鐘後') + '：' + e.title;
        toast('🔔 ' + msg, 6000);
        try{ if(window.Notification && Notification.permission === 'granted') new Notification('Y.C. 計畫表', { body:msg, tag:k }); }catch(_){}
      }
    };
    await check(tk, 0);
    await check(tm, 1);   // 「前一天」提醒
  }catch(e){}
}
setTimeout(()=>{ _planRemindTick(); setInterval(_planRemindTick, 30000); }, 5000);
