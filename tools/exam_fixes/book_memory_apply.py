# 講義整理的記憶庫補充（book_memory/<科目>.json）→ data/memory/<科目>.json
# 用法：python -I book_memory_apply.py
# 每筆加 "src":"講義"；先移除舊的講義項目再整批加入，可重跑。加完要重建 .min.json（build_data.build_memory）
import json, glob, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
KINDS = ('compare', 'traps', 'cards', 'mnemonics', 'numbers')
for p in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'book_memory', '*.json'))):
    sid = os.path.splitext(os.path.basename(p))[0]
    dst = os.path.join(ROOT, 'data', 'memory', sid + '.json')
    add, d = json.load(open(p, encoding='utf-8')), json.load(open(dst, encoding='utf-8'))
    chs = {c['id'] for c in d['chapters']}
    cnt = {}
    for k in KINDS:
        d[k] = [x for x in d.get(k, []) if x.get('src') != '講義']
        for x in add.get(k, []):
            assert not x.get('ch') or x['ch'] in chs, (sid, x)
            d[k].append({**x, 'src': '講義'})
        cnt[k] = len(add.get(k, []))
    open(dst, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=1))
    print(sid, cnt)
