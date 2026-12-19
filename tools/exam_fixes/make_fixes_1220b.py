"""2026-12-20（第二批）：申論題對照參考書與現行條文。
決定檔 es_book/dec.json（逐題核對結果，鍵＝題目 id）：
  esRep  擬答（answerEs）裡要更正的句子 [{a 原句, b 新句}]
  noteRep 筆記裡「⚠需確認」等句子換成「已對照…」[{a, b}]
答案不動；App 只換仍是原句的部分（使用者改過的不動）。
更正一律帶 stem（題目開頭 14 字，去空白）分辨同年同科兩份考卷的同題號。

用法：python -I -X utf8 make_fixes_1220b.py <模擬手機狀態的備份檔>   （只寫 data/exam_fixes.json）"""
import json, sys, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-20b'

qs = json.load(open(sys.argv[1], encoding='utf8'))['questions']
dec = json.load(open(os.path.join(HERE, 'es_book', 'dec.json'), encoding='utf8'))
es = {int(q['id']): q for q in qs if q.get('type') == 'es'}
st = lambda q: re.sub(r'\s', '', q.get('stem') or '')
out = []
for k, d in sorted(dec.items(), key=lambda x: int(x[0])):
    if not (d.get('esRep') or d.get('noteRep')): continue
    q = es[int(k)]
    same = [x for x in es.values() if (x['exam'], x['year'], x['subject'], x['num']) == (q['exam'], q['year'], q['subject'], q['num'])]
    pre = st(q)[:14]
    assert sum(st(x).startswith(pre) for x in same) == 1, k   # 開頭足以分辨
    for fld, key in (('esRep', 'answerEs'), ('noteRep', 'note')):
        for r in d.get(fld) or []: assert (q.get(key) or '').count(r['a']) == 1, (k, fld, r['a'][:20])
    f = {'exam': q['exam'], 'year': q['year'], 'subject': q['subject'], 'num': q['num'], 'qid': int(k), 'es': True, 'stem': pre}
    for fld in ('esRep', 'noteRep'):
        if d.get(fld): f[fld] = d[fld]
    f['round'] = ROUND
    out.append(f)
fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
FX = json.load(open(fx_path, encoding='utf8'))
FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out
tag = '；12-20 申論題對照參考書與現行條文（擬答更正、筆記查證）'
FX['source'] = FX['source'].replace(tag, '') + tag
json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
print(len(out), 'fixes,', sum(len(f.get('esRep', [])) for f in out), 'esRep,', sum(len(f.get('noteRep', [])) for f in out), 'noteRep')
