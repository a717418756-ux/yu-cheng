// ════════════════════════════════════════════════════════════
// 【通知記帳】（v4.81，只有手機 App）讀狀態列的消費通知 → 待確認 → 你按一下才記帳
//   參考：PennyWise AI（開源，簡訊記帳：每家銀行一套規則＋通用規則、商家記憶）、ExpenseCC（開源，只讀勾選的 App）、
//         卡利／麻布記帳（讀銀行 App 推播記帳）。做法：
//   ① 不綁死某種寫法：把通知裡每個數字都找出來打分數（NT$、元、「消費／扣款／金額」加分；
//      日期、時間、卡號末四碼、百分比、「餘額／額度／回饋／優惠」扣分），分數最高的當金額
//   ② 猜錯就點通知原文裡正確的數字；App 記住「這個 App 的金額前面是哪幾個字」，下次照著抓
//   ③ 商家 → 分類、App → 帳戶 都會記住你選的；常見商店（超商、捷運、電信…）先有預設
//   ④ 同一筆刷卡銀行和支付 App 都跳通知、或已經手動記過：標「可能重複」
//   ⑤ 某個 App 連續猜對 5 次會提示可以開「自動記帳」（只有很確定的才自動記，其餘照樣待確認）
// 通知原文只存在手機（原生端佇列，確認或略過就刪）；雲端備份只有記好的帳和學到的「商家 → 分類」
// settings: ledger_learn = { m:{商家:{type,cat}}, pa:{pkg:帳戶}, ctx:{pkg:'消費'}, ok:{pkg:連續猜對次數}, auto:{pkg:true}, hint:{pkg:1} }
// ════════════════════════════════════════════════════════════
const _LN = { items:[], edit:{}, granted:false, pkgs:[], st:false, p:null, again:false, inited:false };

function _lnPlug(){ const C = window.Capacitor; return (C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.YcLedger) || null; }
async function _lnLearn(){ const v = await getSetting('ledger_learn', null); return Object.assign({ m:{}, pa:{}, ctx:{}, ok:{}, auto:{}, hint:{} }, v || {}); }
async function _lnSaveLearn(L){ await setSetting('ledger_learn', L); }

// ── 解析 ────────────────────────────────────────────────────
function _lnHalf(s){
  return String(s || '').replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/＄/g, '$').replace(/，/g, ',').replace(/．/g, '.').replace(/：/g, ':').replace(/／/g, '/').replace(/＊/g, '*').replace(/ /g, ' ');
}
const _LN_TXW = /(消費|金額|扣款|付款|支付|刷卡|交易|支出|入帳|轉帳|轉出|轉入|收款|退款|繳|帳單|簽帳|授權|儲值|提款|實付|總計|合計|共計|應付|費用|車資|訂單|charged|paid|payment|purchase|spent|transaction)/i;
const _LN_NEG = /(餘額|可用|額度|累計|已使用|已用|目前|剩餘|上限|回饋|點數|紅利|折抵|優惠|折扣|現折|滿|最高|贈|送你|現省|最低應繳|免年費|門檻|限額)/;
const _LN_IN  = /(入帳|轉入|收到|收款|退款|退貨|存入|薪資|薪水|撥款|入款|匯入|利息|股利|股息|配息|獎金)/g;
const _LN_OUT = /(消費|刷卡|扣款|付款|支付|轉出|提款|繳費|簽帳|購買|支出|扣繳|儲值)/g;
const _LN_CUR = /(NT\$|NTD|TWD|新臺幣|新台幣|台幣|臺幣|US\$|USD|JPY|日圓|日幣|\$)\s*$/;

// 一則通知 → { s, nums:[{v, i, len, score, ctx}], best, amount, conf, type, merchant, weak, skip }
function _lnParse(raw, learn){
  const s = _lnHalf((raw.title || '') + '\n' + (raw.text || ''));
  const r = { s, nums:[], best:-1, amount:null, conf:false, type:'out', merchant:'', weak:false, skip:'', foreign:false };
  if(/驗證碼|認證碼|OTP|動態密碼|一次性密碼|簡訊密碼/i.test(s)){ r.skip = '驗證碼'; return r; }
  const lctx = learn && learn.ctx ? learn.ctx[raw.pkg] : '';
  const re = /\d[\d,]*(?:\.\d+)?/g; let m;
  while((m = re.exec(s))){
    let txt = m[0].replace(/,+$/, ''); const i = m.index, len = txt.length;
    const b1 = s[i - 1] || '', b2 = s[i - 2] || '', after = s.slice(i + len, i + len + 6), before = s.slice(Math.max(0, i - 12), i);
    const v = parseFloat(txt.replace(/,/g, ''));
    // 不是金額的數字：日期、時間、卡號、百分比、次數…
    if(/[\/:\-.]/.test(b1) && /\d/.test(b2)) continue;
    if(/^[\/:]\d/.test(after)) continue;
    if(/^\s*(月|日|年|點|分|秒|時|號|天|期|折|%|％|筆|次|個|張|位|人|歲|樓|km|公里|GB|MB|週)/i.test(after)) continue;
    if(/(末四碼|末4碼|末碼|尾號|尾數|卡號|帳號|後四碼|後4碼|編號|代碼|序號|單號|電話)[:\s]*$/.test(before) || /[*xX•·●]{2,}\s*$/.test(before) || b1 === '*') continue;
    if(txt.replace(/[,.]/g, '').length > 9 || !(v > 0)) continue;
    let score = 0;
    const cur = _LN_CUR.exec(before);
    if(cur){ score += 6; if(/US|JPY|日/.test(cur[1])) r.foreign = true; }
    if(/^\s*(元|圓|塊|TWD|NTD)/.test(after)) score += 5;
    const near = s.slice(Math.max(0, i - 10), i);
    if(_LN_TXW.test(near)) score += 3;
    if(_LN_NEG.test(near)) score -= 8;
    const ctx = _lnCtx(s, i);
    if(lctx && ctx === lctx) score += 10;
    r.nums.push({ v, txt, i, len, score, ctx });
  }
  if(r.nums.length){
    let bi = 0; r.nums.forEach((n, k) => { if(n.score > r.nums[bi].score) bi = k; });
    if(r.nums[bi].score >= 3){ r.best = bi; r.amount = r.nums[bi].v; r.conf = r.nums[bi].score >= 6; }
  }
  r.weak = !_LN_TXW.test(s) || r.best < 0;
  r.type = _lnDir(s, r.best >= 0 ? r.nums[r.best].i : s.length);
  r.merchant = _lnMerchant(s, raw, r.best >= 0 ? r.nums[r.best] : null);
  return r;
}
// 金額前面的「提示字」：去掉貨幣、空白，取最後 2 個字（例如「消費」「金額」「扣款」；太長會連店名一起記，下次就對不上）
function _lnCtx(s, i){
  const b = s.slice(Math.max(0, i - 12), i).replace(_LN_CUR, '').replace(/[\s:]+$/, '');
  const m = /([^\d\s,.:]{1,2})$/.exec(b);
  return m ? m[1] : '';
}
// 收入還是支出：看金額前面最近的關鍵字；都沒有就看整則
function _lnDir(s, at){
  const last = (re, str) => { let p = -1, m; re.lastIndex = 0; while((m = re.exec(str))) p = m.index; return p; };
  const pre = s.slice(Math.max(0, at - 24), at);
  const pi = last(_LN_IN, pre), po = last(_LN_OUT, pre);
  if(pi >= 0 || po >= 0) return pi > po ? 'in' : 'out';
  const gi = last(_LN_IN, s), go = last(_LN_OUT, s);
  return gi >= 0 && go < 0 ? 'in' : 'out';
}
function _lnCleanM(x){
  x = String(x || '').replace(/[「」『』【】《》"“”（）()]/g, '').replace(/(消費|交易|付款|支付|刷卡|扣款|簽帳|使用|完成|成功).*$/, '')
    .replace(/(NT\$|\$|新台幣|新臺幣|台幣).*$/, '').replace(/^[\d\/\-:\s.]+/, '').replace(/^(元|圓|塊|TWD|NTD)\s*/, '').replace(/^(摘要|備註|說明|附言)\s*:?\s*/, '').replace(/^(給|至|向|到)\s*/, '').trim();
  if(x.includes('於') || x.includes('在')) x = x.split(/於|在/).pop().trim();
  if(x.length < 2 || x.length > 24 || /^[\d\s\p{P}\p{S}]+$/u.test(x) || /帳號|帳戶|\*{2,}|請|若|如有|詳情|您/.test(x)) return '';
  return x;
}
function _lnMerchant(s, raw, num){
  const pats = [
    /(?:於|在)\s*([^\n,。:]{1,30}?)\s*(?:消費|刷卡|交易|付款|支付|扣款|簽帳|使用)/,
    /(?:商店|特店|商家|店家|店名|商戶|收款方|收款人|付款對象|交易對象|消費地點|消費商店|通路)\s*(?:名稱)?(?:\s*:\s*|\s+)([^\n,。]{1,30})/,
    /(?:付款給|付給|支付給|轉帳給|轉給|轉帳至|轉出至|匯款給)\s*([^\n,。\d]{1,20})/,
    /向\s*([^\n,。\d]{1,20}?)\s*(?:付款|支付|購買)/,
    /[「『]([^」』\n]{1,24})[」』]/,
    /\bat\s+([^\n,.]{2,30}?)(?:\s+on\b|[,.]|$)/i,
  ];
  for(const p of pats){ const m = p.exec(s); const c = m && _lnCleanM(m[1]); if(c) return c; }
  // 通知標題本身就是店名（Google 錢包、部分支付 App）
  const t = _lnHalf(raw.title || '').trim();
  if(t && t.length <= 20 && t !== raw.app && !/\d{3,}/.test(t) && !/銀行|通知|交易|消費|付款|支付|Pay|帳戶|信用卡|成功|完成|提醒|訊息|郵局|證券|訂單|成立|優惠|活動|出貨|到貨|帳單|錢包|Wallet|MONEY/i.test(t)) return t;
  // 金額後面接的短字串（例如「付款完成 NT$120 全家便利商店」）
  if(num){
    const m = /^\s*(?:元|圓|TWD|NTD)?\s*([^\n,。!！]{2,20})/.exec(s.slice(num.i + num.len));
    const c = m && _lnCleanM(m[1]);
    if(c && !/已|謝謝|查詢|點數|回饋|成功|完成|如|若|請|您/.test(c)) return c;
  }
  return '';
}

// ── 猜分類、帳戶 ─────────────────────────────────────────────
const _LN_KW = [
  ['out','food',/7-?ELEVEN|7-?11|統一超商|全家|FamilyMart|萊爾富|OK ?mart|OK超商|麥當勞|McDonald|肯德基|KFC|摩斯|MOS|漢堡王|星巴克|Starbucks|路易莎|Louisa|85度C|Cama|50嵐|清心|可不可|迷客夏|CoCo|大苑子|Uber ?Eats|foodpanda|熊貓|餐|飯|麵|咖啡|早餐|便當|小吃|飲料|茶|鍋|燒肉|壽司|披薩|Pizza|八方雲集|拉亞|美而美|吉野家|爭鮮|王品|瓦城|鼎泰豐|必勝客|達美樂/i],
  ['out','traffic',/悠遊卡|一卡通|捷運|台鐵|臺鐵|高鐵|客運|國光|統聯|Uber(?! ?Eats)|計程車|台灣大車隊|LINE TAXI|加油|中油|台塑石油|全國加油|停車|ETC|遠通|iRent|GoShare|WeMo|YouBike|機車|租車/i],
  ['out','daily',/全聯|PX ?MART|家樂福|Carrefour|屈臣氏|Watsons|康是美|寶雅|POYA|大創|DAISO|美廉社|小北|好市多|Costco|愛買|大潤發|生活百貨/i],
  ['out','shop',/蝦皮|Shopee|momo|PChome|博客來|Amazon|淘寶|Uniqlo|NET(?![a-z])|GU(?![a-z])|ZARA|H&M|百貨|SOGO|新光三越|遠東|微風|IKEA|燦坤|全國電子|Apple|小米|露天|Yahoo購物|酷澎|Coupang/i],
  ['out','fun',/Netflix|Spotify|YouTube|Disney|KKBOX|Steam|PlayStation|Nintendo|Xbox|威秀|國賓|秀泰|電影|KTV|好樂迪|錢櫃|遊樂|門票|Google Play|App Store/i],
  ['out','phone',/中華電信|台灣大哥大|遠傳|台灣之星|亞太電信|電信|手機費|網路費/i],
  ['out','home',/台電|台灣電力|電費|水費|自來水|瓦斯|房租|管理費|租金/i],
  ['out','health',/藥局|診所|醫院|牙醫|藥妝|健保|掛號|醫療/i],
  ['out','study',/書局|誠品|金石堂|補習|課程|Hahow|Udemy|報名費|考試|學費|文具/i],
  ['out','sport',/健身|World Gym|健身工廠|運動中心|迪卡儂|Decathlon|球場|游泳/i],
  ['in','salary',/薪資|薪水|salary|代發/i],
  ['in','bonus',/獎金|年終|紅包/i],
  ['in','refund',/退款|退貨|退費|退刷/i],
  ['in','invest',/利息|股利|股息|配息|息/i],
];
function _lnNorm(m){ return String(m || '').toLowerCase().replace(/(股份)?有限公司|[\s\-_.,·・()（）]/g, '').replace(/([一-龥]{1,4})(門市|分店|分公司)$/, ''); }
function _lnGuessCat(cfg, learn, type, merchant, s){
  const vis = id => (cfg.cats[type] || []).some(c => c.id === id && !c.hidden);
  const k = _lnNorm(merchant);
  if(k && learn.m[k] && learn.m[k].type === type && vis(learn.m[k].cat)) return { cat:learn.m[k].cat, src:'memory' };
  for(const txt of [merchant, s]){
    if(!txt) continue;
    for(const [t, id, re] of _LN_KW) if(t === type && vis(id) && re.test(txt)) return { cat:id, src:'keyword' };
  }
  const def = type === 'in' ? 'oin' : 'other';
  return { cat:vis(def) ? def : ((cfg.cats[type] || []).find(c => !c.hidden) || {}).id || '', src:'default' };
}
function _lnGuessAcc(cfg, learn, pkg, s){
  const vis = id => cfg.accs.some(a => a.id === id && !a.hidden);
  if(learn.pa[pkg] && vis(learn.pa[pkg])) return learn.pa[pkg];
  const by = [['card',/信用卡|刷卡|簽帳|卡號|末四碼|末4碼|卡友|卡末|(?<!悠遊|一)卡\s*\*|(?<!悠遊|一)卡(交易|消費)|Visa|Master|JCB|美國運通|card ending|credit card/i],
              ['epay',/LINE ?Pay|街口|全支付|悠遊付|Pi ?錢包|icash ?Pay|台灣Pay|一卡通|悠遊卡|easy ?wallet|全盈|橘子支付|錢包|wallet|MONEY|Pay$/i],
              ['bank',/帳戶|轉帳|轉出|轉入|ATM|提款|入帳|存款|匯款/]];
  for(const [id, re] of by) if(vis(id) && re.test(s)) return id;
  return (cfg.accs.find(a => !a.hidden) || {}).id || '';
}

// ── 讀待確認 ────────────────────────────────────────────────
function lnRefresh(){
  if(!_lnPlug()) return Promise.resolve();
  if(_LN.p){ _LN.again = true; return _LN.p; }
  _LN.p = _lnRefreshNow().catch(e => console.warn('通知記帳', e)).finally(() => {
    _LN.p = null;
    if(_LN.again){ _LN.again = false; lnRefresh(); }
  });
  return _LN.p;
}
async function _lnRefreshNow(){
  const P = _lnPlug(); if(!P) return;
  if(!_LN.inited){
    _LN.inited = true;
    try{ P.addListener('notif', () => lnRefresh()); }catch(e){}
    document.addEventListener('visibilitychange', () => { if(!document.hidden) lnRefresh(); });
  }
  const st = await P.status();
  _LN.granted = !!st.granted; _LN.pkgs = st.pkgs || []; _LN.st = true;
  const raw = (await P.pull()).items || [];
  const cfg = await _ldCfg(), learn = await _lnLearn();
  // 已經記過的（上次確認後刪除沒成功）：直接刪
  const done = new Set((await _ldAllTx()).filter(t => t.nid).map(t => t.nid));
  const stale = raw.filter(x => done.has(x.id)).map(x => x.id);
  if(stale.length) await P.ack({ ids:stale });
  const items = raw.filter(x => !done.has(x.id)).sort((a,b) => a.time - b.time).map(x => _lnItem(x, cfg, learn));
  await _lnMarkDup(items);
  // 自動記帳：你開了自動的 App，而且金額、分類都很確定、不像重複的
  const auto = items.filter(it => learn.auto[it.pkg] && it.p.conf && !it.p.weak && !it.p.skip && !it.p.foreign && !it.dup && it.catSrc !== 'default' && it.acc);
  if(auto.length){
    for(const it of auto) await _lnRecord(it, _LN.edit[it.id] || _lnDefaults(it), true);
    toast('通知記帳：自動記了 ' + auto.length + ' 筆');
  }
  const autoIds = new Set(auto.map(x => x.id));
  _LN.items = items.filter(x => !autoIds.has(x.id));
  Object.keys(_LN.edit).forEach(id => { if(!_LN.items.some(x => x.id === id)) delete _LN.edit[id]; });
  _lnBar();
  if(document.getElementById('ln-ov')) _lnRenderReview();
  if(document.getElementById('ln-st')) lnSettings();   // 從系統設定開完權限回來：設定畫面跟著更新
  if(auto.length && document.getElementById('ledger-body')?.offsetParent) renderLedger();
}
function _lnItem(x, cfg, learn){
  const p = _lnParse(x, learn), d = new Date(x.time || Date.now());
  const g = _lnGuessCat(cfg, learn, p.type, p.merchant, p.s + ' ' + (x.app || ''));
  return { id:x.id, k:x.k || '', pkg:x.pkg, app:x.app || x.pkg, title:x.title || '', text:x.text || '', time:x.time, date:ymd(d),
    hm:String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'), p, cat:g.cat, catSrc:g.src, acc:_lnGuessAcc(cfg, learn, x.pkg, p.s + ' ' + (x.app || '')), dup:'' };
}
function _lnDefaults(it){ return { amount:it.p.amount, pick:it.p.best, type:it.p.type, merchant:it.p.merchant, cat:it.cat, acc:it.acc }; }
async function _lnMarkDup(items){
  const months = {};
  for(const it of items){
    if(it.p.amount == null) continue;
    const mk = it.date.slice(0, 7);
    if(!months[mk]) months[mk] = await _ldMonth(mk);
    if(months[mk].some(t => t.date === it.date && t.type === it.p.type && Math.abs(t.amount - it.p.amount) < 0.005)){ it.dup = '這天已經有一筆同金額的帳'; continue; }
    // 外幣先記了（匯率換算和實際扣款會差一點）
    if(months[mk].some(t => t.fx && t.date === it.date && t.type === it.p.type && Math.abs(t.amount - it.p.amount) <= it.p.amount * 0.03)){ it.dup = '這天已經有一筆金額相近的外幣帳'; continue; }
    // 同一則通知內容更新過（例如「處理中」→「完成」），金額一樣：算同一筆
    if(it.k && items.some(o => o !== it && o.pkg === it.pkg && o.k === it.k && o.time <= it.time && o.p.amount === it.p.amount && items.indexOf(o) < items.indexOf(it))){ it.dup = '同一則通知更新過，可能是同一筆'; continue; }
    const prev = items.find(o => o !== it && o.time <= it.time && o.time >= it.time - 15 * 60000 && o.p.amount === it.p.amount && o.pkg !== it.pkg && !o.dup);
    if(prev) it.dup = '跟「' + prev.app + '」' + Math.max(1, Math.round((it.time - prev.time) / 60000)) + ' 分鐘內同金額，可能是同一筆';
  }
}
function _lnBar(){
  const el = document.getElementById('ln-bar'); if(!el) return;
  const n = _LN.items.filter(x => !x.p.weak && !x.p.skip).length, w = _LN.items.length - n;
  if(!_LN.st){ el.innerHTML = ''; return; }
  if(_LN.pkgs.length && !_LN.granted){
    el.innerHTML = `<button class="ln-bar warn" onclick="lnSettings()">🔔 通知存取權被關掉了，點這裡重新開<span>›</span></button>`; return;
  }
  // 還沒設定好：提示怎麼開（可以按 ✕ 不再顯示；之後從工具列「🔔 通知記帳」開）
  if(!_LN.pkgs.length){
    let hide = false; try{ hide = localStorage.getItem('yc_ln_hide') === '1'; }catch(e){}
    el.innerHTML = hide ? '' : `<div class="ln-bar ln-setup"><span onclick="lnSettings()">🔔 ${_LN.granted ? '通知存取權已開，再勾選要讀哪些 App（銀行、LINE Pay…）' : '開啟通知記帳：刷卡、行動支付的通知自動變成待確認的帳'}</span>
      <button onclick="lnSettings()">${_LN.granted ? '選 App' : '開啟'}</button><i onclick="_lnHideSetup()" aria-label="不再顯示">✕</i></div>`;
    return;
  }
  el.innerHTML = n || w ? `<button class="ln-bar" onclick="lnReview()">🔔 ${n ? n + ' 筆消費通知待確認' : ''}${n && w ? '・' : ''}${w ? w + ' 則可能不是消費' : ''}<span>›</span></button>` : '';
}

function _lnHideSetup(){ try{ localStorage.setItem('yc_ln_hide', '1'); }catch(e){} _lnBar(); toast('之後可以從記帳工具列的「🔔 通知記帳」開'); }

// ── 待確認畫面 ──────────────────────────────────────────────
function lnReview(){
  _ldSheet('ln-ov', '通知記帳・待確認', '<div id="ln-list"><div class="plan-wk-none">讀取中…</div></div>', true);
  _lnRenderReview();
}
async function _lnRenderReview(){
  const box = document.getElementById('ln-list'); if(!box) return;
  const cfg = await _ldCfg();
  const main = _LN.items.filter(x => !x.p.weak && !x.p.skip), weak = _LN.items.filter(x => x.p.weak || x.p.skip);
  const ready = main.filter(x => { const e = _LN.edit[x.id] || _lnDefaults(x); return e.amount > 0 && !x.dup; });
  box.innerHTML = `
    <div class="ln-top">
      ${ready.length ? `<button class="plan-ed-save" onclick="_lnAll()">全部記帳（${ready.length} 筆）</button>` : ''}
      <button class="ln-gear" onclick="lnSettings()">⚙ 設定</button>
    </div>
    ${ready.length && main.length > ready.length ? `<div class="gc-dim">「全部記帳」不含可能重複、沒抓到金額的 ${main.length - ready.length} 筆，請個別確認</div>` : ''}
    ${main.length ? main.map(it => _lnCard(cfg, it)).join('') : '<div class="plan-wk-none">沒有待確認的消費通知</div>'}
    ${weak.length ? `<details class="ln-weak"><summary>可能不是消費（${weak.length}）<button onclick="event.preventDefault();_lnSkipAll(true)">全部略過</button></summary>${weak.map(it => _lnCard(cfg, it)).join('')}</details>` : ''}
    <div class="gc-dim">金額抓錯：點通知原文裡正確的數字，App 會記住這個 App 的金額寫在哪。分類、帳戶改過也會記住，下次自動選好。</div>`;
}
function _lnCard(cfg, it){
  const e = _LN.edit[it.id] || (_LN.edit[it.id] = _lnDefaults(it));
  const p = it.p;
  // 通知原文：每個可能是金額的數字都能點
  let h = '', at = 0;
  p.nums.forEach((n, k) => { h += esc(p.s.slice(at, n.i)) + `<button class="ln-num${e.pick === k ? ' on' : ''}" onclick="_lnPick('${it.id}',${k})">${esc(n.txt)}</button>`; at = n.i + n.len; });
  h += esc(p.s.slice(at));
  const cats = (cfg.cats[e.type] || []).filter(c => !c.hidden || c.id === e.cat);
  const accs = cfg.accs.filter(a => !a.hidden || a.id === e.acc);
  return `<div class="ln-card${it.dup ? ' dup' : ''}" id="ln-c-${it.id}">
    <div class="ln-h"><b>${esc(it.app)}</b><span>${+it.date.slice(5,7)}/${+it.date.slice(8)} ${it.hm}</span></div>
    <div class="ln-raw">${h.replace(/\n/g, '<br>')}</div>
    ${p.skip ? `<div class="ln-warn">看起來是${p.skip}簡訊，不是消費</div>` : ''}${it.dup ? `<div class="ln-warn">⚠ ${esc(it.dup)}</div>` : ''}${p.foreign ? '<div class="ln-warn">外幣：請改成台幣實際扣款金額</div>' : ''}
    <div class="ln-f">
      <div class="ld-seg ln-seg">${[['out','支出'],['in','收入']].map(([v,n]) => `<button class="${e.type===v?'on':''}" onclick="_lnSet('${it.id}','type','${v}')">${n}</button>`).join('')}</div>
      <input class="ln-amt" inputmode="decimal" placeholder="金額" value="${e.amount == null ? '' : e.amount}" oninput="_lnSet('${it.id}','amount',this.value,1)">
    </div>
    <div class="ln-f">
      <input class="plan-ed-input ln-m" placeholder="商家／備註" maxlength="80" value="${esc(e.merchant || '')}" oninput="_lnSet('${it.id}','merchant',this.value,1)">
      ${typeof _aiLnScan === 'function' ? `<label class="ln-cam" aria-label="拍收據補名稱、分類">📷<input type="file" accept="image/*" capture="environment" hidden onchange="_aiLnScan(this,'${it.id}')"></label><label class="ln-cam" aria-label="從相簿選收據">🖼<input type="file" accept="image/*" hidden onchange="_aiLnScan(this,'${it.id}')"></label>` : ''}
    </div>
    <div class="ln-f">
      <select onchange="_lnSet('${it.id}','cat',this.value,1)">${cats.map(c => `<option value="${c.id}"${c.id===e.cat?' selected':''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select>
      <select onchange="_lnSet('${it.id}','acc',this.value,1)">${accs.map(a => `<option value="${a.id}"${a.id===e.acc?' selected':''}>${a.icon} ${esc(a.name)}</option>`).join('')}</select>
    </div>
    <div class="ln-act"><button class="plan-ed-del" onclick="_lnSkip('${it.id}')">略過</button><button class="plan-ed-save" onclick="_lnOk('${it.id}')">記帳</button></div>
  </div>`;
}
async function _lnSet(id, f, v, quiet){
  const it = _LN.items.find(x => x.id === id); if(!it) return;
  const e = _LN.edit[id] || (_LN.edit[id] = _lnDefaults(it));
  if(f === 'amount'){ const n = _ldEval(v); e.amount = isNaN(n) ? null : n; e.pick = it.p.nums.findIndex(x => x.v === e.amount); }
  else e[f] = v;
  if(f === 'type'){    // 換收支：分類重猜
    const cfg = await _ldCfg(), learn = await _lnLearn();
    e.cat = _lnGuessCat(cfg, learn, v, e.merchant, it.p.s + ' ' + it.app).cat;
  }
  if(!quiet) _lnRenderReview();
}
function _lnPick(id, k){
  const it = _LN.items.find(x => x.id === id); if(!it) return;
  const e = _LN.edit[id] || (_LN.edit[id] = _lnDefaults(it));
  e.pick = k; e.amount = it.p.nums[k].v;
  _lnRenderReview();
}
async function _lnOk(id){
  const it = _LN.items.find(x => x.id === id); if(!it) return;
  const e = _LN.edit[id] || _lnDefaults(it);
  if(!(e.amount > 0)){ toast('請輸入金額（或點原文裡的數字）'); return; }
  const t = await _lnRecord(it, e, false);
  await _ldBudgetWarn(t);
  _lnDrop([id]); toast('已記帳 ✓ ' + _ldMoney(e.amount));
}
// 記一筆＋學習
async function _lnRecord(it, e, auto){
  const P = _lnPlug();
  const t = { id:'t' + Date.now() + Math.random().toString(36).slice(2,6), date:it.date, type:e.type, amount:e.amount, cat:e.cat, acc:e.acc, acc2:'',
    note:(e.merchant || '').trim(), at:it.time || Date.now(), nid:it.id };
  if(e.memo) t.memo = e.memo;   // 拍收據讀到的明細（ledgerai.js）
  if(typeof _evAuto === 'function'){ const ev = _evAuto(await _ldCfg(), it.date); if(ev) t.ev = ev.id; }
  const mk = it.date.slice(0, 7), L = await _ldMonth(mk);
  if(!L.some(x => x.nid === it.id)){ L.push(t); await _ldSaveMonth(mk, L); }
  if(P) await P.ack({ ids:[it.id] });
  if(!auto){
    const learn = await _lnLearn(), d = _lnDefaults(it);
    const k = _lnNorm(e.merchant); if(k) learn.m[k] = { type:e.type, cat:e.cat };
    learn.pa[it.pkg] = e.acc;
    const n = e.pick >= 0 ? it.p.nums[e.pick] : null;
    if(n && n.ctx) learn.ctx[it.pkg] = n.ctx;
    const same = e.amount === d.amount && e.type === d.type && e.cat === d.cat && e.acc === d.acc;
    learn.ok[it.pkg] = same ? (learn.ok[it.pkg] || 0) + 1 : 0;
    if(learn.ok[it.pkg] >= 5 && !learn.auto[it.pkg] && !learn.hint[it.pkg]){
      learn.hint[it.pkg] = 1;
      setTimeout(() => toast('「' + it.app + '」連續 5 次都猜對了，可以到 ⚙ 設定打開自動記帳'), 1600);
    }
    await _lnSaveLearn(learn);
  }
  return t;
}
async function _lnSkip(id){
  const P = _lnPlug(); if(P) await P.ack({ ids:[id] });
  _lnDrop([id]);
}
async function _lnSkipAll(weakOnly){
  const ids = _LN.items.filter(x => !weakOnly || x.p.weak || x.p.skip).map(x => x.id);
  const P = _lnPlug(); if(P && ids.length) await P.ack({ ids });
  _lnDrop(ids);
}
async function _lnAll(){
  const list = _LN.items.filter(x => !x.p.weak && !x.p.skip && !x.dup).filter(x => (_LN.edit[x.id] || _lnDefaults(x)).amount > 0);
  for(const it of list) await _lnRecord(it, _LN.edit[it.id] || _lnDefaults(it), false);
  _lnDrop(list.map(x => x.id));
  toast('已記帳 ' + list.length + ' 筆');
}
function _lnDrop(ids){
  const s = new Set(ids);
  _LN.items = _LN.items.filter(x => !s.has(x.id)); ids.forEach(id => delete _LN.edit[id]);
  _lnBar(); _lnRenderReview(); renderLedger();
}

// ── 設定：權限、要讀哪些 App、自動記帳 ─────────────────────────
async function lnSettings(){
  const P = _lnPlug(); if(!P) return;
  const st = await P.status(); _LN.granted = !!st.granted; _LN.pkgs = st.pkgs || [];
  const apps = ((await P.apps()).apps || []).sort((a,b) => (b.tx > 0) - (a.tx > 0) || b.tx - a.tx || b.last - a.last);
  const learn = await _lnLearn(), on = new Set(_LN.pkgs);
  // 勾過、但最近沒發通知的 App 也列出來
  _LN.pkgs.forEach(p => { if(!apps.some(a => a.pkg === p)) apps.unshift({ pkg:p, app:p, n:0, tx:0 }); });
  const row = a => `<label class="ln-app"><input type="checkbox" ${on.has(a.pkg) ? 'checked' : ''} onchange="_lnToggleApp('${esc(a.pkg)}',this.checked)">
      <span><b>${esc(a.app)}</b><small>${a.tx ? '像消費通知 ' + a.tx + ' 則' : '發過 ' + a.n + ' 則通知'}</small></span>
      ${on.has(a.pkg) ? `<button class="ln-auto${learn.auto[a.pkg] ? ' on' : ''}" onclick="event.preventDefault();_lnToggleAuto('${esc(a.pkg)}')">${learn.auto[a.pkg] ? '自動記帳：開' : '自動記帳：關'}</button>` : ''}</label>`;
  const sug = apps.filter(a => a.tx > 0 || on.has(a.pkg)), rest = apps.filter(a => !(a.tx > 0 || on.has(a.pkg)));
  _ldSheet('ln-st', '通知記帳設定', `
    <div class="ln-perm ${_LN.granted ? 'ok' : ''}">
      <span>${_LN.granted ? '✓ 通知存取權已開啟' : '還沒開「通知存取權」'}</span>
      <button class="plan-ed-save" onclick="_lnPlug().openSettings()">${_LN.granted ? '系統設定' : '去開啟'}</button>
    </div>
    ${!_LN.granted ? '<div class="gc-dim">按「去開啟」→ 找到「Y.C. 通知記帳」或「Y.C.」→ 打開，回到這裡就好。</div>' : ''}
    <div class="ld-lbl">要讀哪些 App 的通知</div>
    ${sug.length ? sug.map(row).join('') : `<div class="plan-wk-none">${_LN.granted ? '還沒收到像消費的通知。刷一次卡或用一次行動支付，那個 App 就會出現在這裡' : '開啟權限後，收到消費通知的 App 會出現在這裡'}</div>`}
    ${rest.length ? `<details class="ln-weak"><summary>其他最近發過通知的 App（${rest.length}）</summary>${rest.map(row).join('')}</details>` : ''}
    ${await _lnRules(learn, apps)}
    <div class="gc-dim">勾選時，狀態列上還在的這個 App 的通知會一起收進來；已經滑掉的通知 Android 不讓 App 再讀。<br>只讀你勾選的 App，而且只留有金額的通知；通知原文只存在這支手機，確認或略過就刪掉，不會上傳。
      其他 App（例如聊天）只記 App 名稱，不存內容。<br>自動記帳：只有金額、分類都很確定、不像重複的才會直接記，其餘照樣放待確認。</div>`);
}
// v4.89 學到的規則：商家 → 分類（可改、可刪）、App → 帳戶（可刪，下次重新學）
async function _lnRules(learn, apps){
  const cfg = await _ldCfg(), M = Object.entries(learn.m).sort((a, b) => a[0].localeCompare(b[0])), P = Object.entries(learn.pa);
  if(!M.length && !P.length) return '';
  const nm = p => (apps.find(a => a.pkg === p) || {}).app || p;
  const opt = (type, cur) => cfg.cats[type].filter(c => !c.hidden || c.id === cur).map(c => `<option value="${c.id}"${c.id === cur ? ' selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('');
  return `<details class="ln-weak"><summary>學到的規則（${M.length + P.length}）</summary>
    ${M.map(([k, v]) => `<div class="ln-rule"><b>${esc(k)}</b><select data-k="${esc(k)}" onchange="_lnRuleCat(this.dataset.k,this.value)">${opt(v.type === 'in' ? 'in' : 'out', v.cat)}</select><button class="ld-x" data-k="${esc(k)}" onclick="_lnRuleDel('m',this.dataset.k)" aria-label="刪除">✕</button></div>`).join('')}
    ${P.map(([k, v]) => `<div class="ln-rule"><b>${esc(nm(k))}</b><span>→ ${esc(_ldAcc(cfg, v).name)}</span><button class="ld-x" data-k="${esc(k)}" onclick="_lnRuleDel('pa',this.dataset.k)" aria-label="刪除">✕</button></div>`).join('')}
    <div class="gc-dim">刪掉的規則，下次記帳時會重新學你選的。</div></details>`;
}
async function _lnRuleCat(k, cat){ const L = await _lnLearn(); if(L.m[k]){ L.m[k].cat = cat; await _lnSaveLearn(L); toast('已更新'); } }
async function _lnRuleDel(kind, k){ const L = await _lnLearn(); delete L[kind][k]; await _lnSaveLearn(L); lnSettings(); }
async function _lnToggleApp(pkg, on){
  const P = _lnPlug(); if(!P) return;
  const s = new Set(_LN.pkgs); on ? s.add(pkg) : s.delete(pkg);
  _LN.pkgs = [...s]; await P.setApps({ pkgs:_LN.pkgs });
  // 剛勾選：狀態列上這個 App 現在還在的通知也收進來（已經滑掉的通知 Android 不讓 App 再讀）
  if(on){ try{ const r = await P.rescan(); if(r && r.added) toast('狀態列上找到 ' + r.added + ' 則這個 App 的通知，已放進待確認'); }catch(e){} }
  lnSettings(); _lnBar(); lnRefresh();
}
async function _lnToggleAuto(pkg){
  const learn = await _lnLearn();
  if(learn.auto[pkg]) delete learn.auto[pkg]; else learn.auto[pkg] = true;
  await _lnSaveLearn(learn); lnSettings();
}
async function ledgerNotif(){
  const P = _lnPlug(); if(!P) return;
  const st = await P.status();
  if(!st.granted || !(st.pkgs || []).length) return lnSettings();
  await lnRefresh(); lnReview();
}
