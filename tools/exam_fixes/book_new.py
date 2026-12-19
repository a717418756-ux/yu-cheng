# 新增考古題 → 講義比對（固定流程第 1 步）：找出還沒對照過講義的題目，跟該科講義全文比對，輸出待對照清單
# 用法：python -I -X utf8 book_new.py <bank_q.json> <輸出資料夾（scratchpad）>          列出新題目並比對
#       python -I -X utf8 book_new.py <bank_q.json> --mark                             對照完後，把目前題目全部記為已對照
# 已對照名單：book_baseline.json（考試|年度|科目|題號）。輸出含書的內容，只放 scratchpad，不進 repo。
import json, sys, os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
OCR = os.path.join(os.path.expanduser('~'), 'Desktop', 'Y.C', '參考書', '_OCR')
BASE = os.path.join(HERE, 'book_baseline.json')
BOOKS = {   # 題庫科目 → 講義（OCR 檔名）
    '警察法規': ['警察法規(上)', '警察法規(下)', '特別刑法(三刑)'],
    '刑法與刑事訴訟法': ['偵查法學.刑訴(上)', '偵查法學．形訴(下)', '犯罪偵查(含實務及概要)', '特別刑法(三刑)', '刑事鑑識(上)', '刑事鑑識(下)', '刑案現場處理'],
    '警察勤務': ['警察情境實務(上)', '警察情境實務(下)', '犯罪偵查(含實務及概要)', '特別刑法(三刑)', '刑案現場處理'],
    '憲法、法學緒論': ['憲法', '特別刑法(三刑)'],
}
key = lambda q: '|'.join(str(q.get(k) or '') for k in ('exam', 'year', 'subject')) + '|' + str(q.get('groupOrder') if q.get('groupId') else q.get('num'))
Q = [q for q in json.load(open(sys.argv[1], encoding='utf-8')) if isinstance(q, dict) and q.get('subject') in BOOKS]
done = set(json.load(open(BASE, encoding='utf-8'))) if os.path.exists(BASE) else set()
if sys.argv[2] == '--mark':
    json.dump(sorted(done | {key(q) for q in Q}), open(BASE, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=0)
    sys.exit(print('已對照名單', len(done | {key(q) for q in Q}), '題'))
out = sys.argv[2]; os.makedirs(out, exist_ok=True)
new = [q for q in Q if key(q) not in done]
print('還沒對照講義的題目', len(new))
for subj, bks in BOOKS.items():
    qs = [q for q in new if q['subject'] == subj]
    if not qs: continue
    bq = os.path.join(out, f'new_{subj[:4]}_bank.json'); mo = os.path.join(out, f'new_{subj[:4]}_match.json')
    json.dump(qs, open(bq, 'w', encoding='utf-8'), ensure_ascii=False)
    subprocess.run([sys.executable, '-I', '-X', 'utf8', os.path.join(HERE, 'book_match.py'), bq, mo, subj] + [os.path.join(OCR, b + '.json') for b in bks], check=True)
    M = json.load(open(mo, encoding='utf-8')); D = {q['id']: q for q in qs}
    txt = []
    for m in M:
        q = D.get(m['id'])
        if not q or q.get('type') == 'es': continue
        txt.append(f"id={q['id']} {q['year']} {q['exam']} 第{q.get('num')}題 答案={q.get('answer')} | {q.get('stem','')} | " + '　'.join(f'({k}){v}' for k, v in (q.get('options') or {}).items())
                   + f"\n解析：{(q.get('note') or '')[:400]}\n" + '\n'.join(f"《{p['book']}》p.{p['page']} s={p['score']}: {''.join(p['text'].split())[:380]}" for p in m['passages'][:2]))
    open(os.path.join(out, f'new_{subj[:4]}.txt'), 'w', encoding='utf-8').write('\n\n'.join(txt))
    print(subj, len(qs), '題 →', f'new_{subj[:4]}.txt')
