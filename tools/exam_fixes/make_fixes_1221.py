"""2026-12-21：申論題卷別標示第二批（使用者選「標卷別」）。
110–115 年「三等考試｜刑法與刑事訴訟法」裡 make_fixes_1220.py 沒標的那份，查出是「警察人員考試三等・刑事警察人員・偵查法學」：
考選部考畢試題 110070、111070、112070、113060、114060 的類科 503（刑事警察人員）科目「偵查法學」；
114、113 年官方原卷逐題對過（113 年原卷只有兩大題），115 年考選部尚未列出，對照阿摩題庫 4 題相同。
逐題標 paper「刑事警察（偵查法學）」；題目、答案、擬答、科目都不動。

用法：python -I -X utf8 make_fixes_1221.py <模擬手機狀態的備份檔>   （只寫 data/exam_fixes.json）"""
import json, sys, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-21'
IDS = [4957, 4958, 4959, 4960, 4834, 4835, 4836, 4837, 4711, 4712, 4713, 4714,
       4589, 4590, 4492, 4493, 4494, 4495, 4310, 4311, 4312, 4313]
SUBJ, PAPER = '刑法與刑事訴訟法', '刑事警察（偵查法學）'

qs = json.load(open(sys.argv[1], encoding='utf8'))['questions']
es = [q for q in qs if q.get('type') == 'es' and q['exam'] == '三等考試' and q['subject'] == SUBJ]
st = lambda q: re.sub(r'\s', '', q.get('stem') or '')
out = []
for i in IDS:
    q = next(x for x in es if int(x['id']) == i)
    assert not q.get('paper'), i
    same = [x for x in es if x['year'] == q['year'] and x['num'] == q['num']]
    pre = st(q)[:14]
    assert sum(st(x).startswith(pre) for x in same) == 1, i   # 開頭足以分辨
    out.append({'exam': '三等考試', 'year': q['year'], 'subject': SUBJ, 'num': q['num'], 'qid': i, 'es': True,
                'stem': pre, 'paper': PAPER, 'round': ROUND})
fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
FX = json.load(open(fx_path, encoding='utf8'))
FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out
FX['date'] = ROUND
tag = '；12-21 申論題卷別標示（刑事警察三等偵查法學 22 題，對照考選部原卷）'
FX['source'] = FX['source'].replace(tag, '') + tag
json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
print(len(out), 'fixes')
