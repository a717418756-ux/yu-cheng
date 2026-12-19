"""記憶庫文字比對：①用語（得/應、減輕/免除、不罰…）是否出現在所引條文 ②內容是否更像同法其他條（疑引錯條）③標題裡的數字是否在所引條文。
只讀，輸出可疑清單供人工覆核（多數為誤報：範圍引用、學說、舊法數字）。
用法：python -I -X utf8 memtext_check.py <repo> <state.json> <out.json>"""
import json, re, sys, os
repo, state, out = sys.argv[1:4]
sys.path.insert(0, os.path.join(repo, 'tools'))
import verify_memory as vm
vm.ALIAS.update({'刑法':'中華民國刑法','中華民國刑法':'中華民國刑法','施行法':'中華民國刑法施行法','刑法施行法':'中華民國刑法施行法','社維':'社會秩序維護法','行程':'行政程序法','行執':'行政執行法','行訴':'行政訴訟法','警職':'警察職權行使法','警職法':'警察職權行使法','行罰':'行政罰法','處理辦法':'違反社會秩序維護法案件處理辦法','社維處理辦法':'違反社會秩序維護法案件處理辦法','訴願':'訴願法','公懲':'公務員懲戒法','國賠':'國家賠償法','警械補償辦法':'警械使用事件補償辦法','道交':'道路交通管理處罰條例','跟騷':'跟蹤騷擾防制法','公保':'公務人員保障法','集遊':'集會遊行法','調查小組辦法':'警械使用調查小組組織及運作辦法','警械':'警械使用條例','遴選第三人辦法':'警察遴選第三人蒐集資料辦法','家暴':'家庭暴力防治法','考績法':'公務人員考績法','勤區訪查辦法':'警察勤務區訪查辦法','詐欺條例':'詐欺犯罪危害防制條例'})

L = {}
for x in json.load(open(state, encoding='utf8'))['laws']:
    m = re.match(r'第(\d+)條(?:之(\d+))?', x.get('article') or '')
    if m:
        L.setdefault(x['lawName'], {})[m.group(1) + ('-' + m.group(2) if m.group(2) else '')] = x.get('content') or ''

# 用語：說明裡出現 → 所引條文也必須出現（同義寫法列在後面）
TERMS = [('減輕或免除其刑', ['減輕或免除其刑']), ('得減輕', ['得減輕']), ('應減輕', ['減輕其刑']),
         ('免除其刑', ['免除其刑']), ('不罰', ['不罰']), ('告訴乃論', ['告訴乃論', '須告訴']),
         ('未遂犯罰之', ['未遂犯罰之']), ('得併科', ['得併科']), ('併科', ['併科']),
         ('拘役', ['拘役']), ('罰金', ['罰金']), ('無期徒刑', ['無期徒刑']), ('死刑', ['死刑'])]


def bigr(s):
    s = re.sub(r'[^\u4e00-\u9fff]', '', s)
    return {s[i:i + 2] for i in range(len(s) - 1)}


res = []
for sid in ['police', 'constitution', 'criminal', 'procedure', 'duty', 'deadline']:
    d = json.load(open(os.path.join(repo, 'data', 'memory', sid + '.min.json'), encoding='utf8'))
    for kind, title, body, ref in vm.items(d):
        refs = [(vm.ALIAS.get(l, l), a) for l, a, _ in vm.parse_refs(ref) if a]
        texts = [(l, a, L.get(l, {}).get(a)) for l, a in refs]
        texts = [t for t in texts if t[2]]
        if not texts or not body:
            continue
        cited = ''.join(t for _, _, t in texts)
        flags = []
        # ① 用語：只看單一條引用，避免多條合併時誤判
        if len(texts) == 1:
            for term, alts in TERMS:
                if term in body and not any(a in cited for a in alts):
                    flags.append('用語「' + term + '」不在所引條文')
            if '得減輕' in body and '得減輕' not in cited and '減輕其刑' in cited:
                flags.append('寫「得減輕」但條文為必減')
            if re.search(r'(?<!得)減輕其刑', body) and '得減輕' in cited and '減輕其刑' not in cited.replace('得減輕其刑', ''):
                flags.append('寫必減但條文為得減')
        # ② 疑引錯條
        b = bigr(title + body)
        if len(b) >= 12:
            def sc(t):
                tb = bigr(t)
                return len(b & tb) / len(b) if tb else 0
            best_cited = max(sc(t) for _, _, t in texts)
            law = texts[0][0]
            others = [(sc(t), a) for a, t in L.get(law, {}).items() if a not in {x[1] for x in texts}]
            if others:
                s, a = max(others)
                if s >= 0.45 and s >= best_cited + 0.25:
                    flags.append(f'疑引錯條：更像{law}§{a}（{s:.2f} vs 所引{best_cited:.2f}）')
        # ③ 標題數字
        claim = vm.nums_in_claim(title.split(' › ')[-1])
        have = set().union(*(vm.nums_in_text(t) for _, _, t in texts))
        bad = sorted(x for x in claim - have if x not in ('0', '1') and not x.endswith('/1'))
        if bad:
            flags.append('標題數字不在所引條文：' + '、'.join(bad))
        if flags:
            res.append({'sid': sid, 'kind': kind, 'title': title, 'body': body, 'ref': ref, 'flags': flags})
json.dump(res, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
from collections import Counter
print(len(res), Counter(f.split('：')[0][:8] for r in res for f in r['flags']))
