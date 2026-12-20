"""2026-12-20（第三批）：申論擬答重點化（警察法規、行政法、警察勤務、刑法與刑事訴訟法）。
決定檔 es_book/cond.json：{題目 id: 重點化後的完整擬答}；條號、判決字號、數字已用 cond_check.py 逐題比對沒有漏。
每題一筆 esNew（重點化版）＋esHash（目前擬答的雜湊）；App 只在擬答仍是原文時才換（使用者改過的不動），答案不動。

用法：python -I -X utf8 make_fixes_1220c.py <已套用 12-20b 的模擬手機狀態備份檔>   （只寫 data/exam_fixes.json）"""
import json, sys, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-20c'

qs = json.load(open(sys.argv[1], encoding='utf8'))['questions']
new = json.load(open(os.path.join(HERE, 'es_book', 'cond.json'), encoding='utf8'))
es = {int(q['id']): q for q in qs if q.get('type') == 'es'}
st = lambda q: re.sub(r'\s', '', q.get('stem') or '')
jsh = lambda s: __import__('functools').reduce(lambda x, c: (x * 31 + ord(c)) & 0xFFFFFFFF, s or '', 0)   # 同 App data.js 的雜湊
out = []
for k, b in new.items():
    q = es[int(k)]; a = q.get('answerEs') or ''
    same = [x for x in es.values() if (x['exam'], x['year'], x['subject'], x['num']) == (q['exam'], q['year'], q['subject'], q['num'])]
    pre = st(q)[:14]
    assert sum(st(x).startswith(pre) for x in same) == 1, k   # 開頭足以分辨
    assert a and a != b, k
    out.append({'exam': q['exam'], 'year': q['year'], 'subject': q['subject'], 'num': q['num'], 'qid': int(k), 'es': True, 'stem': pre,
                'esNew': b, 'esHash': jsh(a), 'round': ROUND})
fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
FX = json.load(open(fx_path, encoding='utf8'))
FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out
tag = '；12-20 申論擬答重點化（四科 133 題，只刪重複、條號判決數字不漏）'
FX['source'] = FX['source'].replace(tag, '') + tag
json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
print(len(out), 'fixes')
