# 逐條釋義型參考書（OCR 結果）→「法規§條號 → 釋義文字＋頁碼」索引
# 頁首的「第X編 法規名」決定法規；行首「第十二條（…）」「第12條之1（…）」或整行只有「第九條」為條文開頭。
# 用法：python -I book_articles.py <輸出.json> <書1.json> [書2.json ...]
# 只讀；輸出含書的內容，放 scratchpad，不進 repo。
import json, sys, re, os
CN = {c: i for i, c in enumerate('零一二三四五六七八九十')}
def cn2n(s):
    if s.isdigit(): return int(s)
    n, cur = 0, 0
    for c in s:
        if c == '百': n += (cur or 1) * 100; cur = 0
        elif c == '十': n += (cur or 1) * 10; cur = 0
        else: cur = CN.get(c, 0)
    return n + cur

LAW = re.compile(r'第[一二三四五六七八九十]+編\s*([^\s高徐]{2,14}?(?:法|條例|規則|辦法))')
HEAD = re.compile(r'高見公職|圓夢諮詢|老師編|^\s*\d{1,3}\s*$')
ART = re.compile(r'^\s*第\s*([0-9一二三四五六七八九十百]+)\s*條(?:\s*之\s*([0-9一二三四五六七八九十]+))?\s*(?:[(（]|$)')
FIX = {'集會遊亻丁法': '集會遊行法'}

out = {}
for bp in sys.argv[2:]:
    name = os.path.basename(bp)[:-5]
    law, cur = None, None
    for pg in json.load(open(bp, encoding='utf-8')):
        ls = sorted(pg['lines'])
        m = LAW.search(' '.join(l[2] for l in ls if l[0] < 110).replace(' ', ''))
        if m:
            nl = FIX.get(m.group(1), m.group(1))
            if nl != law: law, cur = nl, None
        for y, x, t in ls:
            if y < 110 or HEAD.search(t): continue
            a = ART.match(t)
            if a and law and x < 400:
                key = law + '§' + str(cn2n(a.group(1))) + ('-' + str(cn2n(a.group(2))) if a.group(2) else '')
                cur = out.setdefault(key, {'book': name, 'pages': [], 'text': ''})
                if cur['text']: cur['text'] += '\n'   # 同條出現第二次（例如精選試題前後），接在後面
            if cur is not None:
                if pg['p'] not in cur['pages']: cur['pages'].append(pg['p'])
                cur['text'] += t + '\n'
json.dump(out, open(sys.argv[1], 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
from collections import Counter
sys.stdout.reconfigure(encoding='utf-8')
print(len(out), Counter(k.split('§')[0] for k in out).most_common())
