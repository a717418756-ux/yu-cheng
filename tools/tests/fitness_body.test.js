// 運動健康庫「體組成」的回歸測試（v5.1.17／v5.1.18）。
// 用 Node 跑真正的 js/fitness.js，Health Connect（App 的 YcHealth 外掛）和設定用記憶體替身。
// 測：體重配體脂（10 分鐘內最近的一筆）、紀錄只增不減（重裝後舊的保留、讀得到的那段以 Health Connect 為準、最多 2 年）、
//     沒權限／舊 App 沒有 body()／讀取失敗都不動原本存的、BMI 與分級、歷史權限提示。
// 執行：node tools/tests/fitness_body.test.js [別份 fitness.js]   （全部通過最後印「全部通過」，失敗結束碼 1）
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

const SRC = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', '..', 'js', 'fitness.js'), 'utf8');
const DAY = 864e5, NOW = Date.now();
const S = new Map(), errs = [];
const ctx = {
  console, Date, Math, JSON, Promise, setTimeout, clearTimeout,
  window: {}, localStorage: { getItem: () => null, setItem(){} }, document: { getElementById: () => null },
  getSetting: async (k, d) => S.has(k) ? JSON.parse(JSON.stringify(S.get(k))) : d,
  setSetting: async (k, v) => { S.set(k, JSON.parse(JSON.stringify(v))); },
  logError: (c, e) => errs.push(c + ':' + (e && e.message)), toast(){}, esc: s => String(s), escJs: s => String(s),
  da: async () => [], dg: async () => null, dp: async () => {}, dd: async () => {}, ymd: d => d.toISOString().slice(0, 10),
};
vm.createContext(ctx);
vm.runInContext(SRC + '\n;globalThis.__T = { _fitBodySync, _fitBodyHtml, _fitHcState };', ctx);
const T = ctx.__T;

const w = (daysAgo, kg) => ({ t:NOW - daysAgo * DAY, kg, app:'TANITA Record' });
const ago = () => S.get('fit_body').items.map(x => Math.round((NOW - x.t) / DAY));
// 替身：body({days}) 只回 days 內的
const mkH = (weight, fat = [], height = 0) => ({ body: async o => ({ weight:weight.filter(x => x.t >= NOW - o.days * DAY), fat, height }) });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const reset = () => { S.clear(); errs.length = 0; Object.assign(T._fitHcState, { body:true, history:true, historyOk:true }); };

test('體脂配對：10 分鐘內最近的一筆；超過 10 分鐘不配；四捨五入', async () => {
  reset();
  const a = w(5, 72.456), b = w(2, 71.04);
  await T._fitBodySync(mkH([a, b], [{ t:a.t + 300000, pct:20.04 }, { t:a.t - 60000, pct:19.96 }, { t:b.t + 900000, pct:30 }]));
  const it = S.get('fit_body').items;
  assert.deepStrictEqual(it.map(x => [x.w, x.f]), [[72.46, 20.0], [71.04, null]]);
});

test('只增不減：重裝後 Health Connect 只給 30 天內 → 更早的保留；讀得到的那段以這次為準（刪掉的跟著刪）', async () => {
  reset();
  await T._fitBodySync(mkH([w(800, 80), w(300, 75), w(200, 74), w(40, 73), w(10, 72.5), w(1, 72)], [], 1.75));
  assert.deepStrictEqual(ago(), [300, 200, 40, 10, 1], '超過 2 年的不留');
  await T._fitBodySync(mkH([w(10, 72.5), w(0.1, 71.8)]));   // 昨天那筆在體重計刪掉、今天新量一筆、身高讀不到
  assert.deepStrictEqual(ago(), [300, 200, 40, 10, 0]);
  assert.strictEqual(S.get('fit_body').h, 1.75, '身高讀不到時保留上次的');
  await T._fitBodySync(mkH([]));
  assert.deepStrictEqual(ago(), [300, 200, 40, 10, 0], 'Health Connect 完全沒資料時不清掉');
});

test('沒體組成權限、舊 App 沒有 body()、讀取失敗：原本存的不動', async () => {
  reset();
  S.set('fit_body', { items:[{ t:NOW - DAY, w:70, f:null, app:'' }], h:0 });
  const before = JSON.stringify(S.get('fit_body'));
  T._fitHcState.body = false; await T._fitBodySync(mkH([w(0, 99)]));
  T._fitHcState.body = true;  await T._fitBodySync({});
  await T._fitBodySync({ body: async () => { throw new Error('NO_PERMISSION'); } });
  assert.strictEqual(JSON.stringify(S.get('fit_body')), before);
  assert.deepStrictEqual(errs, ['fitBodySync:NO_PERMISSION'], '讀取失敗要記錯誤');
});

test('BMI：體重÷身高²，Health Connect 沒身高用自己設定的；台灣分級', async () => {
  reset();
  S.set('fit_height', 175);
  S.set('fit_body', { items:[{ t:NOW - DAY, w:72.63, f:20, app:'TANITA Record' }], h:0 });
  let h = await T._fitBodyHtml();
  assert.ok(h.includes('<b>23.7</b>') && h.includes('BMI・正常'), 'BMI 23.7 正常');
  S.set('fit_body', { items:[{ t:NOW - DAY, w:72.63, f:20, app:'' }], h:1.72 });
  h = await T._fitBodyHtml();
  assert.ok(h.includes('<b>24.6</b>') && h.includes('BMI・過重'), 'Health Connect 身高優先：24.6 過重');
  S.delete('fit_height'); S.set('fit_body', { items:[{ t:NOW - DAY, w:72.63, f:null, app:'' }], h:0 });
  h = await T._fitBodyHtml();
  assert.ok(h.includes('設定身高') && /<b>－<\/b><small>BMI/.test(h), '沒身高：BMI 顯示－，給設定身高按鈕');
});

test('歷史權限提示：手機支援且沒授權才出現；沒體組成權限只提示重新授權', async () => {
  reset();
  S.set('fit_body', { items:[{ t:NOW - DAY, w:70, f:null, app:'' }], h:1.7 });
  const has = async () => (await T._fitBodyHtml()).includes('讀取過去的資料');
  assert.strictEqual(await has(), false, '已授權');
  T._fitHcState.history = false;
  assert.strictEqual(await has(), true, '支援、沒授權');
  T._fitHcState.historyOk = false;
  assert.strictEqual(await has(), false, '手機不支援');
  T._fitHcState.body = false;
  const h = await T._fitBodyHtml();
  assert.ok(h.includes('重新授權') && !h.includes('fit-body-grid'));
});

(async () => {
  let fail = 0;
  for(const [n, fn] of tests){
    try{ await fn(); console.log('✔ ' + n); }
    catch(e){ fail++; console.log('✘ ' + n + '\n   ' + e.message); }
  }
  if(fail){ console.log(fail + ' 項失敗'); process.exit(1); }
  console.log('全部通過（' + tests.length + ' 項）');
})();
