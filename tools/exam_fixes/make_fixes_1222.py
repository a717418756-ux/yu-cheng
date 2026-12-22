"""2026-12-22：申論擬答所引判決字號，經司法院裁判書查詢系統逐件核對（報告 docs/判決字號核對_2026-12-22.md）。
只更正 2 處與判決原文不合的敘述；題目、答案、其他擬答不動。
  4311 最高法院110年度台上字第1530號：判決認「第3項詐術即違反意願」之見解未必妥適，詐術應從嚴解釋。
  4496 最高行政法院111年度上字第675號：異議紀錄表屬確認性質行政處分，得提起訴願及撤銷訴訟。

用法：python -I -X utf8 make_fixes_1222.py <模擬手機狀態的備份檔>   （只寫 data/exam_fixes.json）"""
import json, sys, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-22'
REP = {
    4311: ('第3項之詐術等手段須達違反本人意願之程度（最高法院110年度台上字第1530號判決），乙係自願拍攝，論第2項。',
           '第2項為未違反被害人意願之方法，第3項為違反意願之方法；第3項之「詐術」應從嚴解釋，被害人未全然陷於錯誤而自行決定拍攝傳送者，僅屬第2項之引誘（最高法院110年度台上字第1530號判決），乙係自願拍攝，論第2項。'),
    4496: ('異議紀錄表屬確認性質之行政處分；請求作成遭拒',
           '異議紀錄表屬確認性質之行政處分，得提起訴願及撤銷訴訟；據此，請求作成遭拒'),
}

qs = json.load(open(sys.argv[1], encoding='utf8'))['questions']
st = lambda q: re.sub(r'\s', '', q.get('stem') or '')
out = []
for i, (a, b) in REP.items():
    q = next(x for x in qs if int(x['id']) == i)
    assert (q.get('answerEs') or '').count(a) == 1, i
    same = [x for x in qs if x.get('type') == 'es' and (x['exam'], x['year'], x['subject'], x['num']) ==
            (q['exam'], q['year'], q['subject'], q['num'])]
    pre = st(q)[:14]
    assert sum(st(x).startswith(pre) for x in same) == 1, i
    out.append({'exam': q['exam'], 'year': q['year'], 'subject': q['subject'], 'num': q['num'], 'qid': i, 'es': True,
                'stem': pre, 'esRep': [{'a': a, 'b': b}], 'round': ROUND})
fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
FX = json.load(open(fx_path, encoding='utf8'))
FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out
FX['date'] = ROUND
tag = '；12-22 申論擬答判決字號核對（司法院裁判書系統，2 處更正）'
FX['source'] = FX['source'].replace(tag, '') + tag
json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
print(len(out), 'fixes')
