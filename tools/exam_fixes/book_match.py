# 參考書（OCR 結果）↔ 題庫題目 比對：每題找出書中最相關的段落（BM25，中文字二字詞＋條號）
# 只讀；輸出給人工（Claude）逐題對照解析用，書的內容不進 repo。
# 用法：python -I book_match.py <bank_q.json> <輸出.json> <科目> <書1.json> [書2.json ...]
#   科目：題庫 subject，可用「|」接多個；只比對選擇題＋申論題
import json, sys, re, math, os
from collections import Counter, defaultdict

bank_path, out_path, subjects = sys.argv[1], sys.argv[2], sys.argv[3].split('|')
books = sys.argv[4:]
CJ = re.compile(r'[㐀-鿿]')
HEAD = re.compile(r'高見公職|圓夢諮詢|老師編授|^\s*\d{1,3}\s*$')
CN = {c: i for i, c in enumerate('零一二三四五六七八九十')}

def cn2n(s):
    # 一百二十三、三十、十五 → 數字（條號用）
    if s.isdigit(): return int(s)
    n, cur = 0, 0
    for c in s:
        if c == '百': n += (cur or 1) * 100; cur = 0
        elif c == '十': n += (cur or 1) * 10; cur = 0
        else: cur = CN.get(c, 0)
    return n + cur

ART = re.compile(r'(?:第\s*([0-9一二三四五六七八九十百]+)\s*條(?:之\s*([0-9一二三四五六七八九十]+))?|§\s*(\d+)(?:-(\d+))?)')
def arts(t):
    out = []
    for m in ART.finditer(t or ''):
        a = m.group(1) or m.group(3); b = m.group(2) or m.group(4)
        out.append('§' + str(cn2n(a)) + ('-' + str(cn2n(b)) if b else ''))
    return out

def toks(t):
    t = t or ''
    cj = ''.join(c if CJ.match(c) else ' ' for c in t)
    bg = [w[i:i+2] for w in cj.split() for i in range(len(w) - 1)]
    return bg + arts(t) * 3   # 條號加重

# 書 → 段落（每頁去頁首，14 行一段、每 7 行起一段）
P = []
for bp in books:
    name = os.path.basename(bp)[:-5]
    for pg in json.load(open(bp, encoding='utf-8')):
        ls = [l[2] for l in sorted(pg['lines']) if l[2].strip() and not HEAD.search(l[2])]
        for s in range(0, max(1, len(ls) - 6), 7):
            txt = '\n'.join(ls[s:s+14])
            if len(txt) < 40: continue
            quiz = len(re.findall(r'\(\s*[A-D]\s*\)', txt)) >= 3
            P.append({'book': name, 'page': pg['p'], 'text': txt, 'quiz': quiz})
df = Counter(); TF = []
for p in P:
    c = Counter(toks(p['text'])); TF.append(c); df.update(c.keys())
N = len(P); avg = sum(sum(c.values()) for c in TF) / max(1, N)
inv = defaultdict(list)
for i, c in enumerate(TF):
    L = sum(c.values())
    for w, f in c.items():
        idf = math.log(1 + (N - df[w] + .5) / (df[w] + .5))
        inv[w].append((i, idf * f * 2.2 / (f + 1.2 * (.25 + .75 * L / avg))))

def search(q, k):
    sc = defaultdict(float)
    for w in set(toks(q)):
        for i, s in inv.get(w, ()): sc[i] += s
    return sorted(sc.items(), key=lambda x: -x[1])[:k]

bank = [q for q in json.load(open(bank_path, encoding='utf-8')) if q['subject'] in subjects]
res = []
for q in bank:
    opts = ' '.join((q.get('options') or {}).values())
    query = ' '.join([q.get('groupStem') or '', q.get('stem') or '', opts, ' '.join(x if isinstance(x, str) else (x or {}).get('ref', '') for x in q.get('relatedLaws') or [])])
    hits = search(query, 8)
    # 書裡同一題（練習題）：題幹相似度高
    same = []
    for i, s in hits:
        if P[i]['quiz']:
            from rapidfuzz import fuzz
            r = fuzz.partial_ratio(re.sub(r'\s', '', q.get('stem') or '')[:60], re.sub(r'\s', '', P[i]['text']))
            if r >= 85: same.append({'book': P[i]['book'], 'page': P[i]['page'], 'ratio': r})
    narr = [{'book': P[i]['book'], 'page': P[i]['page'], 'score': round(s, 1), 'text': P[i]['text']} for i, s in hits if not P[i]['quiz']][:3]
    res.append({'id': q.get('id'), 'ref': f"{q['year']} {q['exam']} {q['subject']} 第{q['num']}題", 'type': q['type'],
                'noteLen': len(q.get('note') or ''), 'same': same, 'passages': narr})
json.dump(res, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('段落', N, '題目', len(res), '有書中同題', sum(1 for r in res if r['same']), '有對應段落', sum(1 for r in res if r['passages']))
