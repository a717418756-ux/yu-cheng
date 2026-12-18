# 講義補充草稿 → 審閱報告（markdown）：每題題目、官方答案、目前解析、要加的【講義補充】
# 用法：python -I book_report.py <bank_q.json> <草稿.json> <輸出.md> <批次標題>
import json, sys
bank, draft, out, title = sys.argv[1:5]
Q = {q.get('id'): q for q in json.load(open(bank, encoding='utf-8'))}
D = json.load(open(draft, encoding='utf-8'))
o = [f"# {title}\n", f"- 參考書：{D['book']}", f"- 範圍：{D['law']}", f"- 共 {len(D['notes'])} 題加【講義補充】（附加在原解析最後，原解析、題目、答案都不動）\n"]
for i, n in enumerate(D['notes'], 1):
    q = Q[n['id']]
    o.append(f"## {i}. {q['year']} {q['exam']} {q['subject']} 第{q['num']}題（答案 {q['answer']}）\n")
    o.append(f"**題目**：{q.get('stem')}\n")
    o.append('　'.join(f"({k}){v}" for k, v in (q.get('options') or {}).items()) + '\n')
    o.append(f"**目前解析**：{q['note']}\n")
    for r in n.get('rep', []):
        assert r['a'] in q['note'], (n['id'], r['a'])
        o.append(f"**更正原解析** ▶ 「{r['a']}」→「{r['b']}」\n")
    o.append(f"**新增** ▶ {n['add']}\n")
open(out, 'w', encoding='utf-8').write('\n'.join(o))
print(len(D['notes']))
