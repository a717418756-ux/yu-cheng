# 以條文為單位的對照資料：講義該條釋義（去掉【演練試題】等練習題）＋考這一條的所有題目（題目、選項、官方答案、目前解析）
# 題目歸到 relatedLaws 裡第一個講義有的條文。
# 用法：python -I book_packets.py <bank_q.json> <條文索引.json> <科目> <法規名> <第幾條起> <第幾條迄> <輸出.txt>
# 只讀；輸出含書的內容，放 scratchpad，不進 repo。
import json, sys, re
bank, idx, subj, law, a, z, out = sys.argv[1:8]
a, z = int(a), int(z)
A = json.load(open(idx, encoding='utf-8'))
DRILL = re.compile(r'【(?:演練|精選|歷屆|模擬)?試題】|精選試題|【演練')
def keys(q): return [re.sub(r'(§\d+(?:-\d+)?).*', r'\1', r) for r in q['relatedLaws']]
def artno(k): m = re.match(r'(\d+)(?:-(\d+))?', k.split('§')[1]); return (int(m.group(1)), int(m.group(2) or 0))
def narrative(t):
    # 每段釋義遇到練習題標題就截斷（同條出現兩次時各自截）
    segs = []
    for seg in t.split('\n\n'):
        m = DRILL.search(seg)
        segs.append(seg[:m.start()] if m else seg)
    t = '\n'.join(segs)
    return '\n'.join(l for l in t.split('\n') if not re.search(r'\(\s*[A-E]\s*\)', l))

qs = [q for q in json.load(open(bank, encoding='utf-8')) if q['subject'] == subj and q['type'] != 'es']
groups = {}
for q in qs:
    ks = [k for k in keys(q) if k in A]
    if ks and ks[0].startswith(law + '§'): groups.setdefault(ks[0], []).append(q)
res, nq = [], 0
for k in sorted(groups, key=artno):
    if not (a <= artno(k)[0] <= z): continue
    body = narrative(A[k]['text'])
    qtxt = []
    for q in sorted(groups[k], key=lambda q: (q['exam'], q['year'], str(q['num']))):
        nq += 1
        opts = q.get('options') or {}
        other = [x for x in dict.fromkeys(keys(q)) if x != k and x in A]
        qtxt.append(f"■ id={q.get('id')} {q['year']} {q['exam']} 第{q['num']}題　答案={q['answer']}"
                    f"{' 另接受'+'/'.join(q.get('answerAlt')) if q.get('answerAlt') else ''}{'（一律給分）' if q.get('answerFree') else ''}\n"
                    f"{q.get('groupStem') or ''}{q.get('stem')}\n" + '　'.join(f"({o}){v}" for o, v in opts.items()) +
                    f"\n相關法條：{'、'.join(q['relatedLaws'])}{'（講義另有：'+'、'.join(other)+'）' if other else ''}\n目前解析：{q['note']}")
    res.append(f"########## {k}（{A[k]['book']} p.{A[k]['pages'][0]}–{A[k]['pages'][-1]}）共 {len(groups[k])} 題\n"
               f"【講義釋義】\n{body[:4000]}{'…（下略）' if len(body) > 4000 else ''}\n\n" + '\n\n'.join(qtxt))
open(out, 'w', encoding='utf-8').write('\n\n'.join(res))
print('條文', len(res), '題目', nq, '／此法規共', sum(len(v) for v in groups.values()), '題、', len(groups), '條')
