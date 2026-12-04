// ════════════════════════════════════════════════════════════
// 【記帳 › 分帳 › 🔗 一起記】（v4.84）把分帳群組變成一個連結，朋友用手機瀏覽器打開就能一起記
//   參考開源分帳 App：Spliit（群組＝一個連結、不用帳號、打開先選「你是誰」並記住）、
//   IHateMoney（專案動態紀錄、刪除要擁有者）、Cospend／Nextcloud（只能看／可以改的權限、通行碼、到期）
//   後端：使用者自己 Google 帳號裡的一支「分帳共享」Apps Script（docs/gas-split.gs，跟雲端備份那支分開）
//     · 第一次連線時 App 產生一把「擁有者金鑰」登記上去，之後開分享、改設定、刪資料只有這支 App 能做
//     · 朋友的網頁由同一支 Apps Script 提供（不用裝 App），只能碰到分享出去的那個群組
//   同步：雲端是「共享中」群組的正本。App 這邊改的帳先記在 share.dirty／dels，同步時送上去，
//         再用雲端回傳的整份帳目取代本機的（還沒送出去的改動保留）
// settings：split_gas_url（分帳共享網址）、split_owner_key（擁有者金鑰，不顯示）
// split_trips[].share = { tok, exp, after, perm, join, pin, pinTxt, closed, status, rev, last, seen, log, dirty, dels, meta, rmMem, cfg, err, gone }
// ════════════════════════════════════════════════════════════
const _SH = { busy:{}, again:{}, timer:{} };
const _SH_DAY = 86400000;

async function _shConf(){ return { url:await getSetting('split_gas_url', ''), key:await getSetting('split_owner_key', '') }; }
function _shLink(url, tok){ return url + (url.includes('?') ? '&' : '?') + 't=' + tok; }
function _shOkUrl(u){ return /^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1):\d+\/exec$/.test(u); }

async function _shPost(body, url0, key0){
  const c = await _shConf(), url = url0 || c.url, key = key0 || c.key;
  if(!url || !key) throw Object.assign(new Error('還沒設定分帳共享'), { fatal:true });
  let err;
  for(let i = 0; i < 3; i++){
    if(i) await new Promise(r => setTimeout(r, 1500 * i));
    let txt = '', st = 0;
    try{
      const res = await fetch(url, { method:'POST', headers:{ 'Content-Type':'text/plain' }, body:JSON.stringify({ ...body, key }) });
      st = res.status; txt = await res.text();
    }catch(e){ err = new Error('網路連線中斷'); continue; }
    let j = null; try{ j = JSON.parse(txt); }catch(e){}
    if(j) return j;
    if(/accounts\.google\.com|ServiceLogin/.test(txt)) throw Object.assign(new Error('部署時「存取權」要選「任何人」'), { fatal:true });
    err = new Error(st && st !== 200 ? 'Google 回應 HTTP ' + st : 'Google 沒有回傳資料');
    if([400, 401, 403].includes(st)) break;
  }
  throw err;
}
function _shAgo(ms){
  if(!ms) return '還沒同步';
  const s = Math.round((Date.now() - ms) / 1000);
  return s < 45 ? '剛剛' : s < 3600 ? Math.round(s / 60) + ' 分鐘前' : s < 86400 ? Math.round(s / 3600) + ' 小時前' : new Date(ms).toLocaleDateString('zh-TW');
}
function _shWhen(ms){ const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
// 狀態（用本機時間先算，同步後以雲端為準）
function _shStatus(sh){ return sh.closed ? 'off' : Date.now() > sh.exp ? (sh.after === 'ro' ? 'ro' : 'off') : 'on'; }
function _shLeft(ms){ const d = ms - Date.now(); return d <= 0 ? '' : d < 3600000 ? '不到 1 小時' : d < _SH_DAY ? Math.ceil(d / 3600000) + ' 小時' : Math.ceil(d / _SH_DAY) + ' 天'; }

// ── 帳目改了：記下來，稍後同步（ledgersplit.js 存檔前呼叫）──
function _shMark(t, id, del){
  const sh = t && t.share; if(!sh || sh.gone) return;
  sh.dirty = sh.dirty || {}; sh.dels = sh.dels || {};
  if(del){ delete sh.dirty[id]; sh.dels[id] = 1; } else sh.dirty[id] = 1;
}
function _shMeta(t, rmId){
  const sh = t && t.share; if(!sh || sh.gone) return;
  sh.meta = 1; if(rmId) (sh.rmMem = sh.rmMem || []).push(rmId);
}
function _shSoon(tid, ms){
  const t = _spT(tid); if(!t || !t.share || t.share.gone) return;
  clearTimeout(_SH.timer[tid]); _SH.timer[tid] = setTimeout(() => _shSync(tid, true), ms || 600);
}
async function _shTripOut(t){
  const cfg = await _ldCfg(), used = new Set(t.exps.map(e => e.cat));
  return { name:t.name, base:t.base, me:t.me, members:t.members, rates:t.rates,
    cats:cfg.cats.out.filter(c => !c.hidden || used.has(c.id)).map(c => ({ id:c.id, icon:c.icon, name:c.name })) };
}
function _shApply(t, r, sentPut, sentDel){
  const sh = t.share;
  ['status','exp','after','perm','join','pin','closed','rev'].forEach(k => { sh[k] = r[k]; });
  sh.sv = r.sv || 1;                                            // 雲端程式版本（2 起才收「按比例」）
  sh.log = (r.log || []).slice(-80); sh.last = Date.now(); delete sh.err;
  sh.dirty = sh.dirty || {}; sh.dels = sh.dels || {};
  sentPut.forEach(id => delete sh.dirty[id]); sentDel.forEach(id => delete sh.dels[id]);
  t.members = r.members.map(m => ({ id:m.id, name:m.name }));
  const loc = new Map(t.exps.map(e => [e.id, e])), inR = new Set();
  const out = [];
  for(const e of r.exps){
    inR.add(e.id);
    if(sh.dels[e.id]) continue;                                  // 送出去之後又在本機刪掉的
    if(sh.dirty[e.id] && loc.has(e.id)){ out.push(loc.get(e.id)); continue; }   // 送出去之後又改了的
    const o = { ...e }; delete o.upd; delete o.rev; out.push(o);
  }
  for(const id of Object.keys(sh.dirty)) if(!inR.has(id) && loc.has(id)) out.push(loc.get(id));
  t.exps = out;
  for(const [k, v] of Object.entries(r.rates || {})) if(!(k in t.rates)) t.rates[k] = v;
}

// ── 同步 ───────────────────────────────────────────────────
async function _shSync(tid, quiet){
  const t = _spT(tid); if(!t || !t.share || t.share.gone) return false;
  if(_SH.busy[tid]){ _SH.again[tid] = 1; return false; }
  _SH.busy[tid] = 1; clearTimeout(_SH.timer[tid]);
  const sh = t.share; sh.dirty = sh.dirty || {}; sh.dels = sh.dels || {};
  const put = t.exps.filter(e => sh.dirty[e.id]), del = Object.keys(sh.dels);
  const body = { action:'sync', tok:sh.tok, put, del };
  if(sh.meta || !sh.catsSent){ body.trip = await _shTripOut(t); body.rmMem = sh.rmMem || []; }
  const cfgSent = sh.cfg; if(cfgSent) body.cfg = cfgSent;
  let ok = false;
  try{
    const r = await _shPost(body);
    if(!r.ok){
      if(r.gone){ sh.gone = 1; await _spSave(); if(!quiet) toast('雲端上的分享已經不在了，這個群組改回只存在你手機'); }
      else { sh.err = r.error; if(!quiet) toast(r.error, 3500); }
    } else {
      const before = JSON.stringify([t.exps, t.members]);
      _shApply(t, r, put.map(e => e.id), del);
      const changed = before !== JSON.stringify([t.exps, t.members]);
      if(body.trip){ delete sh.meta; sh.rmMem = []; sh.catsSent = 1; }
      if(cfgSent && sh.cfg === cfgSent) delete sh.cfg;
      // 朋友的新動態
      const fresh = (r.log || []).filter(x => x.g && x.at > (sh.seen || 0));
      if(sh.seen != null && fresh.length){
        const who = [...new Set(fresh.map(x => x.who))].join('、');
        toast(`🔔 ${who}：${fresh.length} 個更新（${fresh.slice(-1)[0].t || fresh.slice(-1)[0].act}…）`, 3500);
      }
      sh.seen = Math.max(sh.seen || 0, ...(r.log || []).map(x => x.at));
      await _spSave(); ok = true;
      if(changed && typeof _spAuto === 'function') _spAuto(tid);   // 朋友記的 → 我的記帳
      if(!quiet) toast('✓ 已同步');
    }
  }catch(e){ sh.err = e.message; if(!quiet) toast('同步失敗：' + e.message, 3500); }
  finally{
    _SH.busy[tid] = 0;
    const tr = document.getElementById('sp-tr'); if(tr && tr._tid === tid) spTrip(tid);
    const ss = document.getElementById('sp-sh'); if(ss && ss._tid === tid) spShare(tid);
    if(_SH.again[tid]){ _SH.again[tid] = 0; _shSoon(tid, 300); }
  }
  return ok;
}
// 回到 App：開著共享中的群組就拿最新的
document.addEventListener('visibilitychange', () => {
  if(document.hidden) return;
  const tr = document.getElementById('sp-tr');
  if(tr && tr._tid){ const t = _spT(tr._tid); if(t && t.share && !t.share.gone) _shSync(tr._tid, true); }
});

// 群組畫面上方那一條
function _shBar(t){
  const sh = t.share; if(!sh) return '';
  if(sh.gone) return `<div class="spl-shbar off" onclick="spShare('${t.id}')">🔗 雲端上的分享已刪除（帳目都還在你手機）</div>`;
  const s = _shStatus(sh), n = Object.keys(sh.dirty || {}).length + Object.keys(sh.dels || {}).length;
  const txt = s === 'on' ? `一起記中 · 到 ${_shWhen(sh.exp)}` : s === 'ro' ? '連結已到期（朋友只能看）' : '連結已關閉';
  return `<div class="spl-shbar ${s}" onclick="spShare('${t.id}')"><span>🔗 ${txt}<small>${_SH.busy[t.id] ? '同步中…' : sh.err ? '⚠ 沒同步到' : _shAgo(sh.last) + '同步'}${n ? ` · ${n} 筆還沒送出` : ''}</small></span>
    <button onclick="event.stopPropagation();_shSync('${t.id}')" aria-label="同步">⟳</button></div>`;
}

// ── 🔗 一起記 畫面 ────────────────────────────────────────────
async function spShare(tid){
  const t = _spT(tid); if(!t) return;
  const c = await _shConf(), sh = t.share;
  let html;
  if(!c.url || !c.key) html = _shSetupHtml(tid);
  else if(!sh || sh.gone) html = _shNewHtml(t, sh && sh.gone);
  else html = _shManageHtml(t, c.url);
  const ex = document.getElementById('sp-sh');
  if(ex && ex._tid === tid && ex._mode === (sh && !sh.gone ? 'm' : 'n')){
    const b = ex.querySelector('.sh'), y = b ? b.scrollTop : 0;
    ex.querySelector('.ld-shb').innerHTML = html; if(b) b.scrollTop = y;
  } else { const ov = _ldSheet('sp-sh', '🔗 一起記', html, true); ov._tid = tid; }
  document.getElementById('sp-sh')._mode = sh && !sh.gone ? 'm' : 'n';
}
function _shSetupHtml(tid){
  return `<div class="gc-dim">朋友不用裝 App，打開你給的連結就能一起記帳、看誰欠誰；他們記的帳會自動回到你這裡。<br>
      第一次要先在你的 Google 帳號放一支「分帳共享」小程式（約 3 分鐘，只要做一次）。資料存在你自己的 Google 雲端硬碟。</div>
    <ol class="spl-steps">
      <li>按下面「複製程式碼」</li>
      <li>到 <b>script.google.com</b> → 新增專案 → 把原本內容全部換成剛剛複製的 → 存檔</li>
      <li>右上「部署」→ 新增部署 → 類型選「網頁應用程式」：執行身分「我」、存取權「<b>任何人</b>」→ 部署 → 授權</li>
      <li>複製「網頁應用程式」網址，貼到下面，按「連線並儲存」</li>
    </ol>
    <div class="spl-acts"><button class="plan-ed-del spl-sec" onclick="_shCopyCode()">📋 複製程式碼</button><button class="plan-ed-del spl-sec" onclick="window.open('https://script.google.com/home','_blank','noopener')">開 script.google.com</button></div>
    <label class="ld-lbl">分帳共享網址</label>
    <input class="plan-ed-input" id="sh-url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" spellcheck="false">
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_shConnect('${tid}')">連線並儲存</button></div>
    <div class="gc-dim">這支跟「雲端備份」那支是分開的：朋友就算拿到網址，也只碰得到你分享出去的分帳，碰不到你的備份和日曆。朋友打開時頁面上方會有一行 Google 加的「此應用程式由其他使用者建立」，這是正常的。</div>`;
}
async function _shCopyCode(){
  try{
    const res = await fetch('docs/gas-split.gs', { cache:'no-store' });
    if(!res.ok) throw new Error('HTTP ' + res.status);
    await navigator.clipboard.writeText(await res.text());
    toast('已複製分帳共享程式碼 ✓（不用改任何東西）', 3000);
  }catch(e){ toast('無法自動複製，已開啟程式碼檔案，請全選後複製'); window.open('docs/gas-split.gs', '_blank', 'noopener'); }
}
async function _shConnect(tid){
  const url = (document.getElementById('sh-url').value || '').trim();
  if(!_shOkUrl(url)){ toast('網址不對：要是 https://script.google.com/macros/s/…/exec', 3500); return; }
  let key = await getSetting('split_owner_key', '');
  if(!key){ const a = new Uint8Array(24); crypto.getRandomValues(a); key = [...a].map(b => b.toString(16).padStart(2, '0')).join(''); }
  toast('連線中…', 8000);
  try{
    const r = await _shPost({ action:'hello' }, url, key);
    if(!r.ok){ toast(r.error, 5000); return; }
    await setSetting('split_owner_key', key); await setSetting('split_gas_url', url);
    toast(r.first ? '✓ 連上了，這支 App 已登記為擁有者' : '✓ 連上了', 3000);
    spShare(tid);
  }catch(e){ toast('連不上：' + e.message, 4000); }
}
function _shNewHtml(t, wasGone){
  return `${wasGone ? '<div class="gc-dim">上一個分享已經從雲端刪掉了。可以再開一個新的連結（舊連結不會復活）。</div>' : ''}
    <div class="gc-dim">產生一個連結貼到群組，朋友打開先選「我是誰」，就能記帳、看結算。到期後連結自動失效，你也可以隨時延長或關掉。</div>
    <div class="gc-h">多久後失效</div>
    <div class="spl-chips" id="sh-days">${[[1,'1 天'],[3,'3 天'],[7,'7 天'],[14,'14 天'],[30,'30 天'],['d','指定日期']].map(([v, n]) => `<button class="${v === 7 ? 'on' : ''}" data-v="${v}" onclick="_shDays(this)">${n}</button>`).join('')}</div>
    <input type="date" class="plan-ed-input" id="sh-date" style="display:none" min="${today()}">
    <div class="gc-h">朋友可以</div>
    <div class="ld-seg" id="sh-perm">${[['own','記帳·改自己的'],['all','記帳·改全部'],['ro','只能看']].map(([v, n]) => `<button class="${v === 'own' ? 'on' : ''}" data-v="${v}" onclick="_shSeg(this)">${n}</button>`).join('')}</div>
    <label class="spl-mr"><input type="checkbox" id="sh-join" checked><span>名單上沒有的人可以自己加入</span></label>
    <div class="ld-row2">
      <label><span>到期後</span><select id="sh-after"><option value="ro">朋友還能看，不能改</option><option value="off">連結打不開</option></select></label>
      <label><span>通行碼（選填）</span><input id="sh-pin" maxlength="12" placeholder="不設就留空" autocomplete="off"></label>
    </div>
    <div class="plan-ed-actions"><button class="plan-ed-save" onclick="_shCreate('${t.id}')">產生連結</button></div>
    <div class="gc-dim">目前的 ${t.exps.length} 筆帳和成員會一起放上去。設了通行碼，朋友第一次打開要輸入（請另外告訴他們）。刪除帳目、關閉連結只有你能做。</div>`;
}
function _shDays(b){ b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('sh-date').style.display = b.dataset.v === 'd' ? '' : 'none'; }
function _shSeg(b){ b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }
function _shReadExp(){
  const v = document.querySelector('#sh-days .on')?.dataset.v || '7';
  if(v !== 'd') return Date.now() + +v * _SH_DAY;
  const d = document.getElementById('sh-date').value;
  if(!d) return NaN;
  const x = _planDate(d); x.setHours(23, 59, 59, 0); return x.getTime();
}
async function _shCreate(tid){
  const t = _spT(tid), exp = _shReadExp();
  if(!(exp > Date.now())){ toast('請選一個今天以後的日期'); return; }
  const pin = document.getElementById('sh-pin').value.trim();
  if(pin && pin.length < 4){ toast('通行碼至少 4 個字'); return; }
  const cfg = { exp, after:document.getElementById('sh-after').value, perm:document.querySelector('#sh-perm .on').dataset.v, join:document.getElementById('sh-join').checked, pin:pin || null };
  const trip = await _shTripOut(t); trip.exps = t.exps;
  toast('產生連結中…', 10000);
  try{
    const r = await _shPost({ action:'create', trip, cfg });
    if(!r.ok){ toast(r.error, 4000); return; }
    t.share = { tok:r.tok, dirty:{}, dels:{}, rmMem:[], catsSent:1, pinTxt:pin || '', seen:0 };
    _shApply(t, r, [], []);
    t.share.seen = Math.max(0, ...(r.log || []).map(x => x.at));
    await _spSave();
    toast('✓ 連結產生好了', 2500);
    spShare(tid); spTrip(tid);
    _shSend(tid);
  }catch(e){ toast('沒產生成功：' + e.message, 4000); }
}
function _shManageHtml(t, url){
  const sh = t.share, s = _shStatus(sh), link = _shLink(url, sh.tok);
  const act = { add:'記了', edit:'改了', del:'刪了', pay:'記還款', join:'加入了', open:'開了這個分帳' };
  const L = (sh.log || []).slice(-40).reverse();
  return `<div class="spl-shst ${s}">${s === 'on' ? `✅ 可以一起記，到 <b>${_shWhen(sh.exp)}</b>（還有 ${_shLeft(sh.exp)}）` : s === 'ro' ? `⌛ 已在 ${_shWhen(sh.exp)} 到期，朋友現在只能看` : sh.closed ? '⛔ 你已經關閉這個連結，朋友打不開' : `⌛ 已在 ${_shWhen(sh.exp)} 到期，連結打不開`}</div>
    <input class="plan-ed-input spl-link" readonly value="${esc(link)}" onclick="this.select()">
    <div class="spl-acts"><button class="plan-ed-save" onclick="_shSend('${t.id}')">📤 分享連結</button><button class="plan-ed-del spl-sec" onclick="_shCopy('${t.id}')">📋 複製</button></div>
    ${sh.pin ? `<div class="gc-dim">🔒 有通行碼${sh.pinTxt ? `：<b>${esc(sh.pinTxt)}</b>` : ''}（請另外告訴朋友，不要跟連結貼在同一則）</div>` : ''}
    <div class="gc-dim">${_SH.busy[t.id] ? '同步中…' : '上次同步：' + _shAgo(sh.last)}${sh.err ? `　<span class="spl-warn">⚠ ${esc(sh.err)}</span>` : ''}　<button class="spl-link-btn" onclick="_shSync('${t.id}')">⟳ 立即同步</button></div>
    <div class="gc-h">期限</div>
    <div class="spl-chips">${[[1,'+1 天'],[3,'+3 天'],[7,'+7 天']].map(([d, n]) => `<button onclick="_shExtend('${t.id}',${d})">${n}</button>`).join('')}
      ${s === 'on' ? `<button onclick="_shSet('${t.id}',{closed:true},'已關閉連結')">⛔ 立即關閉</button>` : sh.closed ? `<button onclick="_shSet('${t.id}',{closed:false},'已重新開放')">重新開放</button>` : ''}</div>
    <div class="gc-h">朋友可以</div>
    <div class="ld-seg">${[['own','記帳·改自己的'],['all','記帳·改全部'],['ro','只能看']].map(([v, n]) => `<button class="${sh.perm === v ? 'on' : ''}" onclick="_shSet('${t.id}',{perm:'${v}'})">${n}</button>`).join('')}</div>
    <label class="spl-mr"><input type="checkbox" ${sh.join ? 'checked' : ''} onchange="_shSet('${t.id}',{join:this.checked})"><span>名單上沒有的人可以自己加入</span></label>
    <div class="ld-row2"><label><span>到期後</span><select onchange="_shSet('${t.id}',{after:this.value})"><option value="ro"${sh.after === 'ro' ? ' selected' : ''}>朋友還能看，不能改</option><option value="off"${sh.after === 'off' ? ' selected' : ''}>連結打不開</option></select></label></div>
    <div class="spl-acts"><button class="plan-ed-del spl-sec" onclick="_shPin('${t.id}')">${sh.pin ? '改通行碼' : '設通行碼'}</button>${sh.pin ? `<button class="plan-ed-del spl-sec" onclick="_shSet('${t.id}',{pin:''},'已移除通行碼',{pinTxt:''})">移除通行碼</button>` : ''}</div>
    <div class="gc-h">最近動態</div>
    ${L.length ? L.map(x => `<div class="spl-log"><time>${_shWhen(x.at)}</time><span><b>${esc(x.who)}</b> ${act[x.act] || esc(x.act)}${x.t ? '「' + esc(x.t) + '」' : ''}${x.a ? ' ' + _spFmtA(x.a, x.c || t.base) : ''}</span></div>`).join('') : '<div class="plan-wk-none">還沒有動態</div>'}
    <div class="gc-h">停止共享</div>
    <div class="spl-acts col"><button class="plan-ed-del spl-danger" onclick="_shDrop('${t.id}')">停止共享並刪除雲端上的資料</button></div>
    <div class="gc-dim">停止共享後，帳目還會留在你手機，只是朋友的連結永久失效。</div>`;
}
async function _shText(tid){
  const t = _spT(tid), c = await _shConf(), sh = t.share;
  return `一起記「${t.name}」的分帳 ✈️\n${_shLink(c.url, sh.tok)}\n打開就能記帳、看誰欠誰，不用裝 App。\n（連結到 ${_shWhen(sh.exp)}${sh.pin ? '，要通行碼' : ''}）`;
}
async function _shSend(tid){
  const txt = await _shText(tid);
  try{ if(navigator.share){ await navigator.share({ text:txt }); return; } }catch(e){ if(e && e.name === 'AbortError') return; }
  _shCopy(tid, txt);
}
async function _shCopy(tid, txt){
  txt = txt || await _shText(tid);
  try{ await navigator.clipboard.writeText(txt); toast('已複製，可以貼到 LINE 群組'); }
  catch(e){ askInput('邀請文字', '自己複製下面的文字', txt, { multiline:true }); }
}
async function _shSet(tid, cfg, msg, local){
  const t = _spT(tid); if(!t || !t.share) return;
  t.share.cfg = { ...(t.share.cfg || {}), ...cfg };
  if(local) Object.assign(t.share, local);
  await _spSave();
  const ok = await _shSync(tid, true);
  toast(ok ? '✓ ' + (msg || '已更新') : '沒連上，下次同步時會再送：' + (t.share.err || ''), ok ? 2200 : 3500);
}
async function _shExtend(tid, d){
  const t = _spT(tid), sh = t.share;
  const exp = Math.max(Date.now(), sh.exp || 0) + d * _SH_DAY;
  await _shSet(tid, { exp, closed:false }, `已延長到 ${_shWhen(exp)}`);
}
async function _shPin(tid){
  const p = await askInput('通行碼', '朋友第一次打開連結要輸入（4–12 個字）。改了之後，已經進去過的朋友要重新輸入。', '', {});
  if(p == null) return;
  const v = String(p).trim();
  if(v.length < 4 || v.length > 12){ toast('通行碼要 4–12 個字'); return; }
  await _shSet(tid, { pin:v }, '已設定通行碼', { pinTxt:v });
}
async function _shDrop(tid){
  const t = _spT(tid);
  if(!await askConfirm('停止共享？', '雲端上這個分享會刪掉（放到你 Google 雲端硬碟的垃圾桶），朋友的連結永久失效。\n帳目會留在你手機，之後也可以再開新的連結。', '停止共享', '取消', 'danger')) return;
  await _shSync(tid, true);                                   // 先把朋友最後記的收回來
  try{
    const r = await _shPost({ action:'drop', tok:t.share.tok });
    if(!r.ok){ toast(r.error, 3500); return; }
  }catch(e){ toast('沒連上：' + e.message, 3500); return; }
  delete t.share; await _spSave();
  toast('已停止共享，帳目都還在');
  spShare(tid); spTrip(tid);
}
