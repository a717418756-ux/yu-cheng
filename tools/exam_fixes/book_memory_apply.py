# 講義整理的記憶庫補充（book_memory/<科目>.json）→ data/memory/<科目>.json
#   沒有自己原始檔的科目（刑法、刑訴、勤務：原檔在 Promotion）→ data/memory/_extras.json 的該科目
# 用法：python -I book_memory_apply.py
# 每筆加 "src":"講義"；先移除舊的講義項目再整批加入，可重跑。加完要重建 .min.json（build_data.build_memory）
import json, glob, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MEM = os.path.join(ROOT, 'data', 'memory')
KINDS = ('compare', 'traps', 'cards', 'mnemonics', 'numbers')
load = lambda f: json.load(open(f, encoding='utf-8'))
save = lambda f, d: open(f, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=1))
XF = os.path.join(MEM, '_extras.json')
ext = load(XF)
for p in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'book_memory', '*.json'))):
    sid = os.path.splitext(os.path.basename(p))[0]
    own = os.path.join(MEM, sid + '.json')
    add = load(p)
    if os.path.exists(own):
        d = load(own)
        chs = {c['id'] for c in d['chapters']}
    else:   # build_memory 只從 extras 加 mnemonics、traps、compare、cards
        assert not add.get('numbers'), (sid, 'extras 不支援 numbers')
        d = ext[sid]
        chs = {c['id'] for c in load(os.path.join(MEM, sid + '.min.json'))['chapters']}
    cnt = {}
    for k in KINDS:
        if k not in d and not add.get(k):
            continue
        d[k] = [x for x in d.get(k, []) if x.get('src') != '講義']
        for x in add.get(k, []):
            assert not x.get('ch') or x['ch'] in chs, (sid, x)
            d[k].append({**x, 'src': '講義'})
        cnt[k] = len(add.get(k, []))
    save(own if os.path.exists(own) else XF, d if os.path.exists(own) else ext)
    print(sid, cnt)
