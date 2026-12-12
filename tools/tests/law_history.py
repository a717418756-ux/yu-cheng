# 法規沿革（每次修正動了哪幾條）：python -X utf8 tools/tests/law_history.py <exam_data.json> <輸出.json>
# 只讀。依題庫「相關法條」用到的法規，從法規庫條文的 source 網址取 pcode，抓全國法規資料庫 LawHistory 頁，
# 存成 { 法規名: [[民國年, "修正|增訂|刪除|全文", [條號×1000+之幾, …]], …] }（全文＝整部修正，條號清單為空）。
# 已經抓過的法規沿用輸出檔裡的，不重抓；每抓一部停 1 秒。給 bank_audit.py 第 10 項檢查用。
import json, re, sys, time, html, os, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from yc_backup_load import load
src, out = sys.argv[1], sys.argv[2]
D = load(src)
used = {(r.get('ref') or '').split('§')[0] for q in D['questions'] for r in q.get('relatedLaws') or [] if isinstance(r, dict)}
pc = {}
for l in D.get('laws') or []:
    m = re.search(r'pcode=([A-Z0-9]+)', l.get('source') or '')
    if m and l['lawName'] in used: pc.setdefault(l['lawName'], m.group(1))
H = json.load(open(out, encoding='utf-8')) if os.path.exists(out) else {}
D1 = dict(zip('零一二三四五六七八九', range(10)))
def cn(s):   # 一百十四、一百零八、九十九、八十 → 數字
    n, cur = 0, 0
    for ch in s:
        if ch in D1: cur = D1[ch]
        elif ch == '十': n += (cur or 1) * 10; cur = 0
        elif ch == '百': n += (cur or 1) * 100; cur = 0
    return n + cur
def arts(s):   # 「第9、64、91-1條」「第1～10條」「第3條及第5條」「第3條至第5條」→ [9000, 64000, 91001, …]
    r, last = [], None
    for m in re.finditer(r'([～~至])?\s*第?(\d+)(?:-(\d+))?', s):
        a = int(m.group(2)) * 1000 + int(m.group(3) or 0)
        if m.group(1) and last: r += [x * 1000 for x in range(last // 1000 + 1, a // 1000)] + [a]
        else: r.append(a)
        last = a
    return r
def parse(page):
    t = html.unescape(re.sub(r'\s+', '', re.sub(r'<[^>]+>', ' ', page)))
    t = t[:t.rfind('最新訊息')]   # 頁尾選單以後不要（頁首選單也有同樣的字，取最後一個）
    ev = []
    for m in re.finditer(r'中華民國([零一二三四五六七八九十百]+)年[^中]*?(?=\d+\.中華民國|$)', t):
        y, body = cn(m.group(1)), m.group(0)
        if '全文' in body and re.search(r'修正(?:公布|發布)全文', body): ev.append([y, '全文', []]); continue
        for kind in ('修正', '增訂', '刪除'):
            for a in re.finditer(kind + r'(?:公布|發布)?((?:[及、，至～~]?第[\d、，,\-～~至及]+條?)+)', body): ev.append([y, kind, arts(a.group(1))])
    return ev
todo = [n for n in sorted(pc) if n not in H]
for i, n in enumerate(todo):
    url = 'https://law.moj.gov.tw/LawClass/LawHistory.aspx?pcode=' + pc[n]
    try:
        page = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30).read().decode('utf-8', 'replace')
        H[n] = parse(page)
    except Exception as e: print('抓不到', n, e)
    print(f'{i + 1}/{len(todo)} {n}：{len(H.get(n, []))} 筆')
    json.dump(H, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    time.sleep(1)
print('共', len(H), '部法規')
