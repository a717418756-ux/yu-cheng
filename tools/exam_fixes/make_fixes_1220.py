"""2026-12-20：申論題卷別標示（使用者選「加卷別標籤」）。
110–114 年「三等考試｜刑法與刑事訴訟法」申論題每年有兩份考卷，題號都從 1 起。
已對照考選部官方原卷（110070、112070、113060、114060 及 111 年原卷），id 較小的那份是「一般警察人員考試」三等，
逐題標 paper「一般警察」；另一份官方網站查無原卷，出處待查，不標。
更正帶 stem（題目開頭，去空白）分辨同題號的兩題；題目、答案、解析都不動。

用法：python -I -X utf8 make_fixes_1220.py <模擬手機狀態的備份檔>   （只寫 data/exam_fixes.json）"""
import json, sys, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-20'
IDS = [4953, 4954, 4955, 4956, 4830, 4831, 4832, 4833, 4707, 4708, 4709, 4710,
       4585, 4586, 4587, 4588, 4489, 4490, 4491]   # 已逐題在官方原卷找到題目
SUBJ = '刑法與刑事訴訟法'

qs = json.load(open(sys.argv[1], encoding='utf8'))['questions']
es = [q for q in qs if q.get('type') == 'es' and q['exam'] == '三等考試' and q['subject'] == SUBJ]
st = lambda q: re.sub(r'\s', '', q.get('stem') or '')
out = []
for i in IDS:
    q = next(x for x in es if int(x['id']) == i)
    same = [x for x in es if x['year'] == q['year'] and x['num'] == q['num']]
    pre = st(q)[:14]
    assert sum(st(x).startswith(pre) for x in same) == 1, i   # 開頭足以分辨
    out.append({'exam': '三等考試', 'year': q['year'], 'subject': SUBJ, 'num': q['num'], 'qid': i, 'es': True,
                'stem': pre, 'paper': '一般警察', 'round': ROUND})
fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
FX = json.load(open(fx_path, encoding='utf8'))
FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out
FX['date'] = ROUND
tag = '；12-20 申論題卷別標示（一般警察三等 19 題）'
FX['source'] = FX['source'].replace(tag, '') + tag
json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
print(len(out), 'fixes')
