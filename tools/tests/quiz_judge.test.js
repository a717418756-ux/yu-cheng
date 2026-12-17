// 刷題「判分」的回歸測試：用 Node 跑真正的 js/quiz.js，資料庫與畫面用記憶體替身。
// 測：單選／多選（順序不拘）、沒設答案不計分也不寫紀錄、官方「A或B」擇一給分、官方「一律給分」、
//     選項打亂後換回原題字母判分、模擬考計分（單選倒扣 1/3、多選 (n-2k)/n、未答 0、單多選 2:3 配分、總分不低於 0）、
//     哪些題目不打亂、解析字母換算每個只換一次。
// 執行：node tools/tests/quiz_judge.test.js [別份 quiz.js]   （全部通過最後印「全部通過」，失敗結束碼 1）
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');

const SRC = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', '..', 'js', 'quiz.js'), 'utf8');
const HOOK = 'window.Quiz = Quiz;';
assert(SRC.includes(HOOK), 'quiz.js 找不到「' + HOOK + '」，測試需要更新');

// 畫面替身：任何屬性、任何呼叫都回自己，querySelectorAll 回空陣列
const stub = new Proxy(function(){}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'querySelectorAll' ? () => [] : k === 'readyState' ? 'complete' : stub,
  set: () => true, apply: () => stub,
});
const stored = [], sched = [], toasts = [], errs = [];
const ctx = {
  console, Date, Math, JSON, Promise, Map, Set, setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  document: stub, localStorage: { getItem: () => null, setItem(){} },
  S: { quiz: {} },
  getSetting: async (k, d) => d, setSetting: async () => {},
  dp: async (t, o) => { stored.push([t, JSON.parse(JSON.stringify(o))]); return stored.length; },
  da: async () => [], dg: async () => null, dd: async () => {},
  reviewSchedule: async (q, ok, h) => { sched.push([q.id, ok, h]); return null; },
  today: () => '2026-12-17', haptic(){}, toast: m => toasts.push(m), logError: (c, e) => errs.push(c + ':' + (e && e.message)),
  esc: s => String(s), renderStemMarkup: s => String(s), reviewCap: () => 0, isReviewDue: () => false, isVirtualQ: () => false,
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(SRC.replace(HOOK, 'window.__T = { ansQ, _mockScore, _isMultiQ, _toOrig, _toDisp, _shufOk, _mapNote, setOptShuffle };\n' + HOOK), ctx);
const T = ctx.__T;

const opts = (n = 4) => Object.fromEntries('ABCDE'.slice(0, n).split('').map(c => [c, '選項' + c]));
const Q = (id, answer, more = {}) => ({ id, type:'mc', subject:'刑法', stem:'題目' + id, answer, options:opts(more.n || 4), ...more });
// 作答一題，回傳成績列
async function answer(q, sel, mode = 'all'){
  Object.assign(ctx.S.quiz, { q:[q], idx:0, ans:false, res:[], mode });
  await T.ansQ(sel);
  return ctx.S.quiz.res[0];
}
const reset = () => { stored.length = sched.length = toasts.length = errs.length = 0; ctx.S.quiz = {}; };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('單選、多選：大小寫與順序不拘；多選少選或多選都算錯', async () => {
  reset();
  assert.strictEqual((await answer(Q(1, 'B'), 'b')).correct, true);
  assert.strictEqual((await answer(Q(2, 'B'), 'C')).correct, false);
  assert.strictEqual((await answer(Q(3, 'ACD', { n:5 }), 'DCA')).correct, true);
  assert.strictEqual((await answer(Q(4, 'ACD', { n:5 }), 'AC')).correct, false);
  assert.strictEqual((await answer(Q(5, 'ACD', { n:5 }), 'ACDE')).correct, false);
  assert.strictEqual((await answer(Q(6, 'B'), '')).correct, false, '沒選不能算對');
  assert.deepStrictEqual(sched.map(x => x[1]), [true, false, true, false, false, false], '每題都要進複習排程');
  assert.deepStrictEqual(errs, []);
});

test('沒設正確答案：不算對、不進複習排程、不寫作答紀錄，並提示', async () => {
  reset();
  const r = await answer(Q(7, ''), '');
  assert.strictEqual(r.correct, false, '空答案配空作答不能算對');
  assert.strictEqual(sched.length, 0);
  assert.strictEqual(stored.length, 0);
  assert.ok(toasts.some(m => /尚未設定正確答案/.test(m)));
});

test('官方「A或B」擇一給分（answerAlt，大小寫與標點不拘）', async () => {
  reset();
  const q = () => Q(8, 'B', { answerAlt:['c', 'A、d'] });
  assert.strictEqual((await answer(q(), 'B')).correct, true);
  assert.strictEqual((await answer(q(), 'C')).correct, true);
  assert.strictEqual((await answer(q(), 'DA')).correct, true);
  assert.strictEqual((await answer(q(), 'A')).correct, false, '只接受列出的組合');
  assert.strictEqual((await answer(Q(9, '', { answerAlt:['A'] }), 'A')).correct, false, '沒有主答案時備選也不算');
});

test('官方「一律給分」（answerFree）：有作答就算對，沒作答不算', async () => {
  reset();
  assert.strictEqual((await answer(Q(10, 'A', { answerFree:true }), 'D')).correct, true);
  assert.strictEqual((await answer(Q(11, 'A', { answerFree:true }), '')).correct, false);
});

test('選項打亂：畫面字母換回原題字母判分，換算前後一致', async () => {
  reset();
  const q = Q(12, 'AC', { n:5 });
  ctx.S.quiz.ord = { 12:['D', 'A', 'E', 'C', 'B'] };   // 畫面 A 放原題 D、畫面 B 放原題 A…
  assert.strictEqual(T._toDisp('AC', q), 'BD');
  for(const s of ['A', 'B', 'C', 'D', 'E', 'AC', 'BDE']) assert.strictEqual(T._toOrig(T._toDisp(s, q), q), s);
  const ord = ctx.S.quiz.ord;
  Object.assign(ctx.S.quiz, { q:[q], idx:0, ans:false, res:[], mode:'all', ord });
  await T.ansQ('DB');                                   // 畫面選 B、D = 原題 A、C
  assert.strictEqual(ctx.S.quiz.res[0].correct, true);
  assert.strictEqual(ctx.S.quiz.res[0].sel, 'AC', '紀錄存原題字母');
  Object.assign(ctx.S.quiz, { ans:false, res:[], ord });
  await T.ansQ('AC');                                   // 畫面 A、C = 原題 D、E → 錯
  assert.strictEqual(ctx.S.quiz.res[0].correct, false);
});

test('模擬考計分：單選倒扣 1/3、多選 (n-2k)/n、未答 0、單多選 2:3、不倒扣制、總分不低於 0', async () => {
  reset();
  const s1 = Q(21, 'A'), s2 = Q(22, 'B'), s3 = Q(23, 'C'), m1 = Q(24, 'AB', { n:5 }), m2 = Q(25, 'CDE', { n:5 });
  const res = [
    { qid:21, correct:true, sel:'A' },
    { qid:22, correct:false, sel:'C' },
    { qid:23, correct:false, sel:'', skipped:true },
    { qid:24, correct:false, sel:'A' },      // 少選 1 個：k=1 → 3/5
    { qid:25, correct:false, sel:'AB' },     // 錯 5 個：k=5 → 0（不扣到負）
  ];
  ctx.S.quiz = { q:[s1, s2, s3, m1, m2], res, mock:{ rule:'neg' } };
  const unit = 100 / (3 * 2 + 2 * 3);
  let r = T._mockScore();
  assert.deepStrictEqual([r.ok, r.ng, r.blank], [1, 3, 1]);
  assert.strictEqual(r.score, Math.round((2 * unit - 2 * unit / 3 + 3 * unit * 3 / 5) * 10) / 10);
  assert.strictEqual(r.lost, Math.round(2 * unit / 3 * 10) / 10);
  ctx.S.quiz.mock.rule = 'none';
  r = T._mockScore();
  assert.strictEqual(r.score, Math.round(2 * unit * 10) / 10, '不倒扣制只算答對的');
  ctx.S.quiz = { q:[s1, s2], res:[{ qid:21, correct:false, sel:'B' }, { qid:22, correct:false, sel:'A' }], mock:{ rule:'neg' } };
  assert.strictEqual(T._mockScore().score, 0, '倒扣後總分最低 0');
  ctx.S.quiz = { q:[s1, s2], res:[{ qid:21, correct:true, sel:'A' }], mock:{ rule:'neg' } };
  assert.strictEqual(T._mockScore().score, 50, '全單選每題 100/n；沒作答紀錄的題算未答');
});

test('題型標記（multiAnswer）優先：多選題只有一個答案照複選計分、單選一律給分存 ABCD 照單選配分', async () => {
  reset();
  const m1 = Q(41, 'C', { n:5, multiAnswer:true }), f1 = Q(42, 'ABCD', { answerFree:true, multiAnswer:false });
  assert.strictEqual(T._isMultiQ(m1), true);
  assert.strictEqual(T._isMultiQ(f1), false);
  assert.strictEqual(T._isMultiQ(Q(43, 'AC')), true, '沒標記照答案字母數');
  assert.strictEqual(T._isMultiQ(Q(44, 'A')), false);
  const s1 = Q(45, 'A');
  ctx.S.quiz = { q:[m1, f1, s1], res:[{ qid:41, correct:false, sel:'CD' }, { qid:42, correct:true, sel:'B' }, { qid:45, correct:true, sel:'A' }], mock:{ rule:'neg' } };
  const unit = 100 / (2 * 2 + 1 * 3), r = T._mockScore();
  assert.strictEqual(r.rows[0].wt, 3 * unit, '標多選配分 3');
  assert.strictEqual(r.rows[0].got, 3 * unit * 3 / 5, '多選錯 1 個選項得 3/5');
  assert.strictEqual(r.rows[1].wt, 2 * unit, '標單選配分 2');
  assert.strictEqual((await answer(Q(46, 'ABCD', { answerFree:true, multiAnswer:false }), 'B')).correct, true, '單選一律給分選一個算對');
});

test('選項打亂的例外與解析字母換算', async () => {
  reset();
  T.setOptShuffle(true);
  ctx.S.quiz = { mode:'all' };
  assert.strictEqual(T._shufOk(Q(31, 'A')), true);
  assert.strictEqual(T._shufOk(Q(32, 'A', { options:{ A:'甲', B:'乙', C:'丙', D:'以上皆是' } })), false);
  assert.strictEqual(T._shufOk(Q(33, 'A', { stem:'下列關於(A)選項之敘述' })), false);
  assert.strictEqual(T._shufOk(Q(34, 'A', { subject:'英文' })), false);
  ctx.S.quiz.mode = 'speed';
  assert.strictEqual(T._shufOk(Q(35, 'A')), false);
  T.setOptShuffle(false);
  ctx.S.quiz = { mode:'all' };
  assert.strictEqual(T._shufOk(Q(36, 'A')), false, '設定關閉時不打亂');
  const q = Q(37, 'A');
  ctx.S.quiz.ord = { 37:['B', 'A', 'D', 'C'] };
  assert.strictEqual(T._mapNote('答案為A選項，(C)(D)錯；甲誤B為A', q), '答案為B選項，(C)(D)錯；甲誤B為A');
  assert.strictEqual(T._mapNote('(A)錯：x\n(B)對：y', q), '(A)對：y\n(B)錯：x');
});

(async () => {
  let fail = 0;
  for(const [name, fn] of tests){
    try{ await fn(); console.log('✓ ' + name); }
    catch(e){ fail++; console.log('✗ ' + name + '\n   ' + e.message); }
  }
  console.log(fail ? fail + ' 項失敗' : '全部通過');
  process.exit(fail ? 1 : 0);
})();
