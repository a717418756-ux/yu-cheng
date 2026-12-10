"""2026-12-11：題庫稽核（docs/題庫稽核_2026-12-11.md），使用者確認「1」：補相關法條＋2 題解析依官方答案改寫。

- 解析已引用、但相關法條沒列的法規條文 → addLaws（只加不刪；手機上已有的不重複加）。題目、答案、解析不動。
- 2692、2693（二技109 勤務29、30）解析：12-05 那批已依官方釋疑改寫，套用後就一致，這批不重複改。

用法：python -X utf8 make_fixes_1211.py <備份檔（exam_data.json 或雲端備份）>
      （只寫 data/exam_fixes.json，不改備份檔）"""
import json, sys, os, re, collections

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
ROUND = '2026-12-11'
NOTE_REP = {}   # 2692、2693 解析已由 2026-12-05 那批 noteRep 依官方釋疑改好（稽核用的是 12/4 備份，還沒套用），這批不再改

if __name__ == '__main__':
    sys.path.insert(0, os.path.join(HERE, '..')); from yc_backup_load import load
    P = load(sys.argv[1])
    adds = json.load(open(os.path.join(ROOT, 'data', 'exam_adds.json'), encoding='utf8'))['adds']
    art = collections.defaultdict(set)
    for l in P['laws']:
        m = re.match(r'第\s*(\d+(?:-\d+)?)\s*條', l.get('article') or '')
        if m: art[l['lawName']].add(m.group(1))
    pat = re.compile(r'《?(' + '|'.join(map(re.escape, sorted(art, key=len, reverse=True))) + r')》?\s*(?:第\s*(\d+(?:-\d+)?)\s*條|§\s*(\d+(?:-\d+)?))')
    out = []
    for q in P['questions'] + adds:
        if q.get('type') == 'es': continue
        key = (q['exam'], str(q['year']), q['subject'], str(q['num']))
        f = {'exam': key[0], 'year': key[1], 'subject': key[2], 'num': key[3]}
        if q.get('groupId'): f.update(groupId=q['groupId'], groupOrder=q['groupOrder'])
        if q.get('id') is not None: f['qid'] = q['id']
        have = {(r.get('ref') or '').split('§')[0] for r in q.get('relatedLaws') or [] if isinstance(r, dict)}
        add = list(dict.fromkeys(f'{m.group(1)}§{m.group(2) or m.group(3)}' for m in pat.finditer(q.get('note') or '')
                                 if m.group(1) not in have and (m.group(2) or m.group(3)) in art[m.group(1)]))
        if add: f['addLaws'] = add
        if key in NOTE_REP:
            for r in NOTE_REP[key]: assert (q.get('note') or '').count(r['a']) == 1, (key, r['a'])
            f['noteRep'] = NOTE_REP[key]
        if 'addLaws' in f or 'noteRep' in f:
            f['round'] = ROUND; out.append(f)
    fx_path = os.path.join(ROOT, 'data', 'exam_fixes.json')
    FX = json.load(open(fx_path, encoding='utf8'))
    FX['fixes'] = [f for f in FX['fixes'] if f.get('round') != ROUND] + out   # 重跑時換掉同一輪
    FX['date'] = ROUND
    tag = '；12-11 題庫稽核：解析已引用的法規條文補進相關法條（題目、答案、解析不動）'
    if tag not in FX['source']: FX['source'] += tag
    json.dump(FX, open(fx_path, 'w', encoding='utf8', newline=''), ensure_ascii=False, indent=1)
    print('fixes', len(out), 'addLaws', sum('addLaws' in f for f in out), 'noteRep', sum('noteRep' in f for f in out), 'refs', sum(len(f.get('addLaws', [])) for f in out))
