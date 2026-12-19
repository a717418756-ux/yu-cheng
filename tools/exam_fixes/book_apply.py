# 講義補充草稿（book_notes/*.json）→ data/exam_fixes.json 的 noteAdd／noteRep
# 用法：python -I book_apply.py <bank_q.json>
# 先移除舊的講義批次（round 以 ROUND 開頭）再整批重寫，可重跑；同一題多份草稿合併成一段
import json, glob, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ROUND = 'book-'
FX = os.path.join(ROOT, 'data', 'exam_fixes.json')
Q = {q.get('id'): q for q in json.load(open(sys.argv[1], encoding='utf-8'))}
add, rep, src = {}, {}, {}
for p in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'book_notes', '*.json'))):
    D = json.load(open(p, encoding='utf-8'))
    for n in D['notes']:
        i = n['id']
        if i not in Q: sys.exit(f'{p}: 題庫沒有 id {i}')
        if Q[i].get('type') == 'es': sys.exit(f'{p}: id {i} 是申論題，App 更正只對選擇題，改不到')
        for r in n.get('rep', []):
            if r.get('cleanup'): rep.setdefault(i, []).append({'a': r['a'], 'b': r['b']}); continue   # 清理手機上已疊加的舊結果，原解析本來就沒有
            if r['a'] not in (Q[i].get('note') or ''): sys.exit(f'{p}: id {i} 解析找不到「{r["a"]}」')
            rep.setdefault(i, []).append(r)
        if n.get('add'):
            if not n['add'].startswith('【講義補充】'): sys.exit(f'{p}: id {i} 開頭不是【講義補充】')
            add.setdefault(i, []).append(n['add'][6:] if add.get(i) else n['add'])   # 同一題多份：只有第一段留標籤
        src[i] = D['date']
fx = json.load(open(FX, encoding='utf-8'))
fx['fixes'] = [f for f in fx['fixes'] if not str(f.get('round', '')).startswith(ROUND)]
n0 = len(fx['fixes'])
for i in sorted(src, key=lambda i: (Q[i]['subject'], Q[i]['exam'], Q[i]['year'], str(Q[i]['num']))):
    q = Q[i]
    e = {'exam': q['exam'], 'year': q['year'], 'subject': q['subject']}
    if q.get('groupId'): e.update(groupId=q['groupId'], groupOrder=q['groupOrder'])
    e['num'] = q['num']; e['qid'] = i
    # 5.1.20 曾漏掉【講義補充】標籤（已套用的手機解析裡是沒標籤的版本）：補標籤用取代，不重複加；b 不含 a，重跑不會疊加
    lab = [{'a': '\n' + add[i][0][6:36], 'b': '\n' + add[i][0][:36]}] if i in add else []
    if i in rep or lab: e['noteRep'] = rep.get(i, []) + lab
    if i in add: e['noteAdd'] = '\n'.join(add[i])
    e['round'] = ROUND + src[i]
    fx['fixes'].append(e)
open(FX, 'w', encoding='utf-8', newline='\n').write(json.dumps(fx, ensure_ascii=False, indent=1))
print('講義更正', len(fx['fixes']) - n0, '筆（noteAdd', len(add), '、noteRep', len(rep), '）')
